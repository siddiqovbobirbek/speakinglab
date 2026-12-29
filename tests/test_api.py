import asyncio
import json
import os
import re
import tempfile
import time

os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["OPENAI_API_KEY"] = ""
os.environ["TELEGRAM_TOKEN"] = ""
os.environ["COOKIE_SECURE"] = "0"  # the test client speaks plain HTTP, whatever .env says

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend import ai, config, content, db, main, telegram
from backend.main import app, said_word

db.init()
n = 0


@pytest.fixture(autouse=True)
def fresh_limits():
    main.attempts.clear()  # every test signs people up from one address


def user(role=None, age="adult"):
    global n
    n += 1
    c = TestClient(app)
    r = c.post("/api/auth/register", json={"name": f"User{n} Test", "email": f"u{n}@example.com", "password": "password1", "age": age, "guardian": age == "kid"})
    assert r.status_code == 200, r.text
    c.uid = r.json()["id"]
    if role:
        with db.connect() as con:
            con.execute("UPDATE users SET role=? WHERE id=?", (role, c.uid))
    return c


def test_auth():
    c = user()
    assert c.get("/api/me").json()["ai"] is False
    assert c.post("/api/auth/logout", json={}).status_code == 200
    assert c.get("/api/me").status_code == 401
    assert c.post("/api/auth/login", json={"email": f"u{n}@example.com", "password": "wrongpass"}).status_code == 401
    assert c.post("/api/auth/login", json={"email": f"U{n}@Example.com", "password": "password1"}).status_code == 200
    assert TestClient(app).get("/api/content/part1").status_code == 401


def test_content_meets_mvp_plan():
    d = content.DATA
    assert len(d["part1"]) >= 10 and all(len(t["q"]) == 5 for t in d["part1"])
    assert len(d["part2"]) >= 8
    for c in d["part2"]:
        assert len(c["w"]) == 20 and all(len(w) == 5 for w in c["w"]) and len(c["s"]) == 15 and len(c["m"]) == 2
        for w in c["w"]:
            assert all(said_word(w[0], e) for e in w[2:]), w
    assert len(d["structures"]) >= 15 and all(content.uses_pattern(s, e[1]) for s in d["structures"] for e in s["ex"])
    assert 3 <= len(d["grammar"]) and len(d["shadowing"]) >= 5
    assert content.find("shadowing", "morning-person")["l"][0][0].endswith("person.")  # pauses do not cut the line
    assert len(d["vocab"]) >= 5 and all(len(t["w"]) == 12 for t in d["vocab"])


@pytest.mark.parametrize("word,text,ok", [
    ("deadline", "I had two deadlines", True), ("motivate", "It motivated me", True), ("bus", "a business", False),
    ("look up to", "I look up to her", True), ("down-to-earth", "She is down to earth", True), ("skill", "skilful", False)])
def test_said_word(word, text, ok):
    assert said_word(word, text) is ok


def test_vocab_schedule():
    c = user()
    w = [{"word": "Deadline", "meaning": "muddat"}, {"word": "salary"}]
    assert c.post("/api/vocab/queue", json={"source": "x", "words": w}).json()["added"] == 2
    assert c.post("/api/vocab/queue", json={"source": "x", "words": w}).json()["added"] == 0
    go = lambda: c.post("/api/vocab/activate", json={"text": "My deadline is near", "words": w}).json()["activated"]
    for step, days in ((1, 3), (2, 7), (3, 14)):
        a = go()
        assert [x["key"] for x in a] == ["deadline"] and a[0]["step"] == step
        assert abs(a[0]["due"] - time.time() - days * 86400) < 5
        assert go()[0]["step"] == step  # practising early does not skip an interval
        with db.connect() as con:
            con.execute("UPDATE srs SET due=1 WHERE user_id=?", (c.uid,))
    assert go()[0]["due"] is None
    p = c.get("/api/progress").json()
    assert p["words_active"] == 1 and p["words_due"] == 1 and p["streak"] == 1


def test_structure_and_grammar():
    c = user()
    assert c.post("/api/structures/would-rather/verify", json={"text": "I like tea very much"}).json()["ok"] is False
    assert c.post("/api/structures/would-rather/verify", json={"text": "I\u2019d rather stay home than go out"}).json()["ok"] is True
    g = lambda **k: c.post("/api/grammar/conditionals/result", json={"total": 5, **k}).json()["status"]
    ans = "If I had a year, I would travel"
    assert g(correct=3, answer=ans) == "drilling" and g(correct=5, answer="I like it") == "drilling" and g(correct=4, answer=ans) == "automatic"


def test_partner_rules():
    a, b, m = user(), user(), user()
    prof = lambda c, g, w: c.post("/api/partner/profile", json={"gender": g, "speak_with": w, "level": "B1", "practise": "IELTS", "free": "evening", "visible": True})
    prof(a, "female", "same"), prof(b, "female", "anyone"), prof(m, "male", "anyone")
    ids = lambda c: {p["id"] for p in c.get("/api/partner/list").json()}
    assert ids(a) == {b.uid} and a.uid not in ids(m) and b.uid in ids(m)
    assert m.post("/api/partner/invite", json={"to": a.uid, "topic": "health"}).status_code == 404
    iid = a.post("/api/partner/invite", json={"to": b.uid, "topic": "health"}).json()["id"]
    act = lambda c, x: c.post(f"/api/partner/invites/{iid}", json={"action": x}).status_code
    assert act(a, "accept") == 409 and act(m, "accept") == 404 and act(a, "good") == 409
    assert act(b, "accept") == 200 and act(b, "spoke") == 200 and act(b, "good") == 200
    assert a.post(f"/api/partner/invites/{iid}", json={"action": "report", "reason": "x"}).status_code == 200
    assert ids(a) == set() and a.uid not in ids(b)


