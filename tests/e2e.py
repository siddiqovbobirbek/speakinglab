"""Browser check in real Chrome with a fake microphone and a scripted speech recogniser.
Run: python tests/e2e.py [screenshot folder]   (needs: pip install playwright, and Chrome installed)"""
import asyncio
import base64
import io
import json
import os
import pathlib
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import urllib.request
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.async_api import async_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = tempfile.mkdtemp()
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
MOCK = """
window.__say = 'I like it because it is useful';
window.SpeechRecognition = window.webkitSpeechRecognition = class {
  start() { this.t = setTimeout(() => { const r = [{ transcript: window.__say }]; r.isFinal = true; this.onresult?.({ resultIndex: 0, results: [r] }); }, 150); }
  stop() { setTimeout(() => this.onend?.(), 20); } abort() { clearTimeout(this.t); } };
speechSynthesis.speak = u => setTimeout(() => u.onend?.(), 60);
"""
PAGES = ["home", "daily", "videos", "videos/speaking-anxiety", "topics", "topics/part2", "topics/part3", "topics/mock", "start/part1/weekends", "start/part2/useful-object", "start/part3/useful-object", "start/multilevel/set-1", "start/mock/full",
         "prepare/part1/weekends", "prepare/part2/useful-object", "prepare/part3/useful-object", "general/friends-family", *[f"general/friends-family/{i}" for i in range(1, 9)], "public/hook", "talk", "talk/own", "partner", "partner/room/none",
         "structures", "structures/public", "structures/due", "grammar", "grammar/general", "grammar/comparatives", "shadowing", "shadowing/British", "shadowing/silence", "vocab", "mind", "mind/confidence", "mind/box-breathing", "growth", "classes", "play", "role/detective", "twister/toy-boat", "plan", "kids", "kids/animals", "kids/family/story", "parents", "account", "exam/part1/teachers"]
SHOW = {"play", "role/detective", "twister/toy-boat", "plan", "kids", "kids/animals", "parents", "account", "home", "daily", "classes", "videos", "topics", "start/part1/weekends", "prepare/part1/weekends", "general/friends-family", "talk", "structures", "grammar", "shadowing/silence", "vocab", "mind", "growth", "partner", "topics/mock"}


errors = []
SPOKEN = "If I will have time I would rather travel"


