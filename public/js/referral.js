document.addEventListener("DOMContentLoaded", loadReferralDetails);

async function loadReferralDetails() {
    const token = localStorage.getItem("token");

    if (!token) {
        alert("Login required");
        return window.location.href = "/login.html";
    }

    const res = await fetch("/api/referral/details", {
        headers: { "Authorization": "Bearer " + token }
    });

    const data = await res.json();

    // Referral code
    document.getElementById("refCode").textContent = data.referralCode || "Not generated";

    // Wallet (format ₹)
    document.getElementById("wallet").textContent = "₹ " + Number(data.wallet || 0).toFixed(2);

    // Referral Link
    const link = `${window.location.origin}/signup.html?ref=${data.referralCode}`;
    document.getElementById("refLink").value = link;

    // History section
    const tbody = document.getElementById("historyBody");
    tbody.innerHTML = "";

    if (!data.history || data.history.length === 0) {
        document.getElementById("noHistory").style.display = "block";
        return;
    }

    document.getElementById("noHistory").style.display = "none";

    data.history.forEach((r, index) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${r.name}</td>
            <td>${r.email}</td>
            <td>Level ${index + 1}</td>
            <td>₹ ${Number(r.earned || 0).toFixed(2)}</td>
        `;
        tbody.appendChild(tr);
    });
}

// Copy referral link
function copyLink() {
    const box = document.getElementById("refLink");
    box.select();
    navigator.clipboard.writeText(box.value);
    alert("Referral link copied!");
}

// Withdrawal
async function requestWithdraw() {
    const token = localStorage.getItem("token");

    const amount = Number(document.getElementById("withdrawAmount").value);
    const upi = document.getElementById("withdrawUpi").value.trim();
    const bank = document.getElementById("withdrawBank").value.trim();
    const ifsc = document.getElementById("withdrawIfsc").value.trim();
    const msg = document.getElementById("withdrawMsg");

    msg.style.display = "none";

    if (!amount || amount < 20) {
        msg.innerHTML = "Minimum withdrawal amount is ₹20";
        msg.style.display = "block";
        return;
    }

    if (!upi && (!bank || !ifsc)) {
        msg.innerHTML = "Provide either UPI ID or Bank Account + IFSC";
        msg.style.display = "block";
        return;
    }

    const res = await fetch("/api/referral/withdraw", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token
        },
        body: JSON.stringify({ amount, upi, bank, ifsc })
    });

    const data = await res.json();

    if (!res.ok) {
        msg.innerHTML = data.error || "Withdrawal failed";
        msg.style.display = "block";
        return;
    }

    alert("Withdrawal request submitted!");
    
    document.getElementById("withdrawAmount").value = "";
    document.getElementById("withdrawUpi").value = "";
    document.getElementById("withdrawBank").value = "";
    document.getElementById("withdrawIfsc").value = "";

    loadReferralDetails();
}
