import os, io, sqlite3, random, json
from datetime import date, timedelta, datetime
from functools import wraps
import requests
from flask import Flask, request, jsonify, g, send_file
from werkzeug.security import generate_password_hash, check_password_hash
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
from dotenv import load_dotenv

load_dotenv()
BASE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(BASE, "finwise.db")
app = Flask(__name__)
SECRET = os.getenv("SECRET_KEY", "dev-secret-change-me")
ser = URLSafeTimedSerializer(SECRET)
GEMINI_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
EXP_CATS = ["Food", "Rent", "Transport", "Shopping", "Bills", "Health", "Entertainment", "Education", "Other"]
INC_CATS = ["Salary", "Freelance", "Investments", "Gift", "Other"]
METHODS = ["Cash", "Card", "UPI", "Bank Transfer"]

def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB); g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
    return g.db

@app.teardown_appcontext
def close(_):
    d = g.pop("db", None)
    if d: d.close()

def init_db():
    c = sqlite3.connect(DB)
    c.executescript("""
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, pw TEXT NOT NULL, currency TEXT DEFAULT 'INR');
    CREATE TABLE IF NOT EXISTS tx(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN('income','expense')), amount REAL NOT NULL CHECK(amount>0), category TEXT NOT NULL,
      date TEXT NOT NULL, method TEXT DEFAULT 'Cash', note TEXT DEFAULT '');
    CREATE TABLE IF NOT EXISTS budgets(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      month TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL CHECK(amount>0), UNIQUE(user_id,month,category));
    """)
    c.commit(); c.close()

def seed_demo():
    c = sqlite3.connect(DB)
    if c.execute("SELECT 1 FROM users WHERE email='demo@finwise.ai'").fetchone():
        c.close(); return
    cur = c.execute("INSERT INTO users(name,email,pw,currency) VALUES(?,?,?,?)",
                    ("Demo User", "demo@finwise.ai", generate_password_hash("demo1234"), "INR"))
    uid = cur.lastrowid; rnd = random.Random(7); today = date.today()
    rows = []
    for m in range(5, -1, -1):
        y, mo = today.year, today.month - m
        while mo <= 0: mo += 12; y -= 1
        rows.append((uid, "income", 60000, "Salary", f"{y}-{mo:02d}-01", "Bank Transfer", "Monthly salary"))
        rows.append((uid, "income", rnd.choice([5000, 8000, 12000]), "Freelance", f"{y}-{mo:02d}-15", "UPI", "Side project"))
        rows.append((uid, "expense", 15000, "Rent", f"{y}-{mo:02d}-03", "Bank Transfer", "House rent"))
        for cat, lo, hi, n in [("Food", 200, 900, 8), ("Transport", 80, 600, 5), ("Shopping", 500, 4000, 2),
                               ("Bills", 400, 2500, 3), ("Entertainment", 200, 1500, 3), ("Health", 300, 2000, 1)]:
            for _ in range(n):
                d = rnd.randint(2, 27)
                if m == 0 and d > today.day: d = today.day
                rows.append((uid, "expense", rnd.randint(lo, hi), cat, f"{y}-{mo:02d}-{d:02d}", rnd.choice(METHODS), ""))
    c.executemany("INSERT INTO tx(user_id,type,amount,category,date,method,note) VALUES(?,?,?,?,?,?,?)", rows)
    mon = today.strftime("%Y-%m")
    c.executemany("INSERT INTO budgets(user_id,month,category,amount) VALUES(?,?,?,?)",
                  [(uid, mon, "Food", 6000), (uid, mon, "Shopping", 4000), (uid, mon, "Entertainment", 2500), (uid, mon, "Transport", 2500)])
    c.commit(); c.close()

def err(msg, code=400): return jsonify({"error": msg}), code

