const express = require("express");
const router = express.Router();
const listing = require("../models/listing.js");
const Booking = require("../models/booking.js");

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatListingCard(doc) {
    return {
        id: doc._id,
        title: doc.title,
        price: doc.price || 0,
        location: doc.location || "",
        country: doc.country || "",
        imageUrl: (doc.image && doc.image.url) || "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=400&q=60"
    };
}

async function searchRelevantListings(message) {
    const text = message.toLowerCase();
    const filter = {};

    // Extract max price (e.g. "under 2000", "below 1500", "< 3000", "max 2500")
    const maxMatch = text.match(/(?:under|below|less than|max|within|upto|up to|<)\s*(?:₹|rs\.?|inr)?\s*(\d+)/i);
    if (maxMatch) {
        filter.price = { $lte: Number(maxMatch[1]) };
    }

    // Extract min price (e.g. "above 2000", "over 3000")
    const minMatch = text.match(/(?:above|over|more than|min|>)\s*(?:₹|rs\.?|inr)?\s*(\d+)/i);
    if (minMatch) {
        filter.price = { ...(filter.price || {}), $gte: Number(minMatch[1]) };
    }

    // Stop words to strip before keyword matching
    const stopWords = new Set([
        "show", "find", "me", "some", "stays", "stay", "listings", "listing", "hotels", "hotel",
        "rooms", "room", "places", "place", "in", "at", "for", "with", "under", "below", "above",
        "over", "cheap", "cheapest", "budget", "affordable", "best", "top", "luxury", "expensive",
        "price", "night", "per", "a", "an", "the", "to", "of", "and", "or", "is", "are", "can",
        "you", "i", "want", "looking", "recommend", "suggest", "any", "please", "wanderlust"
    ]);

    const tokens = text
        .replace(/[^\w\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !stopWords.has(w) && !/^\d+$/.test(w));

    if (tokens.length > 0) {
        const orClauses = [];
        for (const token of tokens.slice(0, 4)) {
            const rx = new RegExp(escapeRegex(token), "i");
            orClauses.push({ title: rx }, { location: rx }, { country: rx }, { description: rx });
        }
        filter.$or = orClauses;
    }

    let sort = { _id: -1 };
    if (/(cheap|cheapest|budget|affordable|lowest)/i.test(text)) {
        sort = { price: 1 };
    } else if (/(luxury|expensive|premium|highest)/i.test(text)) {
        sort = { price: -1 };
    }

    let results = await listing.find(filter).sort(sort).limit(4);

    // Fallback: if keyword filter returned empty, try price-only or top listings
    if (results.length === 0 && filter.$or) {
        const fallbackFilter = filter.price ? { price: filter.price } : {};
        results = await listing.find(fallbackFilter).sort(sort).limit(4);
    }

    return results;
}

async function generateAIReply(message, history, matchingListings, currentUser) {
    const contextListings = matchingListings
        .map((l) => `- "${l.title}" in ${l.location}, ${l.country} (₹${l.price}/night, link: /listings/${l._id})`)
        .join("\n");

    const systemPrompt = [
        "You are WanderBot, the helpful travel & booking concierge for WanderLust (an Airbnb-style stay marketplace).",
        "Be concise, friendly, and accurate. Prices are in INR (₹).",
        "Available routes on the site: /listings (browse stays), /listings/new (host a home), /bookings (my bookings), /login, /signUp.",
        currentUser ? `Current logged-in user: ${currentUser.username} (role: ${currentUser.role || "user"}).` : "User is currently a guest (not logged in).",
        contextListings ? `Relevant stays currently in database:\n${contextListings}` : "No specific matching stays found."
    ].join("\n\n");

    if (process.env.GEMINI_API_KEY) {
        const contents = [
            ...(Array.isArray(history) ? history.slice(-6) : []).map((m) => ({
                role: m.role === "user" ? "user" : "model",
                parts: [{ text: String(m.text || "") }]
            })),
            { role: "user", parts: [{ text: message }] }
        ];

        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
        const resp = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                system_instruction: { parts: [{ text: systemPrompt }] },
                contents
            })
        });
        if (resp.ok) {
            const data = await resp.json();
            const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) return text.trim();
        }
    }

    if (process.env.OPENAI_API_KEY) {
        const messages = [
            { role: "system", content: systemPrompt },
            ...(Array.isArray(history) ? history.slice(-6) : []).map((m) => ({
                role: m.role === "user" ? "user" : "assistant",
                content: String(m.text || "")
            })),
            { role: "user", content: message }
        ];
        const resp = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model: "gpt-4o-mini",
                messages,
                max_tokens: 300
            })
        });
        if (resp.ok) {
            const data = await resp.json();
            const text = data.choices?.[0]?.message?.content;
            if (text) return text.trim();
        }
    }

    return null;
}

