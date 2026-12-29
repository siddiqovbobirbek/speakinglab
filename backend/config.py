"""Settings come from environment variables or a .env file in the project root."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_env = ROOT / ".env"
if _env.exists():
    for line in _env.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"'))

DATA_DIR = Path(os.environ.get("DATA_DIR") or ROOT / "data")
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", "")
CHAT_MODEL = os.environ.get("CHAT_MODEL", "gpt-6-luna")
STT_MODEL = os.environ.get("STT_MODEL", "gpt-transcribe")
AUDIO_MODEL = os.environ.get("AUDIO_MODEL", "gpt-audio-1.5")  # pronunciation; set empty to switch it off
OPENAI_BASE_URL = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
# Optional TURN relay, needed by partners behind strict mobile networks.
TURN_URL, TURN_USER, TURN_PASS = (os.environ.get(k, "") for k in ("TURN_URL", "TURN_USER", "TURN_PASS"))
AI_DAILY_LIMIT = int(os.environ.get("AI_DAILY_LIMIT", "150"))  # requests per learner per day
TELEGRAM_TOKEN = os.environ.get("TELEGRAM_TOKEN", "")  # from @BotFather; empty keeps the bot off
TELEGRAM_API = os.environ.get("TELEGRAM_API", "https://api.telegram.org").rstrip("/")
SITE_URL = os.environ.get("SITE_URL", "https://speakinglab.uz").rstrip("/")  # used in links the bot sends
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "0") == "1"    # set to 1 behind HTTPS
