// models/Order.js
const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema({

    user_id: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    items: [
        {
            id: String,
            title: String,
            author: String,
            price: Number,
            quantity: Number,
            coverImage: String
        }
    ],

    totalAmount: Number,

    status: {
        type: String,
        enum: ["pending", "completed", "cancelled", "failed"],
        default: "pending"
    },

    razorpay_order_id: { type: String },
    razorpay_payment_id: { type: String },

    // 🚨 THIS FIELD STOPS DOUBLE/DUPLICATE COMMISSIONS
    rewardApplied: {
        type: Boolean,
        default: false
    }

}, { timestamps: true });

module.exports = mongoose.model("Order", orderSchema);