def test_room_access():
    from starlette.websockets import WebSocketDisconnect
    a, b, x = user(), user(), user()
    with db.connect() as con:
        con.execute("INSERT INTO invites VALUES('r1',?,?,'health','accepted',?)", (a.uid, b.uid, time.time()))
    o = {"origin": "http://testserver"}
    for c, hd in ((x, o), (a, {"origin": "http://evil.example"})):
        with pytest.raises(WebSocketDisconnect):
            with c.websocket_connect("/ws/room/r1", headers=hd):
                pass


def test_mentor():
    s, m = user(), user("mentor")
    assert s.get("/api/mentor/students").status_code == 403
    assert m.post("/api/mentor/tasks", json={"user_id": s.uid, "title": "Do Part 1", "link": "javascript:alert(1)"}).status_code == 422
    assert m.post("/api/mentor/tasks", json={"user_id": s.uid, "title": "Do Part 1", "link": "#/exam/part1", "due": "2027-01-05"}).status_code == 200
    t = s.get("/api/tasks").json()[0]
    assert m.post(f"/api/tasks/{t['id']}/done").status_code == 404
    assert s.post(f"/api/tasks/{t['id']}/done").status_code == 200
    assert next(r for r in m.get("/api/mentor/students").json() if r["id"] == s.uid)["tasks_done"] == 1


def test_ai(monkeypatch):
    c = user()
    body = {"mode": "ielts", "ref": "Part 1", "turns": [{"question": "Q?", "answer": "If I will have time"}], "metrics": {"wpm": 100}}
    assert c.post("/api/ai/evaluate", json=body).status_code == 503
    sent = {}

    async def fake(path, **kw):
        sent.update(path=path, **kw)
        crit = {"score": "5.5", "comment": "x"}
        return {"text": "hello", "choices": [{"message": {"content": json.dumps({"fluency": crit, "lexical": crit, "grammar": crit, "summary": "s", "upgrades": [],
                "errors": [{"quote": "If I will have", "fix": "If I have", "why": "w", "topic": "conditionals"}]})}}]}
    monkeypatch.setattr(config, "OPENAI_API_KEY", "test")
    monkeypatch.setattr(ai, "_post", fake)
    assert c.post("/api/ai/evaluate", json=body).status_code == 200
    assert sent["json"]["response_format"]["json_schema"]["strict"] is True
    g = c.get("/api/srs/grammar").json()[0]
    assert g["key"] == "conditionals" and g["status"] == "drilling" and g["data"]["errors"][0]["fix"] == "If I have"
    assert c.post("/api/ai/transcribe", files={"file": ("a", b"123", "audio/webm;codecs=opus")}).json()["text"] == "hello"
    assert c.post("/api/ai/transcribe", files={"file": ("a", b"123", "text/html")}).status_code == 415
    monkeypatch.setattr(config, "AI_DAILY_LIMIT", 3)
    assert c.post("/api/ai/evaluate", json=body).status_code == 429


def test_messages_and_recordings():
    s, x, m = user(), user(), user("mentor")
    assert s.post("/api/messages", json={"text": "Savol bor"}).json()[0]["from_mentor"] == 0
    row = lambda: next(r for r in m.get("/api/mentor/students").json() if r["id"] == s.uid)
    assert row()["question"] is True and row()["recording"] is False
    assert x.post(f"/api/mentor/messages/{s.uid}", json={"text": "hi"}).status_code == 403
    assert m.post(f"/api/mentor/messages/{s.uid}", json={"text": "Zo‘r"}).status_code == 200
    assert s.get("/api/messages").json()[0]["text"] == "Zo‘r" and x.get("/api/messages").json() == [] and row()["question"] is False
    up = lambda b: s.post("/api/recordings", files={"file": ("a", b, "audio/webm;codecs=opus")}, data={"peaks": "0.1,0.5"}).json()["which"]
    assert [up(b"one"), up(b"two"), up(b"three")] == ["first", "latest", "latest"]
    assert s.get("/api/recordings").json()["latest"]["day"] == 1
    assert s.get("/api/recordings/first/audio").content == b"one" and m.get(f"/api/mentor/recordings/{s.uid}/latest").content == b"three"
    assert x.get("/api/recordings/first/audio").status_code == 404 and x.get(f"/api/mentor/recordings/{s.uid}/latest").status_code == 403
    assert s.post("/api/recordings/delete", json={}).status_code == 200 and s.get("/api/recordings/first/audio").status_code == 404


def test_progress_numbers():
    c = user()
    ev = lambda kind, ref="", **d: c.post("/api/events", json={"kind": kind, "ref": ref, "data": d})
    ev("practice", seconds=99999)
    p = c.get("/api/progress").json()
    assert p["streak"] == 0 and p["practice_seconds"] == 1800 and p["band"] is None
    ev("speaking", "part1:music", pauses=9, seconds=60), ev("speaking", "part1:home", pauses=3, seconds=60)
    ev("general", "shopping", step=1), ev("general", "shopping", step=3)
    ev("checkin", "", confidence=2, scale=5), ev("checkin", "", confidence=4, scale=5)
    with db.connect() as con:
        for marks in ({"fluency": "5.5", "lexical": "5.5", "grammar": "5"}, {"fluency": "6", "lexical": "6", "grammar": "6"}):
            db.log(con, c.uid, "score", "part1:music", marks)
    p = c.get("/api/progress").json()
    assert (p["pauses"]["first"], p["pauses"]["last"]) == (9, 3) and p["confidence"]["last"] == 4 and p["general_steps"] == {"shopping": [1, 3]}
    assert (p["band"]["first"], p["band"]["last"], p["latest"]["score"]["part1:music"]["band"]) == ("5.5", "6.0", "6.0")
    assert next(w for w in p["week"] if w["kind"] == "topic")["done"] == 3 and p["streak"] == 1


