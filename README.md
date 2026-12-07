# FINWISE AI – Smart Expense & Financial Tracker

React + Vite frontend, Flask + SQLite backend, Google Gemini assistant (called only from the backend).

## 1. Install once (Windows)
1. Install **Python 3.10+** from python.org (tick *Add Python to PATH*) and **Node.js 18+ LTS** from nodejs.org. Restart VS Code.
2. In VS Code: *File > Open Folder* > the `FINWISE-AI` folder. Open a terminal (**Ctrl + `**) and run:
```
.\setup.bat
```
(If the terminal is PowerShell and blocks it, run `cmd /c setup.bat`.)

## 2. Run
```
.\start.bat
```
Two windows open (backend on port 5000, frontend on 5173) and the browser opens http://localhost:5173.
Click **Try the demo account** (demo@finwise.ai / demo1234) – 6 months of sample data are created automatically.

### Manual start (two terminals)
```
cd backend
venv\Scripts\activate
python app.py
```
```
cd frontend
npm run dev
```

## 3. Enable Gemini
1. Get a free key at https://aistudio.google.com/apikey
2. Open `backend\.env` and set `GEMINI_API_KEY=your_key` (no quotes).
3. Stop and restart the backend. Without a key the AI page shows a configuration notice and everything else works.

## Troubleshooting
- **'python' / 'npm' not recognized** – reinstall and tick "Add to PATH", then reopen VS Code.
- **Cannot reach the backend** – the backend window must be running on port 5000. Check it for errors.
- **Port already in use** – close old windows, or change the port in `backend/app.py` and `frontend/vite.config.js`.
- **AI shows an error** – verify the key, and the model name in `.env` (`GEMINI_MODEL`).
- **Reset all data** – stop the backend, delete `backend\finwise.db`, start again.

## API overview
`/api/auth/{register,login,demo}`, `/api/me`, `/api/transactions` (CRUD + filters `q,type,category,method,from,to`), `/api/budgets`, `/api/dashboard`, `/api/analytics`, `/api/reports/monthly[/pdf]`, `/api/ai/chat`. All data routes require a Bearer token and are scoped to the logged-in user.
