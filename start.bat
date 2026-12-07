@echo off
start "FinWise Backend" cmd /k "cd /d %~dp0backend && venv\Scripts\activate && python app.py"
start "FinWise Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"
timeout /t 6 >nul
start http://localhost:5173
