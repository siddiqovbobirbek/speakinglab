"""Usage: python -m backend.make_mentor teacher@example.com  (the person must have registered first)"""
import sys

from . import db

if len(sys.argv) != 2:
    sys.exit(__doc__)
db.init()
with db.connect() as con:
    n = con.execute("UPDATE users SET role='mentor' WHERE email=?", (sys.argv[1].strip().lower(),)).rowcount
print("Mentor qilindi." if n else "Bunday email topilmadi. Avval saytda ro'yxatdan o'ting.")
sys.exit(0 if n else 1)
