// routes/orders.js
const express = require("express");
const Order = require("../models/Order");
const User = require("../models/User");
const { authenticateToken, isAdmin } = require("../middleware/auth");

const router = express.Router();

/**
 * Generate 7% referral split:
 * Level 1 → 3.5%
 * Level 2 → 1.75%
 * Level 3 → 0.875%
 * Level 4 → 0.4375%
 * Level 5 → 0.21875%
 * ...
 */
function getReferralPercentages(levels = 10) {
    const arr = [];
    let percent = 3.5; // starting share from 7%

    for (let i = 0; i < levels; i++) {
        arr.push(percent);
        percent = percent / 2; // next level gets half
    }
    return arr;
}

/**
 * CREATE ORDER + APPLY REFERRAL COMMISSION ON EVERY PURCHASE
 */
router.post("/", authenticateToken, async (req, res) => {
    try {
        const { items, totalAmount } = req.body;

        if (!items || items.length === 0) {
            return res.status(400).json({ error: "No items in order" });
        }

        // 1️⃣ Create Order
        const order = await Order.create({
            user_id: req.user.id,
            items,
            totalAmount,
            status: "pending"
        });

        // 2️⃣ Referral Logic Start
        const buyer = await User.findById(req.user.id);

        if (buyer && buyer.referredBy) {

            const ADMIN_PERCENT = 3;
            const REFERRAL_LEVELS = getReferralPercentages(10);

            // ----------------------------------
            // A: Admin Commission (3%)
            // ----------------------------------
            const admin = await User.findOne({ role: "admin" });
            if (admin) {
                const adminAmt = (totalAmount * ADMIN_PERCENT) / 100;
                admin.wallet += adminAmt;
                await admin.save();
            }

            // ----------------------------------
            // B: Multi-level Referral (7%)
            // ----------------------------------
            let parent = await User.findOne({ referralCode: buyer.referredBy });
            let level = 0;

            while (parent && level < REFERRAL_LEVELS.length) {
                const percent = REFERRAL_LEVELS[level];
                const amount = (totalAmount * percent) / 100;

                parent.wallet += amount;
                await parent.save();

                parent = await User.findOne({ referralCode: parent.referredBy });
                level++;
            }

            // Mark first purchase only ONCE
            if (!buyer.firstPurchaseDone) {
                buyer.firstPurchaseDone = true; // lock referral
                await buyer.save();
            }
        }

        return res.json({ message: "Order created", order });

    } catch (err) {
        console.error("Order create error:", err);
        res.status(500).json({ error: "Error creating order" });
    }
});

/**
 * USER ORDER HISTORY
 */
router.get("/", authenticateToken, async (req, res) => {
    try {
        const orders = await Order.find({ user_id: req.user.id })
            .sort({ createdAt: -1 });

        res.json({ orders });
    } catch (err) {
        console.error("Order fetch error:", err);
        res.status(500).json({ error: "Error fetching orders" });
    }
});

/**
 * ADMIN — GET ALL ORDERS
 */
router.get("/admin/all", authenticateToken, isAdmin, async (req, res) => {
    try {
        const orders = await Order.find()
            .populate("user_id", "name email")
            .sort({ createdAt: -1 });

        res.json({ orders });
    } catch (err) {
        console.error("Admin order fetch error:", err);
        res.status(500).json({ error: "Error fetching all orders" });
    }
});

/**
 * ADMIN — UPDATE ORDER STATUS
 */
router.put("/admin/update-status/:id", authenticateToken, isAdmin, async (req, res) => {
    try {
        const { status } = req.body;

        const allowed = ["pending", "completed", "cancelled", "failed"];
        if (!allowed.includes(status)) {
            return res.status(400).json({ error: "Invalid status" });
        }

        const updatedOrder = await Order.findByIdAndUpdate(
            req.params.id,
            { status },
            { new: true }
        );

        if (!updatedOrder)
            return res.status(404).json({ error: "Order not found" });

        res.json({ message: "Order status updated", order: updatedOrder });

    } catch (err) {
        console.error("Update status error:", err);
        res.status(500).json({ error: "Server error" });
    }
});

module.exports = router;
