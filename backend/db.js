const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'telemetry.db'));

db.exec(`CREATE TABLE IF NOT EXISTS telemetry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT, topic TEXT, temp REAL, humidity REAL, dust REAL,
  i2c_status TEXT, fan TEXT, alarm TEXT, source TEXT
)`);

const insertStmt = db.prepare(
  'INSERT INTO telemetry (ts, topic, temp, humidity, dust, i2c_status, fan, alarm, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
const latestStmt = db.prepare('SELECT * FROM telemetry ORDER BY id DESC LIMIT 1');
const historyStmt = db.prepare('SELECT * FROM telemetry ORDER BY id DESC LIMIT ?');

function insertReading(r) {
  return insertStmt.run(
    r.ts ?? new Date().toISOString(), r.topic ?? null, r.temp ?? null, r.humidity ?? null,
    r.dust ?? null, r.i2c_status ?? null, r.fan ?? null, r.alarm ?? null, r.source ?? null
  );
}
const getLatest = () => latestStmt.get() || null;
const getHistory = (limit = 60) => historyStmt.all(Number(limit) || 60).reverse();

module.exports = { insertReading, getLatest, getHistory };
