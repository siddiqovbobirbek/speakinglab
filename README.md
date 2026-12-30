# Speaking Lab

IELTS, Multilevel, General va Public Speaking uchun ovozli amaliyot platformasi (20% input / 80% practice).

## Ishga tushirish (Windows)

`start.bat` faylini ikki marta bosing. Sayt http://localhost:8000 da ochiladi. Python 3.11+ kerak.
Chrome yoki Edge ishlating: jonli transkript shu brauzerlarda ishlaydi.

Baza `%LOCALAPPDATA%\SpeakingLab\data` papkasida saqlanadi (OneDrive sinxronlashi bazani buzmasligi uchun).

## AI ni yoqish

1. `.env.example` nusxasini `.env` deb saqlang.
2. `OPENAI_API_KEY=` qatoriga kalitni yozing va saytni qayta ishga tushiring.

| Kalitsiz ishlaydi | Kalit bilan qo‘shiladi |
|---|---|
| Barcha bo‘limlar, examiner ovozi, yozib olish, tezlik/pauza o‘lchovi, so‘z va strukturani tekshirish, spaced repetition | 4 mezon bo‘yicha ball (talaffuz ham), xatolar tahlili, Band 8.5 variantlar, jonli follow-up savollar, erkin AI suhbat va kichik tuzatish, o‘z so‘zlaringizga savollar |

Modellar: `gpt-transcribe` (nutq → matn), `gpt-6-luna` (tahlil), `gpt-audio-1.5` (talaffuz). `STT_MODEL`, `CHAT_MODEL`, `AUDIO_MODEL` bilan almashtiriladi.

## Kontent qo‘shish

`content/` papkasidagi `.txt` fayllarni tahrirlang va saytni qayta ishga tushiring. Har fayl boshida format yozilgan.
Xato bo‘lsa, server fayl nomi va qator raqamini ko‘rsatadi.

- Video: `content/videos.txt` ichida `url:` qatoriga YouTube havolasi yoki `.mp4` manzilini yozing.
- Kunlik savol: `content/daily.txt` oxiriga qo‘shing. Savollar har kuni navbat bilan almashadi (Toshkent vaqti). Ro‘yxatni o‘zgartirish bugungi savolni ham almashtirishi mumkin.
- PDF/MP3: `frontend/materials/` papkasiga qo‘ying, keyin `pdf: materials/nom.pdf` deb yozing.
- Shadowing uchun native MP3: `frontend/audio/` ga qo‘ying va sarlavha oxiriga ` | audio/nom.mp3` qo‘shing.

## Mentor tayinlash

Ustoz avval saytda ro‘yxatdan o‘tadi. Keyin loyiha papkasida:

    %LOCALAPPDATA%\SpeakingLab\venv\Scripts\python -m backend.make_mentor ustoz@example.com

Mentor “O‘sishim va mentor” sahifasida o‘quvchi ovozini eshitadi, xabar yozadi va topshiriq beradi.

O‘quvchi parolini unutsa, mentor o‘sha sahifada vaqtinchalik parol beradi. Mentor parolini unutsa, boshqa hisob ochib, uni mentor qiling.

## Administrator

    %LOCALAPPDATA%\SpeakingLab\venv\Scripts\python -m backend.make_mentor egasi@example.com --admin

Admin mentorning hamma ishini qila oladi va “Boshqaruv” sahifasida hisoblarni bloklaydi, o‘chiradi, mentor tayinlaydi, video havolalarini kiritadi.
Adminlarning o‘zini saytdan o‘zgartirib bo‘lmaydi. Saytda kiritilgan video havolasi `content/videos.txt` dagidan ustun turadi.

## Yosh guruhlari va bolalar bo‘limi

Ro‘yxatdan o‘tishda yosh so‘raladi. Uni foydalanuvchining o‘zi yozadi, sayt tekshirmaydi; keyin faqat admin o‘zgartiradi.

| | 12 yosh va undan kichik | 13–17 | 18+ |
|---|---|---|---|
| Kim ochadi | ota-ona yoki vasiy (rozilik belgisi shart) | o‘zi | o‘zi |
| Ochiq bo‘limlar | bolalar o‘yinlari, sinf | “Tirik sherik”dan tashqari hammasi | hammasi |
| Ovoz serverda saqlanadimi | yo‘q | yo‘q | birinchi va oxirgi javob |
| AI, Telegram, mentor bilan yozishma | yo‘q | bor | bor |