router.post("/chat", async (req, res) => {
    try {
        const rawMessage = req.body && req.body.message ? String(req.body.message).trim() : "";
        const history = req.body && Array.isArray(req.body.history) ? req.body.history : [];

        if (!rawMessage) {
            return res.status(400).json({ error: "Please enter a message." });
        }

        const msg = rawMessage.toLowerCase();
        const matchedDocs = await searchRelevantListings(rawMessage);
        const cards = matchedDocs.map(formatListingCard);

        // Try live AI provider if key is configured
        const aiText = await generateAIReply(rawMessage, history, matchedDocs, req.user);
        if (aiText) {
            return res.json({
                reply: aiText,
                listings: /(find|show|stay|beach|mountain|villa|budget|cheap|luxury|under|below|recommend|suggest|country|location)/i.test(msg) ? cards : [],
                suggestions: ["Top affordable stays", "How do I pay?", "My bookings"]
            });
        }

        // Smart rule-based + database-backed assistant (zero-key fallback)
        if (/^(hi|hello|hey|hola|namaste|konnichiwa)/i.test(msg)) {
            return res.json({
                reply: `Hi${req.user ? ` ${req.user.username}` : ""}! I'm WanderBot. I can help you find stays by destination or budget, explain booking & payments, or guide you to host your property.`,
                listings: [],
                suggestions: ["Cheapest stays", "Beachfront stays", "How do I book & pay?", "Host my home"]
            });
        }

        if (/(my booking|my trip|reservation|receipt|booked)/i.test(msg)) {
            if (!req.user) {
                return res.json({
                    reply: "Please log in first to view your bookings and payment receipts at /login.",
                    listings: [],
                    suggestions: ["How do I book & pay?", "Show top stays"]
                });
            }
            const userBookings = await Booking.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(3);
            if (userBookings.length === 0) {
                return res.json({
                    reply: "You don't have any bookings yet! Open any listing and pick your check-in & check-out dates to reserve.",
                    listings: cards.slice(0, 2),
                    suggestions: ["Cheapest stays", "How do I book & pay?"]
                });
            }
            const summary = userBookings
                .map((b) => `• ${b.listingTitle} (${b.bookingStatus}, ${b.paymentStatus}) — ₹${b.totalAmount.toLocaleString("en-IN")}`)
                .join("\n");
            return res.json({
                reply: `Here are your latest bookings:\n${summary}\n\nVisit "My Bookings" in the top bar (/bookings) for receipts or cancellations.`,
                listings: [],
                suggestions: ["Cancel a booking", "Explore more stays"]
            });
        }

        if (/(pay|payment|checkout|upi|card|razorpay|stripe|refund|cancel)/i.test(msg)) {
            return res.json({
                reply: "To book & pay: open any stay, choose your check-in/check-out dates and guests, then click 'Reserve & Proceed to Pay'. Our payment gateway supports Card, UPI, and NetBanking (plus Razorpay/Stripe when keys are set in .env). You can cancel anytime from My Bookings (/bookings) and paid bookings are marked refunded.",
                listings: [],
                suggestions: ["My bookings", "Top affordable stays"]
            });
        }

        if (/(host|add listing|create listing|list my|airbnb your home|earn)/i.test(msg)) {
            return res.json({
                reply: "Want to list your property? Click 'Airbnb your home' in the navbar (/listings/new) while logged in, add a title, description, image URL, price per night, location, and country.",
                listings: [],
                suggestions: ["Show luxury stays", "How do I pay?"]
            });
        }

        if (/(admin|dashboard|role)/i.test(msg)) {
            const adminNote = req.user && req.user.role === "admin"
                ? "You have admin access! Open /admin from the navbar to manage listings, bookings, users, and reviews."
                : "Admin routes (/admin) are restricted to accounts with the 'admin' role. An admin can manage all listings, bookings, users, and reviews.";
            return res.json({
                reply: adminNote,
                listings: [],
                suggestions: ["Explore stays", "My bookings"]
            });
        }

        // Listing search response
        if (cards.length > 0) {
            return res.json({
                reply: `Here are ${cards.length} stay${cards.length > 1 ? "s" : ""} matching your request:`,
                listings: cards,
                suggestions: ["Stays under 1500", "Luxury villas", "How do I book & pay?"]
            });
        }

        return res.json({
            reply: "I couldn't find an exact match for that, but you can ask me things like 'Find stays in Italy', 'Cheapest stays under 1200', 'How do I pay?', or 'My bookings'.",
            listings: [],
            suggestions: ["Cheapest stays", "Luxury stays", "How do I book & pay?"]
        });
    } catch (err) {
        console.error("Chatbot error:", err);
        res.status(500).json({ error: "Sorry, WanderBot ran into an error. Please try again." });
    }
});

module.exports = router;
