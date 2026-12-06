(() => {
    const toggleBtn = document.getElementById("wanderbot-toggle");
    const closeBtn = document.getElementById("wanderbot-close");
    const clearBtn = document.getElementById("wanderbot-clear");
    const panel = document.getElementById("wanderbot-window");
    const messagesEl = document.getElementById("wanderbot-messages");
    const suggestionsEl = document.getElementById("wanderbot-suggestions");
    const form = document.getElementById("wanderbot-form");
    const input = document.getElementById("wanderbot-input");

    if (!toggleBtn || !panel) return;

    const STORAGE_KEY = "wanderbot_chat_v1";
    const DEFAULT_SUGGESTIONS = ["Cheapest stays", "Luxury villas", "How do I book & pay?", "Host my home"];

    let history = [];
    try {
        history = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "[]");
    } catch {
        history = [];
    }

    function saveHistory() {
        try {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-20)));
        } catch {
            // ignore storage errors
        }
    }

    function renderSuggestions(chips) {
        suggestionsEl.innerHTML = "";
        (chips || DEFAULT_SUGGESTIONS).forEach((label) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "wanderbot-chip";
            btn.textContent = label;
            btn.addEventListener("click", () => sendMessage(label));
            suggestionsEl.appendChild(btn);
        });
    }

    function appendMessage(role, text, listings) {
        const bubble = document.createElement("div");
        bubble.className = `wanderbot-msg ${role}`;
        bubble.textContent = text;
        messagesEl.appendChild(bubble);

        if (Array.isArray(listings) && listings.length > 0) {
            const listWrap = document.createElement("div");
            listWrap.className = "d-flex flex-column gap-2";
            listWrap.style.maxWidth = "92%";

            listings.forEach((item) => {
                const a = document.createElement("a");
                a.href = `/listings/${item.id}`;
                a.className = "wanderbot-listing-card";
                a.innerHTML = `
                    <img src="${item.imageUrl}" alt="">
                    <div class="overflow-hidden">
                        <div class="fw-semibold text-truncate" style="font-size: 0.82rem;"></div>
                        <div class="text-muted text-truncate" style="font-size: 0.74rem;"></div>
                        <div class="fw-bold" style="font-size: 0.78rem; color: #fe424d;"></div>
                    </div>
                `;
                const divs = a.querySelectorAll("div > div");
                divs[0].textContent = item.title;
                divs[1].textContent = `${item.location}, ${item.country}`;
                divs[2].textContent = `₹${Number(item.price || 0).toLocaleString("en-IN")}/night`;
                listWrap.appendChild(a);
            });
            messagesEl.appendChild(listWrap);
        }

        messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function renderInitial() {
        messagesEl.innerHTML = "";
        if (history.length === 0) {
            appendMessage("bot", "Hi! I'm WanderBot. Ask me to find stays by city or budget, help with payments, or check your bookings.", []);
            renderSuggestions(DEFAULT_SUGGESTIONS);
        } else {
            history.forEach((m) => appendMessage(m.role, m.text, m.listings));
            renderSuggestions(DEFAULT_SUGGESTIONS);
        }
    }

    async function sendMessage(text) {
        const clean = text.trim();
        if (!clean) return;

        appendMessage("user", clean, []);
        history.push({ role: "user", text: clean });
        saveHistory();
        input.value = "";

        const typingEl = document.createElement("div");
        typingEl.className = "wanderbot-msg bot text-muted";
        typingEl.textContent = "WanderBot is thinking...";
        messagesEl.appendChild(typingEl);
        messagesEl.scrollTop = messagesEl.scrollHeight;

        try {
            const res = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    message: clean,
                    history: history.slice(-8).map((h) => ({ role: h.role, text: h.text }))
                })
            });
            const data = await res.json();
            typingEl.remove();

            const replyText = data.reply || data.error || "Sorry, something went wrong.";
            const listings = Array.isArray(data.listings) ? data.listings : [];
            appendMessage("bot", replyText, listings);
            history.push({ role: "bot", text: replyText, listings });
            saveHistory();
            renderSuggestions(data.suggestions || DEFAULT_SUGGESTIONS);
        } catch {
            typingEl.remove();
            appendMessage("bot", "Network error while contacting WanderBot. Please try again.", []);
        }
    }

    toggleBtn.addEventListener("click", () => {
        panel.classList.toggle("d-none");
        if (!panel.classList.contains("d-none")) {
            input.focus();
            messagesEl.scrollTop = messagesEl.scrollHeight;
        }
    });

    closeBtn.addEventListener("click", () => {
        panel.classList.add("d-none");
    });

    clearBtn.addEventListener("click", () => {
        history = [];
        saveHistory();
        renderInitial();
    });

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        sendMessage(input.value);
    });

    renderInitial();
})();
