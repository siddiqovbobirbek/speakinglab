import asyncio
import hashlib
import json
import logging
import math
import re
import secrets
import sqlite3
import time
from datetime import date, timedelta
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, Form, HTTPException, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints

from . import ai, config, content, db, pages, telegram

log = logging.getLogger("speakinglab")
SESSION_DAYS = 30
ONLINE_SECONDS = 90


@asynccontextmanager
async def lifespan(_):
    db.init()
    bot = asyncio.create_task(telegram.run(daily_item, day_of))
    yield
    bot.cancel()


app = FastAPI(title="Speaking Lab", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def text(n, low=1):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=low, max_length=n)]


# ---------- auth ----------
def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + "$" + hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1).hex()


def check_pw(pw, stored):
    return secrets.compare_digest(hash_pw(pw, stored.split("$")[0]), stored)


def token_hash(t):
    return hashlib.sha256(t.encode()).hexdigest()


def user_from_cookie(cookies):
    t = cookies.get("sid")
    if not t:
        return None
    with db.connect() as con:
        row = con.execute("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.blocked=0",
                          (token_hash(t), time.time())).fetchone()
        if row and time.time() - row["last_seen"] > 20:
            con.execute("UPDATE users SET last_seen=? WHERE id=?", (time.time(), row["id"]))
    return dict(row) if row else None


def current(request: Request):
    u = user_from_cookie(request.cookies)
    if not u:
        raise HTTPException(401, "Avval tizimga kir.")
    return u


def adult(u=Depends(current)):
    """Live conversations put strangers together, so they are for adults only. An account that never gave an age counts as not adult."""
    if u["age"] != "adult":
        raise HTTPException(403, "Tirik sherik faqat 18 yoshdan kattalar uchun.")
    return u


def mentor(u=Depends(current)):
    if u["role"] not in ("mentor", "admin"):
        raise HTTPException(403, "Bu bo‘lim faqat mentorlar uchun.")
    return u


def admin(u=Depends(current)):
    if u["role"] != "admin":
        raise HTTPException(403, "Bu bo‘lim faqat administrator uchun.")
    return u


attempts = defaultdict(deque)


def throttle(key, limit=10, window=300):
    q, now = attempts[key], time.time()
    while q and q[0] < now - window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Juda ko‘p urinish. 5 daqiqadan keyin qayta urinib ko‘r.")
    q.append(now)


class Login(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
    password: str = Field(min_length=8, max_length=200)


Age = Literal["kid", "teen", "adult"]  # up to 12, 13-17, 18 and over; self-declared, only the admin can change it later


class Register(Login):
    name: text(60)
    age: Age | None = None
    guardian: bool = False
    source: Literal["", "class", "duel", "topic", "trial"] = ""  # the kind of link that brought them


class SetAge(BaseModel):
    age: Age
    guardian: bool = False


def public(u):
    return {k: u[k] for k in ("id", "name", "email", "role", "age")}


def need_guardian(b):
    if b.age == "kid" and not b.guardian:
        raise HTTPException(422, "13 yoshgacha bo‘lgan bolaning hisobini ota-onasi yoki vasiysi ochadi.")


def drop_audio(con, uid):
    con.execute("DELETE FROM recordings WHERE user_id=?", (uid,))
    for which in ("first", "latest"):
        audio_path(uid, which).unlink(missing_ok=True)


def set_age(con, uid, age):
    """Whatever a younger learner may not have goes at once: the partner profile, stored voice and, for a child, the Telegram chat."""
    con.execute("UPDATE users SET age=? WHERE id=?", (age, uid))
    if age != "adult":
        con.execute("DELETE FROM partners WHERE user_id=?", (uid,))
        con.execute("UPDATE invites SET status='closed' WHERE ?1 IN (a, b)", (uid,))
        drop_audio(con, uid)
    if age == "kid":
        con.execute("DELETE FROM telegram WHERE user_id=?", (uid,))


def open_session(con, response, user_id):
    t = secrets.token_urlsafe(32)
    con.execute("DELETE FROM sessions WHERE expires<?", (time.time(),))
    con.execute("INSERT INTO sessions VALUES(?,?,?)", (token_hash(t), user_id, time.time() + SESSION_DAYS * db.DAY))
    response.set_cookie("sid", t, max_age=SESSION_DAYS * db.DAY, httponly=True, samesite="lax", secure=config.COOKIE_SECURE)


@app.post("/api/auth/register")
def register(b: Register, request: Request, response: Response):
    throttle(f"reg:{request.client.host}", 30)
    need_guardian(b)
    with db.connect() as con:
        try:
            cur = con.execute("INSERT INTO users(email,name,pw,age,source,created) VALUES(?,?,?,?,?,?)", (b.email, b.name, hash_pw(b.password), b.age or "", b.source, time.time()))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Bu email allaqachon ro‘yxatdan o‘tgan.")
        open_session(con, response, cur.lastrowid)
        return public(con.execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone())


@app.post("/api/auth/login")
def login(b: Login, request: Request, response: Response):
    throttle(f"login:{request.client.host}:{b.email}")
    with db.connect() as con:
        u = con.execute("SELECT * FROM users WHERE email=?", (b.email,)).fetchone()
        if not u or not check_pw(b.password, u["pw"]):
            raise HTTPException(401, "Email yoki parol noto‘g‘ri.")
        if u["blocked"]:
            raise HTTPException(403, "Hisobing bloklangan. Mentoringga murojaat qil.")
        open_session(con, response, u["id"])
        return public(u)


@app.post("/api/auth/logout")
def logout(request: Request, response: Response):
    with db.connect() as con:
        con.execute("DELETE FROM sessions WHERE token=?", (token_hash(request.cookies.get("sid", "")),))
    response.delete_cookie("sid")
    return {"ok": True}


class NewPassword(BaseModel):
    old: str = Field(max_length=200)
    new: str = Field(min_length=8, max_length=200)


@app.post("/api/auth/password")
def change_password(b: NewPassword, request: Request, u=Depends(current)):
    throttle(f"pw:{u['id']}")
    if not check_pw(b.old, u["pw"]):
        raise HTTPException(403, "Hozirgi parol noto‘g‘ri.")
    with db.connect() as con:
        con.execute("UPDATE users SET pw=? WHERE id=?", (hash_pw(b.new), u["id"]))
        con.execute("DELETE FROM sessions WHERE user_id=? AND token!=?", (u["id"], token_hash(request.cookies["sid"])))
    return {"ok": True}


@app.get("/api/me")
def me(u=Depends(current)):
    return {**public(u), "ai": ai_for(u)}


@app.post("/api/age")
def state_age(b: SetAge, u=Depends(current)):
    """Accounts from before ages were asked state theirs once."""
    need_guardian(b)
    with db.connect() as con:
        if con.execute("SELECT age FROM users WHERE id=?", (u["id"],)).fetchone()["age"]:
            raise HTTPException(409, "Yoshing allaqachon belgilangan. Xato bo‘lsa, administratorga yoz.")
        set_age(con, u["id"], b.age)
    return {"ok": True}


class Password(BaseModel):
    password: str = Field(max_length=200)


@app.post("/api/auth/delete")
async def delete_me(b: Password, response: Response, u=Depends(current)):
    throttle(f"pw:{u['id']}")
    if not await asyncio.to_thread(check_pw, b.password, u["pw"]):
        raise HTTPException(403, "Parol noto‘g‘ri.")
    if u["role"] == "admin":
        raise HTTPException(403, "Administrator hisobini saytdan o‘chirib bo‘lmaydi.")
    await erase(u["id"])
    log.warning("user %s deleted their own account", u["id"])
    response.delete_cookie("sid")
    return {"ok": True}


@app.get("/api/telegram")
def telegram_state(u=Depends(current)):
    with db.connect() as con:
        linked = con.execute("SELECT 1 FROM telegram WHERE user_id=?", (u["id"],)).fetchone()
    return {"on": bool(telegram.state["name"]) and u["age"] != "kid", "linked": bool(linked)}


@app.post("/api/telegram/link")
def telegram_link(u=Depends(current)):
    if u["age"] == "kid":
        raise HTTPException(403, "Bolalar hisobiga Telegram ulanmaydi.")
    if not telegram.state["name"]:
        raise HTTPException(503, "Telegram bot hozir ishlamayapti.")
    return {"url": telegram.link_for(u["id"])}


@app.post("/api/telegram/unlink")
def telegram_unlink(u=Depends(current)):
    with db.connect() as con:
        con.execute("DELETE FROM telegram WHERE user_id=?", (u["id"],))
    return {"ok": True}


# ---------- content and progress ----------
@app.get("/api/content/{name}")
def get_content(name: str, u=Depends(current)):
    if name not in content.DATA:
        raise HTTPException(404, "Bunday bo‘lim yo‘q.")
    return videos() if name == "videos" else content.DATA[name]


def videos():
    """Lessons from content/videos.txt with the admin's link, professor and length on top."""
    with db.connect() as con:
        own = {r["id"]: r for r in con.execute("SELECT * FROM videos")}
    return [{**v, "url": [[own[v["id"]]["url"]]], "meta": [own[v["id"]]["professor"], own[v["id"]]["length"], *v["meta"][2:]]} if v["id"] in own else v
            for v in content.DATA["videos"]]


EVENT_KINDS = Literal["video", "checkin", "speaking", "shadowing", "general", "mindset", "public", "daily", "kids", "twister", "role", "learn", "practice"]


def numbers(data):
    """Event data is only ever numbers. Anything else would break every page that adds them up, the mentor's included."""
    return {str(k)[:30]: min(max(v, 0), 100_000) for k, v in list(data.items())[:20]
            if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)}