class FakeOpenAI(BaseHTTPRequestHandler):
    """Answers in the shape the real API documents, so every AI screen runs in the browser without a key."""
    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path.endswith("/audio/transcriptions"):
            assert b"gpt-transcribe" in raw
            return self.reply({"text": SPOKEN})
        q = json.loads(raw)
        if "tools" in q:
            wav = base64.b64decode(q["messages"][1]["content"][0]["input_audio"]["data"])
            with wave.open(io.BytesIO(wav)) as w:
                assert (w.getframerate(), w.getnchannels()) == (16000, 1) and w.getnframes() > 16000
            args = {"score": "6.5", "comment": "Tushunarli gapiryapsan.", "words": [{"word": "rather", "tip": "th tovushi"}]}
            return self.reply({"choices": [{"message": {"tool_calls": [{"function": {"arguments": json.dumps(args)}}]}}]})
        keys = set(q["response_format"]["json_schema"]["schema"]["properties"])
        crit = {"score": "6", "comment": "Yaxshi."}
        out = {"fluency": crit, "lexical": crit, "grammar": crit, "summary": "Fikring aniq.", "upgrades": [{"index": 0, "text": "If I had time, I'd travel."}],
               "errors": [{"quote": "If I will have", "fix": "If I had", "why": "Xayoliy holat.", "topic": "conditionals"}]} if "fluency" in keys else \
            {"reply": "Nice! Where would you go?", "fix": {"quote": "If I will have", "fix": "If I had", "topic": "conditionals"}} if "reply" in keys else \
            {"items": [{"word": "reliable", "question": "Who do you trust most?"}]} if "items" in keys else {"ok": True, "feedback": "Zo‘r gap."} if "ok" in keys else {"question": "Why travel?"}
        self.reply({"choices": [{"message": {"content": json.dumps(out)}}]})

    def reply(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


async def person(browser, base, name, **ctx):
    c = await browser.new_context(base_url=base, permissions=["microphone"], **ctx)
    await c.add_init_script(MOCK)
    r = await c.request.post("/api/auth/register", data={"name": name, "email": f"{name.lower()}@example.com", "password": "password1", "age": "adult"})
    assert r.ok, await r.text()
    p = await c.new_page()
    p.set_default_timeout(12000)
    p.on("pageerror", lambda e: errors.append(f"{name} {p.url}: {e}"))
    p.on("console", lambda m: m.type == "error" and errors.append(f"{name} {p.url}: {m.text}"))
    await p.goto("/")
    await p.wait_for_selector(".page h1")
    return p


async def visit(p, path):
    await p.evaluate("h => { location.hash = h }", "#/" + path)
    await p.wait_for_function("() => !document.querySelector('.page')?.textContent.startsWith('Yuklanmoqda')")


async def sweep(browser, base, name, size):
    p = await person(browser, base, name, viewport=size)
    for t in ("Public Speaking", "Multilevel", "General", "IELTS"):
        await p.click(f".track button:has-text('{t}')")
        await visit(p, "topics")
        await p.wait_for_selector(".topic")
    await visit(p, "%E0%A4%A")
    await expect(p.locator(".page h1")).to_contain_text("Salom")
    for path in PAGES:
        await visit(p, path)
        await p.wait_for_selector(".page h1")
        w = await p.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
        assert w[0] <= w[1], f"{name} {path} overflows: {w}"
        assert not await p.locator(".page .note.bad").count(), path
        assert "undefined" not in await p.locator(".page").inner_text(), path
        if SHOTS and path in SHOW:
            await p.wait_for_timeout(250)
            await p.screenshot(path=SHOTS / f"{name}-{path.replace('/', '_')}.png")


async def guest_flow(browser, base):
    """A visitor answers the question of the day, signs up, and the answer is already in the new account."""
    c = await browser.new_context(base_url=base, permissions=["microphone"], viewport={"width": 390, "height": 844})
    await c.add_init_script(MOCK)
    p = await c.new_page()
    p.set_default_timeout(12000)
    p.on("pageerror", lambda e: errors.append(f"guest: {e}"))
    sent = []
    p.on("request", lambda r: r.method == "POST" and sent.append(r.url))
    await p.goto("/")
    await p.click("text=Ro‘yxatdan o‘tmasdan sinab ko‘r")
    await answer(p, "I would fly to the moon because it is quiet", root=".trial")
    await expect(p.locator(".trial")).to_contain_text("Zo‘r boshlanish!")
    assert not sent, sent  # nothing leaves the visitor's browser for our server
    if SHOTS:
        await p.screenshot(path=SHOTS / "guest.png", full_page=True)
    await p.click("text=Hisob ochish")
    for field, value in (("Isming", "Mehmon"), ("Email", "guest@example.com"), ("Parol", "password1")):
        await p.get_by_label(field).fill(value)
    await p.get_by_label("Yoshing").select_option("adult")
    await p.locator("form button.go").click()
    await expect(p.locator(".page h1")).to_contain_text("Salom, Mehmon")
    await expect(p.locator(".page")).to_contain_text("30 / 100 XP")
    await expect(p.locator("a.daily")).to_contain_text("bugun javob berding")
    await visit(p, "daily")
    await answer(p, "I would fly to the moon because it is quiet")
    await expect(p.locator(".page")).to_contain_text("Natijang")
    await visit(p, "growth")
    await expect(p.locator(".badge.on")).to_have_count(1)


async def class_flow(browser, base):
    """A teacher opens a class; a new learner follows the invitation, signs up, joins, practises and shows up in the table."""
    t = await person(browser, base, "Dilnoza")
    await visit(t, "classes")
    await t.get_by_label("Sinf nomi").fill("9-A sinf")
    await t.click("form button:has-text('Sinf ochish')")
    code = await t.locator(".code").inner_text()
    c = await browser.new_context(base_url=base, permissions=["microphone"], viewport={"width": 390, "height": 844})
    await c.add_init_script(MOCK)
    p = await c.new_page()
    p.set_default_timeout(12000)
    p.on("pageerror", lambda e: errors.append(f"class: {e}"))
    await p.goto(f"/s/{code}")  # the link with a preview passes people on
    await expect(p.locator("form .note").first).to_contain_text("Dilnoza seni “9-A sinf” sinfiga taklif qildi")
    for field, value in (("Isming", "Lola"), ("Email", "lola@example.com"), ("Parol", "password1")):
        await p.get_by_label(field).fill(value)
    await p.get_by_label("Yoshing").select_option("adult")
    await p.locator("form button.go").click()
    await p.click("text=Sinfga qo‘shilish")
    await expect(p.locator(".rank")).to_contain_text("Lola (sen)")
    await visit(p, "daily")
    await answer(p, "I would fly to the moon because it is quiet")
    await expect(p.locator(".page")).to_contain_text("Natijang")
    await t.reload()
    await expect(t.locator(".rank")).to_contain_text("30 XP")
    await expect(t.locator(".rank")).to_contain_text("Bugungi savolga javob berdi")
    if SHOTS:
        await t.screenshot(path=SHOTS / "class.png")
        await visit(p, "classes")
        await p.locator(".page a:has-text('Ochish')").click()
        await p.wait_for_selector(".rank")
        await p.screenshot(path=SHOTS / "class-phone.png")
    await t.click("text=Sinflar ligasida ko‘rsatish")
    await expect(t.locator("#toast")).to_contain_text("ligaga qo‘shildi")
    await t.click("text=Chiqarish")
    await t.click("text=Rostdanmi?")
    await expect(t.locator(".page")).to_contain_text("Hali hech kim qo‘shilmagan")


async def kids_flow(browser, base):
    """A parent opens a child's account; the child plays all three games and never meets the rest of the site. No voice leaves the browser."""
    c = await browser.new_context(base_url=base, permissions=["microphone"], viewport={"width": 390, "height": 844})
    await c.add_init_script(MOCK + "window.SpeechRecognition = window.webkitSpeechRecognition = class { constructor() { throw new Error('a child must not reach speech recognition'); } };")
    p = await c.new_page()
    p.set_default_timeout(15000)
    p.on("pageerror", lambda e: errors.append(f"kids: {e}"))
    sent = []
    p.on("request", lambda r: r.method == "POST" and sent.append(r.url.split("/api/")[-1]))
    await p.goto("/")
    await p.click("text=Ota-onalar uchun")
    await expect(p.locator(".page h1")).to_contain_text("Ota-onalar uchun")
    await p.go_back()
    await p.click("text=Yangi hisob ochish")
    for field, value in (("Isming", "Ali"), ("Email", "ali@example.com"), ("Parol", "password1")):
        await p.get_by_label(field).fill(value)
    await p.get_by_label("Yoshing").select_option("kid")
    if SHOTS:
        await p.screenshot(path=SHOTS / "kids-signup.png", full_page=True)
    await p.locator("form button.go").click()
    assert not sent  # the browser stops the form until the parent agrees
    await p.get_by_label("Men bolaning ota-onasi").check()
    await p.locator("form button.go").click()
    await expect(p.locator(".page h1")).to_contain_text("Salom, Ali")
    assert await p.locator("a.nav").count() == 3 and not await p.locator(".track").count()
    for closed in ("partner", "talk", "topics", "growth", "admin"):
        await visit(p, closed)
        await expect(p.locator(".fox")).to_be_visible()
    if SHOTS:
        await p.wait_for_timeout(200)
        await p.screenshot(path=SHOTS / "kids-home.png")
    await visit(p, "kids/animals/find")
    await p.click("text=Boshlash")
    names = await p.evaluate("async () => (await (await fetch('/api/content/kids')).json())[0].w.map(w => [w[0], w[2]])")
    await p.evaluate("() => { const say = speechSynthesis.speak; speechSynthesis.speak = u => { window.__word = u.text; say(u); } }")
    await p.click("text=Eshitish")
    for i in range(8):
        await expect(p.locator(".kdots")).to_have_attribute("aria-label", f"{i} / 8")
        await p.wait_for_function("n => n.some(w => w[0] === window.__word)", arg=names)
        right = dict(names)[await p.evaluate("window.__word")]
        if i == 0:
            wrong = p.locator(f".choice:not([aria-label='{right}'])").first
            await wrong.click()
            await expect(p.locator(".kstage")).to_contain_text("Yana qidir!")
            await p.wait_for_timeout(300)
            if SHOTS:
                await p.screenshot(path=SHOTS / "kids-find.png")
        await p.evaluate("window.__word = ''")
        await p.locator(f".choice[aria-label='{right}']").click()
    await expect(p.locator(".kstage")).to_contain_text("yulduzing yondi")
    await visit(p, "kids/animals/say")
    await p.click("text=Boshlash")
    await p.click("text=Aytaman")
    await p.wait_for_timeout(900)
    if SHOTS:
        await p.screenshot(path=SHOTS / "kids-say.png")
    await p.click("text=Aytdim")
    await p.click("text=Keyingisi")
    await expect(p.locator(".kdots")).to_have_attribute("aria-label", "1 / 8")
    await p.evaluate("() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('no microphone')) }")
    await visit(p, "kids/animals/story")
    await p.click("text=Boshlash")
    for i in range(6):
        await expect(p.locator(".kdots")).to_have_attribute("aria-label", f"{i} / 6")
        await p.click("text=Aytaman")
        await p.click("text=Aytdim!")
    await expect(p.locator(".kstage")).to_contain_text("yulduzing yondi")
    if SHOTS:
        await p.wait_for_timeout(700)
        await p.screenshot(path=SHOTS / "kids-done.png")
    await visit(p, "kids")
    await expect(p.locator(".kid").first.locator(".kstar.on")).to_have_count(2)
    await visit(p, "classes")
    await expect(p.locator(".page")).not_to_contain_text("Sinf ochish")
    assert set(sent) <= {"auth/register", "events"}, sent
    await visit(p, "account")
    await p.get_by_label("Parolni yozib tasdiqla").fill("password1")
    await p.click("text=Hisobni o‘chirish >> nth=-1")
    await p.click("text=Ha, butunlay o‘chirilsin")
    await expect(p.locator("#toast")).to_contain_text("o‘chirildi")
    await expect(p.locator(".auth")).to_be_visible()


async def teen_flow(browser, base):
    """13-17: practice stays open, strangers do not, and the voice is not uploaded."""
    c = await browser.new_context(base_url=base, permissions=["microphone"])
    await c.add_init_script(MOCK)
    assert (await c.request.post("/api/auth/register", data={"name": "Teen", "email": "teen@example.com", "password": "password1", "age": "teen"})).ok
    p = await c.new_page()
    p.set_default_timeout(12000)
    p.on("pageerror", lambda e: errors.append(f"teen: {e}"))
    sent = []
    p.on("request", lambda r: r.method == "POST" and sent.append(r.url))
    await p.goto("/#/partner")
    await expect(p.locator(".page")).to_contain_text("faqat 18 yoshdan kattalar uchun")
    await visit(p, "daily")
    await answer(p, "I would fly to the moon because it is quiet")
    await expect(p.locator(".page")).to_contain_text("Natijang")
    await visit(p, "growth")
    await expect(p.locator(".page")).to_contain_text("ovozi serverda saqlanmaydi")
    assert not await p.locator(".voice").count() and not any("recordings" in u for u in sent)


async def play_flow(browser, base):
    """A role-play from start to end, then a twister challenge that a friend accepts by signing up."""
    p = await person(browser, base, "Botir")
    await visit(p, "role/detective")
    await p.click("text=Boshlash")
    for i in range(5):
        await expect(p.locator(".page")).to_contain_text(f"{i + 1} / 5")
        await answer(p, "The witness found a clue and the suspect stole it" if i == 0 else "I think he ran away")
    await expect(p.locator(".note.ok")).to_contain_text("Vazifa bajarildi: 3 ta")
    if SHOTS:
        await p.screenshot(path=SHOTS / "role-done.png", full_page=True)
    await visit(p, "twister/toy-boat")
    await answer(p, "toy boat toy boat")
    await expect(p.locator(".page")).to_contain_text("67%")
    await answer(p, "toy boat toy boat toy boat")
    await expect(p.locator(".page")).to_contain_text("Eng yaxshi natijang: 100%")
    await p.click("text=Bellashuv ochish")
    await expect(p.locator(".rank")).to_have_count(1)
    c = await browser.new_context(base_url=base, permissions=["microphone"], viewport={"width": 390, "height": 844})
    await c.add_init_script(MOCK)
    f = await c.new_page()
    f.set_default_timeout(12000)
    f.on("pageerror", lambda e: errors.append(f"friend: {e}"))
    await f.goto("/d/" + p.url.split("/")[-1])
    await expect(f.locator("form .note").first).to_contain_text("Botir seni tez aytish bellashuviga chaqirdi. Natijasi: 100%")
    for field, value in (("Isming", "Nodir Aliyev"), ("Email", "nodir@example.com"), ("Parol", "password1")):
        await f.get_by_label(field).fill(value)
    await f.get_by_label("Yoshing").select_option("teen")
    await f.locator("form button.go").click()
    await expect(f.locator(".page h1")).to_contain_text("Botir seni")
    await answer(f, "toy boat toy")
    await expect(f.locator(".rank")).to_have_count(2)
    await expect(f.locator(".rank").nth(1)).to_contain_text("Nodir (sen)50%")
    if SHOTS:
        await f.screenshot(path=SHOTS / "duel-phone.png", full_page=True)
    await p.reload()
    await expect(p.locator(".page")).to_contain_text("Nodir")
    await expect(p.locator(".page")).not_to_contain_text("Aliyev")
    await visit(p, "growth")
    await p.click("text=Kartani yasash")
    await p.wait_for_selector(".share canvas")
    async with p.expect_download() as d:
        await p.click("text=Ulashish yoki yuklab olish")
    got = await d.value
    assert got.suggested_filename == "speaking-lab.png"
    if SHOTS:
        await got.save_as(SHOTS / "share.png")


async def plan_flow(browser, base):
    p = await person(browser, base, "Reja", viewport={"width": 390, "height": 844})
    day = lambda n: p.evaluate("n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }", n)
    await visit(p, "plan")
    await p.get_by_label("Sana").fill(await day(40))
    await p.click("text=Reja tuzish")
    await expect(p.locator(".display")).to_have_text("40 kun qoldi")
    await expect(p.locator(".page")).to_contain_text("Poydevor")
    if SHOTS:
        await p.screenshot(path=SHOTS / "plan-phone.png", full_page=True)
    await visit(p, "daily")
    await answer(p, "I would fly to the moon because it is quiet")
    await expect(p.locator(".page")).to_contain_text("Natijang")
    await visit(p, "home")
    await expect(p.locator("li:has-text('Kunlik savol') .done")).to_have_text("Bajarildi")
    for n, name in ((14, "Kuchaytirish"), (3, "Yakuniy hafta"), (0, "Imtihon kuni")):
        await visit(p, "plan")
        await p.get_by_label("Sana").fill(await day(n))
        await p.click("text=Saqlash")
        await expect(p.locator(".page .dark")).to_contain_text(name)
        await visit(p, "home")
    await visit(p, "plan")
    await p.click("text=Rejani o‘chirish")
    await expect(p.locator(".page")).to_contain_text("Imtihoning qachon?")


async def visitor_flow(browser, base):
    """Somebody finds a question page through a search, opens the topic, signs up and lands in it. Every public page fits a phone."""
    c = await browser.new_context(base_url=base, permissions=["microphone"], viewport={"width": 390, "height": 844})
    await c.add_init_script(MOCK)
    p = await c.new_page()
    p.set_default_timeout(12000)
    p.on("pageerror", lambda e: errors.append(f"visitor: {e}"))
    p.on("console", lambda m: m.type == "error" and "401" not in m.text and errors.append(f"visitor {p.url}: {m.text}"))
    for i, path in enumerate(("/", "/savollar", "/tez-aytish", "/savollar/part-2/inspiring-person", "/savollar/part-1/weekends")):
        await p.goto(path)
        await p.wait_for_selector("h1")
        w = await p.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
        assert w[0] <= w[1], f"{path} overflows: {w}"
        if SHOTS:
            await p.wait_for_timeout(300)
            await p.screenshot(path=SHOTS / f"public-{i}.png", full_page=i == 0)
    await p.click("text=Shu mavzuda gapirish")
    for field, value in (("Isming", "Google"), ("Email", "search@example.com"), ("Parol", "password1")):
        await p.get_by_label(field).fill(value)
    await p.get_by_label("Yoshing").select_option("adult")
    await p.locator("form button.go").click()
    await expect(p.locator(".page h1")).to_contain_text("Dam olish kunlari")
    with sqlite3.connect(pathlib.Path(DATA) / "speakinglab.db", timeout=10) as con:
        got = con.execute("SELECT source FROM users WHERE email='search@example.com'").fetchone()
    con.close()
    assert got == ("topic",)
    if SHOTS:
        await p.set_viewport_size({"width": 1360, "height": 850})
        await p.goto("/savollar/part-1/weekends")
        await p.screenshot(path=SHOTS / "public-wide.png")


async def filter_flow(browser, base):
    """The track switch at the top changes every list it is meant to change, also from inside an open lesson or tab."""
    p = await person(browser, base, "Filter")
    lessons = await p.evaluate("async () => (await (await fetch('/api/content/videos')).json()).map(v => ({ id: v.id, tracks: v.for ? v.for[0][0].split(' ') : null }))")
    for label, track in (("General", "general"), ("Public Speaking", "public"), ("Multilevel", "multilevel"), ("IELTS", "ielts")):
        await visit(p, "videos/" + lessons[-1]["id"])
        await p.click(f".track button:has-text('{label}')")
        want = ["#/videos/" + v["id"] for v in lessons if not v["tracks"] or track in v["tracks"]]
        await expect(p.locator(".page .list a[href^='#/videos/']")).to_have_count(len(want))
        assert await p.locator(".page .list a[href^='#/videos/']").evaluate_all("a => a.map(x => x.getAttribute('href'))") == want
        for section, start in (("grammar", "grammar/general"), ("structures", "structures/public"), ("shadowing", "shadowing/all")):
            await visit(p, start)
            await p.click(f".track button:has-text('{label}')")
            shown = "IELTS" if track == "multilevel" and section != "structures" else label
            await expect(p.locator(".pills [aria-current]")).to_have_text(shown)


async def answer(p, text, begin=True, root=".page"):
    """Give one spoken answer in the first microphone panel on the page."""
    await p.evaluate("t => { window.__say = t }", text)
    box = p.locator(f"{root} .mic").first
    if begin:
        await box.locator("button.go:visible").click()
    await expect(box.locator(".live-text")).to_have_text(text)
    await p.wait_for_timeout(300)
    await box.locator("button:has-text('Tugatdim')").click()


async def exam_flow(browser, base):
    p = await person(browser, base, "Exam")
    await visit(p, "start/part1/weekends")
    for run in range(2):
        await p.click(".mic >> text=Start")
        for i in range(5):
            await expect(p.locator(".page")).to_contain_text(f"Savol {i + 1} / 5")
            await expect(p.locator(".mic.live .live-text")).to_have_text("I like it because it is useful")
            if i == 0:
                await p.wait_for_timeout(3200)  # one answer long enough to be kept as today's voice
            await p.click(".mic >> text=Tugatdim")
        await p.wait_for_selector("text=Avval va hozir" if run else "text=O‘lchangan ko‘rsatkichlar")
        assert await p.locator("audio").count() == 5
        if not run:
            await p.click("text=O‘rganishga o‘tish")
            await p.wait_for_selector("text=Namuna javob")
            await p.click("text=Qayta javob berish")
    if SHOTS:
        await p.screenshot(path=SHOTS / "result.png", full_page=True)
    await visit(p, "topics/part1")
    await expect(p.locator(".topic").first).to_contain_text("Javob berilgan")
    await visit(p, "growth")
    await expect(p.locator(".voice audio, .voice .wave")).to_have_count(2)
    await p.click(".voice >> text=Eshitish >> nth=1")
    await p.wait_for_function("() => document.querySelector('.page audio').currentTime > 0")
    await p.click("text=Savol yozish")
    await p.fill("textarea", "Pauzani qanday kamaytiraman?")
    await p.click("text=Yuborish")
    await p.wait_for_selector(".msg.me-m")
    if SHOTS:
        await p.screenshot(path=SHOTS / "growth-full.png", full_page=True)
    await visit(p, "start/part2/useful-object")
    await p.click(".mic >> text=Start")
    await p.click("text=Tayyorman")
    await p.wait_for_selector(".mic.live")
    await visit(p, "vocab")  # leaving mid-recording must release everything
    await expect(p.locator(".page")).to_contain_text("26 ta")


async def drill_flow(browser, base):
    p = await person(browser, base, "Drill")
    await visit(p, "structures/ielts")
    for text, sign in (("I like tea", ".note.warn"), ("I'd rather stay at home than go out", ".flip.done")):
        await p.evaluate("t => { window.__say = t }", text)  # before the click: recording starts at once
        await p.click("text=Ovozda gap tuzish")
        await answer(p, text, begin=False)
        await p.wait_for_selector(sign)
    await visit(p, "grammar/question-tags")
    await p.click("text=Ovozda mashqni boshlash")
    for i, t in enumerate(["It's cold isn't it", "You live here don't you", "She didn't come did she", "We have met haven't we", "You can swim can't you"]):
        await expect(p.locator(".page")).to_contain_text(f"Mashq {i + 1} / 5")
        await answer(p, t)
        await expect(p.locator(".note.ok")).to_contain_text("To‘g‘ri va tez")
        await p.locator(".note.ok ~ .row .go").click()
    await answer(p, "It's a lovely day, isn't it?")
    await expect(p.locator(".note.ok")).to_contain_text("o‘z-o‘zidan")
    await visit(p, "grammar/general")
    await expect(p.locator(".page")).to_contain_text("Ovozda 100% to‘g‘ri")
    await visit(p, "vocab")
    await p.click("text=Shu so‘zlar bilan gapirish")
    await answer(p, "I have a deadline and my colleague got a promotion")
    await expect(p.locator(".word.on")).to_have_count(3)
    await expect(p.locator(".note.ok")).to_contain_text("deadline")
    await p.click(".page >> text=Tugatish")
    await p.fill("textarea", "reliable, look forward to")
    await p.click("text=Savol tuzish")
    await expect(p.locator(".word")).to_have_count(2)


async def shadow_flow(browser, base):
    p = await person(browser, base, "Shadow")
    await visit(p, "shadowing/silence")
    await answer(p, "I used to be afraid")
    await p.click("text=Keyingi yozuvga")
    await expect(p.locator("#toast")).to_contain_text("4 martadan")
    # The fake microphone beeps without a break, so every turn runs to the 9 s cap: one turn is played for real, the rest are marked done.
    await p.locator("text=4 marta takrorlash").first.click()
    await expect(p.locator(".dots").first.locator(".on")).to_have_count(1, timeout=15000)
    await p.evaluate("() => document.querySelectorAll('.dots i').forEach(d => d.classList.add('on'))")
    await p.click("text=Keyingi yozuvga")
    await answer(p, await p.locator(".page .read").inner_text())
    await p.wait_for_selector("text=O‘sish: +")


async def talk_flow(browser, base):
    p = await person(browser, base, "Talk")
    await visit(p, "talk/daily")
    await answer(p, "I'd rather cook than eat out")
    await expect(p.locator(".msg")).to_have_count(3)
    await expect(p.locator(".page")).to_contain_text("1 ta")
    await visit(p, "general/shopping/8")
    await p.click("text=Mavzuni tugatish")
    await expect(p.locator(".step-card").nth(7)).to_contain_text("Bajarildi")
    await visit(p, "general/shopping/6")
    await answer(p, "That phone cost an arm and a leg")
    await p.wait_for_selector(".note.ok")
    await visit(p, "public/hook")
    await answer(p, "Imagine a world where nobody is afraid")
    await p.wait_for_selector("text=Natija")
    await visit(p, "mind")
    await p.click(".trust button >> nth=3")
    await expect(p.locator(".trust .on")).to_have_count(4)
    await visit(p, "videos/answer-shape")
    await p.fill("textarea", "Answer, reason, example.")
    await visit(p, "home")
    await visit(p, "videos/answer-shape")  # unfinished notes survive leaving the page
    await expect(p.locator("textarea")).to_have_value("Answer, reason, example.")
    await p.click("text=Darsni tugatdim")
    await p.wait_for_selector("text=Dars tugatilgan")
    await visit(p, "growth")
    await expect(p.locator(".page")).to_contain_text("4 / 5")
    await expect(p.locator(".page")).to_contain_text("1 / 2")


async def mentor_flow(browser, base):
    p = await person(browser, base, "Ustoz")
    with sqlite3.connect(pathlib.Path(DATA) / "speakinglab.db", timeout=10) as con:
        con.execute("UPDATE users SET role='mentor' WHERE email='ustoz@example.com'")
    con.close()
    await p.reload()
    await visit(p, "growth")
    await p.wait_for_selector("text=Topshiriq berish")
    await p.fill("textarea", "Yaxshi boshlading.")
    await p.click("text=Xabar yuborish")
    await p.wait_for_selector(".msg")
    await p.get_by_label("Topshiriq", exact=True).fill("Part 1: Music")
    await p.click("text=Topshirish")
    await expect(p.locator("#toast")).to_contain_text("yuborildi")
    if SHOTS:
        await p.screenshot(path=SHOTS / "mentor.png", full_page=True)


async def admin_flow(browser, base):
    p, victim = await person(browser, base, "Boshliq", viewport={"width": 390, "height": 844}), await person(browser, base, "Mehmon")
    assert not await victim.locator("a.nav:has-text('Boshqaruv')").count()
    with sqlite3.connect(pathlib.Path(DATA) / "speakinglab.db", timeout=10) as con:
        con.execute("UPDATE users SET role='admin' WHERE email='boshliq@example.com'")
    con.close()
    await p.reload()
    await p.click(".menu")
    await p.click("a.nav:has-text('Boshqaruv')")
    await p.get_by_label("Foydalanuvchini qidirish").fill("mehmon@")
    row = p.locator(".user")
    await expect(row).to_have_count(1)
    await expect(p.locator(".nums")).to_contain_text("o‘quvchi")
    if SHOTS:
        await p.screenshot(path=SHOTS / "stats-phone.png", full_page=True)
    await row.get_by_text("Mentor qilish").click()
    await expect(row).to_contain_text("Mentorlikdan olish")
    await row.get_by_text("Bloklash").click()
    await expect(row).to_contain_text("Bloklangan")
    lesson = p.locator("form", has_text="Hikoya aytish")
    await lesson.get_by_label("Video havolasi").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    await lesson.get_by_text("Saqlash").click()
    await expect(p.locator("#toast")).to_contain_text("Dars saqlandi")
    w = await p.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
    assert w[0] <= w[1], f"admin overflows: {w}"
    if SHOTS:
        await p.screenshot(path=SHOTS / "admin-phone.png")
        await p.set_viewport_size({"width": 1360, "height": 850})
        await p.screenshot(path=SHOTS / "admin.png")
    await row.get_by_text("O‘chirish").click()
    await row.get_by_text("Butunlay o‘chirilsinmi?").click()
    await expect(p.locator(".page")).to_contain_text("Hech kim topilmadi")
    await visit(p, "videos/telling-a-story")
    await expect(p.get_by_label("Videoni boshlash")).to_be_visible()


async def ai_flow(browser, base):
    p = await person(browser, base, "Aibek")
    await visit(p, "start/part3/useful-object")
    await p.click(".mic >> text=Start")
    for i in range(4):
        await expect(p.locator(".page")).to_contain_text(f"Savol {i + 1} / 4")
        await p.wait_for_selector(".mic.live")
        await p.wait_for_timeout(3300 if i == 0 else 400)
        await p.click(".mic >> text=Tugatdim")
    for text in ("Pronunciation", "6.5", "th tovushi", "Band 8.5 varianti", "Fikring aniq", "Xatolar"):
        await expect(p.locator(".page")).to_contain_text(text)
    if SHOTS:
        await p.screenshot(path=SHOTS / "ai-result.png", full_page=True)
    await visit(p, "topics/part3")
    await expect(p.locator(".page")).to_contain_text("Oxirgi ball: 6.0")
    await visit(p, "grammar/ielts")
    await expect(p.locator(".page")).to_contain_text("Nutqingdan 1 ta xato keldi")
    await visit(p, "talk")
    await expect(p.locator(".msg")).to_have_count(1)
    await p.click(".mic >> text=Gapirish")
    await p.wait_for_selector(".mic.live")
    await p.wait_for_timeout(400)
    await p.click(".mic >> text=Tugatdim")
    await expect(p.locator(".msg")).to_have_count(3)
    await expect(p.locator(".split")).to_contain_text("If I had")
    await visit(p, "structures/ielts")
    await p.click("text=Ovozda gap tuzish")
    await p.wait_for_selector(".mic.live")
    await p.wait_for_timeout(400)
    await p.click(".mic >> text=Tugatdim")
    await expect(p.locator(".note.ok")).to_contain_text("Zo‘r gap")
    await visit(p, "vocab")
    await p.fill("textarea", "reliable")
    await p.click("text=Savol tuzish")
    await expect(p.locator(".page")).to_contain_text("Who do you trust most?")


async def fallback_flow(browser, base):
    """A browser without speech recognition, then one without a microphone: the learner types what they said."""
    p = await person(browser, base, "Yozuvchi")
    await p.evaluate("() => { window.SpeechRecognition = window.webkitSpeechRecognition = undefined }")
    await visit(p, "public/hook")
    await p.click("text=Nutqni boshlash")
    await p.wait_for_timeout(600)
    await p.click("text=Tugatdim")
    await p.fill(".mic textarea", "Imagine a world without fear")
    await p.click("text=Davom etish")
    await p.wait_for_selector("text=Natija")
    await p.evaluate("() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError') } }")
    await visit(p, "public/persuade")
    await p.click("text=Nutqni boshlash")
    await expect(p.locator(".mic")).to_contain_text("ruxsat")
    await visit(p, "account")
    await p.get_by_label("Hozirgi parol").fill("password1")
    await p.get_by_label("Yangi parol").fill("password2")
    await p.click("text=Saqlash")
    await expect(p.locator("#toast")).to_contain_text("almashtirildi")


async def call_flow(browser, base):
    a, b = await person(browser, base, "Aziza"), await person(browser, base, "Malika")
    for p in (a, b):
        await visit(p, "partner")
        await p.locator("form label.f select").first.select_option("female")
        await p.check("text=Show me to other students")
        await p.click("text=Profilni saqlash")
        await expect(p.locator("#toast")).to_contain_text("saqlandi")
    await visit(a, "home")
    await visit(a, "partner")
    await a.locator("li", has_text="Malika").get_by_text("Taklif yuborish").click()
    await b.click("text=Qabul qilish")
    for p in (b, a):
        await p.click("text=Suhbatga kirish")
        await p.click("text=Suhbatni boshlash")
    await expect(a.locator(".page")).to_contain_text("Malika bilan ulanding", timeout=20000)
    await expect(b.locator(".page")).to_contain_text("Aziza bilan ulanding", timeout=20000)
    await a.click("text=Tugatish")
    await expect(b.locator(".page")).to_contain_text("chiqib ketdi")
    await a.click("text=We spoke")


def serve(**env):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "COOKIE_SECURE": "0", **env}
    return subprocess.Popen([sys.executable, "-m", "uvicorn", "backend.main:app", "--port", str(port), "--log-level", "warning"], cwd=ROOT, env=env), f"http://localhost:{port}"


