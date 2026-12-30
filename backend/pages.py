"""Plain HTML pages that search engines and link previews can read. The app itself lives behind '#', which they do not see."""
from html import escape as e

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, PlainTextResponse, RedirectResponse, Response

from . import config, content

router = APIRouter()
PARTS = {"part-1": ("part1", "IELTS Speaking Part 1"), "part-2": ("part2", "IELTS Speaking Part 2")}
FONTS = "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700..800&amp;family=Figtree:wght@400..800&amp;display=swap"


def page(path, title, about, body, index=True, jump=""):
    """jump: where a person goes at once, for links whose page exists only to give a chat app something to show."""
    url = config.SITE_URL + path
    return HTMLResponse(f"""<!doctype html>
<html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title><meta name="description" content="{e(about)}">
{f'<link rel="canonical" href="{e(url)}">' if index else '<meta name="robots" content="noindex">'}
{f'<meta http-equiv="refresh" content="0;url={e(jump)}">' if jump else ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="Speaking Lab"><meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(about)}"><meta property="og:url" content="{e(url)}"><meta property="og:image" content="{e(config.SITE_URL)}/img/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#0e2930">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="{FONTS}"><link rel="stylesheet" href="/style.css">
</head><body><header class="top"><a class="logo" href="/">Speaking Lab</a><nav class="row"><a href="/savollar">Savollar</a><a class="btn go" href="/#/try">Sinab ko‘r</a></nav></header>
<main class="trial stack">{body}</main></body></html>""")


def items(rows):
    return "".join(f"<li>{r}</li>" for r in rows)


def words(rows):
    return '<div class="words">' + "".join(f'<div class="word"><strong>{e(w[0])}</strong><span class="small muted">{e(w[1])}</span></div>' for w in rows) + "</div>"


def patterns(rows):
    return '<ul class="list">' + items(f'<strong>{e(s[0])}</strong><p class="small muted">{e(s[1])}</p>' for s in rows) + "</ul>"


def card(title, body):
    return f'<section class="card stack"><h2>{e(title)}</h2>{body}</section>'


def call(href, text):
    return f'<section class="card dark big stack"><h3>O‘qish yetmaydi, ovoz chiqarib ayt</h3><p class="muted">Javobingni yozib ol, tezligi va pauzalarini ko‘r. Bepul.</p><div class="row"><a class="btn go" href="{e(href)}">{e(text)}</a></div></section>'


@router.get("/savollar")
def index():
    part = lambda key: '<ul class="list">' + items(f'<a href="/savollar/{key}/{e(t["id"])}"><strong>{e(t["title"])}</strong></a><p class="small muted">{e(t["uz"][0][0])}</p>' for t in content.DATA[PARTS[key][0]]) + "</ul>"
    return page("/savollar", "IELTS Speaking savollari: so‘zlar va namuna javoblar bilan", "Part 1 va Part 2 mavzulari: savollar, o‘zbekcha tarjimali so‘zlar, gap qoliplari va namuna javoblar.",
                "<h1>IELTS Speaking savollari</h1><p>Mavzuni tanla: savollar, kerakli so‘zlar va namuna javob shu yerda. Savollar mashq uchun tuzilgan, rasmiy imtihon savollari emas.</p>"
                + card("Part 1 mavzulari", part("part-1")) + card("Part 2 kartochkalari", part("part-2")) + card("Talaffuz uchun", '<p><a href="/tez-aytish"><strong>Inglizcha tez aytishlar</strong></a></p>') + call("/#/try", "Bugungi savolga javob berish"))


