require("dotenv").config();

const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const PDFDocument = require("pdfkit");
const db = require("./database");

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT) || 5000;
const SECRET = process.env.SECRET_KEY || "dev-secret-change-me";
const GEMINI_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

const EXP_CATS = [
    "Food", "Rent", "Transport", "Shopping", "Bills",
    "Health", "Entertainment", "Education", "Other"
];

const INC_CATS = [
    "Salary", "Freelance", "Investments", "Gift", "Other"
];

const METHODS = ["Cash", "Card", "UPI", "Bank Transfer"];

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "JPY", "AUD", "CAD"];

function sendError(res, message, status = 400) {
    return res.status(status).json({ error: message });
}

function getUser(id) {
    return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
}

function publicUser(user) {
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        currency: user.currency
    };
}

function createSession(user) {
    return {
        token: jwt.sign(
            { id: user.id },
            SECRET,
            { expiresIn: "7d" }
        ),
        user: publicUser(user)
    };
}

// Verify old Flask passwords and new bcrypt passwords
function verifyPassword(password, storedHash) {

    if (!storedHash) return false;

    if (storedHash.startsWith("$2")) {
        return bcrypt.compareSync(password, storedHash);
    }

    try {
        const parts = storedHash.split("$");

        const method = parts[0];
        const salt = parts[1];
        const expectedHex = parts[2];

        if (!method || !salt || !expectedHex) return false;

        const expected = Buffer.from(expectedHex, "hex");

        if (expected.length === 0) return false;

        let actual;

        if (method.startsWith("pbkdf2:")) {

            const bits = method.split(":");

            const digest = bits[1] || "sha256";
            const iterations = Number(bits[2]) || 600000;

            actual = crypto.pbkdf2Sync(
                password,
                salt,
                iterations,
                expected.length,
                digest
            );

        } else if (method.startsWith("scrypt:")) {

            const bits = method.split(":");

            const N = Number(bits[1]) || 32768;
            const r = Number(bits[2]) || 8;
            const p = Number(bits[3]) || 1;

            actual = crypto.scryptSync(
                password,
                salt,
                expected.length,
                {
                    N,
                    r,
                    p,
                    maxmem: 128 * 1024 * 1024
                }
            );

        } else {
            return false;
        }

        return actual.length === expected.length &&
            crypto.timingSafeEqual(actual, expected);

    } catch {
        return false;
    }
}

// Authentication middleware
function auth(req, res, next) {

    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
        return sendError(res, "Not logged in", 401);
    }

    try {

        const decoded = jwt.verify(header.slice(7), SECRET);

        const user = getUser(decoded.id);

        if (!user) {
            return sendError(res, "User not found", 401);
        }

        req.user = user;

        next();

    } catch {
        return sendError(
            res,
            "Session expired. Please log in again.",
            401
        );
    }
}

