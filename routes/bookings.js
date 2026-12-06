const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const Booking = require("../models/booking.js");
const listing = require("../models/listing.js");
const { isLoggedIn } = require("../middleware.js");

function getActiveGateway() {
    if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
        return "razorpay";
    }
    if (process.env.STRIPE_SECRET_KEY) {
        return "stripe";
    }
    return "demo";
}

function canAccessBooking(booking, user) {
    if (!booking || !user) return false;
    return booking.user.equals(user._id) || user.role === "admin";
}

// List current user's bookings
router.get("/", isLoggedIn, async (req, res, next) => {
    try {
        const bookings = await Booking.find({ user: req.user._id })
            .populate("listing")
            .sort({ createdAt: -1 });
        res.render("bookings/index", { bookings });
    } catch (err) {
        next(err);
    }
});

// Create a booking order and redirect to checkout
router.post("/create", isLoggedIn, async (req, res, next) => {
    try {
        const { listingId, checkIn, checkOut, guests } = req.body;
        const foundListing = await listing.findById(listingId);
        if (!foundListing) {
            req.flash("error", "Listing not found");
            return res.redirect("/listings");
        }

        const inDate = new Date(checkIn);
        const outDate = new Date(checkOut);
        if (isNaN(inDate.getTime()) || isNaN(outDate.getTime()) || outDate <= inDate) {
            req.flash("error", "Please select valid check-in and check-out dates (check-out must be after check-in)");
            return res.redirect(`/listings/${listingId}`);
        }

        const msPerDay = 1000 * 60 * 60 * 24;
        const nights = Math.max(1, Math.round((outDate - inDate) / msPerDay));
        const guestCount = Math.min(16, Math.max(1, parseInt(guests, 10) || 1));

        const nightlyPrice = Number(foundListing.price) || 0;
        const subtotal = nightlyPrice * nights;
        const taxAmount = Math.round(subtotal * 0.12);
        const totalAmount = subtotal + taxAmount;

        const gateway = getActiveGateway();
        let orderId = "order_demo_" + crypto.randomBytes(6).toString("hex");
        let stripeCheckoutUrl = null;

        if (gateway === "razorpay") {
            const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
            const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
                method: "POST",
                headers: {
                    "Authorization": `Basic ${auth}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    amount: Math.max(100, totalAmount * 100),
                    currency: "INR",
                    receipt: `rcpt_${Date.now()}`
                })
            });
            const rzpData = await rzpRes.json();
            if (!rzpRes.ok || !rzpData.id) {
                throw new Error(rzpData.error?.description || "Failed to initialize Razorpay order");
            }
            orderId = rzpData.id;
        }

        const booking = new Booking({
            listing: foundListing._id,
            listingTitle: foundListing.title,
            listingLocation: `${foundListing.location}, ${foundListing.country}`,
            user: req.user._id,
            checkIn: inDate,
            checkOut: outDate,
            guests: guestCount,
            nights,
            nightlyPrice,
            subtotal,
            taxAmount,
            totalAmount,
            currency: "INR",
            paymentGateway: gateway,
            orderId
        });

        await booking.save();

        if (gateway === "stripe") {
            const baseUrl = `${req.protocol}://${req.get("host")}`;
            const params = new URLSearchParams({
                mode: "payment",
                success_url: `${baseUrl}/bookings/${booking._id}/stripe-success?session_id={CHECKOUT_SESSION_ID}`,
                cancel_url: `${baseUrl}/bookings/${booking._id}/checkout`,
                "line_items[0][price_data][currency]": "inr",
                "line_items[0][price_data][product_data][name]": `${foundListing.title} (${nights} nights)`,
                "line_items[0][price_data][unit_amount]": String(Math.max(100, totalAmount * 100)),
                "line_items[0][quantity]": "1"
            });

            const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${process.env.STRIPE_SECRET_KEY}`,
                    "Content-Type": "application/x-www-form-urlencoded"
                },
                body: params.toString()
            });
            const stripeData = await stripeRes.json();
            if (!stripeRes.ok || !stripeData.url) {
                throw new Error(stripeData.error?.message || "Failed to initialize Stripe Checkout session");
            }
            booking.orderId = stripeData.id;
            await booking.save();
            stripeCheckoutUrl = stripeData.url;
        }

        if (stripeCheckoutUrl) {
            return res.redirect(stripeCheckoutUrl);
        }

        res.redirect(`/bookings/${booking._id}/checkout`);
    } catch (err) {
        next(err);
    }
});

// Checkout page
router.get("/:id/checkout", isLoggedIn, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id).populate("listing").populate("user");
        if (!booking || !canAccessBooking(booking, req.user)) {
            req.flash("error", "Booking not found or access denied");
            return res.redirect("/bookings");
        }
        if (booking.paymentStatus === "paid") {
            return res.redirect(`/bookings/${booking._id}/receipt`);
        }

        res.render("bookings/checkout", {
            booking,
            razorpayKeyId: process.env.RAZORPAY_KEY_ID || null
        });
    } catch (err) {
        next(err);
    }
});

// Verify payment (Demo or Razorpay)
router.post("/:id/verify", isLoggedIn, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking || !canAccessBooking(booking, req.user)) {
            req.flash("error", "Booking not found or access denied");
            return res.redirect("/bookings");
        }

        if (booking.paymentGateway === "razorpay") {
            const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
            const expectedSignature = crypto
                .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
                .update(`${razorpay_order_id}|${razorpay_payment_id}`)
                .digest("hex");

            if (expectedSignature !== razorpay_signature) {
                booking.paymentStatus = "failed";
                await booking.save();
                req.flash("error", "Payment verification failed: invalid signature");
                return res.redirect(`/bookings/${booking._id}/checkout`);
            }

            booking.paymentId = razorpay_payment_id;
            booking.paymentSignature = razorpay_signature;
            booking.paymentMethod = "razorpay";
            booking.paymentStatus = "paid";
            booking.bookingStatus = "confirmed";
            booking.paidAt = new Date();
            await booking.save();

            req.flash("success", "Payment verified! Your booking is confirmed.");
            return res.redirect(`/bookings/${booking._id}/receipt`);
        }

        // Demo Payment Gateway verification
        const { paymentMethod, simulateOutcome, cardNumber, upiId, bankName } = req.body;
        if (simulateOutcome === "fail") {
            booking.paymentStatus = "failed";
            await booking.save();
            req.flash("error", "Payment was declined by the gateway. Please try again.");
            return res.redirect(`/bookings/${booking._id}/checkout`);
        }

        if (paymentMethod === "card" && (!cardNumber || cardNumber.replace(/\s+/g, "").length < 12)) {
            req.flash("error", "Please enter a valid 16-digit test card number.");
            return res.redirect(`/bookings/${booking._id}/checkout`);
        }
        if (paymentMethod === "upi" && (!upiId || !upiId.includes("@"))) {
            req.flash("error", "Please enter a valid UPI ID (e.g., name@upi).");
            return res.redirect(`/bookings/${booking._id}/checkout`);
        }
        if (paymentMethod === "netbanking" && !bankName) {
            req.flash("error", "Please select a bank for NetBanking.");
            return res.redirect(`/bookings/${booking._id}/checkout`);
        }

        const paymentId = "pay_demo_" + crypto.randomBytes(7).toString("hex");
        const sigSecret = process.env.SECRET || "wanderlust_demo_secret";
        const signature = crypto
            .createHmac("sha256", sigSecret)
            .update(`${booking.orderId}|${paymentId}`)
            .digest("hex");

        booking.paymentMethod = paymentMethod || "card";
        booking.paymentId = paymentId;
        booking.paymentSignature = signature;
        booking.paymentStatus = "paid";
        booking.bookingStatus = "confirmed";
        booking.paidAt = new Date();
        await booking.save();

        req.flash("success", "Payment successful! Your stay is confirmed.");
        res.redirect(`/bookings/${booking._id}/receipt`);
    } catch (err) {
        next(err);
    }
});

// Stripe success callback
router.get("/:id/stripe-success", isLoggedIn, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking || !canAccessBooking(booking, req.user)) {
            req.flash("error", "Booking not found or access denied");
            return res.redirect("/bookings");
        }
        const sessionId = req.query.session_id;
        if (process.env.STRIPE_SECRET_KEY && sessionId) {
            const stripeRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
                headers: { "Authorization": `Bearer ${process.env.STRIPE_SECRET_KEY}` }
            });
            const sessionData = await stripeRes.json();
            if (sessionData.payment_status === "paid") {
                booking.paymentId = sessionData.payment_intent || sessionId;
                booking.paymentMethod = "stripe";
                booking.paymentStatus = "paid";
                booking.bookingStatus = "confirmed";
                booking.paidAt = new Date();
                await booking.save();
                req.flash("success", "Stripe payment verified! Booking confirmed.");
                return res.redirect(`/bookings/${booking._id}/receipt`);
            }
        }
        req.flash("error", "Unable to verify Stripe payment.");
        res.redirect(`/bookings/${booking._id}/checkout`);
    } catch (err) {
        next(err);
    }
});

// Receipt page
router.get("/:id/receipt", isLoggedIn, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id).populate("listing").populate("user");
        if (!booking || !canAccessBooking(booking, req.user)) {
            req.flash("error", "Booking not found or access denied");
            return res.redirect("/bookings");
        }
        res.render("bookings/receipt", { booking });
    } catch (err) {
        next(err);
    }
});

// Cancel booking
router.post("/:id/cancel", isLoggedIn, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking || !canAccessBooking(booking, req.user)) {
            req.flash("error", "Booking not found or access denied");
            return res.redirect("/bookings");
        }
        booking.bookingStatus = "cancelled";
        if (booking.paymentStatus === "paid") {
            booking.paymentStatus = "refunded";
        }
        await booking.save();
        req.flash("success", "Booking cancelled" + (booking.paymentStatus === "refunded" ? " and marked for refund." : "."));
        res.redirect("/bookings");
    } catch (err) {
        next(err);
    }
});

module.exports = router;