async def main():
    fake = ThreadingHTTPServer(("127.0.0.1", 0), FakeOpenAI)
    threading.Thread(target=fake.serve_forever, daemon=True).start()
    srv, base = serve(DATA_DIR=DATA, OPENAI_API_KEY="")
    srv2, smart = serve(DATA_DIR=tempfile.mkdtemp(), OPENAI_API_KEY="fake", OPENAI_BASE_URL=f"http://127.0.0.1:{fake.server_port}/v1")
    try:
        for url in (base, smart):
            for _ in range(60):
                try:
                    urllib.request.urlopen(url, timeout=1)
                    break
                except OSError:
                    await asyncio.sleep(0.25)
        async with async_playwright() as pw:
            br = await pw.chromium.launch(channel="chrome", args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
            jobs = {"desktop": sweep(br, base, "Desktop", {"width": 1360, "height": 850}), "phone": sweep(br, base, "Phone", {"width": 390, "height": 844}),
                    "exam": exam_flow(br, base), "drills": drill_flow(br, base), "shadowing": shadow_flow(br, base), "talk": talk_flow(br, base), "mentor": mentor_flow(br, base), "admin": admin_flow(br, base),
                    "call": call_flow(br, base), "ai": ai_flow(br, smart), "fallback": fallback_flow(br, base), "filter": filter_flow(br, base), "guest": guest_flow(br, base), "class": class_flow(br, base), "kids": kids_flow(br, base), "teen": teen_flow(br, base), "play": play_flow(br, base), "plan": plan_flow(br, base), "visitor": visitor_flow(br, base)}
            res = await asyncio.gather(*jobs.values(), return_exceptions=True)
            await br.close()
    finally:
        srv.terminate()
        srv2.terminate()
    for name, r in zip(jobs, res):
        print("FAIL" if isinstance(r, BaseException) else "ok  ", name, str(r)[:900] if isinstance(r, BaseException) else "")
    print("console errors:", *(errors or ["none"]), sep="\n  ")
    sys.exit(1 if errors or any(isinstance(r, BaseException) for r in res) else 0)


asyncio.run(main())