Yoshi ko‘rsatilmagan eski hisobda “Tirik sherik” yosh belgilanmaguncha yopiq. Bola hisobining parolini faqat admin tiklaydi.
O‘yinlar kontenti: `content/kids.txt`. Yangi emoji qo‘shsangiz, `python tools/emoji.py` uning rasmini `frontend/img/e/` ga yuklaydi (Microsoft Fluent Emoji, MIT). Bolalar bo‘limidagi so‘zlar esa erkin litsenziyali haqiqiy fotosuratlar; manbalari `frontend/img/p/SOURCES.txt` da. Ota-onalar sahifasi: `/#/parents`. Unda yozilgan va’dalar koddagi cheklovlarga mos turishi kerak: birini o‘zgartirsangiz, ikkinchisini ham o‘zgartiring.

## Rollar, tez aytish, imtihon rejasi

- Rolli o‘yinlar: `content/roles.txt`. Tez aytish: `content/twisters.txt`. Ikkalasi AI kalitisiz ishlaydi.
- Bellashuv havolasi 14 kun ochiq turadi, ko‘pi bilan 30 kishi qatnashadi. Natijani brauzer hisoblaydi, shuning uchun u sovrinli musobaqaga yaramaydi.
- Imtihon rejasidagi kunlik vazifalar `frontend/js/views/plan.js` faylida.

## Google va havolalar

- `/savollar`, `/savollar/part-1/…`, `/savollar/part-2/…`, `/tez-aytish` oddiy HTML sahifalar: Google ularni ko‘radi. Ular `content/` dan o‘zi yasaladi (`backend/pages.py`), `sitemap.xml` ham.
- Sinf va bellashuv havolalari `/s/KOD` va `/d/ID`: chatda rasm bilan chiqadi, ismlar ko‘rsatilmaydi. Eski `/#/join/…` havolalar ham ishlaydi.
- Domen o‘zgarsa: `.env` da `SITE_URL`, `frontend/index.html` da `canonical` va `og:` manzillari.
- Statistika: “Boshqaruv” sahifasida. Tashqi hisoblagich (Google Analytics va h.k.) yo‘q.

## Sinf va liga

Har kim sinf ochib, havolasini yuborishi mumkin. Sinf egasi a’zolarning XP, ketma-ket kunlari, gapirgan vaqti va oxirgi kirgan kunini ko‘radi; ovoz va emailni ko‘rmaydi. Mentor huquqi bunga bog‘liq emas.
Liga har dushanba yangilanadi. Bir kunda ko‘pi bilan 200 XP hisoblanadi.

## Telegram bot

1. Telegram’da @BotFather ga `/newbot` yozing va token oling.
2. `.env` ga `TELEGRAM_TOKEN=...` qatorini qo‘shing va saytni qayta ishga tushiring.

Bot har kuni 18:00 dan keyin (Toshkent vaqti) kunlik savolni yuboradi. Shu kuni saytda javob berganlarga yubormaydi.

## Serverga qo‘yish

Frontend va backend bitta jarayonda ishlaydi, alohida frontend hosting shart emas.

    pip install -r requirements.txt
    DATA_DIR=/var/lib/speakinglab COOKIE_SECURE=1 uvicorn backend.main:app --host 127.0.0.1 --port 8000 --proxy-headers

- Oldiga Nginx yoki Caddy qo‘ying. HTTPS shart: usiz brauzer mikrofonni ochmaydi.
- Proxy `/ws/` yo‘lida WebSocket’ni o‘tkazishi va `Host` sarlavhasini saqlashi kerak.
- Bitta worker ishlating: suhbat xonalari xotirada turadi.
- “Tirik sherik” ayrim mobil tarmoqlarda ulanmasa, `.env` ga TURN server ma’lumotlarini yozing.
- `DATA_DIR` papkasini muntazam nusxalang.

## Testlar

    pip install pytest playwright
    python -m pytest tests
    python tests/e2e.py
