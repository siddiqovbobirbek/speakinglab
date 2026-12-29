"""Telegram bot: one reminder a day with the question of the day. Off until TELEGRAM_TOKEN is set in .env."""
import asyncio
import logging
import re
import secrets
import time

import httpx

from . import config, db

log = logging.getLogger("speakinglab.telegram")
SEND_FROM, SEND_TO = 18, 22  # Tashkent hours
CODE_SECONDS = 900
state = {"name": ""}  # the bot's username; empty while the bot is not running
codes = {}            # one-time code -> (user id, expiry); a single worker serves the site, so memory is enough


class Refused(Exception):
    def __init__(self, status):
        super().__init__(f"HTTP {status}")
        self.status = status


async def call(method, **params):
    async with httpx.AsyncClient(timeout=40) as c:
        r = await c.post(f"{config.TELEGRAM_API}/bot{config.TELEGRAM_TOKEN}/{method}", json=params)
    if r.status_code != 200:
        raise Refused(r.status_code)  # never log the URL: it contains the token
    return r.json()["result"]


def link_for(uid):
    now = time.time()
    for k in [k for k, (owner, end) in codes.items() if end < now or owner == uid]:
        del codes[k]
    code = secrets.token_urlsafe(16)
    codes[code] = (uid, now + CODE_SECONDS)
    return f"https://t.me/{state['name']}?start={code}"


def question(d):
    return f"⭐ Bugungi savol:\n\n{d['title']}\n{d['uz'][0][0]}\n\nBoshlash uchun: {d['s'][0][0]}\n\nOvozda javob ber: {config.SITE_URL}/#/try"


async def handle(update, daily_item, day_of):
    msg = update.get("message") or {}
    chat, said = msg.get("chat") or {}, (msg.get("text") or "").strip()
    if chat.get("type") != "private" or not said:
        return
    cid, (word, _, arg) = chat["id"], said.partition(" ")
    send = lambda t: call("sendMessage", chat_id=cid, text=t, link_preview_options={"is_disabled": True})
    if word == "/start":
        uid, end = codes.pop(arg.strip(), (None, 0)) if re.fullmatch(r"[\w-]{10,64}", arg.strip()) else (None, 0)
        uid = uid if end > time.time() else None
        with db.connect() as con:
            if uid and con.execute("SELECT 1 FROM users WHERE id=? AND blocked=0", (uid,)).fetchone():
                con.execute("DELETE FROM telegram WHERE user_id=? OR chat=?", (uid, cid))
            else:
                uid = None
            con.execute("INSERT INTO telegram(chat,user_id,sent_day) VALUES(?,?,?) ON CONFLICT(chat) DO UPDATE SET sent_day=excluded.sent_day", (cid, uid, day_of(time.time())))
        await send(("Hisobing ulandi! " if uid else "Salom! ") + "Har kuni kechqurun bitta savol yuboraman. To‘xtatish: /stop")
        await send(question(daily_item()))
    elif word == "/stop":
        with db.connect() as con:
            con.execute("DELETE FROM telegram WHERE chat=?", (cid,))
        await send("Eslatmalar to‘xtatildi. Qayta yoqish: /start")
    else:
        await send(question(daily_item()) + "\n\nBuyruqlar: /start, /savol, /stop")


async def remind(daily_item, day_of, now=None):
    """Send today's question to everyone who has not had it, and has not already answered on the site."""
    now = now or time.time()
    today = day_of(now)
    if not SEND_FROM <= (now + 5 * 3600) % db.DAY // 3600 < SEND_TO:
        return 0
    with db.connect() as con:
        rows = con.execute("""SELECT t.chat FROM telegram t LEFT JOIN users u ON u.id=t.user_id WHERE t.sent_day<? AND COALESCE(u.blocked,0)=0
                              AND NOT EXISTS(SELECT 1 FROM events e WHERE e.user_id=t.user_id AND e.kind='daily' AND e.ts>=?)""",
                           (today, today * db.DAY - 5 * 3600)).fetchall()
    sent, body = 0, question(daily_item())
    for r in rows:
        with db.connect() as con:  # marked first: a crash may skip one reminder, but never sends it twice
            con.execute("UPDATE telegram SET sent_day=? WHERE chat=?", (today, r["chat"]))
        try:
            await call("sendMessage", chat_id=r["chat"], text=body, link_preview_options={"is_disabled": True})
            sent += 1
        except Refused as e:
            if e.status == 403:  # the person blocked the bot
                with db.connect() as con:
                    con.execute("DELETE FROM telegram WHERE chat=?", (r["chat"],))
        except httpx.HTTPError as e:
            log.warning("reminder failed: %s", type(e).__name__)
        await asyncio.sleep(0.05)  # Telegram allows about 30 messages a second
    return sent


async def reminders(daily_item, day_of):
    while True:
        try:
            await remind(daily_item, day_of)
        except Exception as e:
            log.error("reminders: %s", type(e).__name__)
        await asyncio.sleep(60)


async def run(daily_item, day_of):
    if not config.TELEGRAM_TOKEN:
        return
    offset, job = 0, None
    try:
        while True:
            try:
                if not state["name"]:
                    state["name"] = (await call("getMe"))["username"]
                    log.warning("bot @%s is running", state["name"])
                    job = asyncio.create_task(reminders(daily_item, day_of))
                for u in await call("getUpdates", offset=offset, timeout=25, allowed_updates=["message"]):
                    offset = u["update_id"] + 1
                    try:
                        await handle(u, daily_item, day_of)
                    except (Refused, httpx.HTTPError) as e:
                        log.warning("reply failed: %s", type(e).__name__)
            except Refused as e:
                if e.status in (401, 404):
                    return log.error("TELEGRAM_TOKEN is not valid; the bot is off")
                log.warning("Telegram answered %s", e)
                await asyncio.sleep(10)
            except Exception as e:
                log.warning("Telegram: %s", type(e).__name__)
                await asyncio.sleep(10)
    finally:
        state["name"] = ""
        if job:
            job.cancel()
