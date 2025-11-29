const express = require("express");
const Razorpay = require("razorpay");
const crypto = require("crypto");
const Order = require("../models/Order");
const User = require("../models/User");
const { authenticateToken } = require("../middleware/auth");

const router = express.Router();

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

// ------------------------------------------
// Generate Referral % ladder
// ------------------------------------------
function getReferralPercentages(levels = 10) {
  const arr = [];
  let percent = 3.5;
  for (let i = 0; i < levels; i++) {
    arr.push(percent);
    percent = percent / 2;
  }
  return arr;
}

// ------------------------------------------
// APPLY REFERRAL REWARD (idempotent)
// ------------------------------------------
async function applyReferralRewardForOrder(order) {
  if (!order) return { applied: false, reason: "no-order" };

  // STOP DUPLICATE REWARDS
  if (order.rewardApplied === true) {
    return { applied: false, reason: "already-applied" };
  }

  const buyer = await User.findById(order.user_id);
  if (!buyer) return { applied: false, reason: "buyer-not-found" };

  if (!buyer.referredBy) {
    return { applied: false, reason: "no-referrer" };
  }

  const totalAmount = order.totalAmount;
  const ADMIN_PERCENT = 3;
  const REFERRAL_LEVELS = getReferralPercentages(10);

  let results = [];

  // ADMIN (3%)
  const admin = await User.findOne({ role: "admin" });
  if (admin) {
    const adminAmount = (totalAmount * ADMIN_PERCENT) / 100;
    admin.wallet += adminAmount;
    await admin.save();

    results.push({
      type: "admin",
      percent: ADMIN_PERCENT,
      amount: adminAmount
    });
  }

  // REFERRAL CHAIN
  let parent = await User.findOne({ referralCode: buyer.referredBy });
  let level = 0;

  while (parent && level < REFERRAL_LEVELS.length) {
    const percent = REFERRAL_LEVELS[level];
    const amount = (totalAmount * percent) / 100;

    parent.wallet += amount;
    await parent.save();

    results.push({
      type: "referral",
      level: level + 1,
      percent,
      amount
    });

    parent = await User.findOne({ referralCode: parent.referredBy });
    level++;
  }

  // First purchase lock
  if (!buyer.firstPurchaseDone) {
    buyer.firstPurchaseDone = true;
    await buyer.save();
  }

  // Mark reward as APPLIED
  order.rewardApplied = true;
  await order.save();

  return { applied: true, chain: results };
}

// ------------------------------------------
// CREATE ORDER
// ------------------------------------------
router.post("/create-order", authenticateToken, async (req, res) => {
  try {
    const { amount, items } = req.body;

    const options = {
      amount: Math.round(amount * 100),
      currency: "INR",
      receipt: "order_" + Date.now()
    };

    const razorpayOrder = await razorpay.orders.create(options);

    const dbOrder = await Order.create({
      user_id: req.user.id,
      items,
      totalAmount: amount,
      status: "pending",
      rewardApplied: false,
      razorpay_order_id: razorpayOrder.id
    });

    res.json({ order: razorpayOrder, dbOrder });

  } catch (err) {
    console.error("Create order error:", err);
    res.status(500).json({ error: "Unable to create order" });
  }
});

// ------------------------------------------
// VERIFY PAYMENT
// ------------------------------------------
router.post("/verify", authenticateToken, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    const expected = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(razorpay_order_id + "|" + razorpay_payment_id)
      .digest("hex");

    if (expected !== razorpay_signature) {
      return res.status(400).json({ error: "Invalid signature" });
    }

    const order = await Order.findOneAndUpdate(
      { razorpay_order_id },
      {
        status: "completed",
        razorpay_payment_id
      },
      { new: true }
    );

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const result = await applyReferralRewardForOrder(order);
    console.log("Referral Result:", result);

    res.json({ message: "Payment verified", order });

  } catch (err) {
    console.error("Verify error:", err);
    res.status(500).json({ error: "Verify failed" });
  }
});

// ------------------------------------------
// WEBHOOK (backup reward)
// ------------------------------------------
router.post("/webhook", async (req, res) => {
  try {
    const raw = req.body.toString(); // FIX SIGNATURE
    const signature = req.headers["x-razorpay-signature"];
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

    const expected = crypto
      .createHmac("sha256", secret)
      .update(raw)
      .digest("hex");

    if (expected !== signature) {
      return res.status(400).send("Invalid signature");
    }

    const data = JSON.parse(raw);

    if (!data.payload?.payment?.entity) return res.send("OK");

    const payment = data.payload.payment.entity;

    if (data.event === "payment.captured") {
      const order = await Order.findOneAndUpdate(
        { razorpay_order_id: payment.order_id },
        { status: "completed", razorpay_payment_id: payment.id },
        { new: true }
      );

      if (order && !order.rewardApplied) {
        await applyReferralRewardForOrder(order);
      }
    }

    if (data.event === "payment.failed") {
      await Order.findOneAndUpdate(
        { razorpay_order_id: payment.order_id },
        { status: "failed" }
      );
    }

    res.send("OK");

  } catch (err) {
    console.error("Webhook error:", err);
    res.status(500).send("Webhook error");
  }
});

module.exports = router;
