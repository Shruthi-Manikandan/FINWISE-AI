@echo off
echo === FinWise AI one-time setup ===
cd /d "%~dp0backend"
if not exist .env copy .env.example .env
python -m venv venv || (echo Python not found. Install Python 3.10+ and tick "Add to PATH". & pause & exit /b 1)
call venv\Scripts\activate && pip install -r requirements.txt
cd /d "%~dp0frontend"
call npm install || (echo Node.js not found. Install Node 18+ from nodejs.org & pause & exit /b 1)
echo.
echo Setup complete. Now double-click start.bat
pause