// Date helpers
function localDateString(date = new Date()) {

    const year = date.getFullYear();

    const month = String(date.getMonth() + 1).padStart(2, "0");

    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function currentMonth() {
    return localDateString().slice(0, 7);
}

function shiftMonth(offset) {

    const d = new Date();

    d.setDate(1);

    d.setMonth(d.getMonth() + offset);

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function validDate(value) {

    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
        return false;
    }

    const d = new Date(`${value}T00:00:00`);

    return !Number.isNaN(d.getTime()) &&
        localDateString(d) === value;
}

function validMonth(value) {

    return typeof value === "string" &&
        /^\d{4}-\d{2}$/.test(value) &&
        validDate(`${value}-01`);
}

function round2(value) {

    return Math.round(
        (Number(value) + Number.EPSILON) * 100
    ) / 100;
}

// ------------------------------------
// DEMO ACCOUNT
// ------------------------------------

function seedDemo() {

    const existing = db.prepare(
        "SELECT id FROM users WHERE email = ?"
    ).get("demo@finwise.ai");

    if (existing) return;

    const result = db.prepare(
        "INSERT INTO users(name,email,pw,currency) VALUES(?,?,?,?)"
    ).run(
        "Demo User",
        "demo@finwise.ai",
        bcrypt.hashSync("demo1234", 10),
        "INR"
    );

    const userId = Number(result.lastInsertRowid);

    const insertTx = db.prepare(`
        INSERT INTO tx(user_id,type,amount,category,date,method,note)
        VALUES(?,?,?,?,?,?,?)
    `);

    const rng = crypto.createHash("sha256")
        .update("finwise-demo-seed")
        .digest();

    const expenseGroups = [
        ["Food", 200, 900, 8],
        ["Transport", 80, 600, 5],
        ["Shopping", 500, 4000, 2],
        ["Bills", 400, 2500, 3],
        ["Entertainment", 200, 1500, 3],
        ["Health", 300, 2000, 1]
    ];

    for (let offset = 5; offset >= 0; offset--) {

        const month = shiftMonth(-offset);

        const [year, monthNumber] = month.split("-").map(Number);

        const daysInMonth = new Date(
            year,
            monthNumber,
            0
        ).getDate();

        insertTx.run(
            userId,
            "income",
            60000,
            "Salary",
            `${month}-01`,
            "Bank Transfer",
            "Monthly salary"
        );

        insertTx.run(
            userId,
            "income",
            8000,
            "Freelance",
            `${month}-${String(Math.min(15, daysInMonth)).padStart(2, "0")}`,
            "UPI",
            "Side project"
        );

        insertTx.run(
            userId,
            "expense",
            15000,
            "Rent",
            `${month}-03`,
            "Bank Transfer",
            "House rent"
        );

        let index = 0;

        for (const [category, low, high, count] of expenseGroups) {

            for (let j = 0; j < count; j++) {

                const fraction = rng[(offset + index) % rng.length] / 255;

                const amount = Math.round(
                    low + fraction * (high - low)
                );

                const day = Math.min(2 + j, daysInMonth);

                insertTx.run(
                    userId,
                    "expense",
                    amount,
                    category,
                    `${month}-${String(day).padStart(2, "0")}`,
                    METHODS[index % METHODS.length],
                    ""
                );

                index++;
            }
        }
    }

    const insertBudget = db.prepare(`
        INSERT INTO budgets(user_id,month,category,amount)
        VALUES(?,?,?,?)
    `);

    const month = currentMonth();

    insertBudget.run(userId, month, "Food", 6000);
    insertBudget.run(userId, month, "Shopping", 4000);
    insertBudget.run(userId, month, "Entertainment", 2500);
    insertBudget.run(userId, month, "Transport", 2500);

    console.log("FinWise demo account created.");
}

// ------------------------------------
// AUTH ROUTES
// ------------------------------------

app.post("/api/auth/register", (req, res) => {

    const name = String(req.body.name || "").trim();

    const email = String(req.body.email || "")
        .trim()
        .toLowerCase();

    const password = String(req.body.password || "");

    if (name.length < 2) {
        return sendError(res, "Name must be at least 2 characters");
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendError(res, "Enter a valid email");
    }

    if (password.length < 6) {
        return sendError(res, "Password must be at least 6 characters");
    }

    if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
        return sendError(res, "Email already registered", 409);
    }

    try {

        const result = db.prepare(
            "INSERT INTO users(name,email,pw) VALUES(?,?,?)"
        ).run(
            name,
            email,
            bcrypt.hashSync(password, 10)
        );

        return res.status(201).json(
            createSession(getUser(Number(result.lastInsertRowid)))
        );

    } catch (err) {

        if (err.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return sendError(res, "Email already registered", 409);
        }

        throw err;
    }
});

app.post("/api/auth/login", (req, res) => {

    const email = String(req.body.email || "")
        .trim()
        .toLowerCase();

    const password = String(req.body.password || "");

    const user = db.prepare(
        "SELECT * FROM users WHERE email = ?"
    ).get(email);

    if (!user || !verifyPassword(password, user.pw)) {
        return sendError(res, "Invalid email or password", 401);
    }

    if (!user.pw.startsWith("$2")) {

        db.prepare("UPDATE users SET pw = ? WHERE id = ?")
            .run(
                bcrypt.hashSync(password, 10),
                user.id
            );
    }

    return res.json(createSession(user));
});

app.post("/api/auth/demo", (req, res) => {

    seedDemo();

    const user = db.prepare(
        "SELECT * FROM users WHERE email = ?"
    ).get("demo@finwise.ai");

    return res.json(createSession(user));
});

// ------------------------------------
// PROFILE ROUTES
// ------------------------------------

app.get("/api/me", auth, (req, res) => {

    res.json(publicUser(req.user));

});

