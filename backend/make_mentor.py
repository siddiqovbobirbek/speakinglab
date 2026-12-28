"""Usage: python -m backend.make_mentor teacher@example.com [--admin]  (the person must have registered first)"""
import sys

from . import db

args = [a for a in sys.argv[1:] if a != "--admin"]
if len(args) != 1:
    sys.exit(__doc__)
role = "admin" if "--admin" in sys.argv else "mentor"
db.init()
with db.connect() as con:
    n = con.execute("UPDATE users SET role=? WHERE email=?", (role, args[0].strip().lower())).rowcount
print(f"{role.capitalize()} qilindi." if n else "Bunday email topilmadi. Avval saytda ro'yxatdan o'ting.")
sys.exit(0 if n else 1)
