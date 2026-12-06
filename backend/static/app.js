/* ==========================================================================
   AeroPulse — Core App Shell, WS/REST Client, Tab Router & Tab 1 Simulator
   Issue #10 · Connects to FastAPI REST & WS /ws/live with 2.5s Polling Fallback
   ========================================================================== */

(function () {
  "use strict";

  const POLL_FALLBACK_MS = 2500;
  const HEALTH_REFRESH_MS = 5000;
  const SLIDER_DEBOUNCE_MS = 180;

  const PRESET_DEFAULTS = {
    normal: { pm25_injection: 0, humidity_target: 48, temp_target: 24.0, occupied: true },
    soldering_spike: { pm25_injection: 28, humidity_target: 52, temp_target: 27.5, occupied: true },
    humid_crowded: { pm25_injection: 6, humidity_target: 82, temp_target: 31.5, occupied: true },
    empty_eco: { pm25_injection: 8, humidity_target: 68, temp_target: 26.0, occupied: false },
    sensor_fault: { pm25_injection: 0, humidity_target: 50, temp_target: 25.0, occupied: true },
  };

  const LED_PALETTE = {
    green: { hex: "#10b981", label: "GREEN", sub: "Clean air indicator" },
    yellow: { hex: "#f59e0b", label: "YELLOW", sub: "Moderate AQI caution" },
    red: { hex: "#f43f5e", label: "RED", sub: "Poor AQI critical alarm" },
    blue: { hex: "#3b82f6", label: "BLUE", sub: "Manual override active" },
  };

  // Application State
  const state = {
    ws: null,
    wsConnected: false,
    wsRetryDelay: 1000,
    wsRetryTimer: null,
    pollTimer: null,
    healthTimer: null,
    sliderDebounceTimer: null,
    online: false,
    hwMode: "sim",
    deviceId: "pi-01",
    aqiState: "GOOD",
    ecoMode: false,
    override: { mode: "auto", remaining_s: 0 },
    telemetry: {
      ts: null,
      pm25: 14.2,
      dust_v: 0.671,
      temp_c: 24.0,
      humidity: 48.0,
      occupied: true,
      fan_pct: 0,
      relay: false,
      led: "green",
      buzzer: false,
      mode: "auto",
      aqi_state: "GOOD",
      current_ma: 340.0,
      uptime_s: 0,
      fault: null,
    },
    soundEnabled: false,
    audioCtx: null,
    buzzerInterval: null,
    historyLoaded: false,
  };

  // --------------------------------------------------------------------------
  // Toast Notifications
  // --------------------------------------------------------------------------
  function showToast(message, isWarn) {
    const host = document.getElementById("toast-host");
    if (!host) return;
    const node = document.createElement("div");
    node.className = "toast" + (isWarn ? " is-warn" : "");
    node.textContent = message;
    host.appendChild(node);
    setTimeout(() => {
      if (node.parentElement) node.parentElement.removeChild(node);
    }, 2600);
  }

  // --------------------------------------------------------------------------
  // Web Audio API Buzzer Oscillator (Muted by Default)
  // --------------------------------------------------------------------------
  function playSingleBeep() {
    if (!state.soundEnabled || !state.audioCtx) return;
    try {
      const ctx = state.audioCtx;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.075, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch (_err) {
      // Ignore audio errors in restricted headless environments
    }
  }

  function syncBuzzerAudio() {
    const shouldRing = state.soundEnabled && Boolean(state.telemetry.buzzer);
    if (shouldRing && !state.buzzerInterval) {
      playSingleBeep();
      state.buzzerInterval = setInterval(() => {
        if (state.soundEnabled && state.telemetry.buzzer) {
          playSingleBeep();
        }
      }, 1350);
    } else if (!shouldRing && state.buzzerInterval) {
      clearInterval(state.buzzerInterval);
      state.buzzerInterval = null;
    }
  }

  function initSoundToggle() {
    const btn = document.getElementById("btn-sound-toggle");
    const txt = document.getElementById("btn-sound-text");
    if (!btn) return;

    btn.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      btn.classList.toggle("is-on", state.soundEnabled);
      btn.setAttribute("aria-pressed", String(state.soundEnabled));
      if (txt) txt.textContent = state.soundEnabled ? "Beep: ON" : "Beep: OFF";

      if (state.soundEnabled) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (AudioCtor && !state.audioCtx) {
          try {
            state.audioCtx = new AudioCtor();
          } catch (_err) {
            state.audioCtx = null;
          }
        }
        if (state.audioCtx && state.audioCtx.state === "suspended") {
          state.audioCtx.resume().catch(() => {});
        }
        // Subtle confirmation chirp so user knows audio works
        playSingleBeep();
      }
      syncBuzzerAudio();
    });
  }

  // --------------------------------------------------------------------------
  // Tab Router
  // --------------------------------------------------------------------------
  function activateTab(tabId) {
    const validTabs = ["tab-sim", "tab-dashboard", "tab-wiring"];
    const target = validTabs.includes(tabId) ? tabId : "tab-sim";

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const active = btn.dataset.tab === target;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("is-active", panel.id === target);
    });

    if (target === "tab-dashboard" && window.AeroPulseDashboard) {
      window.requestAnimationFrame(() => {
        window.AeroPulseDashboard.resizeCharts();
      });
    }
  }

  function initTabs() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        activateTab(target);
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, "", "#" + target);
        }
      });
    });

    const initialHash = window.location.hash ? window.location.hash.slice(1) : "tab-sim";
    activateTab(initialHash);
  }

  // --------------------------------------------------------------------------
  // Header Status Pills Renderer
  // --------------------------------------------------------------------------
  function renderHeader() {
    const devTag = document.getElementById("header-device-id");
    if (devTag && state.deviceId) devTag.textContent = state.deviceId;

    const connPill = document.getElementById("pill-connection");
    const connText = document.getElementById("pill-connection-text");
    if (connPill && connText) {
      connPill.classList.remove("is-online", "is-polling", "is-offline", "is-connecting");
      if (state.wsConnected && state.online) {
        connPill.classList.add("is-online");
        connText.textContent = "WS Live · Pi Online";
      } else if (state.wsConnected && !state.online) {
        connPill.classList.add("is-offline");
        connText.textContent = "WS Live · Pi Offline (LWT)";
      } else if (!state.wsConnected && state.online) {
        connPill.classList.add("is-polling");
        connText.textContent = "REST Polling · Pi Online";
      } else {
        connPill.classList.add("is-offline");
        connText.textContent = "Reconnecting...";
      }
    }

    const hwPill = document.getElementById("pill-hw-mode");
    const hwText = document.getElementById("pill-hw-mode-text");
    const isRpi = String(state.hwMode || "sim").toLowerCase() === "rpi";
    if (hwPill) hwPill.classList.toggle("is-rpi", isRpi);
    if (hwText) hwText.textContent = isRpi ? "RPI" : "SIM";

    const rpiNotice = document.getElementById("rpi-sim-notice");
    if (rpiNotice) rpiNotice.classList.toggle("is-hidden", !isRpi);

    const aqiPill = document.getElementById("pill-aqi-hero");
    const aqiText = document.getElementById("pill-aqi-hero-text");
    const aqi = String(state.aqiState || "GOOD").toUpperCase();
    if (aqiPill) {
      aqiPill.classList.remove("is-good", "is-moderate", "is-poor");
      if (aqi === "POOR") aqiPill.classList.add("is-poor");
      else if (aqi === "MODERATE") aqiPill.classList.add("is-moderate");
      else aqiPill.classList.add("is-good");
    }
    if (aqiText) aqiText.textContent = aqi;
  }

  // --------------------------------------------------------------------------
  // Tab 1: Visual Kit Simulator SVG & Closed-Loop Explainer Renderer
  // --------------------------------------------------------------------------
  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function renderVisualKit() {
    const tel = state.telemetry;
    const pm25 = Number(tel.pm25) || 0;
    const dustV = Number(tel.dust_v) || 0;
    const tempC = Number(tel.temp_c) || 0;
    const hum = Number(tel.humidity) || 0;
    const occupied = Boolean(tel.occupied);
    const fanPct = Math.max(0, Math.min(100, Math.round(Number(tel.fan_pct) || 0)));
    const relay = Boolean(tel.relay);
    const buzzer = Boolean(tel.buzzer);
    const ledKey = String(tel.led || "green").toLowerCase();
    const mode = String((state.override && state.override.mode) || tel.mode || "auto");
    const aqi = String(state.aqiState || tel.aqi_state || "GOOD").toUpperCase();
    const currentMa = Number(tel.current_ma) || 0;

    // Header mini badges inside Kit Card
    setText("sim-mode-badge", `MODE: ${mode.toUpperCase()}`);
    setText("sim-power-badge", currentMa > 0 ? `${Math.round(currentMa)} mA` : "— mA");

    // Center HAT PCB chip readout
    setText("svg-hat-aqi", `AQI: ${aqi}`);
    setText("svg-hat-summary", `PM2.5 ${pm25.toFixed(1)} · ${tempC.toFixed(1)}°C · ${hum.toFixed(0)}%`);

    // 1. Sharp GP2Y1010 Optical Dust Sensor
    setText("svg-pm25-val", pm25.toFixed(1));
    setText("svg-dust-v", `ADC A0: ${dustV.toFixed(3)} V`);
    const haze = document.getElementById("svg-dust-haze");
    if (haze) {
      const hazeOpacity = Math.max(0.06, Math.min(0.95, pm25 / 115));
      haze.setAttribute("opacity", hazeOpacity.toFixed(2));
    }
    const dustTrace = document.getElementById("trace-dust");
    if (dustTrace) dustTrace.classList.toggle("is-fast", pm25 >= 35);

    // 2. DHT11 Temp & Humidity + Fault Badge
    setText("svg-temp-val", `${tempC.toFixed(1)}°C`);
    setText("svg-hum-val", `${hum.toFixed(1)} %RH`);
    const faultBadge = document.getElementById("svg-dht-fault-badge");
    if (faultBadge) {
      faultBadge.classList.toggle("is-hidden", !tel.fault);
    }

    // 3. PIR Motion Sensor
    const pirWave = document.getElementById("svg-pir-wave");
    const pirCore = document.getElementById("svg-pir-core");
    const pirDome = document.getElementById("svg-pir-dome");
    if (pirWave) pirWave.classList.toggle("is-active", occupied);
    if (pirCore) pirCore.setAttribute("fill", occupied ? "#06b6d4" : "#64748b");
    if (pirDome) pirDome.setAttribute("fill", occupied ? "#e0f2fe" : "#94a3b8");
    setText("svg-pir-val", occupied ? "OCCUPIED" : "EMPTY");
    setText("svg-pir-sub", state.ecoMode ? "Eco Mode active" : occupied ? "Active lab session" : "No motion detected");

    // 4. DC Motor Ventilation Fan (smooth CSS spin scaling with fan_pct)
    const blades = document.getElementById("svg-fan-blades");
    const fanTrace = document.getElementById("trace-fan");
    if (blades) {
      if (fanPct <= 0) {
        blades.classList.remove("is-spinning");
        blades.style.setProperty("--fan-duration", "0s");
      } else {
        let durSec;
        if (fanPct <= 35) durSec = 1.65;
        else if (fanPct <= 60) durSec = 0.85;
        else if (fanPct >= 95) durSec = 0.32;
        else durSec = Math.max(0.3, 2.25 - (fanPct / 100) * 1.93);
        blades.style.setProperty("--fan-duration", `${durSec.toFixed(2)}s`);
        blades.classList.add("is-spinning");
      }
    }
    if (fanTrace) {
      fanTrace.classList.toggle("is-idle", fanPct <= 0);
      fanTrace.classList.toggle("is-fast", fanPct >= 60);
    }
    setText("svg-fan-val", `${fanPct}%`);
    setText(
      "svg-fan-sub",
      fanPct === 0
        ? "Idle / Stopped"
        : fanPct <= 40
        ? "Eco Ventilation"
        : fanPct <= 70
        ? "Moderate Exhaust"
        : "Maximum Exhaust"
    );

    // 5. 5V Relay (SRD-05VDC-SL-C)
    const relayArm = document.getElementById("svg-relay-arm");
    const relayLed = document.getElementById("svg-relay-led");
    const relayTrace = document.getElementById("trace-relay");
    if (relayArm) {
      relayArm.setAttribute("x2", relay ? "68" : "64");
      relayArm.setAttribute("y2", relay ? "76" : "62");
      relayArm.setAttribute("stroke", relay ? "#10b981" : "#fbbf24");
    }
    if (relayLed) relayLed.setAttribute("fill", relay ? "#10b981" : "#334155");
    if (relayTrace) relayTrace.classList.toggle("is-idle", !relay);
    setText("svg-relay-val", relay ? "ON" : "OFF");
    setText("svg-relay-sub", relay ? "Exhaust energized" : "Dry-contact open");

    // 6. RGB LED Module
    const palette = LED_PALETTE[ledKey] || LED_PALETTE.green;
    const stop0 = document.getElementById("rgb-aura-stop-0");
    const stop1 = document.getElementById("rgb-aura-stop-1");
    const stop2 = document.getElementById("rgb-aura-stop-2");
    const rgbDome = document.getElementById("svg-rgb-dome");
    if (stop0) stop0.setAttribute("stop-color", palette.hex);
    if (stop1) stop1.setAttribute("stop-color", palette.hex);
    if (stop2) stop2.setAttribute("stop-color", palette.hex);
    if (rgbDome) rgbDome.setAttribute("fill", palette.hex);
    setText("svg-rgb-val", palette.label);
    setText("svg-rgb-sub", palette.sub);

    // 7. Buzzer Module
    const ring1 = document.getElementById("svg-buzzer-ring-1");
    const ring2 = document.getElementById("svg-buzzer-ring-2");
    const buzTrace = document.getElementById("trace-buzzer");
    if (ring1) ring1.classList.toggle("is-ringing", buzzer);
    if (ring2) ring2.classList.toggle("is-ringing", buzzer);
    if (buzTrace) {
      buzTrace.classList.toggle("is-idle", !buzzer);
      buzTrace.classList.toggle("is-fast", buzzer);
    }
    setText("svg-buzzer-val", buzzer ? "ALARM!" : "QUIET");
    setText(
      "svg-buzzer-sub",
      buzzer
        ? "Pulsing D12 PWM"
        : mode === "silence_buzzer"
        ? "Silenced by override"
        : "PWM alarm standby"
    );

    // Closed-Loop Explainer Banner
    renderExplainerBanner({ aqi, pm25, tempC, hum, occupied, fanPct, relay, buzzer, mode, fault: tel.fault });
    syncBuzzerAudio();
  }

  function renderExplainerBanner(info) {
    const banner = document.getElementById("closed-loop-banner");
    const textEl = document.getElementById("closed-loop-text");
    if (!banner || !textEl) return;

    banner.classList.remove("is-good", "is-moderate", "is-poor", "is-override");

    let msg = "";
    if (info.fault) {
      banner.classList.add("is-moderate");
      msg = `SENSOR FAULT (${info.fault}): Firmware retained last valid reading and raised a dashboard warning while keeping closed-loop ventilation safe (Fan ${info.fanPct}%, Relay ${info.relay ? "ON" : "OFF"}).`;
    } else if (info.mode === "force_on" || info.mode === "force_off") {
      banner.classList.add("is-override");
      const rem = state.override && state.override.remaining_s ? ` (${state.override.remaining_s}s remaining)` : "";
      msg =
        info.mode === "force_on"
          ? `MANUAL OVERRIDE (FORCE ON${rem}): Operator/D22 button sent MQTT+TLS cmd → Fan 100% + Relay ON + Blue LED until auto-expiry.`
          : `MANUAL OVERRIDE (FORCE OFF${rem}): Operator sent MQTT+TLS cmd → Fan 0% + Relay OFF + Blue LED (auto-reverts to safe Auto mode).`;
    } else if (info.mode === "failsafe") {
      banner.classList.add("is-poor");
      msg = `OFFLINE LOCAL FAILSAFE: Broker disconnected > 15s → Pi node evaluating local hysteresis thresholds autonomously (Fan ${info.fanPct}%, Relay ${info.relay ? "ON" : "OFF"}).`;
    } else if (info.aqi === "POOR") {
      banner.classList.add("is-poor");
      const trigger =
        info.pm25 >= 75
          ? `Dust ${info.pm25.toFixed(1)} µg/m³ ≥ 75`
          : info.hum >= 75
          ? `Humidity ${info.hum.toFixed(1)}% ≥ 75%`
          : `Temp ${info.tempC.toFixed(1)}°C ≥ 32°C`;
      const alarmNote = info.buzzer
        ? "Buzzer pulsing"
        : info.mode === "silence_buzzer"
        ? "Buzzer silenced (override)"
        : "Buzzer muted (room empty)";
      msg = `POOR AQI: ${trigger} → Rules Engine sent MQTT+TLS cmd → Fan ${info.fanPct}% + Relay ON + Red LED (${alarmNote}) clearing room air.`;
    } else if (info.aqi === "MODERATE") {
      banner.classList.add("is-moderate");
      if (state.ecoMode || (!info.occupied && info.fanPct <= 35)) {
        msg = `MODERATE AQI (PIR ECO MODE): Room unoccupied ≥ 60s → Rules Engine stepped Fan down to ${info.fanPct}% & Relay OFF to save energy while maintaining background ventilation.`;
      } else {
        const trigger =
          info.pm25 >= 35
            ? `Dust ${info.pm25.toFixed(1)} µg/m³ ≥ 35`
            : info.hum >= 65
            ? `Humidity ${info.hum.toFixed(1)}% ≥ 65%`
            : info.tempC >= 28
            ? `Temp ${info.tempC.toFixed(1)}°C ≥ 28°C`
            : "Step-down hysteresis purging residual fumes";
        msg = `MODERATE AQI: ${trigger} → Rules Engine sent MQTT+TLS cmd → Fan ${info.fanPct}% + Relay ${info.relay ? "ON" : "OFF"} + Yellow LED.`;
      }
    } else {
      banner.classList.add("is-good");
      msg = `GOOD AQI: Clean lab air (PM2.5 ${info.pm25.toFixed(1)} µg/m³, ${info.tempC.toFixed(1)}°C, ${info.hum.toFixed(1)} %RH) → Fan 0%, Relay OFF, Green LED (standby).`;
    }

    textEl.textContent = msg;
  }

  // --------------------------------------------------------------------------
  // State Ingestion (from WS /ws/live or REST /api/state)
  // --------------------------------------------------------------------------
  function applyStatePayload(data) {
    if (!data || typeof data !== "object") return;

    if (data.device_id) state.deviceId = data.device_id;
    if (data.online !== undefined) state.online = Boolean(data.online);
    if (data.hw_mode) state.hwMode = data.hw_mode;
    if (data.aqi_state) state.aqiState = String(data.aqi_state).toUpperCase();
    if (data.eco_mode !== undefined) state.ecoMode = Boolean(data.eco_mode);
    if (data.override && typeof data.override === "object") {
      state.override = {
        mode: String(data.override.mode || "auto"),
        remaining_s: Math.max(0, Math.round(Number(data.override.remaining_s) || 0)),
      };
    }

    const tel = data.telemetry && typeof data.telemetry === "object" ? data.telemetry : null;
    if (tel) {
      state.telemetry = Object.assign({}, state.telemetry, tel);
      if (!data.aqi_state && tel.aqi_state) {
        state.aqiState = String(tel.aqi_state).toUpperCase();
      }
      if (tel.mode && (!data.override || !data.override.mode)) {
        state.override.mode = String(tel.mode);
      }
    }

    renderHeader();
    renderVisualKit();

    if (window.AeroPulseDashboard) {
      window.AeroPulseDashboard.updateKPIs(state.telemetry, {
        online: state.online,
        hw_mode: state.hwMode,
        aqi_state: state.aqiState,
        eco_mode: state.ecoMode,
        override: state.override,
      });
      window.AeroPulseDashboard.updateOverrideUI(state.override);
      const alertList = Array.isArray(data.recent_alerts)
        ? data.recent_alerts
        : Array.isArray(data.alerts)
        ? data.alerts
        : null;
      if (alertList) {
        window.AeroPulseDashboard.setAlerts(alertList);
      }
      if (Array.isArray(data.mqtt_frames) && typeof window.AeroPulseDashboard.setMqttFrames === "function") {
        window.AeroPulseDashboard.setMqttFrames(data.mqtt_frames);
      }
      if (data.health && typeof data.health === "object") {
        window.AeroPulseDashboard.updateHealth(data.health, state.telemetry.current_ma);
      }
      if (tel) {
        window.AeroPulseDashboard.pushTelemetryPoint(state.telemetry);
      }
    }
  }

  function applyTelemetryEvent(payload) {
    if (!payload || typeof payload !== "object") return;
    // Handle both nested {telemetry: {...}, aqi_state, eco_mode, override} and flat telemetry objects
    if (payload.telemetry && typeof payload.telemetry === "object") {
      applyStatePayload(payload);
      return;
    }

    state.online = true;
    state.telemetry = Object.assign({}, state.telemetry, payload);
    if (payload.aqi_state) state.aqiState = String(payload.aqi_state).toUpperCase();
    if (payload.eco_mode !== undefined) state.ecoMode = Boolean(payload.eco_mode);
    if (payload.override && typeof payload.override === "object") {
      state.override = {
        mode: String(payload.override.mode || "auto"),
        remaining_s: Math.max(0, Math.round(Number(payload.override.remaining_s) || 0)),
      };
    } else if (payload.mode) {
      state.override.mode = String(payload.mode);
      if (payload.mode === "auto") state.override.remaining_s = 0;
    }

    renderHeader();
    renderVisualKit();

    if (window.AeroPulseDashboard) {
      window.AeroPulseDashboard.updateKPIs(state.telemetry, {
        online: state.online,
        hw_mode: state.hwMode,
        aqi_state: state.aqiState,
        eco_mode: state.ecoMode,
        override: state.override,
      });
      window.AeroPulseDashboard.updateOverrideUI(state.override);
      window.AeroPulseDashboard.pushTelemetryPoint(state.telemetry);
    }
  }

  // --------------------------------------------------------------------------
  // REST API Helpers (Zero Unhandled Errors)
  // --------------------------------------------------------------------------
  async function fetchJson(url, options) {
    try {
      const resp = await fetch(url, options);
      if (!resp.ok) return null;
      return await resp.json();
    } catch (_err) {
      return null;
    }
  }

  async function refreshStateAndHealth() {
    const [st, hl] = await Promise.all([fetchJson("/api/state"), fetchJson("/api/health")]);
    if (st) applyStatePayload(st);
    if (hl) {
      if (hl.device_id) state.deviceId = hl.device_id;
      if (hl.online !== undefined) state.online = Boolean(hl.online);
      if (hl.hw_mode) state.hwMode = hl.hw_mode;
      renderHeader();
      if (window.AeroPulseDashboard) {
        window.AeroPulseDashboard.updateHealth(hl, state.telemetry.current_ma);
      }
    }
  }

  async function loadInitialHistory() {
    const data = await fetchJson("/api/history?limit=120");
    if (!data) return;
    const items = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];
    if (window.AeroPulseDashboard) {
      window.AeroPulseDashboard.loadHistory(items);
    }
    state.historyLoaded = true;
  }

  async function sendOverride(mode) {
    const body = mode === "auto" ? { mode: "auto" } : { mode, duration_s: 120 };
    const res = await fetchJson("/api/override", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res && res.applied !== false) {
      const dur = mode === "auto" ? 0 : Number(res.duration_s) || 120;
      state.override = { mode, remaining_s: dur };
      if (window.AeroPulseDashboard) window.AeroPulseDashboard.updateOverrideUI(state.override);
      showToast(`Override applied: ${mode.toUpperCase()}`);
    } else {
      showToast("Backend unreachable — override queued locally", true);
    }
  }

  async function sendSimPreset(presetKey) {
    const defaults = PRESET_DEFAULTS[presetKey];
    if (defaults) {
      syncSliderDom(defaults);
    }
    document.querySelectorAll(".preset-btn").forEach((b) => {
      b.classList.toggle("is-selected", b.dataset.preset === presetKey);
    });

    const syncEl = document.getElementById("sim-sync-status");
    if (syncEl) syncEl.textContent = "Applying...";

    const res = await fetchJson("/api/sim/preset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preset: presetKey }),
    });

    if (syncEl) syncEl.textContent = res ? "Synced" : "Offline";
    if (res) {
      showToast(`Scenario active: ${presetKey.replace("_", " ")}`);
    } else {
      showToast("Could not reach /api/sim/preset", true);
    }
  }

  async function sendSimEnvNow() {
    const dustEl = document.getElementById("slider-dust");
    const humEl = document.getElementById("slider-humidity");
    const tempEl = document.getElementById("slider-temp");
    const occEl = document.getElementById("toggle-occupied");
    const syncEl = document.getElementById("sim-sync-status");

    const payload = {
      pm25_injection: dustEl ? Number(dustEl.value) : 0,
      humidity_target: humEl ? Number(humEl.value) : 48,
      temp_target: tempEl ? Number(tempEl.value) : 24,
      occupied: occEl ? Boolean(occEl.checked) : true,
      fault: null,
    };

    if (syncEl) syncEl.textContent = "Sending...";
    const res = await fetchJson("/api/sim/env", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (syncEl) syncEl.textContent = res ? "Synced" : "Offline";
  }

  function scheduleSimEnvSend() {
    if (state.sliderDebounceTimer) clearTimeout(state.sliderDebounceTimer);
    state.sliderDebounceTimer = setTimeout(() => {
      state.sliderDebounceTimer = null;
      sendSimEnvNow();
    }, SLIDER_DEBOUNCE_MS);
  }

  async function sendVirtualButtonPress() {
    const sw = document.getElementById("mod-switch");
    if (sw) {
      sw.classList.add("is-pressed");
      setTimeout(() => sw.classList.remove("is-pressed"), 220);
    }
    const res = await fetchJson("/api/sim/button", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (res) {
      if (res.override && typeof res.override === "object") {
        state.override = {
          mode: String(res.override.mode || "auto"),
          remaining_s: Math.max(0, Math.round(Number(res.override.remaining_s) || 0)),
        };
        if (window.AeroPulseDashboard) window.AeroPulseDashboard.updateOverrideUI(state.override);
        showToast(`SWITCH (D22) pressed → ${state.override.mode.toUpperCase()}`);
      } else {
        showToast("Virtual SWITCH (D22) pressed!");
      }
    } else {
      showToast("Could not reach /api/sim/button", true);
    }
  }

  // --------------------------------------------------------------------------
  // Tab 1 Controls Binding
  // --------------------------------------------------------------------------
  function syncSliderDom(vals) {
    const dustEl = document.getElementById("slider-dust");
    const humEl = document.getElementById("slider-humidity");
    const tempEl = document.getElementById("slider-temp");
    const occEl = document.getElementById("toggle-occupied");

    if (dustEl && vals.pm25_injection !== undefined) {
      dustEl.value = String(vals.pm25_injection);
      setText("val-slider-dust", `${Number(vals.pm25_injection).toFixed(1)} µg/m³/tick`);
    }
    if (humEl && vals.humidity_target !== undefined) {
      humEl.value = String(vals.humidity_target);
      setText("val-slider-humidity", `${Math.round(Number(vals.humidity_target))} %RH`);
    }
    if (tempEl && vals.temp_target !== undefined) {
      tempEl.value = String(vals.temp_target);
      setText("val-slider-temp", `${Number(vals.temp_target).toFixed(1)} °C`);
    }
    if (occEl && vals.occupied !== undefined) {
      occEl.checked = Boolean(vals.occupied);
      setText("val-toggle-occupied", vals.occupied ? "Occupied" : "Empty");
    }
  }

  function initSimControls() {
    // 5 Preset buttons
    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.preset;
        if (preset) sendSimPreset(preset);
      });
    });

    // Debounced Sliders
    const dustEl = document.getElementById("slider-dust");
    const humEl = document.getElementById("slider-humidity");
    const tempEl = document.getElementById("slider-temp");
    const occEl = document.getElementById("toggle-occupied");

    if (dustEl) {
      dustEl.addEventListener("input", () => {
        setText("val-slider-dust", `${Number(dustEl.value).toFixed(1)} µg/m³/tick`);
        scheduleSimEnvSend();
      });
    }
    if (humEl) {
      humEl.addEventListener("input", () => {
        setText("val-slider-humidity", `${Math.round(Number(humEl.value))} %RH`);
        scheduleSimEnvSend();
      });
    }
    if (tempEl) {
      tempEl.addEventListener("input", () => {
        setText("val-slider-temp", `${Number(tempEl.value).toFixed(1)} °C`);
        scheduleSimEnvSend();
      });
    }
    if (occEl) {
      occEl.addEventListener("change", () => {
        setText("val-toggle-occupied", occEl.checked ? "Occupied" : "Empty");
        scheduleSimEnvSend();
      });
    }

    // Clickable virtual Push Button SWITCH on SVG
    const sw = document.getElementById("mod-switch");
    if (sw) {
      sw.addEventListener("click", sendVirtualButtonPress);
      sw.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          sendVirtualButtonPress();
        }
      });
    }
  }

  // --------------------------------------------------------------------------
  // WebSocket Live Stream + Automatic 2.5s REST Polling Fallback
  // --------------------------------------------------------------------------
  function startPollingFallback() {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(() => {
      if (!state.wsConnected) {
        refreshStateAndHealth();
        if (!state.historyLoaded) loadInitialHistory();
      }
    }, POLL_FALLBACK_MS);
  }

  function stopPollingFallback() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function connectWebSocket() {
    if (!window.WebSocket || !window.location.host) {
      startPollingFallback();
      return;
    }

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/ws/live`;

    try {
      const ws = new WebSocket(wsUrl);
      state.ws = ws;

      ws.addEventListener("open", () => {
        state.wsConnected = true;
        state.wsRetryDelay = 1000;
        stopPollingFallback();
        renderHeader();
        if (!state.historyLoaded) loadInitialHistory();
      });

      ws.addEventListener("message", (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch (_err) {
          return;
        }
        if (!msg || typeof msg !== "object") return;

        switch (msg.type) {
          case "state":
            applyStatePayload(msg.payload);
            break;
          case "telemetry":
            applyTelemetryEvent(msg.payload);
            break;
          case "alert":
            if (window.AeroPulseDashboard) {
              window.AeroPulseDashboard.pushAlert(msg.payload);
            }
            break;
          case "mqtt_frame":
            if (window.AeroPulseDashboard) {
              window.AeroPulseDashboard.pushMqttFrame(msg.payload);
            }
            break;
          case "status":
            if (msg.payload && typeof msg.payload === "object") {
              if (msg.payload.online !== undefined) state.online = Boolean(msg.payload.online);
              if (msg.payload.hw_mode) state.hwMode = msg.payload.hw_mode;
              renderHeader();
              if (window.AeroPulseDashboard) {
                window.AeroPulseDashboard.updateHealth(msg.payload, state.telemetry.current_ma);
              }
            }
            break;
          default:
            break;
        }
      });

      ws.addEventListener("close", () => {
        state.wsConnected = false;
        state.ws = null;
        renderHeader();
        startPollingFallback();
        scheduleWsReconnect();
      });

      ws.addEventListener("error", () => {
        // Close handler manages reconnect cleanly without noisy errors
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          try {
            ws.close();
          } catch (_err) {
            // Ignore close errors
          }
        }
      });
    } catch (_err) {
      state.wsConnected = false;
      startPollingFallback();
      scheduleWsReconnect();
    }
  }

  function scheduleWsReconnect() {
    if (state.wsRetryTimer) return;
    const delay = state.wsRetryDelay;
    state.wsRetryDelay = Math.min(8000, Math.round(state.wsRetryDelay * 1.8));
    state.wsRetryTimer = setTimeout(() => {
      state.wsRetryTimer = null;
      connectWebSocket();
    }, delay);
  }

  // --------------------------------------------------------------------------
  // Bootstrap on DOM Ready
  // --------------------------------------------------------------------------
  function boot() {
    initTabs();
    initSoundToggle();
    initSimControls();

    if (window.AeroPulseWiring) {
      window.AeroPulseWiring.init();
    }
    if (window.AeroPulseDashboard) {
      window.AeroPulseDashboard.init({ onOverride: sendOverride });
    }

    renderHeader();
    renderVisualKit();

    // Initial state, health & history hydration
    refreshStateAndHealth();
    loadInitialHistory();
    connectWebSocket();

    // Periodic health refresh (msg_count & avg_latency_ms) while WS is connected
    state.healthTimer = setInterval(async () => {
      if (!state.wsConnected) return;
      const hl = await fetchJson("/api/health");
      if (hl && window.AeroPulseDashboard) {
        if (hl.online !== undefined) state.online = Boolean(hl.online);
        if (hl.hw_mode) state.hwMode = hl.hw_mode;
        renderHeader();
        window.AeroPulseDashboard.updateHealth(hl, state.telemetry.current_ma);
      }
    }, HEALTH_REFRESH_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
