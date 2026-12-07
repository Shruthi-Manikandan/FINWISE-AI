import React, { useEffect, useState, useCallback, createContext, useContext } from "react";
import { LayoutDashboard, TrendingUp, TrendingDown, Wallet, Sparkles, BarChart3, FileText, User, LogOut, Plus, Pencil, Trash2, Search, X, Send, Download, AlertTriangle } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";
import { api, setSession, clearSession, getToken } from "./api.js";

const Ctx = createContext();
const useApp = () => useContext(Ctx);
const COLORS = ["#7c5cff", "#2f8bff", "#22d3ee", "#f472b6", "#fbbf24", "#34d399", "#fb7185", "#a78bfa", "#94a3b8"];
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => today().slice(0, 7);
const tip = { background: "#121a3a", border: "1px solid #2b3668", borderRadius: 10, color: "#e8ecff" };

function useMoney() {
  const { user } = useApp();
  return (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: user.currency, maximumFractionDigits: 2 }).format(n || 0);
}
function useLoad(fn, deps = []) {
  const [data, setData] = useState(null); const [error, setError] = useState("");
  const reload = useCallback(() => fn().then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message)), deps); // eslint-disable-line
  useEffect(() => { reload(); }, [reload]);
  return [data, error, reload];
}
const Loading = ({ error }) => <div className="glass pad">{error ? <p className="err">{error}</p> : <p className="muted">Loading…</p>}</div>;
const Empty = ({ text }) => <p className="muted center">{text}</p>;

