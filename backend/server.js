const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const express = require('express');
const cors = require('cors');
const mqtt = require('mqtt');
const { insertReading, getLatest, getHistory } = require('./db');
const { thresholds, evaluateRules } = require('./rules');

const PORT = Number(process.env.PORT || 3000);
const MQTT_HOST = process.env.MQTT_HOST || 'localhost';
const MQTT_PORT = Number(process.env.MQTT_PORT || 8883);
const DATA_TOPIC = process.env.MQTT_DATA_TOPIC || 'aiu/lab/air/data';
const TELEMETRY_TOPIC = process.env.MQTT_TELEMETRY_TOPIC || 'aiu/lab/air/telemetry';
const CONTROL_TOPIC = process.env.MQTT_CONTROL_TOPIC || 'aiu/lab/air/control';
const topics = [DATA_TOPIC, TELEMETRY_TOPIC];
const caPath = path.resolve(__dirname, process.env.MQTT_CA_CERT || '../certs/ca.crt');

let mqttConnected = false;
let manualOverride = { active: false, command: 'AUTO' };
let lastCommand = null;
let currentState = { ...evaluateRules({}, manualOverride), ts: null };

const client = mqtt.connect(`mqtts://${MQTT_HOST}:${MQTT_PORT}`, {
  ca: fs.readFileSync(caPath),
  username: process.env.MQTT_USER,
  password: process.env.MQTT_PASS,
  rejectUnauthorized: true,
  reconnectPeriod: 3000,
});

function publishControl(decision, ts) {
  const frame = { command: decision.command, relay: decision.relay, buzzer: decision.buzzer, led: decision.led, reason: decision.reason, ts };
  client.publish(CONTROL_TOPIC, JSON.stringify(frame), { qos: 1 });
  lastCommand = decision.command;
}

client.on('connect', () => {
  mqttConnected = true;
  client.subscribe(topics, { qos: 1 });
});
client.on('close', () => { mqttConnected = false; });
client.on('offline', () => { mqttConnected = false; });
client.on('error', (err) => console.error('MQTT error:', err.message));

client.on('message', (topic, payload) => {
  let msg;
  try { msg = JSON.parse(payload.toString()); } catch { return; }
  const ts = msg.ts || new Date().toISOString();
  const { temp = null, humidity = null, dust = null, i2c_status = null } = msg;
  const decision = evaluateRules({ dust, temp }, manualOverride);

  insertReading({
    ts, topic, temp, humidity, dust, i2c_status,
    fan: decision.command, alarm: decision.alert ? 'ON' : 'OFF',
    source: manualOverride.active ? 'manual' : 'auto',
  });
  currentState = { ...decision, ts };

  if (decision.command !== lastCommand || decision.alert) {
    publishControl(decision, ts);
  }
});

const app = express();
app.use(cors());
app.use(express.json());
app.use('/3d', express.static(path.resolve(__dirname, '../digital-twin-3d')));
app.use(express.static(path.resolve(__dirname, '../dashboard/public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mqttConnected, topics, controlTopic: CONTROL_TOPIC, thresholds });
});

app.get('/api/data', (_req, res) => {
  res.json({ latest: getLatest(), history: getHistory(60), state: currentState, override: manualOverride, thresholds, mqttConnected });
});

app.post('/api/control', (req, res) => {
  const command = req.body?.command;
  if (!['ON', 'OFF', 'AUTO'].includes(command)) {
    return res.status(400).json({ error: 'command must be ON, OFF, or AUTO' });
  }
  manualOverride = command === 'AUTO' ? { active: false, command: 'AUTO' } : { active: true, command };
  const decision = evaluateRules(getLatest() || {}, manualOverride);
  const ts = new Date().toISOString();
  currentState = { ...decision, ts };
  publishControl(decision, ts);
  return res.json({ ok: true, state: currentState, override: manualOverride });
});

app.listen(PORT, () => console.log(`Backend listening on :${PORT}`));