def auth(f):
    @wraps(f)
    def w(*a, **k):
        h = request.headers.get("Authorization", "")
        if not h.startswith("Bearer "): return err("Not logged in", 401)
        try: uid = ser.loads(h[7:], max_age=60 * 60 * 24 * 7)
        except (BadSignature, SignatureExpired): return err("Session expired. Please log in again.", 401)
        u = db().execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if not u: return err("User not found", 401)
        g.user = u; return f(*a, **k)
    return w

def user_json(u): return {"id": u["id"], "name": u["name"], "email": u["email"], "currency": u["currency"]}
def token_for(u): return {"token": ser.dumps(u["id"]), "user": user_json(u)}

def valid_date(s):
    try: datetime.strptime(s, "%Y-%m-%d"); return True
    except Exception: return False

# ---------- auth ----------
@app.post("/api/auth/register")
def register():
    d = request.get_json(silent=True) or {}
    name, email, pw = (d.get("name") or "").strip(), (d.get("email") or "").strip().lower(), d.get("password") or ""
    if len(name) < 2: return err("Name must be at least 2 characters")
    if "@" not in email or "." not in email.split("@")[-1]: return err("Enter a valid email")
    if len(pw) < 6: return err("Password must be at least 6 characters")
    if db().execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone(): return err("Email already registered", 409)
    cur = db().execute("INSERT INTO users(name,email,pw) VALUES(?,?,?)", (name, email, generate_password_hash(pw)))
    db().commit()
    return jsonify(token_for(db().execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone())), 201

@app.post("/api/auth/login")
def login():
    d = request.get_json(silent=True) or {}
    u = db().execute("SELECT * FROM users WHERE email=?", ((d.get("email") or "").strip().lower(),)).fetchone()
    if not u or not check_password_hash(u["pw"], d.get("password") or ""): return err("Invalid email or password", 401)
    return jsonify(token_for(u))

@app.post("/api/auth/demo")
def demo():
    seed_demo()
    return jsonify(token_for(db().execute("SELECT * FROM users WHERE email='demo@finwise.ai'").fetchone()))

@app.get("/api/me")
@auth
def me(): return jsonify(user_json(g.user))

@app.put("/api/me")
@auth
def update_me():
    d = request.get_json(silent=True) or {}
    name = (d.get("name") or g.user["name"]).strip()
    cur = d.get("currency") or g.user["currency"]
    if len(name) < 2: return err("Name must be at least 2 characters")
    if cur not in ("INR", "USD", "EUR", "GBP", "JPY", "AUD", "CAD"): return err("Unsupported currency")
    if d.get("password"):
        if len(d["password"]) < 6: return err("Password must be at least 6 characters")
        db().execute("UPDATE users SET pw=? WHERE id=?", (generate_password_hash(d["password"]), g.user["id"]))
    db().execute("UPDATE users SET name=?, currency=? WHERE id=?", (name, cur, g.user["id"])); db().commit()
    return jsonify(user_json(db().execute("SELECT * FROM users WHERE id=?", (g.user["id"],)).fetchone()))

# ---------- transactions ----------
def tx_clean(d):
    t = d.get("type")
    if t not in ("income", "expense"): return None, "Invalid type"
    try: amt = round(float(d.get("amount")), 2)
    except (TypeError, ValueError): return None, "Amount must be a number"
    if amt <= 0 or amt > 1e9: return None, "Amount must be greater than 0"
    cat = d.get("category")
    if cat not in (INC_CATS if t == "income" else EXP_CATS): return None, "Choose a valid category"
    if not valid_date(d.get("date") or ""): return None, "Choose a valid date"
    m = d.get("method") or "Cash"
    if m not in METHODS: return None, "Invalid payment method"
    return (t, amt, cat, d["date"], m, (d.get("note") or "")[:200]), None

@app.get("/api/meta")
def meta(): return jsonify({"expense": EXP_CATS, "income": INC_CATS, "methods": METHODS})