@router.get("/savollar/{part}/{tid}")
def topic(part: str, tid: str):
    t = part in PARTS and content.find(PARTS[part][0], tid)
    if not t:
        raise HTTPException(404, "Sahifa topilmadi.")
    name, uz = PARTS[part][1], t["uz"][0][0]
    top = f'<p class="small"><a href="/savollar">Hamma savollar</a> · {name}</p><h1>{e(t["title"])}</h1><p>{e(uz)}</p>'
    if part == "part-1":
        body = card("Savollar", "<ol>" + items(e(q[0]) for q in t["q"]) + "</ol>") + card("Foydali so‘zlar", words(t["v"])) + card("Gap qoliplari", patterns(t["s"]))
        about = f"{name}, {uz}: {len(t['q'])} ta savol, tarjimali so‘zlar, gap qoliplari va namuna javob."
    else:
        body = (card("Kartochka", "<p><strong>You should say:</strong></p><ul>" + items(e(p[0]) for p in t["p"]) + "</ul>") + card("Foydali so‘zlar", words(t["w"][:10]))
                + card("Gap qoliplari", patterns(t["s"][:6])) + card("Part 3 savollari", "<ol>" + items(e(q[0]) for q in t["t3"]) + "</ol>"))
        about = f"{name}, {uz}: kartochka, tarjimali so‘zlar, namuna javob va Part 3 savollari."
    body += card("Namuna javob", f'<p class="read">{e(t["m"][0][0])}</p><p class="small muted">Yodlama: qolipni ol va o‘z hayoting haqida gapir.</p>')
    return page(f"/savollar/{part}/{tid}", f"{t['title']} – {name}", about, top + body + call(f"/#/start/{PARTS[part][0]}/{tid}", "Shu mavzuda gapirish"))


@router.get("/tez-aytish")
def twisters():
    rows = "".join(f'<section class="card stack mid"><p class="q sm">{e(t["title"])}</p><p class="small muted">Tovush: {e(t["uz"][0][0])}</p><p>{e(t["tip"][0][0])}</p><div><a class="btn" href="/#/twister/{e(t["id"])}">Aytib ko‘rish</a></div></section>' for t in content.DATA["twisters"])
    return page("/tez-aytish", "Inglizcha tez aytishlar: talaffuz mashqi", "Inglizcha tez aytishlar va har biriga o‘zbekcha maslahat: r, l, th, sh tovushlari.",
                "<h1>Inglizcha tez aytishlar</h1><p>Avval sekin va aniq ayt, keyin tezlat.</p>" + rows + call("/#/play", "Do‘st bilan bellashish"))


# Links people send each other. The preview is the same for everybody: chat apps keep a copy, so it carries no names.
@router.get("/d/{did}")
def duel_link(did: str):
    return invite(f"/d/{did}", did, "duel", "Seni tez aytish bellashuviga chaqirishdi", "Inglizcha tez aytishni kim aniqroq va tezroq aytadi? Kir va sinab ko‘r.", "Bellashuvni ochish")


@router.get("/s/{code}")
def class_link(code: str):
    return invite(f"/s/{code}", code, "join", "Seni ingliz tili sinfiga taklif qilishdi", "Kunlik savolga ovozda javob ber, sinfdoshlaring bilan XP yig‘.", "Taklifni ochish")


def invite(path, key, view, title, about, label):
    if len(key) > 20 or not key.replace("-", "").replace("_", "").isalnum() or not key.isascii():
        return RedirectResponse("/")
    href = f"/#/{view}/{key}"
    return page(path, title, about, f'<h1>{e(title)}</h1><p>{e(about)}</p><div><a class="btn go" href="{e(href)}">{e(label)}</a></div>', index=False, jump=href)


@router.get("/robots.txt")
def robots():
    return PlainTextResponse(f"User-agent: *\nDisallow: /api/\nSitemap: {config.SITE_URL}/sitemap.xml\n")


@router.get("/sitemap.xml")
def sitemap():
    paths = ["/", "/savollar", "/tez-aytish"] + [f"/savollar/{k}/{t['id']}" for k, (name, _) in PARTS.items() for t in content.DATA[name]]
    urls = "".join(f"<url><loc>{e(config.SITE_URL + p)}</loc></url>" for p in paths)
    return Response(f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>', media_type="application/xml")