def test_ai_partner_fix(monkeypatch):
    c = user()

    async def fake(path, **kw):
        return {"choices": [{"message": {"content": json.dumps({"reply": "Nice!", "fix": {"quote": "he teached me", "fix": "he taught me", "topic": "past-perfect"}})}}]}
    monkeypatch.setattr(config, "OPENAI_API_KEY", "test")
    monkeypatch.setattr(ai, "_post", fake)
    r = c.post("/api/ai/partner", json={"topic": "Food", "history": [{"who": "learner", "text": "he teached me"}]})
    assert r.json()["fix"]["fix"] == "he taught me" and c.get("/api/srs/grammar").json()[0]["key"] == "past-perfect"


def test_bad_event_data_is_harmless():
    c, m = user(), user("mentor")
    for d in ({"seconds": "x"}, {"seconds": [1]}, {"seconds": -5}, {"seconds": 10**12}, {"step": "a"}):
        for kind in ("speaking", "learn", "general", "checkin"):
            assert c.post("/api/events", json={"kind": kind, "ref": "r", "data": d}).status_code == 200
    assert c.post("/api/events", content='{"kind":"speaking","ref":"r","data":{"seconds":NaN}}', headers={"content-type": "application/json"}).status_code in (200, 422)
    assert c.get("/api/progress").status_code == 200 and m.get("/api/mentor/students").status_code == 200


def test_passwords():
    s, m, other = user(), user("mentor"), user()
    email = s.get("/api/me").json()["email"]
    log_in = lambda pw: TestClient(app).post("/api/auth/login", json={"email": email, "password": pw}).status_code
    assert s.post("/api/auth/password", json={"old": "nope", "new": "password2"}).status_code == 403
    assert s.post("/api/auth/password", json={"old": "password1", "new": "password2"}).status_code == 200
    assert s.get("/api/me").status_code == 200 and log_in("password1") == 401 and log_in("password2") == 200
    assert other.post(f"/api/mentor/students/{s.uid}/password", json={}).status_code == 403
    assert m.post(f"/api/mentor/students/{m.uid}/password", json={}).status_code == 404
    temp = m.post(f"/api/mentor/students/{s.uid}/password", json={}).json()["password"]
    assert s.get("/api/me").status_code == 401 and log_in(temp) == 200


def test_pronunciation(monkeypatch):
    c, broken = user(), []

    async def fake(path, **kw):
        if "tools" in kw["json"]:
            if broken:
                raise HTTPException(502, "down")
            args = {"score": "7", "comment": "Yaxshi", "words": [{"word": "world", "tip": "r"}]}
            return {"choices": [{"message": {"tool_calls": [{"function": {"arguments": json.dumps(args)}}]}}]}
        crit = {"score": "6", "comment": "x"}
        return {"choices": [{"message": {"content": json.dumps({"fluency": crit, "lexical": crit, "grammar": crit, "summary": "s", "upgrades": [], "errors": []})}}]}
    monkeypatch.setattr(config, "OPENAI_API_KEY", "test")
    monkeypatch.setattr(ai, "_post", fake)
    body = {"mode": "ielts", "ref": "part1:music", "turns": [{"question": "Q", "answer": "A"}], "wav": "UklGRg=="}
    assert c.post("/api/ai/evaluate", json=body).json()["pronunciation"]["score"] == "7"
    assert c.get("/api/progress").json()["band"]["last"] == "6.5"  # 6.25 rounds up, as IELTS does
    broken.append(1)
    r = c.post("/api/ai/evaluate", json=body)
    assert r.status_code == 200 and r.json()["pronunciation"] is None and r.json()["fluency"]["score"] == "6"


def test_report_closes_every_invite():
    a, b = user(), user()
    for c in (a, b):
        c.post("/api/partner/profile", json={"gender": "male", "level": "B1", "practise": "IELTS", "free": "morning", "visible": True})
    one, two, three = [a.post("/api/partner/invite", json={"to": b.uid, "topic": "x"}).json()["id"] for _ in range(3)]
    for i in (one, two):
        assert b.post(f"/api/partner/invites/{i}", json={"action": "accept"}).status_code == 200
    assert a.post(f"/api/partner/invites/{one}", json={"action": "report"}).status_code == 200
    assert {i["status"] for i in b.get("/api/partner/invites").json()} == {"closed"}
    assert b.post(f"/api/partner/invites/{three}", json={"action": "accept"}).status_code == 409


def test_structures_survive_ai_outage(monkeypatch):
    c, s = user(), content.DATA["structures"][0]

    async def down(*_, **__):
        raise HTTPException(502, "down")
    monkeypatch.setattr(config, "OPENAI_API_KEY", "test")
    monkeypatch.setattr(ai, "_post", down)
    r = c.post(f"/api/structures/{s['id']}/verify", json={"text": s["ex"][0][-1]})
    assert r.status_code == 200 and r.json()["ok"], r.text


def test_duplicate_email():
    c = user()
    r = c.post("/api/auth/register", json={"name": "Again", "email": f"u{n}@example.com", "password": "password1"})
    assert r.status_code == 409