@app.get("/api/transactions")
@auth
def list_tx():
    q, p = "SELECT * FROM tx WHERE user_id=?", [g.user["id"]]
    a = request.args
    if a.get("type") in ("income", "expense"): q += " AND type=?"; p.append(a["type"])
    if a.get("category"): q += " AND category=?"; p.append(a["category"])
    if a.get("method"): q += " AND method=?"; p.append(a["method"])
    if a.get("from"): q += " AND date>=?"; p.append(a["from"])
    if a.get("to"): q += " AND date<=?"; p.append(a["to"])
    if a.get("q"): q += " AND (note LIKE ? OR category LIKE ?)"; p += [f"%{a['q']}%"] * 2
    q += " ORDER BY date DESC, id DESC"
    if a.get("limit", "").isdigit(): q += f" LIMIT {int(a['limit'])}"
    return jsonify([dict(r) for r in db().execute(q, p)])

@app.post("/api/transactions")
@auth
def add_tx():
    v, e = tx_clean(request.get_json(silent=True) or {})
    if e: return err(e)
    cur = db().execute("INSERT INTO tx(user_id,type,amount,category,date,method,note) VALUES(?,?,?,?,?,?,?)", (g.user["id"], *v))
    db().commit()
    return jsonify(dict(db().execute("SELECT * FROM tx WHERE id=?", (cur.lastrowid,)).fetchone())), 201

def own(tid): return db().execute("SELECT * FROM tx WHERE id=? AND user_id=?", (tid, g.user["id"])).fetchone()

@app.put("/api/transactions/<int:tid>")
@auth
def edit_tx(tid):
    if not own(tid): return err("Not found", 404)
    v, e = tx_clean(request.get_json(silent=True) or {})
    if e: return err(e)
    db().execute("UPDATE tx SET type=?,amount=?,category=?,date=?,method=?,note=? WHERE id=? AND user_id=?", (*v, tid, g.user["id"]))
    db().commit(); return jsonify(dict(own(tid)))

@app.delete("/api/transactions/<int:tid>")
@auth
def del_tx(tid):
    if not own(tid): return err("Not found", 404)
    db().execute("DELETE FROM tx WHERE id=? AND user_id=?", (tid, g.user["id"])); db().commit()
    return jsonify({"ok": True})

# ---------- budgets ----------
@app.get("/api/budgets")
@auth
def list_budgets():
    month = request.args.get("month") or date.today().strftime("%Y-%m")
    out = []
    for b in db().execute("SELECT * FROM budgets WHERE user_id=? AND month=? ORDER BY category", (g.user["id"], month)):
        spent = db().execute("SELECT COALESCE(SUM(amount),0) s FROM tx WHERE user_id=? AND type='expense' AND category=? AND substr(date,1,7)=?",
                             (g.user["id"], b["category"], month)).fetchone()["s"]
        out.append({**dict(b), "spent": round(spent, 2), "remaining": round(b["amount"] - spent, 2),
                    "percent": round(spent / b["amount"] * 100, 1)})
    return jsonify(out)

@app.post("/api/budgets")
@auth
def set_budget():
    d = request.get_json(silent=True) or {}
    month, cat = d.get("month") or "", d.get("category")
    try: amt = round(float(d.get("amount")), 2)
    except (TypeError, ValueError): return err("Amount must be a number")
    if len(month) != 7 or not valid_date(month + "-01"): return err("Choose a valid month")
    if cat not in EXP_CATS: return err("Choose a valid category")
    if amt <= 0: return err("Budget must be greater than 0")
    db().execute("INSERT INTO budgets(user_id,month,category,amount) VALUES(?,?,?,?) ON CONFLICT(user_id,month,category) DO UPDATE SET amount=excluded.amount",
                 (g.user["id"], month, cat, amt)); db().commit()
    return jsonify({"ok": True}), 201

@app.delete("/api/budgets/<int:bid>")
@auth
def del_budget(bid):
    r = db().execute("DELETE FROM budgets WHERE id=? AND user_id=?", (bid, g.user["id"])); db().commit()
    return jsonify({"ok": True}) if r.rowcount else err("Not found", 404)

