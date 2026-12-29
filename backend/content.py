"""Loads content/*.txt. Format: '## id | title | extra' starts an item, 'tag: a | b | c' adds a row to it."""
import re

from .config import ROOT

NAMES = ["videos", "part1", "part2", "multilevel", "structures", "general", "grammar", "shadowing", "vocab", "public", "mindset", "daily", "kids", "twisters", "roles"]


def parse(text, name="content"):
    items, seen = [], set()
    for n, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("//"):
            continue
        if line.startswith("## "):
            parts = [p.strip() for p in line[3:].split("|")]
            if len(parts) < 2 or parts[0] in seen:
                raise ValueError(f"{name}.txt:{n}: need a unique '## id | title'")
            seen.add(parts[0])
            items.append({"id": parts[0], "title": parts[1], "meta": parts[2:]})
        else:
            m = re.match(r"([a-z0-9_]+):\s*(.*)", line)
            if not m or not items or m[1] in ("id", "title", "meta"):
                raise ValueError(f"{name}.txt:{n}: expected 'tag: value'")
            # In spoken lines '|' marks a pause, not a column.
            cols = [m[2]] if m[1] in ("l", "say") else m[2].split(" | ")
            items[-1].setdefault(m[1], []).append([p.strip() for p in cols])
    return items


def load_all():
    data = {n: parse((ROOT / "content" / f"{n}.txt").read_text(encoding="utf-8-sig"), n) for n in NAMES}
    for n in ("structures", "grammar"):
        for item in data[n]:
            re.compile(item["match"][0][0])  # fail at start-up, not in front of a learner
    return data


DATA = load_all()


def find(name, item_id):
    return next((i for i in DATA[name] if i["id"] == item_id), None)


def uses_pattern(item, text):
    text = text.lower().replace("\u2019", "'")
    return re.search(item["match"][0][0], text, re.I) is not None