/* ---------------- Auth ---------------- */
function Auth({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const go = async (path, body) => {
    setBusy(true); setError("");
    try { const r = await api.post(path, body); setSession(r.token); onAuth(r.user); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const submit = (e) => {
    e.preventDefault();
    if (mode === "register" && f.name.trim().length < 2) return setError("Enter your name");
    if (!/^\S+@\S+\.\S+$/.test(f.email)) return setError("Enter a valid email");
    if (f.password.length < 6) return setError("Password must be at least 6 characters");
    go(mode === "login" ? "/auth/login" : "/auth/register", f);
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="auth-wrap"><form className="glass auth" onSubmit={submit} noValidate>
      <div className="logo big"><Wallet size={26} /> FinWise AI</div>
      <h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
      {mode === "register" && <label>Name<input value={f.name} onChange={set("name")} placeholder="Your name" /></label>}
      <label>Email<input type="email" value={f.email} onChange={set("email")} placeholder="you@example.com" /></label>
      <label>Password<input type="password" value={f.password} onChange={set("password")} placeholder="At least 6 characters" /></label>
      {error && <p className="err">{error}</p>}
      <button className="btn" disabled={busy}>{mode === "login" ? "Log in" : "Sign up"}</button>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => go("/auth/demo")}>Try the demo account</button>
      <p className="muted center">{mode === "login" ? "New here?" : "Already registered?"}{" "}
        <a href="#" onClick={(e) => { e.preventDefault(); setError(""); setMode(mode === "login" ? "register" : "login"); }}>{mode === "login" ? "Create an account" : "Log in"}</a></p>
    </form></div>
  );
}

/* ---------------- Dashboard ---------------- */
function Stat({ icon: I, label, value, tone }) {
  return <div className={"glass stat " + tone}><div className="ico"><I size={20} /></div><div><span className="muted">{label}</span><strong>{value}</strong></div></div>;
}
function TxRow({ t, money, onEdit, onDelete }) {
  return (
    <tr><td>{t.date}</td><td>{t.category}</td><td className="muted">{t.note || "—"}</td><td>{t.method}</td>
      <td className={t.type === "income" ? "pos" : "neg"}>{t.type === "income" ? "+" : "−"}{money(t.amount)}</td>
      {onEdit && <td className="acts"><button className="icon" aria-label="Edit" onClick={() => onEdit(t)}><Pencil size={16} /></button>
        <button className="icon" aria-label="Delete" onClick={() => onDelete(t)}><Trash2 size={16} /></button></td>}</tr>
  );
}
function Dashboard() {
  const money = useMoney();
  const [d, error] = useLoad(() => api.get("/dashboard"));
  if (!d) return <Loading error={error} />;
  return (
    <>
      <div className="grid4">
        <Stat icon={TrendingUp} label="Total income" value={money(d.income)} tone="green" />
        <Stat icon={TrendingDown} label="Total expenses" value={money(d.expense)} tone="red" />
        <Stat icon={Wallet} label="Available balance" value={money(d.balance)} tone="blue" />
        <Stat icon={Sparkles} label="Savings this month" value={money(d.savings)} tone="purple" />
      </div>
      <div className="grid2">
        <div className="glass pad"><h3>Monthly expenses</h3><ResponsiveContainer width="100%" height={260}><BarChart data={d.monthly}>
          <CartesianGrid stroke="#ffffff14" vertical={false} /><XAxis dataKey="month" stroke="#8b95c9" /><YAxis stroke="#8b95c9" /><Tooltip contentStyle={tip} formatter={money} />
          <Bar dataKey="expense" fill="#7c5cff" radius={[8, 8, 0, 0]} /></BarChart></ResponsiveContainer></div>
        <div className="glass pad"><h3>Income vs expense</h3><ResponsiveContainer width="100%" height={260}><AreaChart data={d.monthly}>
          <CartesianGrid stroke="#ffffff14" vertical={false} /><XAxis dataKey="month" stroke="#8b95c9" /><YAxis stroke="#8b95c9" /><Tooltip contentStyle={tip} formatter={money} /><Legend />
          <Area dataKey="income" stroke="#34d399" fill="#34d39933" /><Area dataKey="expense" stroke="#fb7185" fill="#fb718533" /></AreaChart></ResponsiveContainer></div>
      </div>
      <div className="grid2">
        <div className="glass pad"><h3>This month by category</h3>{d.categories.length ? <ResponsiveContainer width="100%" height={260}><PieChart>
          <Pie data={d.categories} dataKey="value" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={3}>{d.categories.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie>
          <Tooltip contentStyle={tip} formatter={money} /><Legend /></PieChart></ResponsiveContainer> : <Empty text="No expenses this month yet." />}</div>
        <div className="glass pad"><h3>Monthly overview</h3><div className="overview">
          <p><span className="muted">Income this month</span><b className="pos">{money(d.month_income)}</b></p>
          <p><span className="muted">Expenses this month</span><b className="neg">{money(d.month_expense)}</b></p>
          <p><span className="muted">Net savings</span><b>{money(d.savings)}</b></p>
          <p><span className="muted">Savings rate</span><b>{d.month_income ? Math.round((d.savings / d.month_income) * 100) : 0}%</b></p></div></div>
      </div>
      <div className="glass pad"><h3>Recent transactions</h3>{d.recent.length ? <div className="scroll"><table><tbody>{d.recent.map((t) => <TxRow key={t.id} t={t} money={money} />)}</tbody></table></div> : <Empty text="No transactions yet. Add your first income or expense." />}</div>
    </>
  );
}

/* ---------------- Transactions (Income / Expense) ---------------- */
function TxModal({ type, item, meta, onClose, onSaved }) {
  const [f, setF] = useState(item || { type, amount: "", category: meta[type][0], date: today(), method: "Cash", note: "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    if (!(parseFloat(f.amount) > 0)) return setError("Amount must be greater than 0");
    if (!f.date) return setError("Choose a date");
    try { item ? await api.put("/transactions/" + item.id, f) : await api.post("/transactions", f); onSaved(); } catch (er) { setError(er.message); }
  };
  return (
    <div className="modal-bg" onClick={onClose}><form className="glass modal" onClick={(e) => e.stopPropagation()} onSubmit={save} noValidate>
      <div className="row between"><h3>{item ? "Edit" : "Add"} {type}</h3><button type="button" className="icon" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
      <label>Amount<input type="number" step="0.01" min="0" value={f.amount} onChange={set("amount")} autoFocus /></label>
      <label>Category<select value={f.category} onChange={set("category")}>{meta[type].map((c) => <option key={c}>{c}</option>)}</select></label>
      <label>Date<input type="date" value={f.date} onChange={set("date")} /></label>
      <label>Payment method<select value={f.method} onChange={set("method")}>{meta.methods.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label>Note<input value={f.note} maxLength={200} onChange={set("note")} placeholder="Optional" /></label>
      {error && <p className="err">{error}</p>}
      <button className="btn">Save {type}</button>
    </form></div>
  );
}
function Transactions({ type }) {
  const money = useMoney(); const { meta } = useApp();
  const [flt, setFlt] = useState({ q: "", category: "", method: "", from: "", to: "" });
  const [modal, setModal] = useState(null);
  const qs = new URLSearchParams({ type, ...Object.fromEntries(Object.entries(flt).filter(([, v]) => v)) }).toString();
  const [rows, error, reload] = useLoad(() => api.get("/transactions?" + qs), [qs]);
  const set = (k) => (e) => setFlt({ ...flt, [k]: e.target.value });
  const del = async (t) => { if (window.confirm(`Delete this ${type} of ${money(t.amount)}?`)) { await api.del("/transactions/" + t.id); reload(); } };
  const total = (rows || []).reduce((s, r) => s + r.amount, 0);
  return (
    <>
      <div className="row between wrap"><p className="muted">{rows ? `${rows.length} records · total ${money(total)}` : ""}</p>
        <button className="btn sm" onClick={() => setModal({})}><Plus size={16} /> Add {type}</button></div>
      <div className="glass pad filters">
        <div className="search"><Search size={16} /><input placeholder="Search notes or categories" value={flt.q} onChange={set("q")} /></div>
        <select value={flt.category} onChange={set("category")}><option value="">All categories</option>{meta[type].map((c) => <option key={c}>{c}</option>)}</select>
        {type === "expense" && <select value={flt.method} onChange={set("method")}><option value="">All methods</option>{meta.methods.map((c) => <option key={c}>{c}</option>)}</select>}
        <input type="date" value={flt.from} onChange={set("from")} aria-label="From date" /><input type="date" value={flt.to} onChange={set("to")} aria-label="To date" />
      </div>
      {!rows ? <Loading error={error} /> : <div className="glass pad scroll">{rows.length ?
        <table><thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Method</th><th>Amount</th><th></th></tr></thead>
          <tbody>{rows.map((t) => <TxRow key={t.id} t={t} money={money} onEdit={setModal} onDelete={del} />)}</tbody></table>
        : <Empty text={`No ${type} records match. Try clearing the filters or add one.`} />}</div>}
      {modal && <TxModal type={type} item={modal.id ? modal : null} meta={meta} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    </>
  );
}

/* ---------------- Budgets ---------------- */
function Budgets() {
  const money = useMoney(); const { meta } = useApp();
  const [month, setMonth] = useState(thisMonth());
  const [f, setF] = useState({ category: meta.expense[0], amount: "" }); const [error, setError] = useState("");
  const [rows, loadErr, reload] = useLoad(() => api.get("/budgets?month=" + month), [month]);
  const save = async (e) => {
    e.preventDefault();
    if (!(parseFloat(f.amount) > 0)) return setError("Budget must be greater than 0");
    try { await api.post("/budgets", { ...f, month }); setError(""); setF({ ...f, amount: "" }); reload(); } catch (er) { setError(er.message); }
  };
  return (
    <>
      <form className="glass pad filters" onSubmit={save} noValidate>
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{meta.expense.map((c) => <option key={c}>{c}</option>)}</select>
        <input type="number" min="0" step="0.01" placeholder="Monthly limit" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <button className="btn sm">Save budget</button>{error && <span className="err">{error}</span>}
      </form>
      {!rows ? <Loading error={loadErr} /> : rows.length ? <div className="grid2">{rows.map((b) => {
        const st = b.percent >= 100 ? "over" : b.percent >= 80 ? "warn" : "ok";
        return (<div className="glass pad" key={b.id}>
          <div className="row between"><h3>{b.category}</h3><button className="icon" aria-label="Delete budget" onClick={async () => { await api.del("/budgets/" + b.id); reload(); }}><Trash2 size={16} /></button></div>
          <div className="bar"><i className={st} style={{ width: Math.min(b.percent, 100) + "%" }} /></div>
          <div className="row between"><span>{money(b.spent)} of {money(b.amount)}</span><b>{b.percent}%</b></div>
          <p className={st === "ok" ? "muted" : "alert"}>{st !== "ok" && <AlertTriangle size={14} />} {b.remaining >= 0 ? `${money(b.remaining)} remaining` : `Over budget by ${money(-b.remaining)}`}{st === "warn" && " — close to your limit"}</p>
        </div>);
      })}</div> : <div className="glass pad"><Empty text="No budgets for this month. Pick a category and set a limit above." /></div>}
    </>
  );
}

/* ---------------- AI Assistant ---------------- */
function Assistant() {
  const [msgs, setMsgs] = useState([{ role: "ai", text: "Hi! I can analyze your real transactions. Pick a quick prompt or ask your own question." }]);
  const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [conf, setConf] = useState(true);
  useEffect(() => { api.get("/ai/status").then((s) => setConf(s.configured)).catch(() => {}); }, []);
  const quick = ["Analyze my spending habits", "Which categories do I spend most on?", "Give me a summary of this month", "Suggest practical ways to save money", "Recommend budgets for next month"];
  const send = async (m) => {
    if (!m.trim() || busy) return;
    setMsgs((x) => [...x, { role: "me", text: m }]); setText(""); setBusy(true);
    try { const r = await api.post("/ai/chat", { message: m }); setMsgs((x) => [...x, { role: "ai", text: r.reply }]); }
    catch (e) { setMsgs((x) => [...x, { role: "ai", text: e.message }]); }
    setBusy(false);
  };
  return (
    <div className="glass pad chat">
      {!conf && <div className="notice"><AlertTriangle size={16} /> Gemini isn't configured. Add GEMINI_API_KEY to backend/.env and restart the backend. Everything else still works.</div>}
      <div className="msgs">{msgs.map((m, i) => <div key={i} className={"msg " + m.role}>{m.text}</div>)}{busy && <div className="msg ai muted">Thinking…</div>}</div>
      <div className="chips">{quick.map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about your finances…" /><button className="btn sm" disabled={busy}><Send size={16} /> Send</button></form>
    </div>
  );
}

/* ---------------- Analytics ---------------- */
function Analytics() {
  const money = useMoney(); const [tab, setTab] = useState("weekly");
  const [d, error] = useLoad(() => api.get("/analytics"));
  if (!d) return <Loading error={error} />;
  const key = tab === "monthly" ? "month" : "label";
  return (
    <>
      <div className="tabs">{["weekly", "monthly", "yearly"].map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
      <div className="glass pad"><h3>{tab[0].toUpperCase() + tab.slice(1)} spending</h3><ResponsiveContainer width="100%" height={280}><BarChart data={d[tab]}>
        <CartesianGrid stroke="#ffffff14" vertical={false} /><XAxis dataKey={key} stroke="#8b95c9" /><YAxis stroke="#8b95c9" /><Tooltip contentStyle={tip} formatter={money} /><Legend />
        <Bar dataKey="income" fill="#34d399" radius={[6, 6, 0, 0]} /><Bar dataKey="expense" fill="#7c5cff" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
      <div className="grid2">
        <div className="glass pad"><h3>Income & expense trend (12 months)</h3><ResponsiveContainer width="100%" height={260}><LineChart data={d.monthly}>
          <CartesianGrid stroke="#ffffff14" vertical={false} /><XAxis dataKey="month" stroke="#8b95c9" /><YAxis stroke="#8b95c9" /><Tooltip contentStyle={tip} formatter={money} /><Legend />
          <Line dataKey="income" stroke="#34d399" strokeWidth={2} /><Line dataKey="expense" stroke="#fb7185" strokeWidth={2} /><Line dataKey="savings" stroke="#2f8bff" strokeWidth={2} /></LineChart></ResponsiveContainer></div>
        <div className="glass pad"><h3>Categories: this month vs last</h3>{d.comparison.length ? <ResponsiveContainer width="100%" height={260}><BarChart data={d.comparison}>
          <CartesianGrid stroke="#ffffff14" vertical={false} /><XAxis dataKey="name" stroke="#8b95c9" /><YAxis stroke="#8b95c9" /><Tooltip contentStyle={tip} formatter={money} /><Legend />
          <Bar dataKey="last" name="Last month" fill="#2f8bff" radius={[6, 6, 0, 0]} /><Bar dataKey="this" name="This month" fill="#7c5cff" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer> : <Empty text="Not enough data yet." />}</div>
      </div>
    </>
  );
}

/* ---------------- Reports ---------------- */
function Reports() {
  const money = useMoney(); const [month, setMonth] = useState(thisMonth()); const [err, setErr] = useState("");
  const [r, error] = useLoad(() => api.get("/reports/monthly?month=" + month), [month]);
  return (
    <>
      <div className="row wrap gap"><input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        <button className="btn sm" onClick={() => api.pdf(month).catch((e) => setErr(e.message))}><Download size={16} /> Download PDF</button>{err && <span className="err">{err}</span>}</div>
      {!r ? <Loading error={error} /> : <>
        <div className="grid4">
          <Stat icon={TrendingUp} label="Income" value={money(r.income)} tone="green" /><Stat icon={TrendingDown} label="Expenses" value={money(r.expense)} tone="red" />
          <Stat icon={Wallet} label="Savings" value={money(r.savings)} tone="blue" /><Stat icon={Sparkles} label="Savings rate" value={r.savings_rate + "%"} tone="purple" /></div>
        <div className="grid2">
          <div className="glass pad"><h3>Spending by category</h3>{r.categories.length ? r.categories.map((c) => <p className="row between" key={c.name}><span>{c.name}</span><b>{money(c.value)}</b></p>) : <Empty text="No expenses in this month." />}</div>
          <div className="glass pad"><h3>Transactions ({r.transactions.length})</h3><div className="scroll short">{r.transactions.length ? <table><tbody>{r.transactions.map((t) => <TxRow key={t.id} t={t} money={money} />)}</tbody></table> : <Empty text="Nothing recorded." />}</div></div>
        </div></>}
    </>
  );
}

/* ---------------- Profile ---------------- */
function Profile() {
  const { user, setUser } = useApp();
  const [f, setF] = useState({ name: user.name, currency: user.currency, password: "" }); const [msg, setMsg] = useState(""); const [error, setError] = useState("");
  const save = async (e) => {
    e.preventDefault(); setMsg(""); setError("");
    if (f.name.trim().length < 2) return setError("Name must be at least 2 characters");
    if (f.password && f.password.length < 6) return setError("Password must be at least 6 characters");
    try { setUser(await api.put("/me", f)); setF({ ...f, password: "" }); setMsg("Profile saved"); } catch (er) { setError(er.message); }
  };
  return (
    <form className="glass pad narrow" onSubmit={save} noValidate>
      <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label>Email<input value={user.email} disabled /></label>
      <label>Currency<select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{["INR", "USD", "EUR", "GBP", "JPY", "AUD", "CAD"].map((c) => <option key={c}>{c}</option>)}</select></label>
      <label>New password (optional)<input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
      {error && <p className="err">{error}</p>}{msg && <p className="pos">{msg}</p>}
      <button className="btn">Save changes</button>
    </form>
  );
}

/* ---------------- Shell ---------------- */
const NAV = [
  ["dashboard", "Dashboard", LayoutDashboard], ["income", "Income", TrendingUp], ["expense", "Expenses", TrendingDown], ["budgets", "Budgets", Wallet],
  ["ai", "AI Assistant", Sparkles], ["analytics", "Analytics", BarChart3], ["reports", "Reports", FileText], ["profile", "Profile", User],
];
export default function App() {
  const [user, setUser] = useState(null); const [ready, setReady] = useState(!getToken());
  const [meta, setMeta] = useState(null); const [page, setPage] = useState("dashboard");
  useEffect(() => { if (getToken()) api.get("/me").then(setUser).catch(() => {}).finally(() => setReady(true)); }, []);
  useEffect(() => { if (user) api.get("/meta").then(setMeta).catch(() => {}); }, [user]);
  if (!ready) return null;
  if (!user) return <Auth onAuth={setUser} />;
  if (!meta) return <div className="auth-wrap"><p className="muted">Loading…</p></div>;
  const logout = () => { clearSession(); setUser(null); setPage("dashboard"); };
  const title = NAV.find((n) => n[0] === page)[1];
  const view = { dashboard: <Dashboard />, income: <Transactions type="income" />, expense: <Transactions type="expense" />, budgets: <Budgets />, ai: <Assistant />, analytics: <Analytics />, reports: <Reports />, profile: <Profile /> }[page];
  return (
    <Ctx.Provider value={{ user, setUser, meta }}>
      <div className="shell">
        <aside className="side"><div className="logo"><Wallet size={22} /> FinWise AI</div>
          <nav>{NAV.map(([k, label, I]) => <button key={k} className={page === k ? "on" : ""} onClick={() => setPage(k)}><I size={18} /><span>{label}</span></button>)}</nav>
          <button className="logout" onClick={logout}><LogOut size={18} /><span>Log out</span></button></aside>
        <main><header><h1>{title}</h1><span className="muted">{user.name}</span></header><section key={page + user.currency}>{view}</section></main>
      </div>
    </Ctx.Provider>
  );
}