class Event(BaseModel):
    kind: EVENT_KINDS
    ref: text(80, 0) = ""
    data: dict = {}


@app.post("/api/events")
def add_event(b: Event, u=Depends(current)):
    b.data = numbers(b.data)
    if b.kind in ("learn", "practice"):
        b.data = {"seconds": min(1800, b.data.get("seconds", 0))}
        with db.connect() as con:
            db.log(con, u["id"], b.kind, b.ref, b.data)
        return {"ok": True}
    if b.kind == "daily" and b.ref not in (daily_item()["id"], daily_item(-1)["id"]):  # yesterday's: answered across midnight
        raise HTTPException(409, "Bu savolning kuni o‘tgan. Bugungi savolni och.")
    if b.kind == "kids":
        world, _, game = b.ref.partition(":")
        if game not in KID_GAMES or not content.find("kids", world):
            raise HTTPException(404, "Bunday o‘yin yo‘q.")
    if b.kind in ("twister", "role") and not content.find(b.kind + "s", b.ref):
        raise HTTPException(404, "Bunday mashq yo‘q.")
    with db.connect() as con:
        before = game_of(con, u["id"])
        db.log(con, u["id"], b.kind, b.ref, b.data)
        after = game_of(con, u["id"])
    had = {x["id"] for x in before["badges"] if x["have"]}
    return {"ok": True, "xp": after["xp"] - before["xp"], "level": after["level"] if after["level"] > before["level"] else None,
            "badges": [x["title"] for x in after["badges"] if x["have"] and x["id"] not in had]}


KID_GAMES = ("say", "find", "story")
WEEK_GOALS = {"video": 2, "topic": 5, "shadowing": 2}
TOPIC_KINDS = ("speaking", "public", "general")


