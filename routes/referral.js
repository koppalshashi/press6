const express = require("express");
const User = require("../models/User");
const { authenticateToken } = require("../middleware/auth");
const sendMail = require("../utils/sendMail");

const router = express.Router();

router.get("/details", authenticateToken, async (req, res) => {
    try {
        const user = await User.findById(req.user.id);

        // Find all people referred by this user
        const history = await User.find({ referredBy: user.referralCode })
            .select("name email firstPurchaseDone");

        // Create readable history list
        const formatted = history.map(h => ({
            name: h.name,
            email: h.email,
            reward: h.firstPurchaseDone ? "Reward Added" : "Pending"
        }));

        res.json({
            referralCode: user.referralCode,
            wallet: user.wallet,
            history: formatted
        });

    } catch (err) {
        console.error("Referral fetch error:", err);
        res.status(500).json({ error: "Server error" });
    }
});

router.post("/withdraw", authenticateToken, async (req, res) => {
    try {
        const user = await User.findById(req.user.id);
        const amount = Number(req.body.amount);

        if (!amount || amount < 50) {
            return res.status(400).json({ error: "Minimum withdrawal is ₹50" });
        }

        if (user.wallet < amount) {
            return res.status(400).json({ error: "Insufficient balance" });
        }

        // Deduct from wallet immediately
        user.wallet -= amount;

        // Log withdrawal entry
        user.withdrawals.push({
            amount,
            date: new Date(),
            status: "pending"
        });

        await user.save();

        await sendMail(
    user.email,
    "Withdrawal Request Submitted",
    `
    <h2>Hello ${user.name},</h2>
    <p>Your withdrawal request of <b>₹${amount}</b> has been submitted.</p>
    <p>Status: <b>Pending Admin Approval</b></p>
    <br>
    <p>BookStore Team</p>
    `
);


        return res.json({ message: "Withdrawal request submitted!" });

    } catch (err) {
        console.error("Withdraw error:", err);
        return res.status(500).json({ error: "Server error" });
    }
});


module.exports = router;
