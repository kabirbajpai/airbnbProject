const express = require("express");
const router = express.Router();
const listing = require("../models/listing.js");
const review = require("../models/review.js");
const user = require("../models/user.js");
const Booking = require("../models/booking.js");
const { isAdmin } = require("../middleware.js");

// All /admin routes require admin role
router.use(isAdmin);

// Admin Dashboard Overview
router.get("/", async (req, res, next) => {
    try {
        const [listings, users, bookings, reviews] = await Promise.all([
            listing.find({}).populate("owner").sort({ _id: -1 }),
            user.find({}).sort({ createdAt: -1 }),
            Booking.find({}).populate("user").populate("listing").sort({ createdAt: -1 }),
            review.find({}).populate("author").sort({ CreatedAt: -1 })
        ]);

        const paidBookings = bookings.filter((b) => b.paymentStatus === "paid");
        const totalRevenue = paidBookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);

        const stats = {
            totalListings: listings.length,
            totalUsers: users.length,
            totalBookings: bookings.length,
            paidBookings: paidBookings.length,
            totalReviews: reviews.length,
            totalRevenue
        };

        // Map each review to its parent listing for easy admin deletion
        const reviewToListing = {};
        for (const l of listings) {
            for (const revId of l.reviews || []) {
                reviewToListing[String(revId)] = { id: l._id, title: l.title };
            }
        }

        res.render("admin/dashboard", {
            stats,
            listings,
            users,
            bookings,
            reviews,
            reviewToListing
        });
    } catch (err) {
        next(err);
    }
});

// Toggle user role (promote/demote)
router.post("/users/:id/role", async (req, res, next) => {
    try {
        const targetUser = await user.findById(req.params.id);
        if (!targetUser) {
            req.flash("error", "User not found");
            return res.redirect("/admin");
        }
        if (targetUser._id.equals(req.user._id)) {
            req.flash("error", "You cannot change your own admin role while logged in.");
            return res.redirect("/admin");
        }
        targetUser.role = targetUser.role === "admin" ? "user" : "admin";
        await targetUser.save();
        req.flash("success", `Updated ${targetUser.username}'s role to ${targetUser.role}.`);
        res.redirect("/admin");
    } catch (err) {
        next(err);
    }
});

// Delete a user
router.delete("/users/:id", async (req, res, next) => {
    try {
        const targetUser = await user.findById(req.params.id);
        if (!targetUser) {
            req.flash("error", "User not found");
            return res.redirect("/admin");
        }
        if (targetUser._id.equals(req.user._id)) {
            req.flash("error", "You cannot delete your own account.");
            return res.redirect("/admin");
        }
        await user.findByIdAndDelete(req.params.id);
        req.flash("success", `User "${targetUser.username}" deleted.`);
        res.redirect("/admin");
    } catch (err) {
        next(err);
    }
});

// Delete a listing from admin dashboard
router.delete("/listings/:id", async (req, res, next) => {
    try {
        const deleted = await listing.findByIdAndDelete(req.params.id);
        if (!deleted) {
            req.flash("error", "Listing not found");
            return res.redirect("/admin");
        }
        req.flash("success", `Listing "${deleted.title}" deleted by admin.`);
        res.redirect("/admin");
    } catch (err) {
        next(err);
    }
});

// Update booking status (confirm / cancel / refund)
router.post("/bookings/:id/status", async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking) {
            req.flash("error", "Booking not found");
            return res.redirect("/admin");
        }
        const { action } = req.body;
        if (action === "cancel") {
            booking.bookingStatus = "cancelled";
            if (booking.paymentStatus === "paid") {
                booking.paymentStatus = "refunded";
            }
        } else if (action === "confirm") {
            booking.bookingStatus = "confirmed";
        } else if (action === "mark_paid") {
            booking.paymentStatus = "paid";
            booking.bookingStatus = "confirmed";
            booking.paidAt = booking.paidAt || new Date();
        }
        await booking.save();
        req.flash("success", `Booking ${booking.orderId} updated.`);
        res.redirect("/admin");
    } catch (err) {
        next(err);
    }
});

// Delete a review from admin dashboard
router.delete("/reviews/:reviewId", async (req, res, next) => {
    try {
        const { reviewId } = req.params;
        const { listingId } = req.body;
        if (listingId) {
            await listing.findByIdAndUpdate(listingId, { $pull: { reviews: reviewId } });
        } else {
            await listing.updateMany({ reviews: reviewId }, { $pull: { reviews: reviewId } });
        }
        await review.findByIdAndDelete(reviewId);
        req.flash("success", "Review deleted by admin.");
        res.redirect("/admin");
    } catch (err) {
        next(err);
    }
});

module.exports = router;