def test_daily_question_and_xp():
    assert len(content.DATA["daily"]) >= 30 and all([len(d[k]) for k in ("uz", "s", "w")] == [1, 1, 3] for d in content.DATA["daily"])
    today = TestClient(app).get("/api/daily").json()  # visitors see it too
    c = user()
    send = lambda kind, ref, **data: c.post("/api/events", json={"kind": kind, "ref": ref, "data": data})
    r = send("daily", today["id"], seconds=40, words=50).json()
    assert r["xp"] == 30 and r["badges"] == ["Birinchi ovoz"] and r["level"] is None
    assert send("daily", today["id"], seconds=40).json()["xp"] == 0  # once a day
    other = next(d["id"] for d in content.DATA["daily"] if d["id"] not in (today["id"], main.daily_item(-1)["id"]))
    assert send("daily", other).status_code == 409
    assert send("speaking", "part1:music", seconds=600).json()["badges"] == ["Gapga usta"]
    assert [send("speaking", f"part1:{i}").json()["level"] for i in range(3)] == [None, None, 2]
    g = c.get("/api/progress").json()["game"]
    assert (g["xp"], g["level"], g["from"], g["next"], g["daily_done"]) == (110, 2, 100, 300, True)
    assert send("practice", "", seconds=60).json() == {"ok": True}
    assert TestClient(app).get("/api/daily").json()["answered"] >= 1


def test_streak_badge_keeps_the_best_run():
    c, now = user(), time.time()
    with db.connect() as con:
        for ago in (20, 19, 18, 5):
            con.execute("INSERT INTO events(user_id,kind,ref,data,ts) VALUES(?,'speaking','talk','{}',?)", (c.uid, now - ago * db.DAY))
    b = {x["id"]: x for x in c.get("/api/progress").json()["game"]["badges"]}
    assert b["streak3"]["have"] and (b["streak7"]["now"], b["streak7"]["have"]) == (3, False)


def test_classes():
    teacher, a, b, outsider = user(), user(), user(), user()
    cid = teacher.post("/api/classes", json={"name": "9-A"}).json()["id"]
    page = teacher.get(f"/api/classes/{cid}").json()
    code = page["code"]
    assert page["mine"] and page["board"] == [] and not page["public"]
    assert TestClient(app).get(f"/api/classes/code/{code.lower()}").json()["name"] == "9-A"
    assert TestClient(app).get("/api/classes/code/NOSUCH11").status_code == 404
    assert a.post("/api/classes/join", json={"code": "NOSUCH11"}).status_code == 404
    for c in (a, a, b):
        assert c.post("/api/classes/join", json={"code": code}).json() == {"id": cid}
    a.post("/api/events", json={"kind": "speaking", "ref": "part1:music", "data": {"seconds": 120}})
    seen = a.get(f"/api/classes/{cid}").json()
    assert [(r["id"], r["xp"]) for r in seen["board"]] == [(a.uid, 20), (b.uid, 0)]
    assert set(seen["board"][0]) == {"id", "name", "xp", "me"} and "code" not in seen  # classmates see names and XP only
    full = teacher.get(f"/api/classes/{cid}").json()["board"][0]
    assert (full["minutes"], full["streak"], full["daily"]) == (2, 1, False) and "email" not in full
    # strangers and ordinary members cannot manage the class
    assert outsider.get(f"/api/classes/{cid}").status_code == 404
    for who in (outsider, a):
        for path, body in (("", {"name": "Hacked"}), ("/remove", {"user": b.uid}), ("/delete", {})):
            assert who.post(f"/api/classes/{cid}{path}", json=body).status_code == 404
    assert teacher.get(f"/api/mentor/recordings/{a.uid}/first").status_code == 403  # owning a class does not make a mentor
    assert a.post(f"/api/classes/{cid}/remove", json={"user": a.uid}).status_code == 200 and a.get("/api/classes").json() == []
    assert teacher.post(f"/api/classes/{cid}/remove", json={"user": b.uid}).status_code == 200
    assert user("admin").post(f"/api/classes/{cid}/delete", json={}).status_code == 200 and teacher.get("/api/classes").json() == []


def test_league():
    teacher, team = user(), [user() for _ in range(3)]
    cid = teacher.post("/api/classes", json={"name": "Liga"}).json()["id"]
    code = teacher.get(f"/api/classes/{cid}").json()["code"]
    listed = lambda: [r for r in teacher.get("/api/league").json() if r["id"] == cid]
    teacher.post(f"/api/classes/{cid}", json={"public": True})
    for i, c in enumerate(team):
        assert listed() == []  # too small
        c.post("/api/classes/join", json={"code": code})
    for i in range(15):
        team[0].post("/api/events", json={"kind": "speaking", "ref": f"part1:x{i}"})
    row = listed()[0]
    assert row["xp"] == round(main.DAY_CAP / 3) and row["me"] and set(row) == {"id", "name", "size", "xp", "place", "me"}
    with db.connect() as con:  # last week does not count
        con.execute("UPDATE events SET ts=ts-7*86400 WHERE user_id=?", (team[0].uid,))
    assert listed()[0]["xp"] == 0
    teacher.post(f"/api/classes/{cid}", json={"public": False})
    assert listed() == []


def test_telegram_bot(monkeypatch):
    c, sent, blocked = user(), [], set()
    assert c.get("/api/telegram").json() == {"on": False, "linked": False} and c.post("/api/telegram/link", json={}).status_code == 503

    async def call(method, **p):
        if p.get("chat_id") in blocked:
            raise telegram.Refused(403)
        sent.append((p["chat_id"], p["text"]))
    monkeypatch.setattr(telegram, "call", call)
    monkeypatch.setitem(telegram.state, "name", "test_bot")
    say = lambda chat, t, kind="private": asyncio.run(telegram.handle({"message": {"chat": {"id": chat, "type": kind}, "text": t}}, main.daily_item, main.day_of))
    code = c.post("/api/telegram/link", json={}).json()["url"].split("start=")[1]
    say(1, f"/start {code}"), say(2, f"/start {code}"), say(3, "/start", "group")  # a code works once; groups are ignored
    with db.connect() as con:
        assert [tuple(r) for r in con.execute("SELECT chat,user_id FROM telegram ORDER BY chat")] == [(1, c.uid), (2, None)]
    assert c.get("/api/telegram").json() == {"on": True, "linked": True}
    evening = (main.day_of(time.time()) + 1) * db.DAY + 14 * 3600  # 19:00 in Tashkent tomorrow
    run = lambda now: asyncio.run(telegram.remind(main.daily_item, main.day_of, now))
    assert run(evening - 10 * 3600) == 0 and run(evening) == 2 and run(evening) == 0  # evenings only, once a day
    with db.connect() as con:
        con.execute("INSERT INTO events(user_id,kind,ref,data,ts) VALUES(?,'daily','x','{}',?)", (c.uid, evening + db.DAY - 3600))
    blocked.add(2)
    assert run(evening + db.DAY) == 0  # one has answered already, the other blocked the bot
    with db.connect() as con:
        assert [r["chat"] for r in con.execute("SELECT chat FROM telegram")] == [1]
    say(1, "/stop")
    assert c.get("/api/telegram").json()["linked"] is False