# ---------- aggregates ----------
def sums(where="", p=()):
    r = db().execute(f"SELECT type, COALESCE(SUM(amount),0) s FROM tx WHERE user_id=? {where} GROUP BY type", (g.user["id"], *p)).fetchall()
    d = {x["type"]: x["s"] for x in r}
    return round(d.get("income", 0), 2), round(d.get("expense", 0), 2)

def by_category(month):
    return [{"name": r["category"], "value": round(r["s"], 2)} for r in db().execute(
        "SELECT category, SUM(amount) s FROM tx WHERE user_id=? AND type='expense' AND substr(date,1,7)=? GROUP BY category ORDER BY s DESC", (g.user["id"], month))]

def monthly_series(n=6):
    today, out = date.today(), []
    for i in range(n - 1, -1, -1):
        y, m = today.year, today.month - i
        while m <= 0: m += 12; y -= 1
        key = f"{y}-{m:02d}"; inc, exp = sums("AND substr(date,1,7)=?", (key,))
        out.append({"month": date(y, m, 1).strftime("%b %y"), "key": key, "income": inc, "expense": exp, "savings": round(inc - exp, 2)})
    return out

@app.get("/api/dashboard")
@auth
def dashboard():
    inc, exp = sums(); mon = date.today().strftime("%Y-%m")
    mi, me_ = sums("AND substr(date,1,7)=?", (mon,))
    recent = [dict(r) for r in db().execute("SELECT * FROM tx WHERE user_id=? ORDER BY date DESC,id DESC LIMIT 6", (g.user["id"],))]
    return jsonify({"income": inc, "expense": exp, "balance": round(inc - exp, 2), "savings": round(mi - me_, 2),
                    "month_income": mi, "month_expense": me_, "monthly": monthly_series(6),
                    "categories": by_category(mon), "recent": recent})

