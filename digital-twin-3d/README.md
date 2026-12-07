# 3D Digital Twin — AIU Lab Air Quality

This folder is an interactive Three.js model of the CSE 464 air-quality build.
It shows the Raspberry Pi 4 + Hanback HAT, all 10 modules, all 26 jumper wires,
the MQTTS server, and a closed-loop R8 simulation.

## Open it
1. Start the backend from the project root:
   `cd backend && npm install && npm start`
2. Open **http://localhost:3000/3d/** in Chrome or Edge.
3. The live dashboard is at `http://localhost:3000/`.

No build step is needed: the page loads Three.js from a CDN.

## Mode 1 — Guided Video Tutorial
The 11 chapters follow the real build order: Pi/HAT, DHT11, dust sensor, LCD,
relay, fan, buzzer + RGB LED, button, MQTTS, R8 rules, and the live demo.
Use **Play/Pause**, **Prev/Next**, the timeline, or a speed setting. Each chapter
flies the camera into place, reveals the new parts and wires, highlights the
focus component, and types the matching Python/backend snippet. Step 11 runs a
smoke spike at **640 µg/m³**, turns on the fan, red LED, buzzer and LCD alert,
then lets the fan clear the dust back to green.

## Mode 2 — Free 3D Explorer
Click **Skip to 3D Explorer** (or mode 2) to see all parts and wires. Drag to
orbit, scroll to zoom, hover a module for its name and requirement tags, and
click it for Overview, Wiring & Pins, and Component Code. Double-click a part
to fly closer. Click the **3D push button** to spike the dust to 640 or clear
it back to 95.

The right-hand simulator lets you drag dust, temperature and humidity, apply
presets, and force the fan ON/OFF/AUTO. In AUTO, the R8 rule opens the relay
above 500 µg/m³ or 30 °C and the running fan visibly clears the dust. The
optional **Live Backend** button polls `/api/data` and posts fan commands.

## CSE 464 demo tip
Replay the guided tutorial for the wiring story, then skip to the explorer and
press the 3D push button to show Sense → Think → Act live.
