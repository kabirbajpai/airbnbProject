const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const bookingSchema = new Schema({
    listing: {
        type: Schema.Types.ObjectId,
        ref: "listing",
        required: true
    },
    listingTitle: {
        type: String,
        required: true
    },
    listingLocation: String,
    user: {
        type: Schema.Types.ObjectId,
        ref: "user",
        required: true
    },
    checkIn: {
        type: Date,
        required: true
    },
    checkOut: {
        type: Date,
        required: true
    },
    guests: {
        type: Number,
        required: true,
        min: 1,
        max: 16,
        default: 1
    },
    nights: {
        type: Number,
        required: true,
        min: 1
    },
    nightlyPrice: {
        type: Number,
        required: true,
        min: 0
    },
    subtotal: {
        type: Number,
        required: true,
        min: 0
    },
    taxAmount: {
        type: Number,
        required: true,
        min: 0
    },
    totalAmount: {
        type: Number,
        required: true,
        min: 0
    },
    currency: {
        type: String,
        default: "INR"
    },
    paymentGateway: {
        type: String,
        enum: ["demo", "razorpay", "stripe"],
        default: "demo"
    },
    paymentMethod: {
        type: String,
        default: "card"
    },
    orderId: {
        type: String,
        required: true
    },
    paymentId: {
        type: String,
        default: null
    },
    paymentSignature: {
        type: String,
        default: null
    },
    paymentStatus: {
        type: String,
        enum: ["pending", "paid", "failed", "refunded"],
        default: "pending"
    },
    bookingStatus: {
        type: String,
        enum: ["pending", "confirmed", "cancelled"],
        default: "pending"
    },
    paidAt: {
        type: Date,
        default: null
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

const Booking = mongoose.model("Booking", bookingSchema);
module.exports = Booking;
