/* ==========================================================================
   AeroPulse — Tab 3: Interactive HAT Pin Wiring Guide & M1-M6 Tracker
   Issue #12 · Aligned 100% with docs/WIRING_GUIDE.md & docs/REQUIREMENTS.md
   ========================================================================== */

(function () {
  "use strict";

  const RESERVED_PINS = {
    D00: "ID_SD (HAT EEPROM — FORBIDDEN)",
    D01: "ID_SC (HAT EEPROM — FORBIDDEN)",
    D02: "I2C1 SDA (Free CO2/VOC Bus — RESERVED)",
    D03: "I2C1 SCL (Free CO2/VOC Bus — RESERVED)",
    D07: "SPI0 CE1 (HAT SPI Bus — RESERVED)",
    D08: "SPI0 CE0 (Onboard ADC CS — RESERVED)",
    D09: "SPI0 MISO (Onboard ADC — RESERVED)",
    D10: "SPI0 MOSI (Onboard ADC — RESERVED)",
    D11: "SPI0 SCLK (Onboard ADC — RESERVED)",
    D14: "UART0 TXD (Serial Console — FORBIDDEN)",
    D15: "UART0 RXD (Serial Console — FORBIDDEN)",
  };

  const MODULES = [
    {
      id: "dust",
      name: "Sharp GP2Y1010 Dust Sensor",
      shortName: "GP2Y1010 Dust",
      silkscreen: "GP2Y1010 (Optical)",
      side: "left",
      slot: 0,
      color: "#38bdf8",
      rail: "5V",
      railClass: "rail-5v",
      bus: "HAT 8-Ch ADC A0 (SPI MCP3208 / I2C ADS7828) + D17 280 us IR LED Pulse",
      hatPins: ["A0", "D17"],
      connections: [
        { modPin: "V0 (Analog Out)", hatPin: "A0 (S row)", note: "Calibrated PM2.5 = clamp((V - 0.6)/0.005, 0, 500)" },
        { modPin: "LED (IR Pulse)", hatPin: "D17", note: "280 us pulse inside 320 us / 10 ms cycle" },
        { modPin: "VCC", hatPin: "A0 (V row, 5V)", note: "5V optical sensor supply" },
        { modPin: "GND", hatPin: "A0 (G row, GND)", note: "Common ground return" },
      ],
      safety:
        "Verify V0 stays within HAT ADC safe input range (0-3.3V / divider-safe). Never drive the IR LED pin continuously — always use the 280 us pulsed cycle. Slide SW1 OFF before wiring.",
      cmd: "python3 scripts/check_rpi_hardware.py --test dust",
    },
    {
      id: "dht11",
      name: "DHT11 Temp & Humidity",
      shortName: "DHT11 (J21)",
      silkscreen: "DHT11 (J21)",
      side: "left",
      slot: 1,
      color: "#60a5fa",
      rail: "3.3V",
      railClass: "rail-3v3",
      bus: "Single-Wire Digital Bidirectional (BCM D04)",
      hatPins: ["D04"],
      connections: [
        { modPin: "VCC", hatPin: "3V3", note: "3.3V logic-safe supply" },
        { modPin: "GND", hatPin: "GND", note: "Common ground" },
        { modPin: "DHT11 (DATA)", hatPin: "D04", note: "Poll >= 2.0 s interval (NFR-01)" },
      ],
      safety:
        "Power DHT11 from 3V3 (not 5V) so the bidirectional signal on D04 remains strictly 3.3V CMOS compliant for the Raspberry Pi SoC.",
      cmd: "python3 scripts/check_rpi_hardware.py --test dht11",
    },
    {
      id: "pir",
      name: "PIR Motion Sensor (Occupancy)",
      shortName: "PIR Motion (J6)",
      silkscreen: "PIR (J6)",
      side: "left",
      slot: 2,
      color: "#22d3ee",
      rail: "5V",
      railClass: "rail-5v",
      bus: "Digital Input (3.3V-safe HIGH on motion, BCM D27)",
      hatPins: ["D27"],
      connections: [
        { modPin: "VCC", hatPin: "5V", note: "Center 5V rail" },
        { modPin: "GND", hatPin: "GND", note: "Common ground" },
        { modPin: "PIR (OUT)", hatPin: "D27", note: "Drives 60 s unoccupied Eco timer" },
      ],
      safety:
        "Module VCC is 5V while its signal pin normally outputs ~3.3V HIGH. Measure the PIR signal pin with a multimeter (confirm <= 3.3V) before connecting directly to GPIO D27!",
      cmd: "python3 scripts/check_rpi_hardware.py --test pir",
    },
    {
      id: "switch",
      name: "Push Button (SWITCH)",
      shortName: "Push Button",
      silkscreen: "SWITCH",
      side: "left",
      slot: 3,
      color: "#a78bfa",
      rail: "3.3V",
      railClass: "rail-3v3",
      bus: "Digital Input with Internal Pull-Up (BCM D22)",
      hatPins: ["D22"],
      connections: [
        { modPin: "VCC", hatPin: "3V3", note: "3.3V pull-up rail" },
        { modPin: "GND", hatPin: "GND", note: "Common ground" },
        { modPin: "SW", hatPin: "D22", note: "Local manual override / silence buzzer" },
      ],
      safety:
        "Raspberry Pi GPIO pins are strictly 3.3V logic and NOT 5V tolerant. Always connect SWITCH VCC to 3V3 only.",
      cmd: "python3 scripts/check_rpi_hardware.py --test switch",
    },
    {
      id: "motor",
      name: "DC Motor Ventilation Fan",
      shortName: "DC Motor Fan",
      silkscreen: "MOTOR (H-Bridge)",
      side: "right",
      slot: 0,
      color: "#10b981",
      rail: "5V",
      railClass: "rail-5v",
      bus: "Hardware PWM0 (D18) + Digital Direction (D23)",
      hatPins: ["D18", "D23"],
      connections: [
        { modPin: "VCC", hatPin: "5V", note: "Center 5V high-current strip" },
        { modPin: "GND", hatPin: "GND", note: "Common ground" },
        { modPin: "DC_A (PWM)", hatPin: "D18", note: "Speed steps: 0% / 35% / 60% / 100%" },
        { modPin: "DC_B (DIR)", hatPin: "D23", note: "Motor direction control" },
      ],
      safety:
        "Power from HAT center 5V rail protected by polyfuse F1. Keep fan blades clear of loose jumper wires before sliding SW1 ON.",
      cmd: "python3 scripts/check_rpi_hardware.py --test motor",
    },
    {
      id: "relay",
      name: "5V Relay (SRD-05VDC-SL-C)",
      shortName: "5V Relay",
      silkscreen: "SRD-05VDC-SL-C",
      side: "right",
      slot: 1,
      color: "#f59e0b",
      rail: "5V",
      railClass: "rail-5v",
      bus: "Digital Output (BCM D24 · Configurable RELAY_ACTIVE_HIGH)",
      hatPins: ["D24"],
      connections: [
        { modPin: "VCC", hatPin: "5V", note: "Center 5V rail" },
        { modPin: "GND", hatPin: "GND", note: "Common ground" },
        { modPin: "RELAY (IN)", hatPin: "D24", note: "Exhaust purifier relay control" },
        { modPin: "NO / COM / NC", hatPin: "Screw Terminal", note: "Dry-contact / low-voltage DC only" },
      ],
      safety:
        "NEVER wire 220V AC mains to exposed student lab kit relays! Switch dry-contact or safe low-voltage DC (<= 12-24V) loads only, and verify active-HIGH/LOW polarity during M4.",
      cmd: "python3 scripts/check_rpi_hardware.py --test relay",
    },
    {
      id: "rgb",
      name: "RGB LED Module (LD1)",
      shortName: "RGB LED (LD1)",
      silkscreen: "RGB LED (LD1)",
      side: "right",
      slot: 2,
      color: "#34d399",
      rail: "Common GND",
      railClass: "rail-gnd",
      bus: "3x Digital / PWM Outputs (3.3V logic on D05, D06, D13)",
      hatPins: ["D05", "D06", "D13"],
      connections: [
        { modPin: "GND", hatPin: "GND", note: "Common cathode return" },
        { modPin: "R (Red)", hatPin: "D05", note: "POOR AQI red channel" },
        { modPin: "G (Green)", hatPin: "D06", note: "GOOD green / MODERATE yellow (R+G)" },
        { modPin: "B (Blue)", hatPin: "D13", note: "Manual override blue indicator" },
      ],
      safety:
        "Slide SW1 OFF before connecting RGB jumpers. Verify pure green, yellow, red, and blue channel mapping with the bring-up script.",
      cmd: "python3 scripts/check_rpi_hardware.py --test rgb",
    },
    {
      id: "buzzer",
      name: "Audible Buzzer Module",
      shortName: "Buzzer",
      silkscreen: "BUZZER",
      side: "right",
      slot: 3,
      color: "#fb7185",
      rail: "3.3V",
      railClass: "rail-3v3",
      bus: "PWM Output (BCM D12)",
      hatPins: ["D12"],
      connections: [
        { modPin: "VCC", hatPin: "3V3", note: "3.3V logic rail" },
        { modPin: "GND", hatPin: "GND", note: "Common ground" },
        { modPin: "BUZZER (SIG)", hatPin: "D12", note: "Pulsing alarm during occupied POOR AQI" },
      ],
      safety:
        "Power from 3V3 rail. Alarm automatically mutes when lab is unoccupied (PIR) or when operator triggers silence_buzzer (120s).",
      cmd: "python3 scripts/check_rpi_hardware.py --test buzzer",
    },
  ];

  const MILESTONES = [
    {
      code: "M1",
      status: "done",
      statusLabel: "Merged",
      title: "Requirements, Architecture & Wiring Design",
      desc: "SRS mapped to CSE 464 R1-R10, 4-layer diagrams, 3-level AQI hysteresis FSM, MQTT/Wi-Fi specs, and conflict-free HAT pinout.",
      issues: "#1, #2, #3, #4",
      reqs: "R1, R2, R4, R5, R8",
    },
    {
      code: "M2",
      status: "active",
      statusLabel: "In Progress",
      title: "Core IoT Stack, TLS Security & Pi Firmware",
      desc: "Mosquitto TLS 1.2/1.3 (:8883) + ACLs, Docker compose.yaml, FastAPI + SQLite WAL, AQI Rules Engine, and HAL firmware.",
      issues: "#5, #6, #7, #8, #9",
      reqs: "R1-R3, R5, R6, R8, R9",
    },
    {
      code: "M3",
      status: "active",
      statusLabel: "Active",
      title: "Visual Kit Simulator, Dashboard & Wiring UI",
      desc: "3-tab browser experience: SVG digital twin with room physics & 5 presets, live Chart.js dashboard, MQTT inspector & HAT wiring guide.",
      issues: "#10, #11, #12",
      reqs: "R7, R8, R10",
    },
    {
      code: "M4",
      status: "next",
      statusLabel: "Upcoming",
      title: "Real Raspberry Pi Hardware Bring-Up",
      desc: "Verify SPI/I2C ADC bus on physical HAT, wire & calibrate all 8 modules 1-by-1, and switch seamlessly to HARDWARE_MODE=rpi.",
      issues: "#13, #14, #15, #16",
      reqs: "R1, R2, R4",
    },
    {
      code: "M5",
      status: "next",
      statusLabel: "Upcoming",
      title: "Testing, Security Audit & Energy Evaluation",
      desc: "Pytest CI pipeline, automated R9 TLS/ACL penetration audit, real inline USB mA measurements (R10), and latency/accuracy plots.",
      issues: "#17, #18, #19, #20",
      reqs: "R9, R10, NFR-01..08",
    },
    {
      code: "M6",
      status: "next",
      statusLabel: "Upcoming",
      title: "Deployment, Monitoring, IEEE Report & Demo",
      desc: "Raspberry Pi systemd auto-start, LWT health verification, 6-8 page IEEE conference paper, and 10-minute live demo rehearsal.",
      issues: "#21, #22",
      reqs: "NFR-04, Final Demo",
    },
  ];

  const TEAM_ROSTER = [
    {
      handle: "@AbooSalh",
      role: "Team Lead · Architecture, Backend & Rules Engine",
      issues: "#1, #2, #7, #8",
      focus: "4-layer architecture, FastAPI + SQLite WAL backend, 3-level AQI hysteresis FSM & PIR Eco logic.",
    },
    {
      handle: "@Mostafa-abozead",
      role: "Security, Infrastructure, Docker Compose & CI",
      issues: "#5, #6, #17, #18",
      focus: "Mosquitto TLS 1.2/1.3 (:8883), allow_anonymous false, topic ACLs (R9), compose.yaml & GitHub Actions CI.",
    },
    {
      handle: "@yomnaElmenawy",
      role: "Frontend · Visual Simulator, Dashboard & IEEE Report",
      issues: "#10, #11, #12, #22",
      focus: "3-tab Web UI, WebSocket live charts, Visual Kit Simulator digital twin, interactive wiring UI & IEEE paper.",
    },
    {
      handle: "@Slim-Hady",
      role: "Edge Firmware · MQTT Spec, Pi HAL & systemd",
      issues: "#3, #9, #14, #16, #21",
      focus: "MQTT topics/LWT, BaseHardwareAdapter (SimAdapter <-> RPiAdapter), GP2Y1010 calibration & 15s offline failsafe.",
    },
    {
      handle: "@mostafaelbhary",
      role: "Hardware & Evaluation · Wiring, Bring-Up & R10 Energy",
      issues: "#4, #13, #15, #19, #20",
      focus: "IoT Smart Server Plus HAT pinout, SPI/I2C ADC bus check, physical wiring safety, real mA energy (R10) & evaluation.",
    },
  ];

  // State
  let selectedModuleId = "dust";
  let showAllMode = false;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function findModuleByPin(pinName) {
    return MODULES.find((m) => m.hatPins.includes(pinName)) || null;
  }

  function buildHatSvg() {
    const pinCoords = {};

    // Analog ADC Header A0-A7 at top of HAT (x: 248..572)
    let analogSvg = "";
    const adcStartX = 256;
    const adcStepX = 44;
    for (let i = 0; i < 8; i++) {
      const pinName = "A" + i;
      const cx = adcStartX + i * adcStepX;
      const mod = findModuleByPin(pinName);
      const fill = mod ? mod.color : "#334155";
      const stroke = mod ? "#f8fafc" : "#64748b";
      pinCoords[pinName] = { x: cx, y: 118 };

      analogSvg += `
        <g class="hat-pin-cell" data-pin="${pinName}" ${mod ? `data-mod="${mod.id}"` : ""}>
          <text x="${cx}" y="86" text-anchor="middle" fill="${mod ? mod.color : "#94a3b8"}" font-size="9.5" font-weight="700" font-family="var(--font-mono)">${pinName}</text>
          <circle cx="${cx}" cy="96" r="4" fill="#ef4444" opacity="0.8" />
          <circle cx="${cx}" cy="107" r="4" fill="#475569" />
          <circle cx="${cx}" cy="118" r="5" fill="${fill}" stroke="${stroke}" stroke-width="1.3" />
          <title>${pinName} (V=5V, G=GND, S=Signal)${mod ? " — " + mod.name : " — Spare ADC Channel"}</title>
        </g>
      `;
    }

    // BCM GPIO D00-D27 (2 columns of 14 pins inside HAT)
    let gpioSvg = "";
    const leftPins = [];
    const rightPins = [];
    for (let i = 0; i < 14; i++) leftPins.push("D" + String(i).padStart(2, "0"));
    for (let i = 14; i < 28; i++) rightPins.push("D" + String(i).padStart(2, "0"));

    function renderGpioCol(pins, xPin, xText, anchor, side) {
      let out = "";
      pins.forEach((pinName, idx) => {
        const cy = 166 + idx * 24;
        pinCoords[pinName] = { x: xPin, y: cy };
        const reserved = RESERVED_PINS[pinName];
        const mod = findModuleByPin(pinName);

        let fill = "#334155";
        let stroke = "#64748b";
        let labelColor = "#94a3b8";
        let extra = "";

        if (reserved) {
          fill = "#f59e0b";
          stroke = "#fde68a";
          labelColor = "#fbbf24";
          const lockX = side === "left" ? xText + 34 : xText - 42;
          extra = `<text x="${lockX}" y="${cy + 3.5}" fill="#f59e0b" font-size="8" font-family="var(--font-mono)">LOCK</text>`;
        } else if (mod) {
          fill = mod.color;
          stroke = "#f8fafc";
          labelColor = mod.color;
        }

        const tooltip = reserved
          ? `${pinName} — ${reserved}`
          : mod
          ? `${pinName} — ${mod.name}`
          : `${pinName} — Free Spare GPIO`;

        out += `
          <g class="hat-pin-cell ${mod ? "is-clickable-pin" : ""}" data-pin="${pinName}" ${mod ? `data-mod="${mod.id}"` : ""}>
            <circle cx="${xPin}" cy="${cy}" r="5.5" fill="${fill}" stroke="${stroke}" stroke-width="1.3" />
            <text x="${xText}" y="${cy + 3.5}" text-anchor="${anchor}" fill="${labelColor}" font-size="9.5" font-weight="700" font-family="var(--font-mono)">${pinName}</text>
            ${extra}
            <title>${escapeHtml(tooltip)}</title>
          </g>
        `;
      });
      return out;
    }

    gpioSvg += renderGpioCol(leftPins, 250, 264, "start", "left");
    gpioSvg += renderGpioCol(rightPins, 570, 556, "end", "right");

    // Module boxes (4 left, 4 right) + wires
    let wiresSvg = "";
    let modulesSvg = "";

    MODULES.forEach((mod) => {
      const isLeft = mod.side === "left";
      const boxX = isLeft ? 16 : 636;
      const boxY = 92 + mod.slot * 108;
      const boxW = 168;
      const boxH = 82;
      const anchorX = isLeft ? boxX + boxW : boxX;
      const anchorY = boxY + boxH / 2;

      const isActive = showAllMode || selectedModuleId === mod.id;
      const wireCls = isActive ? "w-wire is-highlight" : "w-wire is-dim";
      const nodeCls = isActive ? "w-node" : "w-node is-dim";

      mod.hatPins.forEach((pinName, pIdx) => {
        const target = pinCoords[pinName];
        if (!target) return;
        const startY = anchorY + (pIdx - (mod.hatPins.length - 1) / 2) * 14;
        let pathD;
        if (pinName.startsWith("A")) {
          // Route neatly up to A0 top ADC header
          const bendX = 204;
          pathD = `M ${anchorX} ${startY} H ${bendX} V 54 H ${target.x} V ${target.y - 6}`;
        } else {
          const midX = isLeft ? 204 + mod.slot * 6 : 616 - mod.slot * 6;
          pathD = `M ${anchorX} ${startY} H ${midX} V ${target.y} H ${target.x + (isLeft ? -6 : 6)}`;
        }
        wiresSvg += `
          <path
            d="${pathD}"
            fill="none"
            stroke="${mod.color}"
            stroke-width="${isActive ? 2.8 : 1.8}"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="${wireCls}"
            data-mod="${mod.id}"
          />
        `;
      });

      const pinSummary = mod.hatPins.join(" + ");
      modulesSvg += `
        <g class="${nodeCls}" data-mod="${mod.id}" role="button" tabindex="0" aria-label="Select ${escapeHtml(mod.name)} wiring">
          <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="10" fill="#0f172a" stroke="${isActive ? mod.color : "rgba(148,163,184,0.28)"}" stroke-width="${isActive ? 2.2 : 1.2}" />
          <rect x="${boxX}" y="${boxY}" width="6" height="${boxH}" rx="3" fill="${mod.color}" />
          <text x="${boxX + 16}" y="${boxY + 24}" fill="#f1f5f9" font-size="11.2" font-weight="700">${escapeHtml(mod.shortName)}</text>
          <text x="${boxX + 16}" y="${boxY + 42}" fill="${mod.color}" font-size="10" font-weight="700" font-family="var(--font-mono)">${escapeHtml(pinSummary)}</text>
          <text x="${boxX + 16}" y="${boxY + 60}" fill="#94a3b8" font-size="9" font-family="var(--font-mono)">Rail: ${escapeHtml(mod.rail)}</text>
        </g>
      `;
    });

    return `
      <svg viewBox="0 0 820 580" role="img" aria-label="Interactive Hanback IoT Smart Server Plus HAT Pin Wiring Map">
        <rect x="6" y="6" width="808" height="568" rx="16" fill="#080e1b" stroke="rgba(148,163,184,0.14)" />

        <!-- HAT PCB -->
        <rect x="226" y="42" width="368" height="498" rx="16" fill="#101828" stroke="#334155" stroke-width="2" />
        <text x="410" y="65" text-anchor="middle" fill="#f1f5f9" font-size="12.5" font-weight="800">IoT Smart Server Plus HAT Silkscreen</text>

        <!-- Analog A0-A7 Header Box -->
        <rect x="236" y="74" width="348" height="56" rx="8" fill="#0b1220" stroke="#1e293b" />
        <text x="242" y="99" fill="#ef4444" font-size="8" font-weight="700" font-family="var(--font-mono)">V</text>
        <text x="242" y="110" fill="#94a3b8" font-size="8" font-weight="700" font-family="var(--font-mono)">G</text>
        <text x="242" y="121" fill="#38bdf8" font-size="8" font-weight="700" font-family="var(--font-mono)">S</text>
        ${analogSvg}

        <!-- Center Power Rails & Info -->
        <rect x="330" y="156" width="160" height="296" rx="10" fill="#0b1220" stroke="#1e293b" />
        <text x="410" y="178" text-anchor="middle" fill="#38bdf8" font-size="9.5" font-weight="700" font-family="var(--font-mono)">POWER &amp; RAILS</text>

        <rect x="344" y="190" width="132" height="44" rx="7" fill="#111827" stroke="#334155" />
        <text x="410" y="207" text-anchor="middle" fill="#e2e8f0" font-size="9" font-weight="700" font-family="var(--font-mono)">5V DC &middot; F1 &middot; SW1 ON</text>
        <text x="410" y="223" text-anchor="middle" fill="#10b981" font-size="8.5" font-family="var(--font-mono)">LED2 PWR (Switch OFF to wire)</text>

        <rect x="344" y="246" width="132" height="58" rx="7" fill="#111827" stroke="#334155" />
        <text x="410" y="263" text-anchor="middle" fill="#fda4af" font-size="9.5" font-weight="700" font-family="var(--font-mono)">5V RAIL: Dust, PIR, Fan, Relay</text>
        <text x="410" y="279" text-anchor="middle" fill="#7dd3fc" font-size="9.5" font-weight="700" font-family="var(--font-mono)">3V3 RAIL: DHT11, SW, Buzzer</text>
        <text x="410" y="295" text-anchor="middle" fill="#94a3b8" font-size="9" font-family="var(--font-mono)">GND: Common Return (All 8)</text>

        <rect x="344" y="316" width="132" height="64" rx="7" fill="rgba(245,158,11,0.09)" stroke="rgba(245,158,11,0.45)" />
        <text x="410" y="333" text-anchor="middle" fill="#fbbf24" font-size="9" font-weight="800" font-family="var(--font-mono)">RESERVED / LOCKED</text>
        <text x="410" y="348" text-anchor="middle" fill="#fde68a" font-size="8.2" font-family="var(--font-mono)">D00-D01: ID EEPROM</text>
        <text x="410" y="360" text-anchor="middle" fill="#fde68a" font-size="8.2" font-family="var(--font-mono)">D02-D03: I2C1 (CO2 Free)</text>
        <text x="410" y="372" text-anchor="middle" fill="#fde68a" font-size="8.2" font-family="var(--font-mono)">D07-D11: SPI0 &middot; D14-15 UART</text>

        <rect x="344" y="392" width="132" height="48" rx="7" fill="rgba(56,189,248,0.08)" stroke="rgba(56,189,248,0.3)" />
        <text x="410" y="410" text-anchor="middle" fill="#7dd3fc" font-size="8.8" font-weight="700" font-family="var(--font-mono)">3.3V CMOS GPIO LOGIC</text>
        <text x="410" y="426" text-anchor="middle" fill="#94a3b8" font-size="8" font-family="var(--font-mono)">Zero Pin Collisions Verified</text>

        <!-- BCM D00-D27 Columns -->
        ${gpioSvg}

        <!-- Bottom Digital Bus Headers (I2C & SPI) -->
        <rect x="236" y="496" width="166" height="34" rx="7" fill="#0b1220" stroke="rgba(245,158,11,0.42)" />
        <text x="319" y="510" text-anchor="middle" fill="#fbbf24" font-size="8.8" font-weight="800" font-family="var(--font-mono)">I2C HEADER (D02/D03)</text>
        <text x="319" y="523" text-anchor="middle" fill="#94a3b8" font-size="8" font-family="var(--font-mono)">3V3 &middot; GND &middot; SCL &middot; SDA (Free)</text>

        <rect x="418" y="496" width="166" height="34" rx="7" fill="#0b1220" stroke="rgba(245,158,11,0.42)" />
        <text x="501" y="510" text-anchor="middle" fill="#fbbf24" font-size="8.8" font-weight="800" font-family="var(--font-mono)">SPI HEADER (D07-D11)</text>
        <text x="501" y="523" text-anchor="middle" fill="#94a3b8" font-size="8" font-family="var(--font-mono)">3V3 &middot; GND &middot; SCLK &middot; MISO &middot; MOSI</text>

        <!-- Colored Wires & Module Cards -->
        <g id="wiring-wires-layer">${wiresSvg}</g>
        <g id="wiring-modules-layer">${modulesSvg}</g>
      </svg>
    `;
  }

  function renderSidebar() {
    const container = document.getElementById("wiring-module-list");
    if (!container) return;
    container.innerHTML = MODULES.map((m) => {
      const isActive = !showAllMode && selectedModuleId === m.id;
      return `
        <button type="button" class="w-mod-btn ${isActive ? "is-active" : ""}" data-mod="${m.id}">
          <span class="w-mod-swatch" style="background:${m.color}"></span>
          <span class="w-mod-info">
            <span class="w-mod-name">${escapeHtml(m.name)}</span>
            <span class="w-mod-pins">${escapeHtml(m.hatPins.join(" + "))} &middot; ${escapeHtml(m.rail)}</span>
          </span>
        </button>
      `;
    }).join("");

    container.querySelectorAll(".w-mod-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        showAllMode = false;
        selectModule(btn.dataset.mod);
      });
      btn.addEventListener("mouseenter", () => {
        if (!showAllMode) selectModule(btn.dataset.mod);
      });
    });
  }

  function renderDetailCard() {
    const card = document.getElementById("wiring-detail-card");
    if (!card) return;
    const mod = MODULES.find((m) => m.id === selectedModuleId) || MODULES[0];

    const rowsHtml = mod.connections
      .map(
        (c) => `
          <tr>
            <td class="mono">${escapeHtml(c.modPin)}</td>
            <td class="mono" style="color:${mod.color};font-weight:700">${escapeHtml(c.hatPin)}</td>
            <td>${escapeHtml(c.note)}</td>
          </tr>
        `
      )
      .join("");

    card.innerHTML = `
      <div class="detail-head">
        <h3 class="detail-title">${escapeHtml(mod.name)}</h3>
        <span class="rail-badge ${mod.railClass}">${escapeHtml(mod.rail)}</span>
      </div>
      <p class="detail-bus"><strong>Bus / Signal:</strong> ${escapeHtml(mod.bus)}</p>

      <table class="pin-map-table">
        <thead>
          <tr>
            <th>Module Pin</th>
            <th>HAT Pin</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="detail-safety">
        <strong>Electrical Safety:</strong> ${escapeHtml(mod.safety)}
      </div>

      <div class="cmd-box">
        <div class="cmd-box-head">
          <span>M4 Bring-Up Verification Command</span>
          <button type="button" class="mini-ctrl-btn" id="btn-copy-wiring-cmd">Copy</button>
        </div>
        <code class="cmd-code">${escapeHtml(mod.cmd)}</code>
      </div>
    `;

    const copyBtn = document.getElementById("btn-copy-wiring-cmd");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(mod.cmd).then(() => {
            copyBtn.textContent = "Copied!";
            setTimeout(() => {
              copyBtn.textContent = "Copy";
            }, 1400);
          }).catch(() => {});
        }
      });
    }
  }

  function renderSvg() {
    const container = document.getElementById("wiring-svg-container");
    if (!container) return;
    container.innerHTML = buildHatSvg();

    container.querySelectorAll("[data-mod]").forEach((el) => {
      const modId = el.getAttribute("data-mod");
      if (!modId) return;
      el.addEventListener("click", () => {
        showAllMode = false;
        selectModule(modId);
      });
      if (el.classList.contains("w-node")) {
        el.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            showAllMode = false;
            selectModule(modId);
          }
        });
      }
    });
  }

  function selectModule(modId) {
    if (!MODULES.some((m) => m.id === modId)) return;
    selectedModuleId = modId;
    const btnAll = document.getElementById("btn-wiring-show-all");
    if (btnAll) btnAll.classList.toggle("is-active", showAllMode);
    renderSidebar();
    renderSvg();
    renderDetailCard();
  }

  function renderMilestonesAndRoster() {
    const msEl = document.getElementById("milestone-tracker");
    if (msEl) {
      msEl.innerHTML = MILESTONES.map((ms) => {
        const cardCls = ms.status === "done" ? "is-done" : ms.status === "active" ? "is-active" : "";
        const stCls = ms.status === "done" ? "st-done" : ms.status === "active" ? "st-active" : "st-next";
        return `
          <div class="ms-card ${cardCls}">
            <div class="ms-top">
              <span class="ms-code">${escapeHtml(ms.code)}</span>
              <span class="ms-status ${stCls}">${escapeHtml(ms.statusLabel)}</span>
            </div>
            <h4 class="ms-title">${escapeHtml(ms.title)}</h4>
            <p class="ms-desc">${escapeHtml(ms.desc)}</p>
            <div class="ms-meta">
              <span>Issues: ${escapeHtml(ms.issues)}</span>
              <span>${escapeHtml(ms.reqs)}</span>
            </div>
          </div>
        `;
      }).join("");
    }

    const rosterEl = document.getElementById("team-roster");
    if (rosterEl) {
      rosterEl.innerHTML = TEAM_ROSTER.map(
        (member) => `
          <div class="roster-item">
            <div class="roster-head">
              <span class="roster-handle">${escapeHtml(member.handle)}</span>
              <span class="roster-issues">${escapeHtml(member.issues)}</span>
            </div>
            <div class="roster-role">${escapeHtml(member.role)}</div>
            <div class="roster-focus">${escapeHtml(member.focus)}</div>
          </div>
        `
      ).join("");
    }
  }

  function init() {
    const btnAll = document.getElementById("btn-wiring-show-all");
    if (btnAll) {
      btnAll.addEventListener("click", () => {
        showAllMode = !showAllMode;
        btnAll.classList.toggle("is-active", showAllMode);
        renderSidebar();
        renderSvg();
      });
    }
    renderSidebar();
    renderSvg();
    renderDetailCard();
    renderMilestonesAndRoster();
  }

  window.AeroPulseWiring = {
    init,
    selectModule,
    MODULES,
  };
})();
