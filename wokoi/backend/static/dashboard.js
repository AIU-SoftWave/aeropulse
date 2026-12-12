/* ==========================================================================
   AeroPulse — Tab 2: Live Monitoring Dashboard, Charts, Alerts & MQTT Inspector
   Issue #11 · Supports Chart.js CDN + Built-In Offline HTML5 Canvas Fallback
   ========================================================================== */

(function () {
  "use strict";

  const MAX_HISTORY_POINTS = 120;
  const MAX_MQTT_FRAMES = 40;
  const MAX_ALERTS = 50;

  // Shared dashboard state
  const series = {
    labels: [],
    pm25: [],
    fan: [],
    temp: [],
    hum: [],
  };

  let alertsBuffer = [];
  let mqttFrames = [];
  let mqttPaused = false;
  let overrideState = { mode: "auto", remaining_s: 0 };
  let overrideTickTimer = null;
  let onOverrideCallback = null;

  let pmChart = null;
  let thChart = null;
  let usingChartJs = false;

  // --------------------------------------------------------------------------
  // Formatting Helpers
  // --------------------------------------------------------------------------
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatShortTime(ts) {
    if (!ts) {
      const d = new Date();
      return d.toTimeString().slice(0, 8);
    }
    const parsed = new Date(ts);
    if (Number.isNaN(parsed.getTime())) {
      return String(ts).slice(11, 19) || String(ts);
    }
    return parsed.toTimeString().slice(0, 8);
  }

  function formatUptime(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const mm = String(mins).padStart(2, "0");
    const ss = String(secs).padStart(2, "0");
    if (hrs > 0) {
      return `${String(hrs).padStart(2, "0")}:${mm}:${ss}`;
    }
    return `${mm}:${ss}`;
  }

  function formatNum(val, decimals) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "—";
    return n.toFixed(decimals);
  }

  // --------------------------------------------------------------------------
  // Zero-Dependency Offline HTML5 Canvas Dual-Axis Chart Engine
  // --------------------------------------------------------------------------
  class FallbackDualAxisChart {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts;
      this.ctx = canvas ? canvas.getContext("2d") : null;
    }

    resize() {
      this.draw();
    }

    update() {
      this.draw();
    }

    draw() {
      if (!this.canvas || !this.ctx) return;
      const parent = this.canvas.parentElement;
      const width = parent ? parent.clientWidth : 520;
      const height = parent ? parent.clientHeight : 260;
      if (width <= 0 || height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (this.canvas.width !== Math.floor(width * dpr) || this.canvas.height !== Math.floor(height * dpr)) {
        this.canvas.width = Math.floor(width * dpr);
        this.canvas.height = Math.floor(height * dpr);
      }

      const ctx = this.ctx;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const pad = { top: 14, right: 44, bottom: 26, left: 44 };
      const plotW = Math.max(10, width - pad.left - pad.right);
      const plotH = Math.max(10, height - pad.top - pad.bottom);

      const labels = this.opts.getLabels();
      const s1 = this.opts.series1.getData();
      const s2 = this.opts.series2.getData();

      // Compute left & right Y ranges
      const leftMin = this.opts.leftAxis.min;
      let leftMax = this.opts.leftAxis.suggestedMax;
      for (let i = 0; i < s1.length; i++) {
        if (Number.isFinite(s1[i]) && s1[i] > leftMax) {
          leftMax = Math.ceil(s1[i] * 1.15);
        }
      }
      if (leftMax <= leftMin) leftMax = leftMin + 10;

      const rightMin = this.opts.rightAxis.min;
      const rightMax = this.opts.rightAxis.max;

      const yLeft = (v) => pad.top + plotH - ((v - leftMin) / (leftMax - leftMin)) * plotH;
      const yRight = (v) => pad.top + plotH - ((v - rightMin) / (rightMax - rightMin)) * plotH;
      const xAt = (idx, len) => {
        if (len <= 1) return pad.left + plotW;
        return pad.left + (idx / (len - 1)) * plotW;
      };

      // Horizontal grid lines & axis tick labels
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.lineWidth = 1;
      ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";

      const gridSteps = 4;
      for (let g = 0; g <= gridSteps; g++) {
        const frac = g / gridSteps;
        const y = pad.top + plotH - frac * plotH;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        const lv = leftMin + frac * (leftMax - leftMin);
        ctx.fillStyle = this.opts.series1.color;
        ctx.textAlign = "right";
        ctx.fillText(String(Math.round(lv)), pad.left - 6, y + 3);

        const rv = rightMin + frac * (rightMax - rightMin);
        ctx.fillStyle = this.opts.series2.color;
        ctx.textAlign = "left";
        ctx.fillText(String(Math.round(rv)), pad.left + plotW + 6, y + 3);
      }

      // Optional horizontal threshold lines (e.g. PM2.5 35 & 75)
      if (Array.isArray(this.opts.thresholds)) {
        this.opts.thresholds.forEach((th) => {
          if (th.value < leftMin || th.value > leftMax) return;
          const ty = yLeft(th.value);
          ctx.save();
          ctx.strokeStyle = th.color;
          ctx.lineWidth = 1.25;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(pad.left, ty);
          ctx.lineTo(pad.left + plotW, ty);
          ctx.stroke();
          ctx.fillStyle = th.color;
          ctx.textAlign = "left";
          ctx.fillText(th.label, pad.left + 6, ty - 4);
          ctx.restore();
        });
      }

      // Empty state message
      if (labels.length === 0) {
        ctx.fillStyle = "#64748b";
        ctx.font = "12px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Waiting for telemetry history...", pad.left + plotW / 2, pad.top + plotH / 2);
        ctx.restore();
        return;
      }

      // Draw helper for line + soft gradient fill
      const drawSeries = (data, yFn, color, fillRgba, dashed) => {
        if (data.length === 0) return;
        ctx.save();
        if (dashed) ctx.setLineDash([5, 4]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        let started = false;
        let firstX = pad.left;
        let lastX = pad.left;

        for (let i = 0; i < data.length; i++) {
          const val = data[i];
          if (!Number.isFinite(val)) continue;
          const x = xAt(i, data.length);
          const y = Math.max(pad.top, Math.min(pad.top + plotH, yFn(val)));
          if (!started) {
            ctx.moveTo(x, y);
            firstX = x;
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
          lastX = x;
        }
        ctx.stroke();

        if (fillRgba && started && data.length > 1) {
          ctx.setLineDash([]);
          ctx.lineTo(lastX, pad.top + plotH);
          ctx.lineTo(firstX, pad.top + plotH);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
          grad.addColorStop(0, fillRgba);
          grad.addColorStop(1, "rgba(15, 23, 42, 0)");
          ctx.fillStyle = grad;
          ctx.fill();
        }
        ctx.restore();
      };

      drawSeries(s2, yRight, this.opts.series2.color, this.opts.series2.fill, this.opts.series2.dashed);
      drawSeries(s1, yLeft, this.opts.series1.color, this.opts.series1.fill, false);

      // X-axis sparse timestamps
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "center";
      const tickCount = Math.min(5, labels.length);
      for (let t = 0; t < tickCount; t++) {
        const idx = tickCount === 1 ? 0 : Math.round((t / (tickCount - 1)) * (labels.length - 1));
        const tx = xAt(idx, labels.length);
        ctx.fillText(labels[idx], tx, height - 8);
      }

      ctx.restore();
    }
  }

  // --------------------------------------------------------------------------
  // Chart Initialization (Chart.js if loaded, else FallbackDualAxisChart)
  // --------------------------------------------------------------------------
  const thresholdLinesPlugin = {
    id: "aeroPulseThresholds",
    afterDatasetsDraw(chart) {
      const thresholds = chart.options?.plugins?.aeroPulseThresholds?.lines;
      if (!Array.isArray(thresholds) || !chart.scales?.yLeft) return;
      const { ctx, chartArea, scales } = chart;
      if (!chartArea) return;

      ctx.save();
      ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
      thresholds.forEach((th) => {
        const y = scales.yLeft.getPixelForValue(th.value);
        if (y < chartArea.top || y > chartArea.bottom) return;
        ctx.strokeStyle = th.color;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(chartArea.left, y);
        ctx.lineTo(chartArea.right, y);
        ctx.stroke();

        ctx.fillStyle = th.color;
        ctx.textAlign = "left";
        ctx.fillText(th.label, chartArea.left + 6, y - 4);
      });
      ctx.restore();
    },
  };

  function initCharts() {
    const pmCanvas = document.getElementById("chart-pm25-fan");
    const thCanvas = document.getElementById("chart-temp-hum");
    if (!pmCanvas || !thCanvas) return;

    if (typeof window.Chart === "function") {
      usingChartJs = true;
      const baseGrid = "rgba(148, 163, 184, 0.1)";
      const tickFont = { family: "ui-monospace, SFMono-Regular, Menlo, monospace", size: 10 };

      pmChart = new window.Chart(pmCanvas.getContext("2d"), {
        type: "line",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "PM2.5 (µg/m³)",
              data: series.pm25,
              yAxisID: "yLeft",
              borderColor: "#38bdf8",
              backgroundColor: "rgba(56, 189, 248, 0.16)",
              fill: true,
              borderWidth: 2,
              pointRadius: 0,
              tension: 0.28,
            },
            {
              label: "Fan Speed (%)",
              data: series.fan,
              yAxisID: "yRight",
              borderColor: "#10b981",
              backgroundColor: "rgba(16, 185, 129, 0.08)",
              borderDash: [5, 4],
              fill: false,
              borderWidth: 2,
              pointRadius: 0,
              stepped: "before",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { display: false },
            aeroPulseThresholds: {
              lines: [
                { value: 35, color: "rgba(245, 158, 11, 0.85)", label: "MOD 35" },
                { value: 75, color: "rgba(244, 63, 94, 0.85)", label: "POOR 75" },
              ],
            },
          },
          scales: {
            x: {
              grid: { color: "rgba(148, 163, 184, 0.05)" },
              ticks: { color: "#64748b", maxTicksLimit: 6, font: tickFont },
            },
            yLeft: {
              type: "linear",
              position: "left",
              min: 0,
              suggestedMax: 100,
              grid: { color: baseGrid },
              ticks: { color: "#38bdf8", font: tickFont },
            },
            yRight: {
              type: "linear",
              position: "right",
              min: 0,
              max: 100,
              grid: { drawOnChartArea: false },
              ticks: { color: "#10b981", font: tickFont },
            },
          },
        },
        plugins: [thresholdLinesPlugin],
      });

      thChart = new window.Chart(thCanvas.getContext("2d"), {
        type: "line",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Temp (°C)",
              data: series.temp,
              yAxisID: "yLeft",
              borderColor: "#f59e0b",
              backgroundColor: "rgba(245, 158, 11, 0.14)",
              fill: true,
              borderWidth: 2,
              pointRadius: 0,
              tension: 0.3,
            },
            {
              label: "Humidity (%RH)",
              data: series.hum,
              yAxisID: "yRight",
              borderColor: "#818cf8",
              backgroundColor: "rgba(129, 140, 248, 0.12)",
              fill: true,
              borderWidth: 2,
              pointRadius: 0,
              tension: 0.3,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { display: false } },
          scales: {
            x: {
              grid: { color: "rgba(148, 163, 184, 0.05)" },
              ticks: { color: "#64748b", maxTicksLimit: 6, font: tickFont },
            },
            yLeft: {
              type: "linear",
              position: "left",
              min: 15,
              suggestedMax: 40,
              grid: { color: baseGrid },
              ticks: { color: "#f59e0b", font: tickFont },
            },
            yRight: {
              type: "linear",
              position: "right",
              min: 20,
              max: 100,
              grid: { drawOnChartArea: false },
              ticks: { color: "#818cf8", font: tickFont },
            },
          },
        },
      });
    } else {
      usingChartJs = false;
      pmChart = new FallbackDualAxisChart(pmCanvas, {
        getLabels: () => series.labels,
        leftAxis: { min: 0, suggestedMax: 100 },
        rightAxis: { min: 0, max: 100 },
        thresholds: [
          { value: 35, color: "rgba(245, 158, 11, 0.85)", label: "MOD 35" },
          { value: 75, color: "rgba(244, 63, 94, 0.85)", label: "POOR 75" },
        ],
        series1: { getData: () => series.pm25, color: "#38bdf8", fill: "rgba(56, 189, 248, 0.24)" },
        series2: { getData: () => series.fan, color: "#10b981", fill: null, dashed: true },
      });

      thChart = new FallbackDualAxisChart(thCanvas, {
        getLabels: () => series.labels,
        leftAxis: { min: 15, suggestedMax: 40 },
        rightAxis: { min: 20, max: 100 },
        series1: { getData: () => series.temp, color: "#f59e0b", fill: "rgba(245, 158, 11, 0.2)" },
        series2: { getData: () => series.hum, color: "#818cf8", fill: "rgba(129, 140, 248, 0.16)", dashed: false },
      });

      pmChart.draw();
      thChart.draw();
    }

    window.addEventListener("resize", resizeCharts);
  }

  function resizeCharts() {
    if (pmChart && typeof pmChart.resize === "function") pmChart.resize();
    if (thChart && typeof thChart.resize === "function") thChart.resize();
  }

  function refreshCharts() {
    if (pmChart) {
      if (usingChartJs) pmChart.update("none");
      else pmChart.update();
    }
    if (thChart) {
      if (usingChartJs) thChart.update("none");
      else thChart.update();
    }
  }

  function loadHistory(items) {
    if (!Array.isArray(items)) return;
    // Normalize chronological order (oldest -> newest)
    const ordered = items.slice();
    if (ordered.length >= 2 && ordered[0].ts && ordered[ordered.length - 1].ts) {
      if (String(ordered[0].ts) > String(ordered[ordered.length - 1].ts)) {
        ordered.reverse();
      }
    }
    const trimmed = ordered.slice(-MAX_HISTORY_POINTS);

    series.labels.length = 0;
    series.pm25.length = 0;
    series.fan.length = 0;
    series.temp.length = 0;
    series.hum.length = 0;

    trimmed.forEach((row) => {
      series.labels.push(formatShortTime(row.ts));
      series.pm25.push(Number(row.pm25) || 0);
      series.fan.push(Number(row.fan_pct) || 0);
      series.temp.push(Number(row.temp_c) || 0);
      series.hum.push(Number(row.humidity) || 0);
    });

    refreshCharts();
  }

  function pushTelemetryPoint(tel) {
    if (!tel) return;
    const label = formatShortTime(tel.ts);
    // Avoid duplicate consecutive timestamp push when polling + WS overlap
    if (series.labels.length > 0 && series.labels[series.labels.length - 1] === label) {
      const last = series.labels.length - 1;
      series.pm25[last] = Number(tel.pm25) || 0;
      series.fan[last] = Number(tel.fan_pct) || 0;
      series.temp[last] = Number(tel.temp_c) || 0;
      series.hum[last] = Number(tel.humidity) || 0;
    } else {
      series.labels.push(label);
      series.pm25.push(Number(tel.pm25) || 0);
      series.fan.push(Number(tel.fan_pct) || 0);
      series.temp.push(Number(tel.temp_c) || 0);
      series.hum.push(Number(tel.humidity) || 0);

      if (series.labels.length > MAX_HISTORY_POINTS) {
        series.labels.shift();
        series.pm25.shift();
        series.fan.shift();
        series.temp.shift();
        series.hum.shift();
      }
    }
    refreshCharts();
  }

  // --------------------------------------------------------------------------
  // Health Bar & KPI Cards Updates
  // --------------------------------------------------------------------------
  function updateHealth(health, currentMa) {
    if (health) {
      const onlineEl = document.getElementById("health-online");
      if (onlineEl) {
        const isOnline = Boolean(health.online);
        onlineEl.textContent = isOnline ? "ONLINE" : "OFFLINE (LWT)";
        onlineEl.classList.toggle("is-online", isOnline);
        onlineEl.classList.toggle("is-offline", !isOnline);
      }

      const hwEl = document.getElementById("health-hw-mode");
      if (hwEl && health.hw_mode) {
        hwEl.textContent = String(health.hw_mode).toUpperCase();
      }

      const upEl = document.getElementById("health-uptime");
      if (upEl && health.uptime_s !== undefined && health.uptime_s !== null) {
        upEl.textContent = formatUptime(health.uptime_s);
      }

      const msgEl = document.getElementById("health-msg-count");
      if (msgEl && health.msg_count !== undefined && health.msg_count !== null) {
        msgEl.textContent = String(health.msg_count);
      }

      const latEl = document.getElementById("health-latency");
      if (latEl) {
        const lat = Number(health.avg_latency_ms);
        latEl.textContent = Number.isFinite(lat) && lat > 0 ? `${lat.toFixed(1)} ms` : "— ms";
      }
    }

    if (currentMa !== undefined && currentMa !== null) {
      const pwrEl = document.getElementById("health-power");
      const ma = Number(currentMa);
      if (pwrEl && Number.isFinite(ma) && ma > 0) {
        const upsHrs = 8500 / ma;
        pwrEl.textContent = `${Math.round(ma)} mA (${upsHrs.toFixed(1)} hrs)`;
      }
    }
  }

  function updateKPIs(tel, meta) {
    if (!tel) return;
    const aqi = String((meta && meta.aqi_state) || tel.aqi_state || "GOOD").toUpperCase();
    const mode = String((meta && meta.override && meta.override.mode) || tel.mode || "auto");
    const eco = Boolean(meta && meta.eco_mode);
    const led = String(tel.led || "green").toLowerCase();

    // AQI Card
    const aqiCard = document.getElementById("kpi-card-aqi");
    if (aqiCard) {
      aqiCard.classList.remove("is-good", "is-moderate", "is-poor");
      if (aqi === "POOR") aqiCard.classList.add("is-poor");
      else if (aqi === "MODERATE") aqiCard.classList.add("is-moderate");
      else aqiCard.classList.add("is-good");
    }
    const aqiVal = document.getElementById("kpi-aqi-value");
    if (aqiVal) aqiVal.textContent = aqi;

    const modeChip = document.getElementById("kpi-mode-chip");
    if (modeChip) modeChip.textContent = mode.toUpperCase();

    const aqiSub = document.getElementById("kpi-aqi-sub");
    if (aqiSub) {
      if (tel.fault) {
        aqiSub.textContent = `Sensor Fault: ${tel.fault}`;
      } else if (mode !== "auto") {
        aqiSub.textContent = `Active mode: ${mode}`;
      } else if (aqi === "POOR") {
        aqiSub.textContent = "Critical fume/thermal level · Max exhaust";
      } else if (aqi === "MODERATE") {
        aqiSub.textContent = eco ? "Eco ventilation active (35%)" : "Elevated air level · Ventilating";
      } else {
        aqiSub.textContent = "Clean lab air · Hysteresis FSM";
      }
    }

    // PM2.5 Card
    const pmEl = document.getElementById("kpi-pm25-value");
    if (pmEl) pmEl.textContent = formatNum(tel.pm25, 1);
    const dvEl = document.getElementById("kpi-dust-v");
    if (dvEl) dvEl.textContent = `${formatNum(tel.dust_v, 3)} V`;

    // Temp & Humidity Cards
    const tempEl = document.getElementById("kpi-temp-value");
    if (tempEl) tempEl.textContent = formatNum(tel.temp_c, 1);
    const humEl = document.getElementById("kpi-hum-value");
    if (humEl) humEl.textContent = formatNum(tel.humidity, 1);

    // Occupancy Card
    const occEl = document.getElementById("kpi-occ-value");
    if (occEl) occEl.textContent = tel.occupied ? "Occupied" : "Empty";
    const ecoBadge = document.getElementById("kpi-eco-badge");
    if (ecoBadge) ecoBadge.classList.toggle("is-hidden", !eco);
    const occSub = document.getElementById("kpi-occ-sub");
    if (occSub) {
      occSub.textContent = eco
        ? "Eco Mode active: Fan stepped down to 35%, Relay OFF"
        : tel.occupied
        ? "Motion detected on PIR D27"
        : "No motion · Eco triggers after 60s in MODERATE";
    }

    // Actuators Card
    const fanEl = document.getElementById("kpi-fan-val");
    if (fanEl) fanEl.textContent = `${Math.round(Number(tel.fan_pct) || 0)}%`;
    const relayEl = document.getElementById("kpi-relay-val");
    if (relayEl) relayEl.textContent = tel.relay ? "ON" : "OFF";
    const buzEl = document.getElementById("kpi-buzzer-val");
    if (buzEl) buzEl.textContent = tel.buzzer ? "ON" : "OFF";

    const swatch = document.getElementById("kpi-led-swatch");
    if (swatch) {
      swatch.classList.remove("is-green", "is-yellow", "is-red", "is-blue");
      if (["green", "yellow", "red", "blue"].includes(led)) {
        swatch.classList.add("is-" + led);
      } else {
        swatch.classList.add("is-green");
      }
    }

    const actSub = document.getElementById("kpi-act-sub");
    if (actSub) actSub.textContent = `Mode: ${mode} · LED: ${led}`;

    // Update power & uptime in health strip directly from telemetry as well
    updateHealth(
      tel.uptime_s !== undefined ? { online: meta ? meta.online : true, hw_mode: meta ? meta.hw_mode : undefined, uptime_s: tel.uptime_s } : null,
      tel.current_ma
    );
  }

  // --------------------------------------------------------------------------
  // Remote Override Controls & Live Countdown
  // --------------------------------------------------------------------------
  function updateOverrideUI(ov) {
    if (ov) {
      overrideState = {
        mode: String(ov.mode || "auto"),
        remaining_s: Math.max(0, Math.round(Number(ov.remaining_s) || 0)),
      };
    }

    const pill = document.getElementById("override-countdown-pill");
    const modeTxt = document.getElementById("override-countdown-mode");
    const secTxt = document.getElementById("override-countdown-sec");
    const isActive = overrideState.mode !== "auto" && overrideState.remaining_s > 0;

    if (pill) pill.classList.toggle("is-hidden", !isActive);
    if (modeTxt) modeTxt.textContent = overrideState.mode.toUpperCase();
    if (secTxt) secTxt.textContent = `${overrideState.remaining_s}s`;

    const row = document.getElementById("override-btn-row");
    if (row) {
      row.querySelectorAll(".ov-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.override === overrideState.mode);
      });
    }
  }

  function startOverrideCountdownTicker() {
    if (overrideTickTimer) clearInterval(overrideTickTimer);
    overrideTickTimer = setInterval(() => {
      if (overrideState.mode !== "auto" && overrideState.remaining_s > 0) {
        overrideState.remaining_s -= 1;
        if (overrideState.remaining_s <= 0) {
          overrideState.mode = "auto";
          overrideState.remaining_s = 0;
        }
        updateOverrideUI(null);
      }
    }, 1000);
  }

  // --------------------------------------------------------------------------
  // Alerts Feed
  // --------------------------------------------------------------------------
  function renderAlerts() {
    const listEl = document.getElementById("alerts-list");
    const badgeEl = document.getElementById("alerts-count-badge");
    if (badgeEl) badgeEl.textContent = `${alertsBuffer.length} events`;
    if (!listEl) return;

    if (alertsBuffer.length === 0) {
      listEl.innerHTML = `<li class="empty-placeholder">No alerts yet &mdash; lab operating cleanly.</li>`;
      return;
    }

    listEl.innerHTML = alertsBuffer
      .map((a) => {
        const lvl = String(a.severity || a.level || "info").toLowerCase();
        const ts = formatShortTime(a.ts);
        const aqiTag = a.aqi_state ? ` · ${escapeHtml(String(a.aqi_state).toUpperCase())}` : "";
        const titlePrefix = a.title ? `<strong>${escapeHtml(a.title)}:</strong> ` : "";
        return `
          <li class="alert-item lvl-${escapeHtml(lvl)}">
            <div class="alert-meta">
              <span class="alert-badge">${escapeHtml(lvl)}${aqiTag}</span>
              <span>${escapeHtml(ts)}</span>
            </div>
            <p class="alert-msg">${titlePrefix}${escapeHtml(a.message || "")}</p>
          </li>
        `;
      })
      .join("");
  }

  function setAlerts(list) {
    if (!Array.isArray(list)) return;
    alertsBuffer = list.slice(0, MAX_ALERTS);
    renderAlerts();
  }

  function pushAlert(alertObj) {
    if (!alertObj || !alertObj.message) return;
    const key = `${alertObj.ts || ""}|${alertObj.message}`;
    const dup = alertsBuffer.some((a) => `${a.ts || ""}|${a.message}` === key);
    if (dup) return;
    alertsBuffer.unshift(alertObj);
    if (alertsBuffer.length > MAX_ALERTS) alertsBuffer.pop();
    renderAlerts();
  }

  // --------------------------------------------------------------------------
  // Live MQTT over TLS Packet Inspector
  // --------------------------------------------------------------------------
  function renderMqttInspector() {
    const el = document.getElementById("mqtt-stream");
    if (!el) return;

    if (mqttFrames.length === 0) {
      el.innerHTML = `<div class="empty-placeholder">Listening for MQTT frames on <code>lab/airquality/pi-01/#</code>...</div>`;
      return;
    }

    el.innerHTML = mqttFrames
      .map((frame) => {
        const topic = String(frame.topic || "lab/airquality/pi-01/telemetry");
        const rawDir = String(frame.direction || "").toLowerCase();
        const isDownlink =
          rawDir === "tx" ||
          rawDir === "downlink" ||
          rawDir === "out" ||
          topic.endsWith("/cmd") ||
          topic.endsWith("/sim/env");
        const dirLabel = isDownlink ? "DOWNLINK" : "UPLINK";
        const dirCls = isDownlink ? "mqtt-dir-downlink" : "mqtt-dir-uplink";
        const qos = frame.qos !== undefined ? `QoS ${frame.qos}` : "QoS 1";
        const ts = formatShortTime(frame.ts);
        let formattedJson = "";
        try {
          const obj = typeof frame.payload === "string" ? JSON.parse(frame.payload) : frame.payload;
          formattedJson = JSON.stringify(obj, null, 2);
        } catch (_err) {
          formattedJson = String(frame.payload ?? "");
        }

        return `
          <div class="mqtt-frame">
            <div class="mqtt-frame-head">
              <span class="mqtt-dir-badge ${dirCls}">${dirLabel}</span>
              <span class="mqtt-topic">${escapeHtml(topic)}</span>
              <span class="mqtt-ts">${escapeHtml(qos)} &middot; ${escapeHtml(ts)}</span>
            </div>
            <pre class="mqtt-json">${escapeHtml(formattedJson)}</pre>
          </div>
        `;
      })
      .join("");
  }

  function setMqttFrames(frames) {
    if (!Array.isArray(frames) || mqttPaused) return;
    // Backend deque stores oldest -> newest; inspector shows newest on top
    mqttFrames = frames.slice(-MAX_MQTT_FRAMES).reverse();
    renderMqttInspector();
  }

  function pushMqttFrame(frame) {
    if (mqttPaused || !frame) return;
    mqttFrames.unshift(frame);
    if (mqttFrames.length > MAX_MQTT_FRAMES) mqttFrames.pop();
    renderMqttInspector();
  }

  // --------------------------------------------------------------------------
  // Wire UI Buttons & Public API
  // --------------------------------------------------------------------------
  function init(opts) {
    onOverrideCallback = opts && typeof opts.onOverride === "function" ? opts.onOverride : null;
    initCharts();
    startOverrideCountdownTicker();

    const row = document.getElementById("override-btn-row");
    if (row) {
      row.querySelectorAll(".ov-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const mode = btn.dataset.override;
          if (!mode) return;
          if (onOverrideCallback) {
            onOverrideCallback(mode);
          }
        });
      });
    }

    const pauseBtn = document.getElementById("btn-mqtt-pause");
    if (pauseBtn) {
      pauseBtn.addEventListener("click", () => {
        mqttPaused = !mqttPaused;
        pauseBtn.textContent = mqttPaused ? "Resume" : "Pause";
        pauseBtn.setAttribute("aria-pressed", String(mqttPaused));
        pauseBtn.classList.toggle("is-active", mqttPaused);
      });
    }

    const clearBtn = document.getElementById("btn-mqtt-clear");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        mqttFrames = [];
        renderMqttInspector();
      });
    }
  }

  window.AeroPulseDashboard = {
    init,
    loadHistory,
    pushTelemetryPoint,
    updateHealth,
    updateKPIs,
    updateOverrideUI,
    setAlerts,
    pushAlert,
    setMqttFrames,
    pushMqttFrame,
    resizeCharts,
  };
})();
