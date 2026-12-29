"""Fetch the pictures for every emoji the children's section and the role-plays use.
Run after adding a new emoji to content/kids.txt or content/roles.txt:  python tools/emoji.py   (needs git and: pip install pillow)
Source: Microsoft Fluent Emoji, MIT licence, see frontend/img/e/LICENSE."""
import json
import pathlib
import re
import subprocess
import sys
import tempfile

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "frontend" / "img" / "e"
sys.path.insert(0, str(ROOT))
from backend import content  # noqa: E402


def name(emoji):  # keep in step with pic() in frontend/js/core.js
    return "-".join(f"{ord(c):x}" for c in emoji if c != "\ufe0f")


def wanted():
    out = {x[1] for w in content.DATA["kids"] for x in w["w"] + w["line"]} | {x["meta"][0] for n in ("kids", "roles") for x in content.DATA[n]}
    for f in ("kids", "play"):  # pictures named in the code itself
        out |= set(re.findall(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\u2B50]\ufe0f?", (ROOT / "frontend/js/views" / f"{f}.js").read_text(encoding="utf-8")))
    return out


def main():
    with tempfile.TemporaryDirectory() as tmp:
        git = lambda *a: subprocess.run(["git", "-C", tmp, *a], check=True, capture_output=True).stdout
        subprocess.run(["git", "clone", "-q", "--depth", "1", "--filter=blob:none", "--no-checkout", "https://github.com/microsoft/fluentui-emoji.git", tmp], check=True)
        files = git("ls-tree", "-r", "-z", "--name-only", "HEAD").decode().split("\0")
        git("sparse-checkout", "set", "--no-cone", "metadata.json", "LICENSE")
        git("checkout", "-q")
        found = {}
        for m in pathlib.Path(tmp, "assets").glob("*/metadata.json"):
            found[name(json.loads(m.read_text(encoding="utf-8"))["glyph"])] = m.parent.name
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / "LICENSE").write_bytes(pathlib.Path(tmp, "LICENSE").read_bytes())
        paths = {}
        for e in sorted(wanted()):
            folder = found.get(name(e))
            path = next((f for f in files if folder and re.fullmatch(re.escape(f"assets/{folder}/") + r"(Default/)?3D/[^/]+\.png", f)), None)
            if not path:
                print("no picture:", e, name(e))
            elif not (OUT / f"{name(e)}.webp").exists():
                paths[e] = path
        if paths:  # one download for all of them
            git("sparse-checkout", "set", "--no-cone", *("/" + p for p in paths.values()))
        for e, path in paths.items():
            Image.open(pathlib.Path(tmp, path)).convert("RGBA").resize((256, 256), Image.LANCZOS).save(OUT / f"{name(e)}.webp", quality=86, method=4)


if __name__ == "__main__":
    main()