def test_telegram_loop_starts_and_survives_errors(monkeypatch):
    monkeypatch.setattr(config, "TELEGRAM_TOKEN", "t")
    seen, real = [], asyncio.sleep

    async def call(method, **p):
        seen.append(method)
        if method == "getMe":
            return {"username": "loop_bot"}
        if method == "getUpdates":
            if seen.count("getUpdates") == 1:
                raise RuntimeError("network")
            if p["offset"] == 0:
                return [{"update_id": 7, "message": {"chat": {"id": 9, "type": "private"}, "text": "/savol"}}]
            assert p["offset"] == 8
            await real(30)
    monkeypatch.setattr(telegram, "call", call)
    monkeypatch.setattr(telegram.asyncio, "sleep", lambda s: real(0))
    monkeypatch.setattr(telegram, "reminders", lambda *a: real(30))

    async def go():
        t = asyncio.create_task(telegram.run(main.daily_item, main.day_of))
        for _ in range(50):
            await real(0.01)
        assert telegram.state["name"] == "loop_bot" and "sendMessage" in seen
        t.cancel()
    asyncio.run(go())


def test_every_track_has_lessons():
    tracks = {"ielts", "general", "multilevel", "public"}
    lessons = [set(v["for"][0][0].split()) if "for" in v else tracks for v in content.DATA["videos"]]
    assert all(t and t <= tracks for t in lessons) and set().union(*lessons) == tracks


def test_topic_content_is_complete():
    """A missing row or an answer key the site itself rejects would leave a learner stuck."""
    for t in content.DATA["multilevel"]:
        assert [len(t[k]) for k in ("uz", "p11", "pic", "p12", "p2", "topic", "pro", "con")] == [1, 3, 2, 3, 3, 1, 3, 3], t["id"]
    for t in content.DATA["general"]:
        assert [len(t[k]) for k in ("uz", "v", "e", "tr", "idiom", "q", "k")] == [1, 6, 4, 3, 3, 5, 2], t["id"]
        assert all(len(r) == n for k, n in (("v", 3), ("e", 2), ("tr", 2), ("idiom", 3)) for r in t[k]), t["id"]
        assert all("___" in q and a == a.lower() for q, a in t["e"]), t["id"]
        assert all(said_word(r[0], r[2]) for r in t["v"] + t["idiom"]), t["id"]


def test_admin():
    boss, teacher, c, other = user("admin"), user("mentor"), user(), user()
    for who in (teacher, c):
        assert who.get("/api/admin/users").status_code == 403
        for path in (f"users/{other.uid}", f"users/{other.uid}/delete", "videos/answer-shape"):
            assert who.post("/api/admin/" + path, json={}).status_code == 403
    assert boss.get("/api/mentor/students").status_code == 200
    mail = c.get("/api/me").json()["email"]
    assert [x["id"] for x in boss.get("/api/admin/users", params={"q": mail.upper()}).json()["users"]] == [c.uid]
    # block: signed out at once, cannot come back, invisible to partners
    for p in (c, other):
        p.post("/api/partner/profile", json={"gender": "male", "level": "B1", "practise": "IELTS", "free": "morning", "visible": True})
    seen = lambda: c.uid in [x["id"] for x in other.get("/api/partner/list").json()]
    login = lambda: TestClient(app).post("/api/auth/login", json={"email": mail, "password": "password1"}).status_code
    assert seen() and boss.post(f"/api/admin/users/{c.uid}", json={"blocked": True}).status_code == 200
    assert c.get("/api/me").status_code == 401 and login() == 403 and not seen()
    boss.post(f"/api/admin/users/{c.uid}", json={"blocked": False})
    assert login() == 200
    # roles; nobody becomes an admin here, and admins are out of reach
    assert boss.post(f"/api/admin/users/{other.uid}", json={"role": "mentor"}).status_code == 200
    assert other.get("/api/mentor/students").status_code == 200
    assert boss.post(f"/api/admin/users/{other.uid}", json={"role": "admin"}).status_code == 422
    assert boss.post(f"/api/mentor/students/{other.uid}/password", json={}).status_code == 200
    assert teacher.post(f"/api/mentor/students/{other.uid}/password", json={}).status_code == 404
    for path in (f"admin/users/{boss.uid}", f"admin/users/{boss.uid}/delete", f"mentor/students/{boss.uid}/password"):
        assert boss.post("/api/" + path, json={"blocked": True}).status_code == 403


def test_admin_delete_leaves_nothing():
    boss, a, b = user("admin"), user(), user()
    a.post("/api/recordings", files={"file": ("s", b"x", "audio/webm")}, data={"peaks": "1"})
    path = config.DATA_DIR / "recordings" / f"{a.uid}-first"
    assert path.exists()
    with db.connect() as con:
        con.execute("INSERT INTO ratings VALUES('del',?,?,1)", (b.uid, a.uid))
        con.execute("INSERT INTO reports(reporter,reported,invite,reason,ts) VALUES(?,?,'del','',0)", (a.uid, b.uid))
    assert boss.post(f"/api/admin/users/{a.uid}/delete", json={}).status_code == 200
    assert not path.exists() and a.get("/api/me").status_code == 401
    with db.connect() as con:
        assert not con.execute("SELECT 1 FROM ratings WHERE invite='del'").fetchone() and not con.execute("SELECT 1 FROM reports WHERE invite='del'").fetchone()
    assert boss.post(f"/api/admin/users/{a.uid}/delete", json={}).status_code == 404