def day_of(ts):
    return int((ts + 5 * 3600) // db.DAY)  # Tashkent (UTC+5), so a "day" matches the learner's calendar


def daily_item(shift=0):
    items = content.DATA["daily"]
    return items[(day_of(time.time()) + shift) % len(items)]


@app.get("/api/daily")
def daily():
    """Today's question. Open to visitors: it is what they try before signing up."""
    start = day_of(time.time()) * db.DAY - 5 * 3600
    with db.connect() as con:
        n = con.execute("SELECT COUNT(DISTINCT user_id) FROM events WHERE kind='daily' AND ts>=?", (start,)).fetchone()[0]
    return {**daily_item(), "answered": n}


XP = {"daily": 30, "speaking": 20, "public": 20, "shadowing": 15, "video": 15, "general": 10, "structure": 10, "grammar": 10, "vocab": 10, "kids": 10, "twister": 10, "role": 20, "mindset": 5}
LEVELS = ["Yangi ovoz", "Dadil", "Suhbatdosh", "Hikoyachi", "Notiq", "Usta", "Afsona"]


def game_of(con, uid):
    """XP, level and badges, worked out from the practice history. The same exercise counts once a day."""
    rows = con.execute(f"""SELECT DISTINCT kind, CASE kind WHEN 'daily' THEN '' ELSE ref END AS ref, CAST((ts + {5 * 3600}) / {db.DAY} AS INTEGER) AS day
                           FROM events WHERE user_id=? AND kind NOT IN ('ai','learn','practice')""", (uid,)).fetchall()
    xp, level = sum(XP.get(r["kind"], 0) for r in rows), 1
    while xp >= 50 * level * (level + 1):  # 100, 300, 600, 1000 ...
        level += 1
    days, best, run = {r["day"] for r in rows}, 0, 0
    for d in sorted(days):
        run = run + 1 if d - 1 in days else 1
        best = max(best, run)
    one = lambda sql: con.execute(sql, (uid,)).fetchone()[0]
    minutes = int(one("SELECT TOTAL(json_extract(data,'$.seconds')) FROM events WHERE user_id=? AND kind NOT IN ('ai','learn','practice')") // 60)
    words = one("SELECT COUNT(*) FROM srs WHERE user_id=? AND kind='vocab' AND status='active'")
    kinds = lambda *k: [r for r in rows if r["kind"] in k]
    tracks = {"ielts": any(r["ref"].startswith(("part", "mock")) for r in kinds("speaking")), "multilevel": any(r["ref"].startswith("multilevel") for r in kinds("speaking")),
              "general": kinds("general"), "public": kinds("public")}
    badges = [("voice", "Birinchi ovoz", "Birinchi marta ovozda javob ber", len(kinds("daily", "speaking", "public")), 1),
              ("streak3", "Uch kun ketma-ket", "3 kun uzilishsiz mashq qil", best, 3), ("streak7", "Bir hafta", "7 kun uzilishsiz mashq qil", best, 7), ("streak30", "Temir iroda", "30 kun uzilishsiz mashq qil", best, 30),
              ("daily7", "Har kuni savol", "7 ta kunlik savolga javob ber", len(kinds("daily")), 7), ("talk10", "Gapga usta", "Jami 10 daqiqa gapir", minutes, 10), ("talk60", "Bir soat ovozda", "Jami 60 daqiqa gapir", minutes, 60),
              ("words10", "So‘z yig‘uvchi", "10 ta so‘zni gapda ishlat", words, 10), ("words50", "So‘z boyi", "50 ta so‘zni gapda ishlat", words, 50),
              ("shadow5", "Aks sado", "5 ta shadowing matnini mashq qil", len({r["ref"] for r in kinds("shadowing")}), 5), ("tracks", "Sayyoh", "To‘rtta yo‘nalishning hammasini sinab ko‘r", sum(bool(v) for v in tracks.values()), 4)]
    return {"xp": xp, "level": level, "title": LEVELS[min(level, len(LEVELS)) - 1], "from": 50 * level * (level - 1), "next": 50 * level * (level + 1),
            "daily_done": any(r["day"] == day_of(time.time()) for r in kinds("daily")),
            "badges": [{"id": i, "title": t, "how": how, "now": min(n, goal), "goal": goal, "have": n >= goal} for i, t, how, n, goal in badges]}


# ---------- exam plan ----------
class Goal(BaseModel):
    track: Literal["ielts", "multilevel"]
    day: date
    target: text(10, 0) = ""


@app.get("/api/plan")
def plan(u=Depends(current)):
    with db.connect() as con:
        r = con.execute("SELECT track, day, target FROM goals WHERE user_id=?", (u["id"],)).fetchone()
    return dict(r) if r else None


@app.post("/api/plan")
def set_plan(b: Goal, u=Depends(current)):
    today = date(1970, 1, 1) + timedelta(days=day_of(time.time()))
    if not today <= b.day <= today + timedelta(days=730):
        raise HTTPException(422, "Imtihon sanasi bugundan ikki yilgacha bo‘lsin.")
    with db.connect() as con:
        con.execute("INSERT OR REPLACE INTO goals VALUES(?,?,?,?)", (u["id"], b.track, b.day.isoformat(), b.target))
    return {"ok": True}


@app.post("/api/plan/delete")
def drop_plan(u=Depends(current)):
    with db.connect() as con:
        con.execute("DELETE FROM goals WHERE user_id=?", (u["id"],))
    return {"ok": True}


# ---------- tongue twister challenges ----------
DUEL_DAYS, DUEL_SIZE = 14, 30


class Try(BaseModel):
    score: int = Field(ge=0, le=100)
    seconds: float = Field(gt=0, le=120)


class NewDuel(Try):
    twister: text(80)


def player(u=Depends(current)):
    if u["age"] == "kid":
        raise HTTPException(403, "Bolalar hisobida bellashuv yo‘q.")
    return u


def live_duel(con, did):
    d = con.execute("""SELECT d.*, u.name FROM duels d JOIN users u ON u.id=d.owner AND u.blocked=0 WHERE d.id=? AND d.created>?""", (did, time.time() - DUEL_DAYS * db.DAY)).fetchone()
    if not d or not content.find("twisters", d["twister"]):
        raise HTTPException(404, "Bu bellashuv topilmadi yoki muddati tugagan.")
    return d


def duel_board(con, did):
    return con.execute("""SELECT p.*, u.name FROM plays p JOIN users u ON u.id=p.user_id AND u.blocked=0 WHERE p.duel=? ORDER BY p.score DESC, p.seconds""", (did,)).fetchall()


@app.get("/api/duels")
def my_duels(u=Depends(player)):
    with db.connect() as con:
        con.execute("DELETE FROM duels WHERE created<?", (time.time() - DUEL_DAYS * db.DAY,))
        out = []
        for d in con.execute("""SELECT d.id, d.twister, u.name FROM plays p JOIN duels d ON d.id=p.duel JOIN users u ON u.id=d.owner AND u.blocked=0
                                WHERE p.user_id=? ORDER BY d.created DESC LIMIT 20""", (u["id"],)).fetchall():
            ids = [r["user_id"] for r in duel_board(con, d["id"])]
            out.append({"id": d["id"], "twister": d["twister"], "by": d["name"].split()[0], "place": ids.index(u["id"]) + 1, "size": len(ids)})
    return out


@app.post("/api/duels")
def duel_create(b: NewDuel, u=Depends(player)):
    throttle(f"duel:{u['id']}", 20)
    if not content.find("twisters", b.twister):
        raise HTTPException(404, "Bunday mashq yo‘q.")
    did = secrets.token_urlsafe(9)
    with db.connect() as con:
        con.execute("INSERT INTO duels VALUES(?,?,?,?)", (did, u["id"], b.twister, time.time()))
        con.execute("INSERT INTO plays VALUES(?,?,?,?)", (did, u["id"], b.score, b.seconds))
    return {"id": did}


@app.get("/api/duels/{did}/preview")
def duel_preview(did: str, request: Request):
    """What a friend sees before signing up: a first name and the score to beat."""
    throttle(f"duel:{request.client.host}", 60)
    with db.connect() as con:
        d = live_duel(con, did)
        p = con.execute("SELECT score FROM plays WHERE duel=? AND user_id=?", (did, d["owner"])).fetchone()
    return {"by": d["name"].split()[0], "score": p["score"]}


@app.get("/api/duels/{did}")
def duel_page(did: str, u=Depends(player)):
    with db.connect() as con:
        d = live_duel(con, did)
        return {"id": did, "twister": d["twister"], "by": d["name"].split()[0], "mine": d["owner"] == u["id"],
                "board": [{"name": r["name"].split()[0], "score": r["score"], "seconds": r["seconds"], "me": r["user_id"] == u["id"]} for r in duel_board(con, did)]}


@app.post("/api/duels/{did}")
def duel_play(did: str, b: Try, u=Depends(player)):
    with db.connect() as con:
        live_duel(con, did)
        old = con.execute("SELECT * FROM plays WHERE duel=? AND user_id=?", (did, u["id"])).fetchone()
        if not old and con.execute("SELECT COUNT(*) FROM plays WHERE duel=?", (did,)).fetchone()[0] >= DUEL_SIZE:
            raise HTTPException(409, "Bu bellashuvda joy qolmagan.")
        if not old or (b.score, -b.seconds) > (old["score"], -old["seconds"]):  # the best try counts
            con.execute("INSERT OR REPLACE INTO plays VALUES(?,?,?,?)", (did, u["id"], b.score, b.seconds))
    return {"ok": True}


# ---------- classes and the weekly league ----------
DAY_CAP = 200  # XP one day can add to the league, so a single long evening does not decide the week
CLASS_SIZE, CLASSES_EACH, LEAGUE_MIN = 60, 10, 3


def week_xp(con, ids):
    """XP since Monday for each learner."""
    today, total = day_of(time.time()), {i: 0 for i in ids}
    monday, days = today - (today + 3) % 7, defaultdict(int)
    for r in con.execute(f"""SELECT DISTINCT user_id, kind, CASE kind WHEN 'daily' THEN '' ELSE ref END AS ref, CAST((ts + {5 * 3600}) / {db.DAY} AS INTEGER) AS day
                             FROM events WHERE user_id IN ({",".join("?" * len(ids))}) AND ts>=?""", (*ids, monday * db.DAY - 5 * 3600)):
        days[r["user_id"], r["day"]] += XP.get(r["kind"], 0)
    for (uid, _), xp in days.items():
        total[uid] += min(xp, DAY_CAP)
    return total


def class_members(con, cid):
    return con.execute("SELECT u.id, u.name, u.age, u.last_seen FROM members m JOIN users u ON u.id=m.user_id WHERE m.class_id=? AND u.blocked=0", (cid,)).fetchall()


def my_class(con, cid, u, owner=False):
    c = con.execute("SELECT * FROM classes WHERE id=?", (cid,)).fetchone()
    allowed = c and (c["owner"] == u["id"] or not owner and con.execute("SELECT 1 FROM members WHERE class_id=? AND user_id=?", (cid, u["id"])).fetchone())
    if not allowed:
        raise HTTPException(404, "Sinf topilmadi.")
    return c


class ClassName(BaseModel):
    name: text(40, 2)


class ClassChange(BaseModel):
    name: text(40, 2) | None = None
    public: bool | None = None


class JoinCode(BaseModel):
    code: text(20)


class Member(BaseModel):
    user: int


@app.get("/api/classes")
def classes(u=Depends(current)):
    with db.connect() as con:
        rows = con.execute("""SELECT c.id, c.name, c.owner, (SELECT COUNT(*) FROM members m JOIN users x ON x.id=m.user_id AND x.blocked=0 WHERE m.class_id=c.id) AS size FROM classes c
                              WHERE c.owner=?1 OR c.id IN (SELECT class_id FROM members WHERE user_id=?1) ORDER BY c.created DESC""", (u["id"],)).fetchall()
    return [{"id": r["id"], "name": r["name"], "mine": r["owner"] == u["id"], "size": r["size"]} for r in rows]


@app.post("/api/classes")
def class_create(b: ClassName, u=Depends(current)):
    if u["age"] == "kid":
        raise HTTPException(403, "Bolalar hisobida sinf ochilmaydi. Ustozing kodi bilan qo‘shil.")
    with db.connect() as con:
        if con.execute("SELECT COUNT(*) FROM classes WHERE owner=?", (u["id"],)).fetchone()[0] >= CLASSES_EACH:
            raise HTTPException(409, f"Bitta hisobda {CLASSES_EACH} tagacha sinf ochish mumkin.")
        code = "".join(secrets.choice("ABCDEFGHJKMNPQRSTUVWXYZ23456789") for _ in range(8))  # no look-alikes: it is read out in class
        cur = con.execute("INSERT INTO classes(name,code,owner,created) VALUES(?,?,?,?)", (b.name, code, u["id"], time.time()))
        return {"id": cur.lastrowid}


def by_code(con, code):
    c = con.execute("SELECT * FROM classes WHERE code=?", (code.strip().upper(),)).fetchone()
    if not c:
        raise HTTPException(404, "Bunday kodli sinf topilmadi. Kodni tekshir.")
    return c


@app.get("/api/classes/code/{code}")
def class_preview(code: str, request: Request):
    """What an invitation shows before signing up: the class and teacher names, nothing about its learners."""
    throttle(f"class:{request.client.host}", 60)
    with db.connect() as con:
        c = by_code(con, code)
        return {"id": c["id"], "name": c["name"], "teacher": con.execute("SELECT name FROM users WHERE id=?", (c["owner"],)).fetchone()["name"]}


@app.post("/api/classes/join")
def class_join(b: JoinCode, u=Depends(current)):
    throttle(f"join:{u['id']}", 20)
    with db.connect() as con:
        c = by_code(con, b.code)
        if len(class_members(con, c["id"])) >= CLASS_SIZE:
            raise HTTPException(409, "Bu sinf to‘lgan.")
        con.execute("INSERT OR IGNORE INTO members VALUES(?,?,?)", (c["id"], u["id"], time.time()))
        return {"id": c["id"]}


@app.get("/api/classes/{cid}")
def class_page(cid: int, u=Depends(current)):
    with db.connect() as con:
        c = my_class(con, cid, u)
        people, mine = class_members(con, cid), c["owner"] == u["id"]
        xp, board = week_xp(con, [p["id"] for p in people]), []
        for p in people:
            row = {"id": p["id"], "name": p["name"].split()[0] if p["age"] == "kid" and not mine else p["name"], "xp": xp[p["id"]], "me": p["id"] == u["id"]}
            if mine:  # only the teacher sees how regularly each learner practises
                full = progress_of(con, p["id"])
                row |= {"streak": full["streak"], "daily": full["game"]["daily_done"], "minutes": full["speaking_seconds"] // 60, "seen": p["last_seen"]}
            board.append(row)
        board.sort(key=lambda r: (-r["xp"], r["name"].lower()))
        return {"id": cid, "name": c["name"], "mine": mine, "joined": any(r["me"] for r in board), "board": board, **({"code": c["code"], "public": bool(c["public"])} if mine else {})}


@app.post("/api/classes/{cid}")
def class_change(cid: int, b: ClassChange, u=Depends(current)):
    with db.connect() as con:
        c = my_class(con, cid, u, owner=True)
        con.execute("UPDATE classes SET name=?, public=? WHERE id=?", (b.name or c["name"], int(c["public"] if b.public is None else b.public), cid))
    return {"ok": True}


@app.post("/api/classes/{cid}/remove")
def class_remove(cid: int, b: Member, u=Depends(current)):
    """A learner leaves, or the teacher removes somebody."""
    with db.connect() as con:
        my_class(con, cid, u, owner=b.user != u["id"])
        con.execute("DELETE FROM members WHERE class_id=? AND user_id=?", (cid, b.user))
    return {"ok": True}


@app.post("/api/classes/{cid}/delete")
def class_delete(cid: int, u=Depends(current)):
    with db.connect() as con:
        if u["role"] != "admin":  # the admin may take down any class, for example for its name
            my_class(con, cid, u, owner=True)
        con.execute("DELETE FROM classes WHERE id=?", (cid,))
    return {"ok": True}


@app.get("/api/league")
def league(u=Depends(current)):
    """Classes whose teachers agreed to be listed, by average XP this week. No learner is named."""
    with db.connect() as con:
        rows = []
        for c in con.execute("SELECT c.id, c.name FROM classes c JOIN users o ON o.id=c.owner AND o.blocked=0 WHERE c.public=1").fetchall():
            ids = [p["id"] for p in class_members(con, c["id"])]
            if len(ids) >= LEAGUE_MIN:
                rows.append({"id": c["id"], "name": c["name"], "size": len(ids), "xp": round(sum(week_xp(con, ids).values()) / len(ids))})
        mine = {r[0] for r in con.execute("SELECT class_id FROM members WHERE user_id=?1 UNION SELECT id FROM classes WHERE owner=?1", (u["id"],))}
    rows.sort(key=lambda r: (-r["xp"], r["name"].lower()))
    return [{**r, "place": i + 1, "me": r["id"] in mine} for i, r in enumerate(rows) if i < 20 or r["id"] in mine]


def band_of(data):
    """One label for a score event: the mean band for IELTS, the middle level for CEFR."""
    marks = [str(data[k]) for k in ("fluency", "lexical", "grammar", "pronunciation") if k in data]
    try:
        return f"{math.floor(sum(map(float, marks)) / len(marks) * 2 + 0.5) / 2:.1f}"
    except ValueError:
        return sorted(marks)[(len(marks) - 1) // 2]


def progress_of(con, uid):
    now = time.time()
    rows = [{**dict(r), "data": json.loads(r["data"])} for r in
            con.execute("SELECT kind,ref,data,ts FROM events WHERE user_id=? AND kind!='ai' ORDER BY ts DESC, id DESC LIMIT 5000", (uid,))]
    time_on = {k: sum(r["data"].get("seconds", 0) for r in rows if r["kind"] == k) for k in ("learn", "practice")}
    rows = [r for r in rows if r["kind"] not in time_on]  # opening a page is not practice, so it never feeds the streak
    days, today = {day_of(r["ts"]) for r in rows}, day_of(now)
    d, streak = (today if today in days else today - 1), 0
    while d in days:
        streak, d = streak + 1, d - 1
    monday = today - (today + 3) % 7  # day 0 was a Thursday
    week = [r for r in rows if day_of(r["ts"]) >= monday]
    done = {"video": len({r["ref"] for r in week if r["kind"] == "video"}),
            "topic": len({(r["kind"], r["ref"]) for r in week if r["kind"] in TOPIC_KINDS and r["ref"] != "talk"}),
            "shadowing": len({r["ref"] for r in week if r["kind"] == "shadowing"})}
    latest, steps = {}, {}
    for r in rows:
        data = {"band": band_of(r["data"])} if r["kind"] == "score" else r["data"]
        latest.setdefault(r["kind"], {}).setdefault(r["ref"], {**data, "ts": r["ts"]})
        if r["kind"] == "general" and "step" in r["data"]:
            steps.setdefault(r["ref"], set()).add(r["data"]["step"])

    def change(values):  # rows run newest first
        return {"first": values[-1], "last": values[0], "count": len(values)} if values else None
    count = lambda sql, *a: con.execute(sql, (uid, *a)).fetchone()[0]
    return {
        "streak": streak, "game": game_of(con, uid),
        "week": [{"kind": k, "goal": g, "done": min(done[k], g)} for k, g in WEEK_GOALS.items()],
        "latest": latest, "general_steps": {k: sorted(v) for k, v in steps.items()},
        "band": change([band_of(r["data"]) for r in rows if r["kind"] == "score" and r["ref"].startswith(("part", "mock"))]),
        # Only Part 1 runs: they all have five questions, so their pause counts are comparable.
        "pauses": change([r["data"].get("pauses", 0) for r in rows if r["kind"] == "speaking" and r["ref"].startswith("part1:") and r["data"].get("seconds")]),
        "confidence": change([r["data"].get("confidence") for r in rows if r["kind"] == "checkin" and r["data"].get("scale") == 5]),
        "learn_seconds": round(time_on["learn"]), "practice_seconds": round(time_on["practice"]),
        "speaking_seconds": round(sum(r["data"].get("seconds", 0) or 0 for r in rows)),
        "words_active": count("SELECT COUNT(*) FROM srs WHERE user_id=? AND kind='vocab' AND status='active'"),
        "words_due": count("SELECT COUNT(*) FROM srs WHERE user_id=? AND kind='vocab' AND (status='queued' OR due<=?)", now),
        "structures_due": count("SELECT COUNT(*) FROM srs WHERE user_id=? AND kind='structure' AND due<=?", now),
        "grammar_drilling": count("SELECT COUNT(*) FROM srs WHERE user_id=? AND kind='grammar' AND status='drilling'"),
    }


@app.get("/api/progress")
def progress(u=Depends(current)):
    with db.connect() as con:
        return progress_of(con, u["id"])


# ---------- spaced repetition ----------
@app.get("/api/srs/{kind}")
def srs(kind: Literal["vocab", "structure", "grammar"], u=Depends(current)):
    with db.connect() as con:
        return db.srs_list(con, u["id"], kind)


class Word(BaseModel):
    word: text(80)
    meaning: text(200, 0) = ""
    example: text(300, 0) = ""


class Words(BaseModel):
    source: text(80)
    words: list[Word] = Field(min_length=1, max_length=40)


@app.post("/api/vocab/queue")
def vocab_queue(b: Words, u=Depends(current)):
    with db.connect() as con:
        added = sum(db.srs_add(con, u["id"], "vocab", w.word.lower(), "queued", {**w.model_dump(), "source": b.source}) for w in b.words)
    return {"added": added}


class Said(BaseModel):
    text: text(6000)


class Activate(Said):
    words: list[Word] = Field(min_length=1, max_length=15)


def said_word(word, spoken):
    """Allow regular endings on the last word: 'deadline' matches 'deadlines', 'motivate' matches 'motivated'."""
    clean = lambda s: re.sub(r"\s+", " ", re.sub(r"[^a-z0-9' ]", " ", s.lower().replace("\u2019", "'"))).strip()
    w = clean(word)
    if not w:
        return False
    stem = w[:-1] if len(w) > 3 and w[-1] in "ey" else w
    ends = "(e|es|ed|ing|y|ies|ied|ying)" if stem != w else "(s|es|ed|d|ing)?"
    return re.search(rf"(^| ){re.escape(stem)}{ends}( |$)", clean(spoken)) is not None


@app.post("/api/vocab/activate")
def vocab_activate(b: Activate, u=Depends(current)):
    with db.connect() as con:
        done = [db.srs_pass(con, u["id"], "vocab", w.word.lower(), "active", w.model_dump()) for w in b.words if said_word(w.word, b.text)]
        if done:
            db.log(con, u["id"], "vocab", "", {"words": [d["key"] for d in done]})
    return {"activated": done}


@app.post("/api/structures/{sid}/verify")
async def structure_verify(sid: str, b: Said, u=Depends(current)):
    item = content.find("structures", sid)
    if not item:
        raise HTTPException(404, "Struktura topilmadi.")
    ok, feedback = content.uses_pattern(item, b.text) and len(b.text.split()) >= 4, ""
    if not ok:
        feedback = "Struktura eshitilmadi. Qolipni to‘liq gap ichida ayt."
    elif ai_for(u):
        try:
            charge(u)
            r = await ai.check_structure(item["title"], item["meaning"][0][0], b.text)
            ok, feedback = r["ok"], r["feedback"]
        except HTTPException:  # AI down or daily limit reached: the pattern check above still counts, as it does without a key
            feedback = "AI hozir javob bermadi, faqat qolip tekshirildi."
    with db.connect() as con:
        state = None
        if ok:
            state = db.srs_pass(con, u["id"], "structure", sid, "active")
            db.log(con, u["id"], "structure", sid)
    return {"ok": ok, "feedback": feedback, "state": state}


class Drill(BaseModel):
    correct: int = Field(ge=0, le=50)
    total: int = Field(ge=1, le=50)
    answer: text(6000, 0) = ""


@app.post("/api/grammar/{gid}/result")
def grammar_result(gid: str, b: Drill, u=Depends(current)):
    item = content.find("grammar", gid)
    if not item:
        raise HTTPException(404, "Mavzu topilmadi.")
    used = content.uses_pattern(item, b.answer)
    auto = b.correct / b.total >= 0.8 and used
    with db.connect() as con:
        if auto:
            db.srs_pass(con, u["id"], "grammar", gid, "automatic")
        else:
            db.srs_add(con, u["id"], "grammar", gid, "drilling")
        db.log(con, u["id"], "grammar", gid, {"correct": b.correct, "total": b.total, "used": used})
    return {"status": "automatic" if auto else "drilling", "used": used}


# ---------- AI ----------
def charge(u):
    """Cap AI spend per learner per rolling day."""
    with db.connect() as con:
        n = con.execute("SELECT COUNT(*) FROM events WHERE user_id=? AND kind='ai' AND ts>?", (u["id"], time.time() - db.DAY)).fetchone()[0]
        if n >= config.AI_DAILY_LIMIT:
            raise HTTPException(429, "Bugungi AI limiti tugadi. Ertaga davom et.")
        db.log(con, u["id"], "ai")


def ai_for(u):
    return ai.enabled() and u["age"] != "kid"  # nothing a child says goes to the AI provider


def ai_user(u=Depends(current)):
    if u["age"] == "kid":
        raise HTTPException(403, "Bolalar hisobida AI ishlatilmaydi.")
    if not ai.enabled():
        raise HTTPException(503, "AI ulanmagan: serverda OPENAI_API_KEY sozlanmagan.")
    charge(u)
    return u


@app.post("/api/ai/transcribe")
async def ai_transcribe(file: UploadFile, u=Depends(ai_user)):
    data, mime = await read_audio(file)
    return {"text": await ai.transcribe(data, f"speech.{AUDIO[mime]}", mime)}


class Turn(BaseModel):
    question: text(600)
    answer: text(6000, 0)


class Evaluate(BaseModel):
    mode: Literal["ielts", "multilevel"]
    ref: text(80)
    turns: list[Turn] = Field(min_length=1, max_length=20)
    metrics: dict = {}
    wav: str = Field("", max_length=1_400_000, pattern=r"^[A-Za-z0-9+/=]*$")  # up to 30 s of 16 kHz speech


@app.post("/api/ai/evaluate")
async def ai_evaluate(b: Evaluate, u=Depends(ai_user)):
    topics = [g["id"] for g in content.DATA["grammar"]]
    listen = b.wav and config.AUDIO_MODEL
    if listen:
        charge(u)
    r, heard = await asyncio.gather(
        ai.evaluate(b.mode, [{"index": i, **t.model_dump()} for i, t in enumerate(b.turns)], numbers(b.metrics), topics),
        ai.pronunciation(b.mode, b.wav) if listen else asyncio.sleep(0))
    r["pronunciation"] = heard
    with db.connect() as con:
        for e in r["errors"]:
            if e["topic"] in topics:  # AI Error-to-Drill Bridge
                send_to_drill(con, u["id"], e["topic"], e["quote"], e["fix"])
        db.log(con, u["id"], "score", b.ref, {k: r[k]["score"] for k in ("fluency", "lexical", "grammar", "pronunciation") if r[k]})
    return r


def send_to_drill(con, uid, topic, quote, fix):
    row = con.execute("SELECT data FROM srs WHERE user_id=? AND kind='grammar' AND key=?", (uid, topic)).fetchone()
    errors = (json.loads(row["data"]).get("errors", []) if row else []) + [{"quote": quote, "fix": fix}]
    con.execute("INSERT INTO srs VALUES(?,'grammar',?,'drilling',0,NULL,?,?) ON CONFLICT(user_id,kind,key) DO UPDATE SET "
                "status='drilling', step=0, due=NULL, data=excluded.data, updated=excluded.updated",
                (uid, topic, json.dumps({"errors": errors[-5:]}, ensure_ascii=False), time.time()))


class Msg(BaseModel):
    who: Literal["examiner", "partner", "learner"]
    text: text(6000)


class Followup(BaseModel):
    part: text(30)
    persona: Literal["British", "American", "Australian"] = "British"
    history: list[Msg] = Field(min_length=1, max_length=30)


@app.post("/api/ai/followup")
async def ai_followup(b: Followup, u=Depends(ai_user)):
    return await ai.followup(b.part, [m.model_dump() for m in b.history], b.persona)


class Chat(BaseModel):
    topic: text(200)
    level: Literal["A2", "B1", "B2", "C1"] = "B1"
    history: list[Msg] = Field(max_length=60)


@app.post("/api/ai/partner")
async def ai_partner(b: Chat, u=Depends(ai_user)):
    topics = [g["id"] for g in content.DATA["grammar"]]
    r = await ai.partner(b.topic, [m.model_dump() for m in b.history], b.level, topics)
    if r["fix"] and r["fix"]["topic"] in topics:
        with db.connect() as con:
            send_to_drill(con, u["id"], r["fix"]["topic"], r["fix"]["quote"], r["fix"]["fix"])
    return r


class OwnWords(BaseModel):
    words: list[text(80)] = Field(min_length=1, max_length=15)


@app.post("/api/ai/questions")
async def ai_questions(b: OwnWords, u=Depends(ai_user)):
    return await ai.questions(b.words)


# ---------- speaking partners ----------
class Profile(BaseModel):
    gender: Literal["male", "female"]
    speak_with: Literal["same", "anyone"] = "same"
    level: Literal["A2", "B1", "B2", "C1"]
    practise: Literal["IELTS", "Multilevel", "General", "Public Speaking"]
    free: Literal["morning", "afternoon", "evening", "weekend"]
    about: text(160, 0) = ""
    visible: bool = False


@app.get("/api/partner/profile")
def get_profile(u=Depends(adult)):
    with db.connect() as con:
        r = con.execute("SELECT * FROM partners WHERE user_id=?", (u["id"],)).fetchone()
    return {**json.loads(r["profile"]), "visible": bool(r["visible"])} if r else None


@app.post("/api/partner/profile")
def set_profile(b: Profile, u=Depends(adult)):
    with db.connect() as con:
        con.execute("INSERT OR REPLACE INTO partners VALUES(?,?,?)", (u["id"], b.model_dump_json(exclude={"visible"}), int(b.visible)))
    return {"ok": True}


def compatible(con, uid):
    """Visible learners this user may contact: both gender preferences hold and neither has reported the other."""
    mine = con.execute("SELECT profile FROM partners WHERE user_id=?", (uid,)).fetchone()
    if not mine:
        raise HTTPException(400, "Avval profilingni to‘ldir.")
    mine, out = json.loads(mine["profile"]), []
    rows = con.execute("""SELECT p.user_id,p.profile,u.name,u.last_seen,
        (SELECT COUNT(*) FROM ratings WHERE ratee=u.id AND good=1) good, (SELECT COUNT(*) FROM ratings WHERE ratee=u.id) rated
        FROM partners p JOIN users u ON u.id=p.user_id WHERE p.visible=1 AND u.blocked=0 AND u.age='adult' AND u.id!=?1
        AND NOT EXISTS(SELECT 1 FROM reports r WHERE (r.reporter=?1 AND r.reported=u.id) OR (r.reporter=u.id AND r.reported=?1))
        ORDER BY u.last_seen DESC LIMIT 200""", (uid,))
    for r in rows:
        p = json.loads(r["profile"])
        if "same" in (mine["speak_with"], p["speak_with"]) and mine["gender"] != p["gender"]:
            continue
        out.append({"id": r["user_id"], "name": r["name"].split()[0], "online": time.time() - r["last_seen"] < ONLINE_SECONDS,
                    "good": r["good"], "rated": r["rated"], **{k: p[k] for k in ("level", "practise", "free", "about")}})
    return out


@app.get("/api/partner/ice")
def ice(u=Depends(adult)):
    servers = [{"urls": "stun:stun.l.google.com:19302"}]
    if config.TURN_URL:
        servers.append({"urls": config.TURN_URL, "username": config.TURN_USER, "credential": config.TURN_PASS})
    return servers


@app.get("/api/partner/list")
def partner_list(practise: str = "", free: str = "", level: str = "", online: bool = False, u=Depends(adult)):
    with db.connect() as con:
        return [p for p in compatible(con, u["id"]) if (not practise or p["practise"] == practise) and (not free or p["free"] == free)
                and (not level or p["level"] == level) and (not online or p["online"])]


class Invite(BaseModel):
    to: int
    topic: text(80)


@app.post("/api/partner/invite")
def invite(b: Invite, u=Depends(adult)):
    throttle(f"invite:{u['id']}", 20)
    with db.connect() as con:
        if b.to not in {p["id"] for p in compatible(con, u["id"])}:
            raise HTTPException(404, "Bu sherik hozir mavjud emas.")
        iid = secrets.token_urlsafe(12)
        con.execute("INSERT INTO invites VALUES(?,?,?,?,'pending',?)", (iid, u["id"], b.to, b.topic, time.time()))
    return {"id": iid}


@app.get("/api/partner/invites")
def invites(u=Depends(adult)):
    with db.connect() as con:
        return [{"id": r["id"], "topic": r["topic"], "status": r["status"], "incoming": r["b"] == u["id"], "name": r["name"].split()[0], "ts": r["ts"]}
                for r in con.execute("""SELECT i.*, x.name FROM invites i JOIN users x ON x.id=CASE WHEN i.a=?1 THEN i.b ELSE i.a END
                WHERE (i.a=?1 OR i.b=?1) AND i.ts>?2 ORDER BY i.ts DESC LIMIT 30""", (u["id"], time.time() - 7 * db.DAY))]


def my_invite(con, iid, uid):
    r = con.execute("SELECT * FROM invites WHERE id=? AND (a=?2 OR b=?2)".replace("id=?", "id=?1"), (iid, uid)).fetchone()
    if not r:
        raise HTTPException(404, "Taklif topilmadi.")
    return r


class Respond(BaseModel):
    action: Literal["accept", "decline", "spoke", "good", "bad", "report"]
    reason: text(500, 0) = ""


@app.post("/api/partner/invites/{iid}")
def respond(iid: str, b: Respond, u=Depends(adult)):
    with db.connect() as con:
        r = my_invite(con, iid, u["id"])
        other = r["b"] if r["a"] == u["id"] else r["a"]
        if b.action in ("accept", "decline"):
            if r["b"] != u["id"] or r["status"] != "pending":
                raise HTTPException(409, "Bu taklifga javob berib bo‘lmaydi.")
            con.execute("UPDATE invites SET status=? WHERE id=?", ("accepted" if b.action == "accept" else "declined", iid))
        elif b.action == "report":
            con.execute("INSERT INTO reports(reporter,reported,invite,reason,ts) VALUES(?,?,?,?,?)", (u["id"], other, iid, b.reason, time.time()))
            # Every invite between the two, or the reported person could still come back through another one.
            con.execute("UPDATE invites SET status='closed' WHERE (a=?1 AND b=?2) OR (a=?2 AND b=?1)", (u["id"], other))
        elif r["status"] not in ("accepted", "spoke"):
            raise HTTPException(409, "Avval suhbat bo‘lishi kerak.")
        elif b.action == "spoke":
            con.execute("UPDATE invites SET status='spoke' WHERE id=?", (iid,))
            db.log(con, u["id"], "partner", iid)
        else:
            con.execute("INSERT OR REPLACE INTO ratings VALUES(?,?,?,?)", (iid, u["id"], other, int(b.action == "good")))
    return {"ok": True}


rooms: dict[str, dict[int, WebSocket]] = defaultdict(dict)


@app.websocket("/ws/room/{iid}")
async def room(ws: WebSocket, iid: str):
    """Relays WebRTC signalling between the two people on an accepted invite. Audio itself goes peer to peer."""
    origin = urlparse(ws.headers.get("origin", "")).netloc
    u = await asyncio.to_thread(user_from_cookie, ws.cookies)
    ok = False
    if u and u["age"] == "adult" and origin == ws.headers.get("host"):
        with db.connect() as con:
            try:
                ok = my_invite(con, iid, u["id"])["status"] in ("accepted", "spoke")
            except HTTPException:
                pass
    if not ok:
        return await ws.close(4403)
    await ws.accept()
    peers = rooms[iid]
    if u["id"] in peers:
        await peers[u["id"]].close(4409)
    peers[u["id"]] = ws

    async def tell(msg):
        for uid, p in list(peers.items()):
            if uid != u["id"]:
                try:
                    await p.send_text(msg)
                except (RuntimeError, WebSocketDisconnect):
                    pass
    await tell('{"type":"joined"}')  # the peer already in the room makes the offer
    try:
        while True:
            msg = await ws.receive_text()
            if len(msg) <= 64000:
                await tell(msg)
    except WebSocketDisconnect:
        pass
    finally:
        if peers.get(u["id"]) is ws:
            del peers[u["id"]]
            await tell('{"type":"left"}')
        if not peers:
            rooms.pop(iid, None)


# ---------- academic support ----------
@app.get("/api/tasks")
def tasks(u=Depends(current)):
    with db.connect() as con:
        return [dict(r) for r in con.execute("SELECT * FROM tasks WHERE user_id=? ORDER BY done IS NOT NULL, created DESC LIMIT 100", (u["id"],))]


@app.post("/api/tasks/{tid}/done")
def task_done(tid: int, u=Depends(current)):
    with db.connect() as con:
        if not con.execute("UPDATE tasks SET done=? WHERE id=? AND user_id=?", (time.time(), tid, u["id"])).rowcount:
            raise HTTPException(404, "Topshiriq topilmadi.")
    return {"ok": True}


def waiting(con, uid):
    r = con.execute("SELECT from_mentor FROM messages WHERE user_id=? ORDER BY id DESC LIMIT 1", (uid,)).fetchone()
    return r is not None and not r["from_mentor"]


@app.get("/api/mentor/students")
def students(u=Depends(mentor)):
    with db.connect() as con:
        out = []
        for s in con.execute("SELECT id,name,email,last_seen FROM users WHERE role='student' AND age!='kid' ORDER BY last_seen DESC LIMIT 200").fetchall():
            p = progress_of(con, s["id"])
            t = con.execute("SELECT COUNT(*), COUNT(done) FROM tasks WHERE user_id=?", (s["id"],)).fetchone()
            out.append({**dict(s), "streak": p["streak"], "minutes": p["speaking_seconds"] // 60, "words": p["words_active"],
                        "videos": len(p["latest"].get("video", {})), "tasks": t[0], "tasks_done": t[1],
                        "question": waiting(con, s["id"]),
                        "recording": con.execute("SELECT 1 FROM recordings WHERE user_id=?", (s["id"],)).fetchone() is not None})
        return out


class Task(BaseModel):
    user_id: int
    title: text(200)
    link: Annotated[str, StringConstraints(max_length=200, pattern=r"^(#/[\w/\-]*)?$")] = ""
    due: Annotated[str, StringConstraints(pattern=r"^(\d{4}-\d\d-\d\d)?$")] = ""


@app.post("/api/mentor/tasks")
def assign(b: Task, u=Depends(mentor)):
    with db.connect() as con:
        if not con.execute("SELECT 1 FROM users WHERE id=? AND role='student' AND age!='kid'", (b.user_id,)).fetchone():
            raise HTTPException(404, "O‘quvchi topilmadi.")
        con.execute("INSERT INTO tasks(user_id,title,link,due,by_name,created) VALUES(?,?,?,?,?,?)",
                    (b.user_id, b.title, b.link, b.due, u["name"], time.time()))
    return {"ok": True}


# ---------- mentor messages ----------
class Message(BaseModel):
    text: text(1000)


def thread(con, uid):
    return [dict(r) for r in con.execute("SELECT id,from_mentor,author,text,ts FROM messages WHERE user_id=? ORDER BY id DESC LIMIT 50", (uid,))]


@app.get("/api/messages")
def my_messages(u=Depends(current)):
    with db.connect() as con:
        return thread(con, u["id"])


@app.post("/api/messages")
def ask_mentor(b: Message, u=Depends(current)):
    if u["age"] == "kid":
        raise HTTPException(403, "Bolalar hisobida yozishma yo‘q.")
    throttle(f"msg:{u['id']}", 20)
    with db.connect() as con:
        con.execute("INSERT INTO messages(user_id,from_mentor,author,text,ts) VALUES(?,0,?,?,?)", (u["id"], u["name"], b.text, time.time()))
        return thread(con, u["id"])


def student(con, uid):
    if not con.execute("SELECT 1 FROM users WHERE id=? AND role='student' AND age!='kid'", (uid,)).fetchone():
        raise HTTPException(404, "O‘quvchi topilmadi.")


@app.post("/api/mentor/students/{uid}/password")
def reset_password(uid: int, u=Depends(mentor)):
    """There is no email service, so a mentor hands a one-time password to a learner who forgot theirs. An admin can do it for mentors too."""
    temp = "".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(10))
    with db.connect() as con:
        managed(con, uid) if u["role"] == "admin" else student(con, uid)
        con.execute("UPDATE users SET pw=? WHERE id=?", (hash_pw(temp), uid))
        con.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    return {"password": temp}


@app.get("/api/mentor/messages/{uid}")
def student_messages(uid: int, u=Depends(mentor)):
    with db.connect() as con:
        student(con, uid)
        return thread(con, uid)


@app.post("/api/mentor/messages/{uid}")
def answer_student(uid: int, b: Message, u=Depends(mentor)):
    with db.connect() as con:
        student(con, uid)
        con.execute("INSERT INTO messages(user_id,from_mentor,author,text,ts) VALUES(?,1,?,?,?)", (uid, u["name"], b.text, time.time()))
        return thread(con, uid)


# ---------- first and latest answer, kept so learners can hear their own progress ----------
AUDIO = {"audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mpeg": "mp3"}
Which = Literal["first", "latest"]


async def read_audio(file):
    mime = (file.content_type or "audio/webm").split(";")[0]
    if mime not in AUDIO:
        raise HTTPException(415, "Audio formati qo‘llab-quvvatlanmaydi.")
    data = await file.read(15_000_001)
    if len(data) > 15_000_000:
        raise HTTPException(413, "Audio juda katta.")
    return data, mime


def audio_path(uid, which):
    return config.DATA_DIR / "recordings" / f"{uid}-{which}"


def audio_response(uid, which):
    with db.connect() as con:
        r = con.execute("SELECT mime FROM recordings WHERE user_id=? AND which=?", (uid, which)).fetchone()
    if not r or not audio_path(uid, which).exists():
        raise HTTPException(404, "Yozuv topilmadi.")
    return FileResponse(audio_path(uid, which), media_type=r["mime"], headers={"Cache-Control": "private, no-store"})


@app.get("/api/recordings")
def recordings(u=Depends(current)):
    with db.connect() as con:
        rows = {r["which"]: r for r in con.execute("SELECT * FROM recordings WHERE user_id=?", (u["id"],))}
    start = day_of(rows["first"]["ts"]) if "first" in rows else 0
    return {k: {"peaks": json.loads(r["peaks"]), "ts": r["ts"], "day": day_of(r["ts"]) - start + 1} for k, r in rows.items()}


@app.post("/api/recordings")
async def save_recording(file: UploadFile, peaks: Annotated[str, Form(max_length=600)], u=Depends(current)):
    if u["age"] in ("kid", "teen"):
        return {"which": None}  # voices of people under 18 are never stored
    data, mime = await read_audio(file)
    try:
        shape = [max(0.0, min(1.0, float(x))) for x in peaks.split(",")][:40]
    except ValueError:
        raise HTTPException(422, "Yozuv shakli noto‘g‘ri.")
    with db.connect() as con:
        which = "latest" if con.execute("SELECT 1 FROM recordings WHERE user_id=? AND which='first'", (u["id"],)).fetchone() else "first"
        path = audio_path(u["id"], which)
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(data)
        con.execute("INSERT OR REPLACE INTO recordings VALUES(?,?,?,?,?)", (u["id"], which, mime, json.dumps(shape), time.time()))
    return {"which": which}


@app.post("/api/recordings/delete")
def delete_recordings(u=Depends(current)):
    with db.connect() as con:
        drop_audio(con, u["id"])
    return {"ok": True}


@app.get("/api/recordings/{which}/audio")
def my_recording(which: Which, u=Depends(current)):
    return audio_response(u["id"], which)


@app.get("/api/mentor/recordings/{uid}/{which}")
def student_recording(uid: int, which: Which, u=Depends(mentor)):
    return audio_response(uid, which)


@app.get("/api/mentor/reports")
def reports(u=Depends(mentor)):
    with db.connect() as con:
        return [dict(r) for r in con.execute("""SELECT r.id,r.reason,r.ts,a.name reporter,b.name reported,b.email reported_email FROM reports r
            JOIN users a ON a.id=r.reporter JOIN users b ON b.id=r.reported ORDER BY r.ts DESC LIMIT 100""")]


# ---------- admin ----------
def managed(con, uid):
    """An account the admin may change. Admins are off limits, so nobody can lock the site's owner out from the browser."""
    r = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not r:
        raise HTTPException(404, "Foydalanuvchi topilmadi.")
    if r["role"] == "admin":
        raise HTTPException(403, "Administrator hisobini bu yerdan o‘zgartirib bo‘lmaydi.")
    return r


async def hang_up(uid):
    for peers in list(rooms.values()):
        if uid in peers:
            await peers[uid].close(4403)


@app.get("/api/admin/users")
def admin_users(q: str = "", u=Depends(admin)):
    with db.connect() as con:
        rows = [dict(r) for r in con.execute("SELECT id,name,email,role,age,blocked,created,last_seen FROM users ORDER BY created DESC")]
    q = q.strip().casefold()
    found = [r for r in rows if q in r["name"].casefold() or q in r["email"]]
    return {"total": len(rows), "found": len(found), "users": found[:100]}


class Account(BaseModel):
    role: Literal["student", "mentor"] | None = None
    blocked: bool | None = None
    age: Age | None = None


@app.post("/api/admin/users/{uid}")
async def admin_change(uid: int, b: Account, u=Depends(admin)):
    with db.connect() as con:
        managed(con, uid)
        if b.role:
            con.execute("UPDATE users SET role=? WHERE id=?", (b.role, uid))
        if b.blocked is not None:
            con.execute("UPDATE users SET blocked=? WHERE id=?", (int(b.blocked), uid))
        if b.age:
            set_age(con, uid, b.age)
        if b.blocked:
            con.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    log.warning("admin %s changed user %s: %s", u["id"], uid, b.model_dump(exclude_none=True))
    if b.blocked or b.age in ("kid", "teen"):
        await hang_up(uid)
    return {"ok": True}


async def erase(uid):
    with db.connect() as con:
        # These two have no foreign key, and SQLite may give a freed id to the next person who registers.
        con.execute("DELETE FROM ratings WHERE ?1 IN (rater, ratee)", (uid,))
        con.execute("DELETE FROM reports WHERE ?1 IN (reporter, reported)", (uid,))
        drop_audio(con, uid)
        con.execute("DELETE FROM users WHERE id=?", (uid,))
    await hang_up(uid)


@app.post("/api/admin/users/{uid}/delete")
async def admin_delete(uid: int, u=Depends(admin)):
    with db.connect() as con:
        managed(con, uid)
    await erase(uid)
    log.warning("admin %s deleted user %s", u["id"], uid)
    return {"ok": True}


@app.get("/api/admin/stats")
def admin_stats(u=Depends(admin)):
    """Do people come, and do they come back? Counts of learners only: mentors and admins would hide the answer on a small site."""
    today = day_of(time.time())
    with db.connect() as con:
        people = {r["id"]: r for r in con.execute("SELECT id, age, source, created FROM users WHERE role='student'")}
        rows = [r for r in con.execute(f"""SELECT user_id, kind, CAST((ts + {5 * 3600}) / {db.DAY} AS INTEGER) AS day, COUNT(*) AS n FROM events
                                           WHERE kind NOT IN ('ai','learn','practice') GROUP BY 1, 2, 3""") if r["user_id"] in people]
    days = defaultdict(set)
    for r in rows:
        days[r["user_id"]].add(r["day"])
    active = lambda a, b=today: len({r["user_id"] for r in rows if a <= r["day"] <= b})
    weeks, monday = [], today - (today + 3) % 7
    for start in range(monday - 35, monday + 1, 7):
        new = [(i, day_of(p["created"])) for i, p in people.items() if start <= day_of(p["created"]) < start + 7]
        ready = [(i, d) for i, d in new if d + 7 < today]  # their first seven days are over, so the answer is final
        weeks.append({"start": start * db.DAY, "new": len(new), "ready": len(ready), "back": sum(any(d < x <= d + 7 for x in days[i]) for i, d in ready)})
    kinds = defaultdict(lambda: [set(), 0])
    for r in rows:
        if r["day"] > today - 30:
            kinds[r["kind"]][0].add(r["user_id"])
            kinds[r["kind"]][1] += r["n"]
    count = lambda key: {v: sum(p[key] == v for p in people.values()) for v in {p[key] for p in people.values()}}
    return {"total": len(people), "new7": sum(day_of(p["created"]) > today - 7 for p in people.values()), "today": active(today), "active7": active(today - 6), "active30": active(today - 29),
            "weeks": weeks, "daily": [{"day": d * db.DAY, "n": active(d, d)} for d in range(today - 13, today + 1)],
            "kinds": sorted(({"kind": k, "people": len(p), "times": n} for k, (p, n) in kinds.items()), key=lambda x: (-x["people"], -x["times"])), "ages": count("age"), "sources": count("source")}


class Video(BaseModel):
    url: text(300, 0) = ""
    professor: text(80, 0) = ""
    length: text(30, 0) = ""


@app.post("/api/admin/videos/{vid}")
def admin_video(vid: str, b: Video, u=Depends(admin)):
    if not content.find("videos", vid):
        raise HTTPException(404, "Dars topilmadi.")
    yt = re.match(r"(?:https?://)?(?:www\.|m\.)?(?:youtu\.be/|youtube(?:-nocookie)?\.com/(?:watch\?(?:[^#\s]*&)?v=|embed/|shorts/|live/))([\w-]{11})(?![\w-])", b.url)
    if yt:
        b.url = f"https://youtu.be/{yt[1]}"  # one spelling, which the player understands
    elif b.url and not re.fullmatch(r"https://[^\s/]+/\S+\.(mp4|webm)(\?\S*)?", b.url, re.I):
        raise HTTPException(422, "YouTube havolasi yoki https bilan boshlanadigan .mp4 manzilini kirit.")
    with db.connect() as con:
        con.execute("INSERT OR REPLACE INTO videos VALUES(?,?,?,?)", (vid, b.url, b.professor, b.length))
    return {"url": b.url}


CSP = ("default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; "
       "media-src 'self' blob: https:; frame-src https://www.youtube-nocookie.com; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")


@app.middleware("http")
async def headers(request: Request, call_next):
    r = await call_next(request)
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    r.headers["X-Frame-Options"] = "DENY"
    r.headers["Content-Security-Policy"] = CSP
    if not request.url.path.startswith("/api"):
        r.headers["Cache-Control"] = "no-cache"  # revalidate, so updates reach learners at once
    return r


app.include_router(pages.router)
app.mount("/", StaticFiles(directory=config.ROOT / "frontend", html=True), name="frontend")