@app.get("/api/analytics")
@auth
def analytics():
    uid, today = g.user["id"], date.today()
    weekly = []
    for i in range(7, -1, -1):
        s = today - timedelta(days=today.weekday() + 7 * i); e = s + timedelta(days=6)
        inc, exp = sums("AND date>=? AND date<=?", (s.isoformat(), e.isoformat()))
        weekly.append({"label": s.strftime("%d %b"), "income": inc, "expense": exp})
    yearly = []
    for y in range(today.year - 2, today.year + 1):
        inc, exp = sums("AND substr(date,1,4)=?", (str(y),)); yearly.append({"label": str(y), "income": inc, "expense": exp})
    this = date.today().strftime("%Y-%m"); lm = (date.today().replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    a, b = {c["name"]: c["value"] for c in by_category(this)}, {c["name"]: c["value"] for c in by_category(lm)}
    comp = [{"name": c, "this": a.get(c, 0), "last": b.get(c, 0)} for c in sorted(set(a) | set(b))]
    return jsonify({"weekly": weekly, "monthly": monthly_series(12), "yearly": yearly, "comparison": comp})

# ---------- reports ----------
def report_data(month):
    inc, exp = sums("AND substr(date,1,7)=?", (month,))
    cats = by_category(month)
    txs = [dict(r) for r in db().execute("SELECT * FROM tx WHERE user_id=? AND substr(date,1,7)=? ORDER BY date", (g.user["id"], month))]
    return {"month": month, "income": inc, "expense": exp, "savings": round(inc - exp, 2),
            "savings_rate": round((inc - exp) / inc * 100, 1) if inc else 0, "categories": cats, "transactions": txs}

def month_arg():
    m = request.args.get("month") or date.today().strftime("%Y-%m")
    return m if len(m) == 7 and valid_date(m + "-01") else None

@app.get("/api/reports/monthly")
@auth
def report():
    m = month_arg()
    return jsonify(report_data(m)) if m else err("Invalid month")

@app.get("/api/reports/monthly/pdf")
@auth
def report_pdf():
    m = month_arg()
    if not m: return err("Invalid month")
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer
    from reportlab.lib.styles import getSampleStyleSheet
    r, st, buf = report_data(m), getSampleStyleSheet(), io.BytesIO()
    cur = g.user["currency"]
    doc = SimpleDocTemplate(buf, pagesize=A4, title=f"FinWise report {m}")
    def tbl(rows, widths=None):
        t = Table(rows, colWidths=widths, repeatRows=1)
        t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4f46e5")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                               ("GRID", (0, 0), (-1, -1), .25, colors.grey), ("FONTSIZE", (0, 0), (-1, -1), 9)]))
        return t
    el = [Paragraph(f"FinWise AI - Monthly Report ({m})", st["Title"]), Paragraph(f"Prepared for {g.user['name']}", st["Normal"]), Spacer(1, 12),
          tbl([["Income", "Expenses", "Savings", "Savings rate"], [f"{cur} {r['income']:,.2f}", f"{cur} {r['expense']:,.2f}", f"{cur} {r['savings']:,.2f}", f"{r['savings_rate']}%"]]),
          Spacer(1, 12), Paragraph("Spending by category", st["Heading2"]),
          tbl([["Category", "Amount"]] + [[c["name"], f"{cur} {c['value']:,.2f}"] for c in r["categories"]] if r["categories"] else [["Category", "Amount"], ["No expenses", "-"]]),
          Spacer(1, 12), Paragraph("Transactions", st["Heading2"]),
          tbl([["Date", "Type", "Category", "Method", "Amount"]] + [[t["date"], t["type"], t["category"], t["method"], f"{t['amount']:,.2f}"] for t in r["transactions"]] or [["No transactions"]])]
    doc.build(el); buf.seek(0)
    return send_file(buf, mimetype="application/pdf", as_attachment=True, download_name=f"FinWise-{m}.pdf")

# ---------- AI ----------
@app.post("/api/ai/chat")
@auth
def ai_chat():
    if not GEMINI_KEY:
        return jsonify({"configured": False, "reply": "Gemini is not configured. Add GEMINI_API_KEY to backend/.env and restart the backend. The rest of the app works without it."})
    msg = ((request.get_json(silent=True) or {}).get("message") or "").strip()
    if not msg: return err("Type a question first")
    mon = date.today().strftime("%Y-%m")
    ctx = {"currency": g.user["currency"], "today": date.today().isoformat(), "all_time": dict(zip(["income", "expense"], sums())),
           "last_6_months": monthly_series(6), "this_month_by_category": by_category(mon),
           "budgets_this_month": [{k: b[k] for k in ("category", "amount", "spent", "remaining")} for b in json.loads(list_budgets().get_data())],
           "recent_transactions": [dict(r) for r in db().execute("SELECT date,type,category,amount,method,note FROM tx WHERE user_id=? ORDER BY date DESC,id DESC LIMIT 60", (g.user["id"],))]}
    prompt = ("You are FinWise AI, a friendly personal finance assistant. Answer ONLY using this user's real data below. "
              "Be concise, use bullet points for advice, give concrete numbers, and say so if data is insufficient.\n\nUSER DATA:\n"
              + json.dumps(ctx) + "\n\nQUESTION: " + msg)
    try:
        r = requests.post(f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent",
                          headers={"x-goog-api-key": GEMINI_KEY, "Content-Type": "application/json"},
                          json={"contents": [{"parts": [{"text": prompt}]}]}, timeout=40)
        if r.status_code != 200: return jsonify({"configured": True, "reply": f"Gemini returned an error ({r.status_code}). Check your API key and model name in backend/.env."}), 502
        text = r.json()["candidates"][0]["content"]["parts"][0]["text"]
        return jsonify({"configured": True, "reply": text})
    except Exception as ex:
        return jsonify({"configured": True, "reply": f"Could not reach Gemini: {type(ex).__name__}"}), 502

@app.get("/api/ai/status")
def ai_status(): return jsonify({"configured": bool(GEMINI_KEY)})

init_db(); seed_demo()
if __name__ == "__main__":
    app.run(port=5000, debug=True)