app.put("/api/me", auth, (req, res) => {

    const name = String(req.body.name || req.user.name).trim();

    const currency = req.body.currency || req.user.currency;

    const password = req.body.password
        ? String(req.body.password)
        : "";

    if (name.length < 2) {
        return sendError(res, "Name must be at least 2 characters");
    }

    if (!CURRENCIES.includes(currency)) {
        return sendError(res, "Unsupported currency");
    }

    if (password && password.length < 6) {
        return sendError(res, "Password must be at least 6 characters");
    }

    if (password) {

        db.prepare("UPDATE users SET pw = ? WHERE id = ?")
            .run(
                bcrypt.hashSync(password, 10),
                req.user.id
            );
    }

    db.prepare(
        "UPDATE users SET name = ?, currency = ? WHERE id = ?"
    ).run(
        name,
        currency,
        req.user.id
    );

    res.json(publicUser(getUser(req.user.id)));

});

// ------------------------------------
// META ROUTE
// ------------------------------------

app.get("/api/meta", (req, res) => {

    res.json({
        expense: EXP_CATS,
        income: INC_CATS,
        methods: METHODS
    });

});

// ------------------------------------
// TRANSACTION ROUTES
// ------------------------------------

function cleanTransaction(data) {

    const type = data.type;

    if (!["income", "expense"].includes(type)) {
        return { error: "Invalid type" };
    }

    const amount = Number(data.amount);

    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) {
        return { error: "Amount must be greater than 0" };
    }

    const categories = type === "income"
        ? INC_CATS
        : EXP_CATS;

    if (!categories.includes(data.category)) {
        return { error: "Choose a valid category" };
    }

    if (!validDate(data.date)) {
        return { error: "Choose a valid date" };
    }

    const method = data.method || "Cash";

    if (!METHODS.includes(method)) {
        return { error: "Invalid payment method" };
    }

    return {
        value: [
            type,
            round2(amount),
            data.category,
            data.date,
            method,
            String(data.note || "").slice(0, 200)
        ]
    };
}

app.get("/api/transactions", auth, (req, res) => {

    let sql = "SELECT * FROM tx WHERE user_id = ?";

    const params = [req.user.id];

    for (const key of ["type", "category", "method"]) {

        if (req.query[key]) {

            sql += ` AND ${key} = ?`;

            params.push(req.query[key]);
        }
    }

    if (req.query.from) {

        sql += " AND date >= ?";

        params.push(req.query.from);
    }

    if (req.query.to) {

        sql += " AND date <= ?";

        params.push(req.query.to);
    }

    if (req.query.q) {

        sql += " AND (note LIKE ? OR category LIKE ?)";

        params.push(
            `%${req.query.q}%`,
            `%${req.query.q}%`
        );
    }

    sql += " ORDER BY date DESC, id DESC";

    if (/^\d+$/.test(String(req.query.limit || ""))) {

        sql += " LIMIT ?";

        params.push(Number(req.query.limit));
    }

    res.json(db.prepare(sql).all(...params));

});

app.post("/api/transactions", auth, (req, res) => {

    const cleaned = cleanTransaction(req.body);

    if (cleaned.error) {
        return sendError(res, cleaned.error);
    }

    const result = db.prepare(`
        INSERT INTO tx(user_id,type,amount,category,date,method,note)
        VALUES(?,?,?,?,?,?,?)
    `).run(
        req.user.id,
        ...cleaned.value
    );

    const saved = db.prepare(
        "SELECT * FROM tx WHERE id = ?"
    ).get(Number(result.lastInsertRowid));

    res.status(201).json(saved);

});

app.put("/api/transactions/:id", auth, (req, res) => {

    const id = Number(req.params.id);

    const existing = db.prepare(
        "SELECT id FROM tx WHERE id = ? AND user_id = ?"
    ).get(id, req.user.id);

    if (!existing) {
        return sendError(res, "Not found", 404);
    }

    const cleaned = cleanTransaction(req.body);

    if (cleaned.error) {
        return sendError(res, cleaned.error);
    }

    db.prepare(`
        UPDATE tx
        SET type = ?, amount = ?, category = ?, date = ?, method = ?, note = ?
        WHERE id = ? AND user_id = ?
    `).run(
        ...cleaned.value,
        id,
        req.user.id
    );

    res.json(
        db.prepare("SELECT * FROM tx WHERE id = ?").get(id)
    );

});

app.delete("/api/transactions/:id", auth, (req, res) => {

    const result = db.prepare(
        "DELETE FROM tx WHERE id = ? AND user_id = ?"
    ).run(
        Number(req.params.id),
        req.user.id
    );

    if (!result.changes) {
        return sendError(res, "Not found", 404);
    }

    res.json({ ok: true });

});