def test_admin_videos():
    boss = user("admin")
    save = lambda url: boss.post("/api/admin/videos/filling-pauses", json={"url": url, "professor": "Prof. Karimova", "length": "8 daqiqa"})
    for url in ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s", "youtu.be/dQw4w9WgXcQ?si=a", "https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"):
        assert save(url).json() == {"url": "https://youtu.be/dQw4w9WgXcQ"}, url
    v = next(x for x in boss.get("/api/content/videos").json() if x["id"] == "filling-pauses")
    assert v["url"] == [["https://youtu.be/dQw4w9WgXcQ"]] and v["meta"] == ["Prof. Karimova", "8 daqiqa", "Majburiy"]
    for url in ("javascript:alert(1)", "http://example.com/a.mp4", "https://evil.example/?u=youtu.be/dQw4w9WgXcQ", "hello"):
        assert save(url).status_code == 422, url
    assert save("https://cdn.example.com/a.mp4").status_code == 200 and save("").json() == {"url": ""}
    assert boss.post("/api/admin/videos/none", json={}).status_code == 404


def test_old_database_gets_new_column(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    db.init()
    with db.connect() as con:
        con.execute("ALTER TABLE users DROP COLUMN blocked")
        con.execute("ALTER TABLE users DROP COLUMN age")
        con.execute("ALTER TABLE users DROP COLUMN source")
        con.execute("INSERT INTO users(email,name,pw,created) VALUES('old@example.com','Old','x',0)")
    db.init()
    db.init()
    with db.connect() as con:
        assert tuple(con.execute("SELECT blocked, age, source FROM users").fetchone()) == (0, "", "")


VOICE = {"files": {"file": ("s", b"x", "audio/webm")}, "data": {"peaks": "1"}}
PROFILE = {"gender": "male", "level": "B1", "practise": "IELTS", "free": "morning", "visible": True}


def test_under_age_child_needs_a_guardian():
    body = {"name": "Kid", "email": "kid-consent@example.com", "password": "password1", "age": "kid"}
    c = TestClient(app)
    assert c.post("/api/auth/register", json=body).status_code == 422 and c.get("/api/me").status_code == 401
    assert c.post("/api/auth/register", json={**body, "guardian": True}).json()["age"] == "kid"
    assert c.post("/api/age", json={"age": "adult"}).status_code == 409  # a child cannot grow up by a request


@pytest.mark.parametrize("age", ["kid", "teen"])
def test_under_age_no_strangers_and_no_stored_voice(age):
    grown, young = user(), user(age=age)
    assert grown.post("/api/partner/profile", json=PROFILE).status_code == 200
    with db.connect() as con:  # even with rows left from an earlier age
        con.execute("INSERT INTO partners VALUES(?,?,1)", (young.uid, json.dumps({**PROFILE, "speak_with": "anyone", "about": ""})))
        con.execute("INSERT INTO invites VALUES(?,?,?,'x','accepted',?)", (f"inv-{age}", grown.uid, young.uid, time.time()))
    assert young.uid not in [p["id"] for p in grown.get("/api/partner/list").json()]
    assert grown.post("/api/partner/invite", json={"to": young.uid, "topic": "x"}).status_code == 404
    for path in ("profile", "list", "invites", "ice"):
        assert young.get("/api/partner/" + path).status_code == 403
    assert young.post("/api/partner/profile", json=PROFILE).status_code == 403
    assert young.post("/api/partner/invite", json={"to": grown.uid, "topic": "x"}).status_code == 403
    assert young.post(f"/api/partner/invites/inv-{age}", json={"action": "accept"}).status_code == 403
    with pytest.raises(Exception):
        with young.websocket_connect(f"/ws/room/inv-{age}", headers={"origin": "http://testserver"}):
            pass
    assert young.post("/api/recordings", **VOICE).json() == {"which": None} and young.get("/api/recordings").json() == {}
    assert not (config.DATA_DIR / "recordings" / f"{young.uid}-first").exists()


def test_under_age_child_has_no_ai_mentor_or_telegram(monkeypatch):
    kid, teacher = user(age="kid"), user("mentor")
    monkeypatch.setattr(config, "OPENAI_API_KEY", "x")
    monkeypatch.setitem(telegram.state, "name", "bot")
    assert user().get("/api/me").json()["ai"] is True and kid.get("/api/me").json()["ai"] is False
    assert kid.post("/api/ai/transcribe", files=VOICE["files"]).status_code == 403
    called = []
    monkeypatch.setattr(ai, "check_structure", lambda *a: called.append(a))
    sid = content.DATA["structures"][0]
    assert kid.post(f"/api/structures/{sid['id']}/verify", json={"text": sid["ex"][0][1]}).status_code == 200 and not called
    assert kid.post("/api/telegram/link", json={}).status_code == 403 and kid.get("/api/telegram").json()["on"] is False
    assert kid.uid not in [s["id"] for s in teacher.get("/api/mentor/students").json()]
    assert teacher.post(f"/api/mentor/messages/{kid.uid}", json={"text": "hi"}).status_code == 404
    assert kid.post("/api/messages", json={"text": "hi"}).status_code == 403 and kid.post("/api/classes", json={"name": "Mine"}).status_code == 403


def test_kids_games():
    kid = user(age="kid")
    send = lambda ref: kid.post("/api/events", json={"kind": "kids", "ref": ref})
    assert send("animals:say").json()["xp"] == 10 and send("animals:say").json()["xp"] == 0 and send("fruit:find").json()["xp"] == 10
    assert send("animals:hack").status_code == 404 and send("nowhere:say").status_code == 404
    assert set(kid.get("/api/progress").json()["latest"]["kids"]) == {"animals:say", "fruit:find"}
    assert len(content.DATA["kids"]) >= 10
    for w in content.DATA["kids"]:
        assert w["uz"] and w["meta"] and len(w["w"]) == 8 and len({x[1] for x in w["w"]}) == 8 and len(w["line"]) == 6 and all(len(x) == 3 for x in w["w"] + w["line"]), w["id"]


def test_under_age_child_shows_only_first_name_to_classmates():
    teacher, kid, other = user(), user(age="kid"), user()
    cid = teacher.post("/api/classes", json={"name": "Kids"}).json()["id"]
    code = teacher.get(f"/api/classes/{cid}").json()["code"]
    for c in (kid, other):
        c.post("/api/classes/join", json={"code": code})
    name = lambda c: next(r["name"] for r in c.get(f"/api/classes/{cid}").json()["board"] if r["id"] == kid.uid)
    assert " " not in name(other) and " " in name(teacher)


def test_age_is_stated_once_and_admin_corrects_it():
    boss, c = user("admin"), user(age=None)
    assert c.get("/api/me").json()["age"] == "" and c.get("/api/partner/list").status_code == 403
    assert c.post("/api/age", json={"age": "kid"}).status_code == 422
    assert c.post("/api/age", json={"age": "adult"}).status_code == 200 and c.post("/api/age", json={"age": "teen"}).status_code == 409
    c.post("/api/partner/profile", json=PROFILE)
    c.post("/api/recordings", **VOICE)
    path = config.DATA_DIR / "recordings" / f"{c.uid}-first"
    assert path.exists()
    assert boss.post(f"/api/admin/users/{c.uid}", json={"age": "teen"}).status_code == 200
    assert not path.exists() and c.get("/api/recordings").json() == {} and c.get("/api/partner/list").status_code == 403
    assert next(u for u in boss.get("/api/admin/users").json()["users"] if u["id"] == c.uid)["age"] == "teen"


def test_account_deletion_by_its_owner():
    c, boss = user(), user("admin")
    c.post("/api/recordings", **VOICE)
    path = config.DATA_DIR / "recordings" / f"{c.uid}-first"
    assert c.post("/api/auth/delete", json={"password": "wrong"}).status_code == 403 and path.exists()
    assert c.post("/api/auth/delete", json={"password": "password1"}).status_code == 200
    assert not path.exists() and c.get("/api/me").status_code == 401
    with db.connect() as con:
        assert not con.execute("SELECT 1 FROM users WHERE id=?", (c.uid,)).fetchone()
    assert boss.post("/api/auth/delete", json={"password": "password1"}).status_code == 403


def test_roles_and_twisters():
    assert len(content.DATA["twisters"]) >= 12 and all(t["uz"] and t["tip"] and t["meta"][0] in "123" for t in content.DATA["twisters"])
    for r in content.DATA["roles"]:
        assert len(r["w"]) == 6 and len(r["ask"]) == 5 and all(len(x) == 2 for x in r["w"] + r["ask"] + r["end"]) and r["scene"] and r["goal"] and len(r["meta"]) == 2, r["id"]
    c = user()
    send = lambda kind, ref: c.post("/api/events", json={"kind": kind, "ref": ref, "data": {"score": 90, "seconds": 5}})
    assert send("role", "detective").json()["xp"] == 20 and send("twister", "toy-boat").json()["xp"] == 10 and send("twister", "toy-boat").json()["xp"] == 0
    assert send("role", "nope").status_code == 404 and send("twister", "nope").status_code == 404
    assert c.get("/api/progress").json()["latest"]["twister"]["toy-boat"]["score"] == 90


def test_exam_plan():
    c, today = user(), main.date(1970, 1, 1) + main.timedelta(days=main.day_of(time.time()))
    put = lambda d, **k: c.post("/api/plan", json={"track": "ielts", "day": (today + main.timedelta(days=d)).isoformat(), "target": "7.0", **k}).status_code
    assert c.get("/api/plan").json() is None
    assert put(-1) == 422 and put(800) == 422 and put(30, track="general") == 422
    assert put(0) == 200 and put(30) == 200
    assert c.get("/api/plan").json() == {"track": "ielts", "day": (today + main.timedelta(days=30)).isoformat(), "target": "7.0"}
    assert user().get("/api/plan").json() is None
    assert c.post("/api/plan/delete", json={}).status_code == 200 and c.get("/api/plan").json() is None


def test_duels():
    a, b, kid = user(), user(), user(age="kid")
    did = a.post("/api/duels", json={"twister": "toy-boat", "score": 80, "seconds": 4}).json()["id"]
    assert a.post("/api/duels", json={"twister": "nope", "score": 80, "seconds": 4}).status_code == 404
    assert a.post("/api/duels", json={"twister": "toy-boat", "score": 101, "seconds": 4}).status_code == 422
    assert TestClient(app).get(f"/api/duels/{did}/preview").json() == {"by": a.get("/api/me").json()["name"].split()[0], "score": 80}
    assert TestClient(app).get(f"/api/duels/{did}").status_code == 401
    play = lambda c, s, t: c.post(f"/api/duels/{did}", json={"score": s, "seconds": t}).status_code
    board = lambda: [(r["score"], r["seconds"], r["me"]) for r in b.get(f"/api/duels/{did}").json()["board"]]
    assert play(b, 80, 3) == 200 and board() == [(80, 3, True), (80, 4, False)]
    assert play(b, 70, 1) == 200 and board()[0] == (80, 3, True)  # a worse try changes nothing
    assert play(a, 95, 9) == 200 and board()[0] == (95, 9, False)
    page = b.get(f"/api/duels/{did}").json()
    assert all(" " not in r["name"] and set(r) == {"name", "score", "seconds", "me"} for r in page["board"]) and not page["mine"]
    assert b.get("/api/duels").json()[0]["place"] == 2
    assert play(kid, 90, 2) == 403 and kid.get(f"/api/duels/{did}").status_code == 403 and kid.get("/api/duels").status_code == 403
    with db.connect() as con:
        con.execute("UPDATE duels SET created=? WHERE id=?", (time.time() - 15 * db.DAY, did))
    assert b.get(f"/api/duels/{did}").status_code == 404 and play(b, 99, 1) == 404 and b.get("/api/duels").json() == []


def test_public_pages(monkeypatch):
    c = TestClient(app)
    paths = [u.split("<")[0].removeprefix(config.SITE_URL) for u in c.get("/sitemap.xml").text.split("<loc>")[1:]]
    assert len(paths) == 3 + len(content.DATA["part1"]) + len(content.DATA["part2"])
    titles = set()
    for path in paths:
        r = c.get(path)
        assert r.status_code == 200 and r.text.count("<title>") == 1 and 'property="og:image"' in r.text and 'rel="canonical"' in r.text, path
        assert "noindex" not in r.text
        titles.add(r.text.split("<title>")[1].split("<")[0])
    assert len(titles) == len(paths)
    t = content.DATA["part1"][0]
    page = c.get(f"/savollar/part-1/{t['id']}").text
    assert t["q"][0][0] in page and f"/#/start/part1/{t['id']}" in page
    assert c.get("/savollar/part-1/nope").status_code == 404 and c.get("/savollar/part-9/weekends").status_code == 404
    assert "Disallow: /api/" in c.get("/robots.txt").text
    monkeypatch.setitem(t, "title", "<script>x</script>")
    assert "<script>" not in c.get(f"/savollar/part-1/{t['id']}").text


def test_shared_links_show_no_names():
    c = TestClient(app)
    r = c.get("/s/K7MPX2QA")
    assert "/#/join/K7MPX2QA" in r.text and "noindex" in r.text and 'http-equiv="refresh"' in r.text
    assert "/#/duel/ab_-12345678" in c.get("/d/ab_-12345678").text
    for bad in ("/d/%22%3E%3Cscript%3E", "/s/" + "a" * 21, "/s/a%3Bb"):
        assert c.get(bad, follow_redirects=False).status_code == 307


def test_manifest_and_images():
    c = TestClient(app)
    m = c.get("/manifest.json").json()
    assert all(c.get(i["src"]).headers["content-type"] == "image/png" for i in m["icons"]) and c.get("/img/og.png").status_code == 200


def test_admin_stats():
    boss = user("admin")
    now = boss.get("/api/admin/stats").json()
    fresh, back, gone, kid = user(), user(), user(), user(age="kid")
    r = TestClient(app).post("/api/auth/register", json={"name": "S", "email": "source@example.com", "password": "password1", "age": "teen", "source": "duel"})
    assert r.status_code == 200
    with db.connect() as con:
        old = time.time() - 9 * db.DAY
        con.execute("UPDATE users SET created=? WHERE id IN (?,?)", (old, back.uid, gone.uid))
        for uid, ts in ((back.uid, old), (back.uid, old + 2 * db.DAY), (gone.uid, old), (fresh.uid, time.time()), (boss.uid, time.time())):
            con.execute("INSERT INTO events(user_id,kind,ref,data,ts) VALUES(?,'twister','toy-boat','{}',?)", (uid, ts))
    s = boss.get("/api/admin/stats").json()
    more = lambda f: f(s) - f(now)
    assert more(lambda x: x["total"]) == 5 and more(lambda x: x["new7"]) == 3 and more(lambda x: x["today"]) == 1 and more(lambda x: x["active30"]) == 3
    assert more(lambda x: sum(w["ready"] for w in x["weeks"])) == 2 and more(lambda x: sum(w["back"] for w in x["weeks"])) == 1
    assert more(lambda x: x["sources"].get("duel", 0)) == 1 and more(lambda x: x["ages"].get("kid", 0)) == 1
    assert len(s["daily"]) == 14 and s["daily"][-1]["n"] == s["today"] and "name" not in json.dumps(s)
    assert fresh.get("/api/admin/stats").status_code == 403 and TestClient(app).get("/api/admin/stats").status_code == 401


def test_every_emoji_has_a_picture():
    used = {x[1] for w in content.DATA["kids"] for x in w["w"] + w["line"]} | {x["meta"][0] for n in ("kids", "roles") for x in content.DATA[n]} | set("🦊🏆⭐💬🔊🎤✋👂📖")
    missing = [e for e in used if not (config.ROOT / "frontend/img/e" / ("-".join(f"{ord(c):x}" for c in e if c != "\ufe0f") + ".webp")).exists()]
    assert not missing, "run: python tools/emoji.py"


def test_every_word_has_a_photo_with_its_source():
    drawn = re.search(r"DRAWN = '(.+?)'", (config.ROOT / "frontend/js/views/kids.js").read_text(encoding="utf-8"))[1].split()
    folder = config.ROOT / "frontend/img/p"
    used = {x[1] for w in content.DATA["kids"] for x in w["w"] + w["line"]} | {w["meta"][0] for w in content.DATA["kids"]} | {"🦊"}
    names = {"-".join(f"{ord(c):x}" for c in e if c != "\ufe0f") + ".webp" for e in used if e not in drawn}
    listed = {line.split()[0] for line in (folder / "SOURCES.txt").read_text(encoding="utf-8").splitlines() if ".webp " in line}
    assert names == listed == {f.name for f in folder.glob("*.webp")}
