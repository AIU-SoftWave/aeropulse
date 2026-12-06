# Live Web Dashboard (`R7`)

This folder holds the **browser monitoring dashboard** served directly by the Node.js backend at `http://localhost:3000`.

## Why We Built It This Way
- **`R7` (Real-Time Visibility & Control):** Polls `GET /api/data` every `1.5 s` to display live dust, temperature, humidity, actuator states, and a Chart.js trend graph with zero frontend build tools.
- **Dual-Axis Chart:** Plots `Dust (ug/m3)` on the left axis and `Temp (°C)` on the right axis over the latest 60 SQLite readings (`chart.update('none')`).

## How to Open It
1. Make sure Mosquitto (`docker compose up -d`) and the backend (`cd backend && npm start`) are running.
2. Open **`http://localhost:3000`** in any modern browser.
3. Confirm the top-right badge reads **`MQTTS :8883 Connected`**.

## Tomorrow's TA Demo (Live Charts & Manual Override)
1. Point out the green **`AIR QUALITY NORMAL`** banner and live Chart.js lines updating as sensor readings arrive.
2. Click **`Force Fan ON`** (`POST /api/control`) — the mode badge switches to **`MANUAL OVERRIDE (ON)`**, the RGB LED pill turns **`RED`**, and the fan/buzzer turn on immediately.
3. Click **`Force Fan OFF`** to test remote shutoff, then click **`Return to Auto (R8)`** to resume automatic threshold control.

## Short TA Q&A
- **Why poll every `1.5 s`?** Simple `fetch` polling matches our `2 s` sensor cadence cleanly and recovers automatically after restarts.
- **Why separate Y-axes?** Dust (`0–800 ug/m3`) and temperature (`15–45 °C`) live on different scales, so dual axes keep both trends easy to read.
- **What happens during an alert?** If dust exceeds `500 ug/m3` or temperature exceeds `30 °C`, the top banner turns red, the matching metric card highlights, and the fan/buzzer switch `ON`.
- **Where are files served from?** Express serves `dashboard/public/index.html` directly on port `3000`, so there is only one URL to open in lab.
