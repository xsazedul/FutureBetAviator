"""
Aviator — Secure Static Server & Backend-Only Telegram Bot Integration
- Website only receives public game assets and reports round outcomes via POST /api/round -> {"ok": true}.
- No Fixed X values, Activation Code, Activation Status, Bot Token, or Predictions are exposed via HTTP.
- All Bot Activation, SHA-256 Digest Input/Output History, and Demo Predictions run strictly server-side in Telegram.
"""

import hashlib
import hmac
import json
import os
import re
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(BASE_DIR, "monitor_data.json")
DB_FILE = os.path.join(BASE_DIR, "bot_activation.db")

def load_env_file():
    env_path = os.path.join(BASE_DIR, ".env")
    if not os.path.exists(env_path):
        return
    try:
        with open(env_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except Exception:
        pass


load_env_file()

# Server-side-only configuration (never exposed to website frontend or public HTTP responses)
DEFAULT_FIXED_ODDS = [2.58, 4.98, 1.98, 1.74, 5.84, 3.69, 2.70]
TELEGRAM_BOT_TOKEN = os.environ.get("AVIATOR_TG_BOT_TOKEN", "").strip()
INITIAL_CODE_HASH = "3482fb9ba3cf19a1cbb732c841ffb3deea96df8a20e3c2cb7dba0c14832f68b8"

SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")
ALLOWED_STATIC_EXTS = {".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".svg", ".ico", ".webp"}

state_lock = threading.Lock()


def utc_iso_now():
    return datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S")


def hash_activation_code(code):
    return hashlib.sha256(code.strip().encode("utf-8")).hexdigest()


# ================= SQLITE DATABASE (ACTIVATION + DIGEST HISTORY) =================
def db_conn():
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with db_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS activation_codes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code_hash TEXT NOT NULL UNIQUE,
                used INTEGER NOT NULL DEFAULT 0,
                used_by_user_id TEXT,
                used_at TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS telegram_users (
                user_id TEXT PRIMARY KEY,
                username TEXT,
                activated INTEGER NOT NULL DEFAULT 0,
                pending_activation INTEGER NOT NULL DEFAULT 0,
                pending_digest INTEGER NOT NULL DEFAULT 0,
                activated_at TEXT,
                last_seen_at TEXT
            )
            """
        )
        # Ensure pending_digest column exists if upgrading existing DB
        cols = [r["name"] for r in conn.execute("PRAGMA table_info(telegram_users)").fetchall()]
        if "pending_digest" not in cols:
            conn.execute("ALTER TABLE telegram_users ADD COLUMN pending_digest INTEGER NOT NULL DEFAULT 0")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS digest_io_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL,
                round_id INTEGER NOT NULL,
                now_crash_x REAL NOT NULL,
                digest TEXT NOT NULL,
                output_message TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )

        existing = conn.execute("SELECT COUNT(*) AS cnt FROM activation_codes").fetchone()["cnt"]
        if existing == 0:
            conn.execute(
                "INSERT INTO activation_codes (code_hash, used) VALUES (?, 0)",
                (INITIAL_CODE_HASH,),
            )
        conn.commit()


def db_get_user(user_id):
    uid = str(user_id).strip()
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM telegram_users WHERE user_id = ?", (uid,)).fetchone()
        return dict(row) if row else None


def db_is_user_activated(user_id):
    row = db_get_user(user_id)
    return bool(row and row["activated"] == 1)


def db_set_pending_activation(user_id, username="", pending=True):
    uid = str(user_id).strip()
    uname = str(username or uid)
    now = utc_iso_now()
    with db_conn() as conn:
        row = conn.execute("SELECT user_id FROM telegram_users WHERE user_id = ?", (uid,)).fetchone()
        if row:
            conn.execute(
                "UPDATE telegram_users SET pending_activation = ?, pending_digest = 0, username = ?, last_seen_at = ? WHERE user_id = ?",
                (1 if pending else 0, uname, now, uid),
            )
        else:
            conn.execute(
                "INSERT INTO telegram_users (user_id, username, activated, pending_activation, pending_digest, last_seen_at) VALUES (?, ?, 0, ?, 0, ?)",
                (uid, uname, 1 if pending else 0, now),
            )
        conn.commit()


def db_set_pending_digest(user_id, pending=True):
    uid = str(user_id).strip()
    now = utc_iso_now()
    with db_conn() as conn:
        conn.execute(
            "UPDATE telegram_users SET pending_digest = ?, last_seen_at = ? WHERE user_id = ?",
            (1 if pending else 0, now, uid),
        )
        conn.commit()


def db_attempt_activate(user_id, username, submitted_code):
    uid = str(user_id).strip()
    uname = str(username or uid)
    sub_hash = hash_activation_code(submitted_code)
    now = utc_iso_now()

    with db_conn() as conn:
        codes = conn.execute("SELECT * FROM activation_codes").fetchall()
        matched_row = None
        for row in codes:
            if hmac.compare_digest(sub_hash, row["code_hash"]):
                matched_row = row
                break

        if not matched_row:
            return False, "Invalid Activation Code. Bot remains locked. Please enter a valid one-time Activation Code."

        if matched_row["used"] == 1:
            return (
                False,
                "Activation Failed: This one-time Activation Code has already been used and cannot be reused by another account."
            )

        conn.execute(
            "UPDATE activation_codes SET used = 1, used_by_user_id = ?, used_at = ? WHERE id = ?",
            (uid, now, matched_row["id"]),
        )
        existing_u = conn.execute("SELECT user_id FROM telegram_users WHERE user_id = ?", (uid,)).fetchone()
        if existing_u:
            conn.execute(
                "UPDATE telegram_users SET activated = 1, pending_activation = 0, pending_digest = 0, username = ?, activated_at = ?, last_seen_at = ? WHERE user_id = ?",
                (uname, now, now, uid),
            )
        else:
            conn.execute(
                "INSERT INTO telegram_users (user_id, username, activated, pending_activation, pending_digest, activated_at, last_seen_at) VALUES (?, ?, 1, 0, 0, ?, ?)",
                (uid, uname, now, now),
            )
        conn.commit()
        return True, "Bot Activated Successfully! All SHA-256 Crash Monitor features are now unlocked."


def db_get_activated_user_ids():
    with db_conn() as conn:
        rows = conn.execute("SELECT user_id FROM telegram_users WHERE activated = 1").fetchall()
        return [r["user_id"] for r in rows]


def db_save_digest_io(user_id, round_id, now_crash_x, digest, output_message):
    with db_conn() as conn:
        conn.execute(
            "INSERT INTO digest_io_history (user_id, round_id, now_crash_x, digest, output_message, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (str(user_id), int(round_id), float(now_crash_x), digest, output_message, utc_iso_now()),
        )
        conn.commit()


def db_get_recent_digest_io(limit=5):
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT round_id, now_crash_x, digest, created_at FROM digest_io_history ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]


def db_reset_activation():
    with db_conn() as conn:
        conn.execute("DELETE FROM activation_codes")
        conn.execute("INSERT INTO activation_codes (code_hash, used) VALUES (?, 0)", (INITIAL_CODE_HASH,))
        conn.execute("UPDATE telegram_users SET activated = 0, pending_activation = 0, pending_digest = 0, activated_at = NULL")
        conn.commit()


# ================= BACKEND MONITOR STATE =================
def default_state():
    return {
        "prediction_enabled": True,
        "fixed_odds": list(DEFAULT_FIXED_ODDS),
        "crash_sequence_queue": [],
        "assigned_sequence_round": None,
        "current_round_id": 1042,
        "now_crash_x": 1.00,
        "active_digest": None,
        "comparisons": [],
        "lastUpdateId": 0
    }


def load_state():
    if not os.path.exists(DATA_FILE):
        return default_state()
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        base = default_state()
        for k in base:
            if k in data:
                base[k] = data[k]
        # Backwards compatibility if lastUpdateId was nested under telegram_config
        if not base["lastUpdateId"] and isinstance(data.get("telegram_config"), dict):
            base["lastUpdateId"] = int(data["telegram_config"].get("lastUpdateId") or 0)
        if not isinstance(base.get("fixed_odds"), list) or not base["fixed_odds"]:
            base["fixed_odds"] = list(DEFAULT_FIXED_ODDS)
        return base
    except Exception:
        return default_state()


def save_state_unlocked(state):
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)
    os.replace(tmp, DATA_FILE)


init_db()
monitor_state = load_state()


def compute_accuracy_report(comparisons):
    total = len(comparisons)
    if total == 0:
        return {"totalRounds": 0, "safeHits": 0, "hitRatePct": 0.0, "avgDelta": 0.0}
    safe_hits = sum(1 for c in comparisons if c.get("hit"))
    avg_delta = sum(abs(c.get("diff", 0.0)) for c in comparisons) / total
    return {
        "totalRounds": total,
        "safeHits": safe_hits,
        "hitRatePct": round((safe_hits / total) * 100, 1),
        "avgDelta": round(avg_delta, 2)
    }


def format_monitor_message(state):
    now_x = float(state.get("now_crash_x") or 1.00)
    active = state.get("active_digest")
    enabled = bool(state.get("prediction_enabled"))
    queue = state.get("crash_sequence_queue") or []

    if not enabled:
        status_line = "Crash Monitor Paused"
    elif queue:
        status_line = f"Crash Monitor Active ({len(queue)}/7 Remaining)"
    else:
        status_line = 'Idle — Tap "📊 Crash Monitor" to activate 7-round sequence'

    digest_str = active.get("digest") if active else "[No SHA-256 Submitted]"

    if queue and enabled:
        next_pred = f"{float(queue[0]):.2f}x"
        following = queue[1:]
        if following:
            following_lines = "\n".join(
                f"{idx + 1}. {float(val):.2f}x" for idx, val in enumerate(following)
            )
        else:
            following_lines = "None (Final step in sequence)"
    else:
        next_pred = "—"
        following_lines = "—"

    return (
        "SHA-256 Crash Monitor\n\n"
        f"Now: {now_x:.2f}x\n\n"
        f"Next Round Prediction: {next_pred}\n\n"
        "Following Predictions:\n\n"
        f"{following_lines}\n\n"
        f"Digest: {digest_str}\n\n"
        f"Status: {status_line}"
    )


def format_accuracy_message(state):
    comps = state.get("comparisons") or []
    rep = compute_accuracy_report(comps)
    lines = [
        "Prediction Accuracy Report (Demo Est. vs Actual)",
        "",
        f"Tracked Rounds: {rep['totalRounds']}",
        f"Safe Hits (Actual >= Est.): {rep['safeHits']}",
        f"Hit Rate: {rep['hitRatePct']}%",
        f"Avg |Actual - Est.|: {rep['avgDelta']:.2f}x"
    ]
    if comps:
        lines.append("")
        lines.append("Recent Rounds:")
        for c in comps[:7]:
            tag = "HIT" if c.get("hit") else "MISS"
            sign = "+" if c.get("diff", 0) >= 0 else ""
            lines.append(
                f"• #{c['roundId']}: Est {c['predictedX']:.2f}x vs Actual {c['actualX']:.2f}x [{tag} {sign}{c['diff']:.2f}x]"
            )
    return "\n".join(lines)


def format_digest_history_message():
    rows = db_get_recent_digest_io(limit=5)
    if not rows:
        return "Digest History\n\nNo SHA-256 digests submitted yet."
    lines = ["Recent Digest Input & Output History", ""]
    for idx, r in enumerate(rows, start=1):
        short_d = f"{r['digest'][:12]}...{r['digest'][-8:]}"
        lines.append(
            f"{idx}. Round #{r['round_id']} | Now: {r['now_crash_x']:.2f}x | {r['created_at']}\n   Digest: {short_d}"
        )
    return "\n".join(lines)


# ================= TELEGRAM BOT API HELPERS =================
MAIN_KEYBOARD = {
    "keyboard": [
        [{"text": "📥 Submit SHA-256 Digest"}],
        [{"text": "📊 Crash Monitor"}, {"text": "📈 Accuracy Report"}],
        [{"text": "🟢 Prediction ON"}, {"text": "🔴 Prediction OFF"}],
        [{"text": "📜 Digest History"}]
    ],
    "resize_keyboard": True
}


def telegram_api_call(token, method, payload=None, timeout=12):
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = None
    headers = {}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if payload is not None else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def send_telegram_reply(token, chat_id, text, reply_markup=None):
    if not token or not chat_id or not text:
        return
    payload = {"chat_id": chat_id, "text": text}
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup

    def _worker():
        try:
            telegram_api_call(token, "sendMessage", payload, timeout=10)
        except Exception as exc:
            print(f"[TG sendMessage error] chat={chat_id}: {exc}", flush=True)

    threading.Thread(target=_worker, daemon=True).start()


def apply_digest_unlocked(state, digest, round_id, now_crash_x, user_id):
    digest_clean = digest.strip().lower()
    queue = [round(float(x), 2) for x in state["fixed_odds"]]
    state["prediction_enabled"] = True
    state["now_crash_x"] = round(float(now_crash_x), 2)
    state["current_round_id"] = int(round_id)
    state["active_digest"] = {
        "digest": digest_clean,
        "roundId": int(round_id),
        "nowCrashX": round(float(now_crash_x), 2),
        "timestamp": utc_iso_now(),
        "remainingQueue": queue
    }
    msg = format_monitor_message(state)
    db_save_digest_io(user_id, round_id, state["now_crash_x"], digest_clean, msg)
    save_state_unlocked(state)
    return msg


def process_telegram_message(state, text_raw, user_id, username):
    """
    Processes an incoming Telegram message strictly server-side.
    Returns (reply_text, reply_markup).
    """
    msg_text = (text_raw or "").strip()
    if not msg_text:
        return "", None

    uid = str(user_id).strip()
    uname = str(username or uid)
    user_row = db_get_user(uid)
    is_activated = bool(user_row and user_row["activated"] == 1)
    is_pending_act = bool(user_row and user_row["pending_activation"] == 1)
    is_pending_dig = bool(user_row and user_row["pending_digest"] == 1)

    is_slash = msg_text.startswith("/")
    parts = msg_text.split(None, 1)
    cmd = parts[0].lower().split("@")[0] if is_slash else ""
    arg = parts[1].strip() if (is_slash and len(parts) > 1) else ""

    # 1. /start
    if cmd == "/start":
        if is_activated:
            db_set_pending_digest(uid, pending=False)
            return (
                "Welcome back! Your Telegram account is already activated.\n\n"
                + format_monitor_message(state),
                MAIN_KEYBOARD
            )
        db_set_pending_activation(uid, uname, pending=True)
        return (
            "Activation Required\n\n"
            "Welcome to SHA-256 Crash Monitor Bot.\n"
            "Please enter your one-time Activation Code to unlock the Bot Main Interface:",
            {"force_reply": True, "selective": True}
        )

    # 2. Activation code handling (if not activated yet)
    if not is_activated:
        if cmd == "/activate" or (not is_slash and is_pending_act):
            submitted = arg if cmd == "/activate" else msg_text
            ok, res_msg = db_attempt_activate(uid, uname, submitted)
            if ok:
                return (
                    f"{res_msg}\n\n" + format_monitor_message(state),
                    MAIN_KEYBOARD
                )
            return res_msg, {"force_reply": True, "selective": True}

        db_set_pending_activation(uid, uname, pending=True)
        return (
            "Activation Required\n\n"
            "Please send /start and enter your one-time Activation Code first.",
            {"remove_keyboard": True}
        )

    # 3. Activated User Main Interface & Digest Input Flow
    if msg_text == "📥 Submit SHA-256 Digest":
        db_set_pending_digest(uid, pending=True)
        return (
            f"Latest Round: #{state.get('current_round_id', 1042)} (Now: {float(state.get('now_crash_x') or 1.0):.2f}x)\n\n"
            "Copy the 64-character SHA-256 Digest from the website (Fair modal -> Copy Digest) and paste it here:",
            {"force_reply": True, "selective": True}
        )

    if msg_text == "📊 Crash Monitor" or cmd == "/status":
        db_set_pending_digest(uid, pending=False)
        state["prediction_enabled"] = True
        state["fixed_odds"] = list(DEFAULT_FIXED_ODDS)
        state["crash_sequence_queue"] = [round(float(x), 2) for x in DEFAULT_FIXED_ODDS]
        state["assigned_sequence_round"] = None
        save_state_unlocked(state)
        return format_monitor_message(state), MAIN_KEYBOARD

    if msg_text == "🟢 Prediction ON" or cmd == "/on":
        db_set_pending_digest(uid, pending=False)
        state["prediction_enabled"] = True
        save_state_unlocked(state)
        return "Crash Monitor ENABLED.\n\n" + format_monitor_message(state), MAIN_KEYBOARD

    if msg_text == "🔴 Prediction OFF" or cmd == "/off":
        db_set_pending_digest(uid, pending=False)
        state["prediction_enabled"] = False
        state["crash_sequence_queue"] = []
        state["assigned_sequence_round"] = None
        save_state_unlocked(state)
        return "Crash Monitor PAUSED & sequence cleared.\n\n" + format_monitor_message(state), MAIN_KEYBOARD

    if msg_text == "📈 Accuracy Report" or cmd == "/accuracy":
        db_set_pending_digest(uid, pending=False)
        return format_accuracy_message(state), MAIN_KEYBOARD

    if msg_text == "📜 Digest History" or cmd == "/history":
        db_set_pending_digest(uid, pending=False)
        return format_digest_history_message(), MAIN_KEYBOARD

    # Digest paste (via /digest <sha256>, ForceReply prompt, or direct 64-hex paste)
    hex_match = re.search(r"\b([a-fA-F0-9]{64})\b", arg if cmd == "/digest" else msg_text)
    if cmd == "/digest" or is_pending_dig or hex_match:
        if not hex_match:
            return (
                "Invalid SHA-256 Digest.\n"
                "Please paste a valid 64-character hexadecimal SHA-256 digest copied from the website.",
                {"force_reply": True, "selective": True} if is_pending_dig else MAIN_KEYBOARD
            )
        candidate = hex_match.group(1)
        db_set_pending_digest(uid, pending=False)
        out_msg = apply_digest_unlocked(
            state,
            candidate,
            state.get("current_round_id", 1042),
            state.get("now_crash_x", 1.00),
            user_id=uid
        )
        return out_msg, MAIN_KEYBOARD

    return (
        "Use the buttons below or paste a 64-character SHA-256 Digest from the website.",
        MAIN_KEYBOARD
    )


def telegram_poller_loop():
    """Polls Telegram Bot API getUpdates strictly in the background."""
    token = TELEGRAM_BOT_TOKEN.strip()
    if not token:
        return

    while True:
        with state_lock:
            last_id = int(monitor_state.get("lastUpdateId") or 0)

        try:
            res = telegram_api_call(
                token,
                f"getUpdates?timeout=15&offset={last_id + 1}",
                payload=None,
                timeout=20
            )
            if res.get("ok") and res.get("result"):
                for upd in res["result"]:
                    upd_id = int(upd.get("update_id", 0))
                    msg = upd.get("message") or {}
                    text = msg.get("text") or ""
                    chat_id = str((msg.get("chat") or {}).get("id") or "")
                    from_obj = msg.get("from") or {}
                    tg_user_id = str(from_obj.get("id") or chat_id)
                    username = from_obj.get("username") or from_obj.get("first_name") or tg_user_id

                    reply_text = ""
                    markup = None
                    with state_lock:
                        if upd_id > int(monitor_state.get("lastUpdateId") or 0):
                            monitor_state["lastUpdateId"] = upd_id
                        if text.strip():
                            label = "code/text" if not text.strip().startswith("/") and not db_is_user_activated(tg_user_id) else text.strip()[:30]
                            print(f"[TG update] id={upd_id} user={tg_user_id} msg={label}", flush=True)
                            reply_text, markup = process_telegram_message(
                                monitor_state, text, tg_user_id, f"@{username}"
                            )
                        save_state_unlocked(monitor_state)

                    if reply_text and chat_id:
                        send_telegram_reply(token, chat_id, reply_text, reply_markup=markup)
        except Exception as exc:
            print(f"[TG poller error] {exc}", flush=True)
            time.sleep(4.0)


# ================= LOCKED-DOWN HTTP SERVER =================
class AviatorPublicHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, format, *args):
        pass

    def _send_json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        req_path = parsed.path

        # Serve index.html on /
        if req_path == "/":
            super().do_GET()
            return

        # Block all internal backend files (.py, .db, .json, dotfiles) and any /api/ GETs
        _, ext = os.path.splitext(req_path.lower())
        if req_path.startswith("/api/") or ext not in ALLOWED_STATIC_EXTS or "/." in req_path:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path not in ("/api/round", "/api/round/next"):
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
        except Exception:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON"})
            return

        if parsed.path == "/api/round/next":
            try:
                round_id = int(body.get("roundId") or 0)
            except Exception:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid roundId"})
                return

            crash_x = None
            with state_lock:
                seq = monitor_state.get("crash_sequence_queue") or []
                if monitor_state.get("prediction_enabled") and seq:
                    assigned = monitor_state.get("assigned_sequence_round")
                    if assigned and assigned.get("roundId") == round_id:
                        crash_x = float(assigned["targetX"])
                    else:
                        crash_x = round(float(seq[0]), 2)
                        monitor_state["assigned_sequence_round"] = {
                            "roundId": round_id,
                            "targetX": crash_x
                        }
                        save_state_unlocked(monitor_state)

            self._send_json(HTTPStatus.OK, {"crashX": crash_x})
            return

        try:
            round_id = int(body.get("roundId") or 0)
            actual_x = round(float(body.get("actualX") or 1.0), 2)
        except Exception:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid round payload"})
            return

        round_update_msg = ""
        with state_lock:
            monitor_state["current_round_id"] = round_id
            monitor_state["now_crash_x"] = actual_x

            seq = monitor_state.get("crash_sequence_queue") or []
            assigned = monitor_state.get("assigned_sequence_round")
            if (
                monitor_state.get("prediction_enabled")
                and seq
                and assigned
                and assigned.get("roundId") == round_id
            ):
                pred_x = round(float(seq.pop(0)), 2)
                monitor_state["assigned_sequence_round"] = None
                hit = actual_x >= pred_x
                diff = round(actual_x - pred_x, 2)
                active = monitor_state.get("active_digest")
                digest_short = (
                    f"{active['digest'][:10]}...{active['digest'][-6:]}"
                    if active and active.get("digest")
                    else "CrashMonitorSeq"
                )
                monitor_state["comparisons"].insert(0, {
                    "roundId": round_id,
                    "timestamp": utc_iso_now(),
                    "digestShort": digest_short,
                    "predictedX": pred_x,
                    "actualX": actual_x,
                    "hit": hit,
                    "diff": diff
                })
                monitor_state["comparisons"] = monitor_state["comparisons"][:100]

                outcome_tag = "HIT" if hit else "MISS"
                sign = "+" if diff >= 0 else ""
                round_update_msg = (
                    f"Round #{round_id} Crashed: {actual_x:.2f}x | Target: {pred_x:.2f}x [{outcome_tag} {sign}{diff:.2f}x]\n\n"
                    + format_monitor_message(monitor_state)
                )

            save_state_unlocked(monitor_state)

        if round_update_msg and TELEGRAM_BOT_TOKEN:
            for uid in db_get_activated_user_ids():
                if str(uid).isdigit():
                    send_telegram_reply(TELEGRAM_BOT_TOKEN, uid, round_update_msg, reply_markup=MAIN_KEYBOARD)

        self._send_json(HTTPStatus.OK, {"ok": True})


class ExclusiveHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = False


def main():
    if "--reset-activation" in sys.argv:
        db_reset_activation()
        print("One-time bot activation has been reset in bot_activation.db.")
        return

    port = int(os.environ.get("PORT", "8765"))
    try:
        server = ExclusiveHTTPServer(("127.0.0.1", port), AviatorPublicHandler)
    except OSError as exc:
        print(
            f"Cannot bind http://127.0.0.1:{port} ({exc}).\n"
            "Another server.py is likely already running on this port, or Windows reserved the port.\n"
            "Stop the existing server or run on another port: $env:PORT=8080; python server.py",
            file=sys.stderr,
        )
        sys.exit(1)

    poller = threading.Thread(target=telegram_poller_loop, daemon=True)
    poller.start()

    print(f"Aviator Server & Backend Telegram Bot running on http://127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