// ------------------------------------
// BUDGET ROUTES
// ------------------------------------

app.get("/api/budgets", auth, (req, res) => {

    const month = req.query.month || currentMonth();

    if (!validMonth(month)) {
        return sendError(res, "Invalid month");
    }

    const budgets = db.prepare(`
        SELECT * FROM budgets
        WHERE user_id = ? AND month = ?
        ORDER BY category
    `).all(
        req.user.id,
        month
    );

    const output = budgets.map(budget => {

        const spent = db.prepare(`
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM tx
            WHERE user_id = ?
            AND type = 'expense'
            AND category = ?
            AND substr(date, 1, 7) = ?
        `).get(
            req.user.id,
            budget.category,
            month
        ).total;

        return {
            ...budget,
            spent: round2(spent),
            remaining: round2(budget.amount - spent),
            percent: round2(spent / budget.amount * 100)
        };

    });

    res.json(output);

});

app.post("/api/budgets", auth, (req, res) => {

    const month = req.body.month || "";

    const category = req.body.category;

    const amount = Number(req.body.amount);

    if (!validMonth(month)) {
        return sendError(res, "Choose a valid month");
    }

    if (!EXP_CATS.includes(category)) {
        return sendError(res, "Choose a valid category");
    }

    if (!Number.isFinite(amount) || amount <= 0) {
        return sendError(res, "Budget must be greater than 0");
    }

    db.prepare(`
        INSERT INTO budgets(user_id, month, category, amount)
        VALUES(?, ?, ?, ?)
        ON CONFLICT(user_id, month, category)
        DO UPDATE SET amount = excluded.amount
    `).run(
        req.user.id,
        month,
        category,
        round2(amount)
    );

    res.status(201).json({ ok: true });

});

app.delete("/api/budgets/:id", auth, (req, res) => {

    const result = db.prepare(
        "DELETE FROM budgets WHERE id = ? AND user_id = ?"
    ).run(
        Number(req.params.id),
        req.user.id
    );

    if (!result.changes) {
        return sendError(res, "Not found", 404);
    }

    res.json({ ok: true });

});

// ------------------------------------
// DASHBOARD AND ANALYTICS HELPERS
// ------------------------------------

function sums(userId, condition = "", params = []) {

    const rows = db.prepare(`
        SELECT type, COALESCE(SUM(amount), 0) AS total
        FROM tx
        WHERE user_id = ? ${condition}
        GROUP BY type
    `).all(
        userId,
        ...params
    );

    const values = {
        income: 0,
        expense: 0
    };

    for (const row of rows) {
        values[row.type] = row.total;
    }

    return [
        round2(values.income),
        round2(values.expense)
    ];
}

function byCategory(userId, month) {

    return db.prepare(`
        SELECT category AS name, ROUND(SUM(amount), 2) AS value
        FROM tx
        WHERE user_id = ?
        AND type = 'expense'
        AND substr(date, 1, 7) = ?
        GROUP BY category
        ORDER BY value DESC
    `).all(
        userId,
        month
    );
}

function monthlySeries(userId, count = 6) {

    const output = [];

    for (let i = count - 1; i >= 0; i--) {

        const key = shiftMonth(-i);

        const [income, expense] = sums(
            userId,
            "AND substr(date, 1, 7) = ?",
            [key]
        );

        const [year, month] = key.split("-").map(Number);

        const label = new Date(
            year,
            month - 1,
            1
        ).toLocaleDateString("en-US", {
            month: "short",
            year: "2-digit"
        });

        output.push({
            month: label,
            key,
            income,
            expense,
            savings: round2(income - expense)
        });
    }

    return output;
}

// ------------------------------------
// DASHBOARD
// ------------------------------------

app.get("/api/dashboard", auth, (req, res) => {

    const userId = req.user.id;

    const [income, expense] = sums(userId);

    const month = currentMonth();

    const [monthIncome, monthExpense] = sums(
        userId,
        "AND substr(date, 1, 7) = ?",
        [month]
    );

    const recent = db.prepare(`
        SELECT * FROM tx
        WHERE user_id = ?
        ORDER BY date DESC, id DESC
        LIMIT 6
    `).all(userId);

    res.json({
        income,
        expense,
        balance: round2(income - expense),
        savings: round2(monthIncome - monthExpense),
        month_income: monthIncome,
        month_expense: monthExpense,
        monthly: monthlySeries(userId, 6),
        categories: byCategory(userId, month),
        recent
    });

});

