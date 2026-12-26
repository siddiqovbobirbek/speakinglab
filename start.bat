@echo off
cd /d "%~dp0"
rem Baza va kutubxonalar OneDrive tashqarisida saqlanadi: sinxronlash bazani buzmasligi uchun.
set "HOMEDIR=%LOCALAPPDATA%\SpeakingLab"
if not defined DATA_DIR set "DATA_DIR=%HOMEDIR%\data"
if not exist "%HOMEDIR%\venv\Scripts\python.exe" python -m venv "%HOMEDIR%\venv"
"%HOMEDIR%\venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt
rem Brauzer server javob bergandan keyin ochiladi.
start "" /min powershell -NoProfile -Command "for($i=0;$i -lt 60;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:8000|Out-Null;Start-Process http://localhost:8000;break}catch{Start-Sleep -Milliseconds 500}}"
"%HOMEDIR%\venv\Scripts\python.exe" -m uvicorn backend.main:app --port 8000
pause
