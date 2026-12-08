// FinWise AI - Database Connection
// JavaScript + SQLite

const Database = require("better-sqlite3");
const path = require("path");

// Connect to the existing database
const dbPath = path.join(__dirname, "finwise.db");

const db = new Database(dbPath);

// Enable foreign keys
db.pragma("foreign_keys = ON");

// Create tables if they do not already exist
db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        pw TEXT NOT NULL,
        currency TEXT DEFAULT 'INR'
    );

    CREATE TABLE IF NOT EXISTS tx (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
        amount REAL NOT NULL CHECK(amount > 0),
        category TEXT NOT NULL,
        date TEXT NOT NULL,
        method TEXT DEFAULT 'Cash',
        note TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS budgets (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        month TEXT NOT NULL,
        category TEXT NOT NULL,
        amount REAL NOT NULL CHECK(amount > 0),
        UNIQUE(user_id, month, category)
    );
`);

console.log("FinWise AI database connected successfully!");

module.exports = db;