// ------------------------------------
// ANALYTICS
// ------------------------------------

app.get("/api/analytics", auth, (req, res) => {

    const userId = req.user.id;

    const now = new Date();

    const weekly = [];

    for (let i = 7; i >= 0; i--) {

        const start = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate()
        );

        const daysSinceMonday = (start.getDay() + 6) % 7;

        start.setDate(
            start.getDate() - daysSinceMonday - 7 * i
        );

        const end = new Date(start);

        end.setDate(end.getDate() + 6);

        const [income, expense] = sums(
            userId,
            "AND date >= ? AND date <= ?",
            [
                localDateString(start),
                localDateString(end)
            ]
        );

        weekly.push({
            label: start.toLocaleDateString("en-US", {
                day: "2-digit",
                month: "short"
            }),
            income,
            expense
        });
    }

    const yearly = [];

    for (
        let year = now.getFullYear() - 2;
        year <= now.getFullYear();
        year++
    ) {

        const [income, expense] = sums(
            userId,
            "AND substr(date, 1, 4) = ?",
            [String(year)]
        );

        yearly.push({
            label: String(year),
            income,
            expense
        });
    }

    const thisMonth = currentMonth();

    const lastMonth = shiftMonth(-1);

    const current = byCategory(userId, thisMonth);

    const previous = byCategory(userId, lastMonth);

    const currentMap = Object.fromEntries(
        current.map(item => [item.name, item.value])
    );

    const previousMap = Object.fromEntries(
        previous.map(item => [item.name, item.value])
    );

    const comparison = [...new Set([
        ...Object.keys(currentMap),
        ...Object.keys(previousMap)
    ])].sort().map(name => ({
        name,
        this: currentMap[name] || 0,
        last: previousMap[name] || 0
    }));

    res.json({
        weekly,
        monthly: monthlySeries(userId, 12),
        yearly,
        comparison
    });

});

// ------------------------------------
// MONTHLY REPORTS
// ------------------------------------

function reportData(userId, month) {

    const [income, expense] = sums(
        userId,
        "AND substr(date, 1, 7) = ?",
        [month]
    );

    const categories = byCategory(userId, month);

    const transactions = db.prepare(`
        SELECT * FROM tx
        WHERE user_id = ?
        AND substr(date, 1, 7) = ?
        ORDER BY date
    `).all(
        userId,
        month
    );

    return {
        month,
        income,
        expense,
        savings: round2(income - expense),
        savings_rate: income
            ? round2((income - expense) / income * 100)
            : 0,
        categories,
        transactions
    };
}

function requestedMonth(req) {

    const month = req.query.month || currentMonth();

    return validMonth(month) ? month : null;
}

app.get("/api/reports/monthly", auth, (req, res) => {

    const month = requestedMonth(req);

    if (!month) {
        return sendError(res, "Invalid month");
    }

    res.json(reportData(req.user.id, month));

});

// ------------------------------------
// PDF REPORT
// ------------------------------------

app.get("/api/reports/monthly/pdf", auth, (req, res) => {

    const month = requestedMonth(req);

    if (!month) {
        return sendError(res, "Invalid month");
    }

    const report = reportData(req.user.id, month);

    const currency = req.user.currency;

    const doc = new PDFDocument({
        margin: 45,
        size: "A4"
    });

    res.setHeader("Content-Type", "application/pdf");

    res.setHeader(
        "Content-Disposition",
        `attachment; filename="FinWise-${month}.pdf"`
    );

    doc.pipe(res);

    doc.fontSize(20).text(
        `FinWise AI - Monthly Report (${month})`
    );

    doc.moveDown(0.5);

    doc.fontSize(11).text(
        `Prepared for ${req.user.name}`
    );

    doc.moveDown();

    doc.fontSize(13).text("Summary");

    doc.moveDown(0.4);

    doc.fontSize(10);

    doc.text(
        `Income: ${currency} ${report.income.toFixed(2)}`
    );

    doc.text(
        `Expenses: ${currency} ${report.expense.toFixed(2)}`
    );

    doc.text(
        `Savings: ${currency} ${report.savings.toFixed(2)}`
    );

    doc.text(
        `Savings rate: ${report.savings_rate}%`
    );

    doc.moveDown();

    doc.fontSize(13).text("Spending by category");

    doc.moveDown(0.4);

    doc.fontSize(10);

    if (report.categories.length) {

        for (const item of report.categories) {

            doc.text(
                `${item.name}: ${currency} ${Number(item.value).toFixed(2)}`
            );
        }

    } else {

        doc.text("No expenses");
    }

    doc.moveDown();

    doc.fontSize(13).text("Transactions");

    doc.moveDown(0.4);

    doc.fontSize(8);

    if (report.transactions.length) {

        for (const tx of report.transactions) {

            doc.text(
                `${tx.date} | ${tx.type} | ${tx.category} | ${tx.method} | ${currency} ${Number(tx.amount).toFixed(2)}`
            );
        }

    } else {

        doc.text("No transactions");
    }

    doc.end();

});

