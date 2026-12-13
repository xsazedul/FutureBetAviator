<div align="center">

# ✈️ FutureBetAviator

**High-DPI Aviator Crash Game Simulation with Provably Fair SHA-256 Verification & Backend Telegram Bot Integration**

![HTML5](https://img.shields.io/badge/HTML5-Canvas-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-Responsive_UI-1572B6?style=for-the-badge&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6+-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Python](https://img.shields.io/badge/Python-3.10+-3776AB?style=for-the-badge&logo=python&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-One--Time_Activation-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram-Bot_API-26A5E4?style=for-the-badge&logo=telegram&logoColor=white)

</div>

---

## ✨ Features

### 🎮 Aviator Crash Game Interface
- **High-DPI HTML5 Canvas Renderer** (`renderer.js`): Starfield parallax, rotating sunburst rays, scrolling coordinate ticks, glowing red exponential flight curve with vertical-drop gradient fill, animated spinning-propeller plane, and fly-away crash animation.
- **Dual Independent Betting Panels** (`app.js`): Place two simultaneous bets per round, queue bets during flight, cancel before takeoff, cash out live (`Space` hotkey supported), configure **Auto Cashout**, and run **Autoplay** with round/profit/loss stop rules.
- **Live Bets & Leaderboard Sidebar**: Real-time `All Bets`, `My Bets`, `Top Wins` (`Huge Wins`, `Biggest`, `Multipliers`), and `Previous Round` snapshot toggle.
- **Procedural Web Audio Synthesizer** (`audio.js`): Tactile clicks, takeoff tone, propeller hum, cashout chime, and fly-away whoosh with zero external audio dependencies.
- **Provably Fair SHA-256 Engine** (`fair.js`): Deterministic SHA-256 round outcome calculation and verification modal with one-click **Copy Digest**.

### 🤖 Backend-Only Telegram Bot Integration (`server.py`)
- **Strict Separation**: Internal configuration, fixed X sequence, activation hashes, and Telegram bot state never appear in frontend source code or public HTTP responses.
- **SQLite One-Time Activation**: Telegram users unlock the bot via `/start` followed by a single-use server-side SHA-256-verified activation code persisted per `Telegram User ID` in `bot_activation.db`.
- **Telegram Interactive Controls**: Submit copied SHA-256 digests via `📥 Submit SHA-256 Digest`, view `📊 Crash Monitor`, check `📈 Accuracy Report`, toggle predictions (`🟢 Prediction ON` / `🔴 Prediction OFF`), and inspect `📜 Digest History`.

---

## 📁 Project Structure

```text
FutureBetAviator/
├── index.html        # Main game layout & modals
├── styles.css        # Responsive dark theme & BetWinner-style top header
├── app.js            # Core crash state machine, dual bet panels & local persistence
├── renderer.js       # High-DPI HTML5 Canvas flight & aircraft renderer
├── fair.js           # Provably Fair SHA-256 engine & simulated round pool
├── audio.js          # Web Audio API procedural sound effects
├── server.py         # Zero-dependency Python HTTP server, SQLite DB & Telegram Bot bridge
├── .env.example      # Environment variable template for Telegram Bot token
├── .gitignore        # Excludes .env, SQLite DB, runtime JSON & cache
└── README.md
```

---

## 🚀 How to Run Locally

### Prerequisites
- **Python 3.10+** (uses only the Python standard library — no `pip install` needed)
- A modern web browser (Chrome, Edge, Firefox, or Safari)

### 1. Clone the Repository
```bash
git clone https://github.com/xsazedul/FutureBetAviator.git
cd FutureBetAviator
```

### 2. (Optional) Configure Telegram Bot Token
If you want to enable the backend Telegram Bot integration:

1. Copy `.env.example` to `.env`:
   - **Windows (PowerShell):**
     ```powershell
     Copy-Item .env.example .env
     ```
   - **macOS / Linux:**
     ```bash
     cp .env.example .env
     ```
2. Open `.env` and set your BotFather token:
   ```env
   AVIATOR_TG_BOT_TOKEN=your_telegram_bot_token_here
   ```
   *(If skipped, the web game still runs completely on localhost without Telegram polling.)*

### 3. Start the Server
```bash
python server.py
```
You should see:
```text
Aviator Server & Backend Telegram Bot running on http://127.0.0.1:8765
```

### 4. Open in Browser
Visit either URL in your browser:
- **http://localhost:8765**
- **http://127.0.0.1:8765**

---

## 🎯 Quick Controls

| Control / Action | Description |
| --- | --- |
| **`BET` / `CASH OUT`** | Place a bet in Panel 1, Panel 2, or both; cash out before fly-away |
| **`Space` Key** | Cash out active bets during flight (or place Panel 1 bet while waiting) |
| **`Autoplay` / `Auto cashout`** | Automate multi-round betting and target multiplier cashouts |
| **`Fair` → `Copy Digest`** | Inspect SHA-256 seed verification and copy the latest round digest |
| **`MAKE A DEPOSIT`** | Adds `+250.00 USD` to your local balance |
| **`≡` Menu → `Reset Balance`** | Resets local balance back to `250.00 USD` |

### Resetting Telegram Bot Activation (Admin CLI)
To reset the one-time activation state in `bot_activation.db` from your terminal:
```bash
python server.py --reset-activation
```

---

## 🔒 Security Notes
- `.env`, `bot_activation.db`, and `monitor_data.json` are excluded via `.gitignore` so secrets and runtime state are never committed.
- `server.py` blocks HTTP `GET` access to `.py`, `.db`, `.json`, and dotfiles, and `POST /api/round` returns only `{"ok": true}`.