// ------------------------------------
// GEMINI AI CHAT
// ------------------------------------

app.post("/api/ai/chat", auth, async (req, res) => {

    if (!GEMINI_KEY) {

        return res.json({
            configured: false,
            reply: "Gemini is not configured. Add GEMINI_API_KEY to backend/.env and restart the backend. The rest of the app works without it."
        });
    }

    const message = String(req.body.message || "").trim();

    if (!message) {
        return sendError(res, "Type a question first");
    }

    const userId = req.user.id;

    const month = currentMonth();

    const [income, expense] = sums(userId);

    const recentTransactions = db.prepare(`
        SELECT date, type, category, amount, method, note
        FROM tx
        WHERE user_id = ?
        ORDER BY date DESC, id DESC
        LIMIT 60
    `).all(userId);

    const budgets = db.prepare(`
        SELECT * FROM budgets
        WHERE user_id = ? AND month = ?
    `).all(userId, month).map(budget => {

        const spent = db.prepare(`
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM tx
            WHERE user_id = ?
            AND type = 'expense'
            AND category = ?
            AND substr(date, 1, 7) = ?
        `).get(
            userId,
            budget.category,
            month
        ).total;

        return {
            category: budget.category,
            amount: budget.amount,
            spent: round2(spent),
            remaining: round2(budget.amount - spent)
        };
    });

    const context = {
        currency: req.user.currency,
        today: localDateString(),
        all_time: {
            income,
            expense
        },
        last_6_months: monthlySeries(userId, 6),
        this_month_by_category: byCategory(userId, month),
        budgets_this_month: budgets,
        recent_transactions: recentTransactions
    };

    const prompt = [
        "You are FinWise AI, a friendly personal finance assistant.",
        "Answer ONLY using this user's real data below.",
        "Be concise, use bullet points for advice, give concrete numbers, and say so if data is insufficient.",
        "",
        "USER DATA:",
        JSON.stringify(context),
        "",
        "QUESTION:",
        message
    ].join("\n");

    try {

        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
            {
                method: "POST",
                headers: {
                    "x-goog-api-key": GEMINI_KEY,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    contents: [
                        {
                            parts: [
                                { text: prompt }
                            ]
                        }
                    ]
                }),
                signal: AbortSignal.timeout(40000)
            }
        );

        if (!response.ok) {

            return res.status(502).json({
                configured: true,
                reply: `Gemini returned an error (${response.status}). Check your API key and model name in backend/.env.`
            });
        }

        const data = await response.json();

        const reply = data.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!reply) {

            return res.status(502).json({
                configured: true,
                reply: "Gemini returned an empty response."
            });
        }

        return res.json({
            configured: true,
            reply
        });

    } catch (err) {

        return res.status(502).json({
            configured: true,
            reply: `Could not reach Gemini: ${err.name}`
        });

    }

});

// ------------------------------------
// AI STATUS
// ------------------------------------

app.get("/api/ai/status", (req, res) => {

    res.json({
        configured: Boolean(GEMINI_KEY)
    });

});

// ------------------------------------
// BASIC ROUTES
// ------------------------------------

app.get("/", (req, res) => {

    res.send("FinWise AI JavaScript backend is running.");

});

// Handle unknown routes
app.use((req, res) => {

    res.status(404).json({
        error: "API route not found"
    });

});

// Error handler
app.use((err, req, res, next) => {

    console.error("Backend error:", err);

    res.status(500).json({
        error: "Internal server error"
    });

});

// Create demo account if it doesn't exist
seedDemo();

// Start server
app.listen(PORT, () => {

    console.log(
        `FinWise AI backend running at http://localhost:${PORT}`
    );

});