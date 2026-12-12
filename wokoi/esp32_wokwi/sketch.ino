/*
 * AeroPulse Wokwi ESP32 Edge Firmware (`wokwi/sketch.ino`)
 *
 * Replicates `pi_node/main.py` & `pi_node/config.py` with full contract parity:
 * - Frozen MQTT topics (`lab/airquality/pi-01/{telemetry,status,cmd,ack,sim/env}`)
 * - MQTT over WSS (`wss://<tunnel>.trycloudflare.com/mqtt`) -> Nginx -> Mosquitto
 * - Sharp GP2Y1010 voltage-to-PM2.5 calibration: clamp((V - 0.6) / 0.005, 0, 500)
 * - 2.0-second sensing & telemetry cycle (QoS 1) + retained birth / LWT status
 * - Immediate downlink `/cmd` actuation + measured round-trip `latency_ms` on `/ack`
 * - Local debounced override push button (GPIO32, 120s TTL `force_on` <-> `auto`)
 * - 15-second offline local safety failsafe with full 3-level hysteresis & Eco mode
 * - Hybrid `/sim/env` support: works from Wokwi knobs/sliders AND Web Dashboard presets
 */

#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <time.h>
#include <sys/time.h>
#include <math.h>

#include <DHT.h>
#include <ArduinoJson.h>
#include <ESP32Servo.h>
#include <LiquidCrystal_I2C.h>

#include "esp_idf_version.h"
#include "esp_crt_bundle.h"
#include "mqtt_client.h"

#include "secrets.h"

// ---------------------------------------------------------------------------
// Verified Conflict-Free Wokwi ESP32 DevKitC V4 Pin Map
// ---------------------------------------------------------------------------
static const int PIN_DUST_ADC = 34;     // ADC1_CH6: Potentiometer (Sharp GP2Y1010 V0)
static const int PIN_DUST_LED = 17;     // Yellow LED: 280 us IR excitation indicator
static const int PIN_DHT = 4;           // DHT22 (stands in for DHT11 on Pi D04)
static const int PIN_PIR = 35;          // PIR motion occupancy input (input-only)
static const int PIN_BUTTON = 32;       // Local override push button (INPUT_PULLUP)
static const int PIN_FAN_PWM = 18;      // Cyan LED: Ventilation fan PWM brightness
static const int PIN_FAN_SERVO = 13;    // Servo dial: Ventilation damper / speed (0-180 deg)
static const int PIN_RELAY = 23;        // 5V Exhaust relay control (HIGH = ON)
static const int PIN_BUZZER = 14;       // Audible buzzer alarm
static const int PIN_RGB_R = 25;        // RGB Red channel (common cathode)
static const int PIN_RGB_G = 26;        // RGB Green channel
static const int PIN_RGB_B = 27;        // RGB Blue channel
static const int PIN_I2C_SDA = 21;      // LCD1602 I2C SDA
static const int PIN_I2C_SCL = 22;      // LCD1602 I2C SCL

// ---------------------------------------------------------------------------
// Calibration & AQI Failsafe Constants (aligned with pi_node/config.py)
// ---------------------------------------------------------------------------
static const float DUST_V0 = 0.6f;
static const float DUST_SENSITIVITY = 0.005f;
static const unsigned long SAMPLE_INTERVAL_MS = 2000UL;
static const unsigned long FAILSAFE_TIMEOUT_MS = 15000UL;
static const unsigned long OCCUPANCY_TIMEOUT_MS = 60000UL;
static const unsigned long OVERRIDE_DURATION_MS = 120000UL;

static const float PM25_MODERATE_ON = 35.0f;
static const float PM25_MODERATE_OFF = 28.0f;
static const float PM25_POOR_ON = 75.0f;
static const float PM25_POOR_OFF = 65.0f;

static const float HUM_MODERATE_ON = 65.0f;
static const float HUM_MODERATE_OFF = 58.0f;
static const float HUM_POOR_ON = 75.0f;
static const float HUM_POOR_OFF = 68.0f;

static const float TEMP_MODERATE_ON = 28.0f;
static const float TEMP_MODERATE_OFF = 26.0f;
static const float TEMP_POOR_ON = 32.0f;
static const float TEMP_POOR_OFF = 30.0f;

// ---------------------------------------------------------------------------
// Frozen MQTT Topics
// ---------------------------------------------------------------------------
static String TOPIC_TELEMETRY = String("lab/airquality/") + DEVICE_ID + "/telemetry";
static String TOPIC_STATUS = String("lab/airquality/") + DEVICE_ID + "/status";
static String TOPIC_CMD = String("lab/airquality/") + DEVICE_ID + "/cmd";
static String TOPIC_ACK = String("lab/airquality/") + DEVICE_ID + "/ack";
static String TOPIC_SIM_ENV = String("lab/airquality/") + DEVICE_ID + "/sim/env";

// ---------------------------------------------------------------------------
// Hardware Objects & Runtime State
// ---------------------------------------------------------------------------
DHT dht(PIN_DHT, DHT22);
Servo fanServo;
LiquidCrystal_I2C lcd(0x27, 16, 2);
esp_mqtt_client_handle_t mqttClient = nullptr;
SemaphoreHandle_t stateMutex = nullptr;

struct ActuatorState {
  int fan_pct = 0;
  bool relay = false;
  String led = "green";
  bool buzzer = false;
  String mode = "auto";
  String aqi_state = "GOOD";
};

struct SimRoomState {
  bool active = false;
  float pm25_ambient = 12.0f;
  float pm25 = 14.0f;
  float pm25_injection = 0.0f;
  float injection_decay = 0.0f;
  float temp_c = 23.5f;
  float temp_target = 23.5f;
  float humidity = 46.0f;
  float humidity_target = 46.0f;
  bool occupied = true;
  String fault = "";
  int anchorPotRaw = -1;
  float anchorDhtTemp = NAN;
  float anchorDhtHum = NAN;
};

static ActuatorState actState;
static SimRoomState simRoom;

static volatile bool mqttConnected = false;
static bool usingFallbackWs = false;
static volatile bool switchToFallbackWs = false;
static unsigned long disconnectedSinceMs = 0;
static bool failsafeActive = false;
static String failsafeAqi = "GOOD";
static unsigned long lastMotionMs = 0;
static unsigned long localOverrideUntilMs = 0;
static unsigned long lastSampleMs = 0;
static unsigned long dustPulseOffAtMs = 0;

// Pending MQTT payloads queued from FreeRTOS mqtt_task to main loop()
static bool hasPendingCmd = false;
static String pendingCmdJson = "";
static bool hasPendingSimEnv = false;
static String pendingSimEnvJson = "";
static bool pendingVirtualButton = false;

// Button debounce state
static int lastButtonReading = HIGH;
static int stableButtonState = HIGH;
static unsigned long lastDebounceMs = 0;

// Buzzer non-blocking pulse state
static unsigned long lastBuzzerToggleMs = 0;
static bool buzzerToneOn = false;

// ---------------------------------------------------------------------------
// Time & Calibration Helpers
// ---------------------------------------------------------------------------
static String utcNowIso() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  time_t nowSec = tv.tv_sec;
  struct tm tmUtc;
  gmtime_r(&nowSec, &tmUtc);
  char buf[32];
  int ms = (int)(tv.tv_usec / 1000);
  snprintf(
      buf,
      sizeof(buf),
      "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
      tmUtc.tm_year + 1900,
      tmUtc.tm_mon + 1,
      tmUtc.tm_mday,
      tmUtc.tm_hour,
      tmUtc.tm_min,
      tmUtc.tm_sec,
      ms);
  return String(buf);
}

static double parseIsoEpochMs(const char* iso) {
  if (!iso || strlen(iso) < 19) return -1.0;
  int y = 0, m = 0, d = 0, hh = 0, mm = 0, ss = 0, ms = 0;
  int parsed = sscanf(iso, "%d-%d-%dT%d:%d:%d.%d", &y, &m, &d, &hh, &mm, &ss, &ms);
  if (parsed < 6) return -1.0;

  // Convert civil date to days since 1970-01-01 (Howard Hinnant algorithm)
  int yy = y - (m <= 2);
  int era = (yy >= 0 ? yy : yy - 399) / 400;
  unsigned yoe = (unsigned)(yy - era * 400);
  unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  long days = (long)era * 146097 + (long)doe - 719468;

  double sec = (double)days * 86400.0 + (double)hh * 3600.0 + (double)mm * 60.0 + (double)ss;
  return sec * 1000.0 + (double)ms;
}

static float computeLatencyMs(const char* cmdTs) {
  double cmdMs = parseIsoEpochMs(cmdTs);
  if (cmdMs < 0.0) return 0.0f;
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  double nowMs = (double)tv.tv_sec * 1000.0 + ((double)tv.tv_usec / 1000.0);
  double diff = nowMs - cmdMs;
  if (diff < 0.0) diff = 0.0;
  return roundf((float)diff * 100.0f) / 100.0f;
}

static float dustVoltageToPm25(float voltage) {
  if (!isfinite(voltage)) return 0.0f;
  float raw = (voltage - DUST_V0) / DUST_SENSITIVITY;
  float clamped = fmaxf(0.0f, fminf(500.0f, raw));
  return roundf(clamped * 100.0f) / 100.0f;
}

static float pm25ToDustVoltage(float pm25) {
  if (!isfinite(pm25)) return DUST_V0;
  float v = DUST_V0 + (pm25 * DUST_SENSITIVITY);
  float clamped = fmaxf(0.0f, fminf(3.6f, v));
  return roundf(clamped * 1000.0f) / 1000.0f;
}

static float estimateCurrentMa(const ActuatorState& st) {
  // Matches `SimAdapter.estimate_current_ma()` baseline + actuator scaling
  float baseMa = 480.0f;
  float sensorsMa = 45.0f;
  float fanMa = ((float)st.fan_pct / 100.0f) * 220.0f;
  float relayMa = st.relay ? 70.0f : 0.0f;
  float buzzerMa = st.buzzer ? 25.0f : 0.0f;
  float rgbMa = 15.0f;
  return roundf((baseMa + sensorsMa + fanMa + relayMa + buzzerMa + rgbMa) * 10.0f) / 10.0f;
}

static String ledForAqi(const String& aqi) {
  if (aqi == "POOR") return "red";
  if (aqi == "MODERATE") return "yellow";
  return "green";
}

// ---------------------------------------------------------------------------
// Hardware Actuation & LCD Update
// ---------------------------------------------------------------------------
static void setRgbColor(const String& color) {
  bool r = false, g = false, b = false;
  if (color == "red") {
    r = true;
  } else if (color == "yellow") {
    r = true;
    g = true;
  } else if (color == "blue") {
    b = true;
  } else {
    g = true;
  }
  digitalWrite(PIN_RGB_R, r ? HIGH : LOW);
  digitalWrite(PIN_RGB_G, g ? HIGH : LOW);
  digitalWrite(PIN_RGB_B, b ? HIGH : LOW);
}

static void applyActuators(const ActuatorState& st) {
  int fanPct = constrain(st.fan_pct, 0, 100);
  analogWrite(PIN_FAN_PWM, map(fanPct, 0, 100, 0, 255));
  fanServo.write(map(fanPct, 0, 100, 0, 180));
  digitalWrite(PIN_RELAY, st.relay ? HIGH : LOW);
  setRgbColor(st.led);
  if (!st.buzzer) {
    noTone(PIN_BUZZER);
    buzzerToneOn = false;
  }
}

static void updateLcd(float pm25, float tempC, float humidity, const ActuatorState& st, const String& fault) {
  char line0[17];
  char line1[17];
  if (fault.length() > 0) {
    snprintf(line0, sizeof(line0), "FLT:%-12s", fault.c_str());
  } else {
    snprintf(line0, sizeof(line0), "PM:%5.1f %-7s", pm25, st.aqi_state.c_str());
  }
  snprintf(
      line1,
      sizeof(line1),
      "F:%3d%% %4.1fC %2.0f%%",
      st.fan_pct,
      tempC,
      humidity);
  lcd.setCursor(0, 0);
  lcd.print(line0);
  lcd.setCursor(0, 1);
  lcd.print(line1);
}

static void updateBuzzerPulse(unsigned long nowMs) {
  if (!actState.buzzer) {
    if (buzzerToneOn) {
      noTone(PIN_BUZZER);
      buzzerToneOn = false;
    }
    return;
  }
  unsigned long period = buzzerToneOn ? 250UL : 750UL;
  if (nowMs - lastBuzzerToggleMs >= period) {
    lastBuzzerToggleMs = nowMs;
    buzzerToneOn = !buzzerToneOn;
    if (buzzerToneOn) {
      tone(PIN_BUZZER, 2200);
    } else {
      noTone(PIN_BUZZER);
    }
  }
}

// ---------------------------------------------------------------------------
// Closed-Loop Sim Physics (mirrors SimAdapter when triggered via /sim/env)
// ---------------------------------------------------------------------------
static void stepSimPhysics(float dtS) {
  float ticks = fmaxf(0.1f, dtS / 2.0f);
  float fanFrac = fmaxf(0.0f, fminf(1.0f, (float)actState.fan_pct / 100.0f));
  bool relayOn = actState.relay;

  float passiveRate = 0.05f;
  float fanClearance = fanFrac * 0.13f;
  float relayBonus = relayOn ? 0.04f : 0.0f;
  float clearanceRate = fminf(0.85f, (passiveRate + fanClearance + relayBonus) * ticks);

  float excess = fmaxf(0.0f, simRoom.pm25 - simRoom.pm25_ambient);
  float cleared = excess * clearanceRate;
  float added = simRoom.pm25_injection * ticks;
  simRoom.pm25 = fmaxf(0.0f, fminf(500.0f, simRoom.pm25 + added - cleared));

  if (simRoom.injection_decay > 0.0f && simRoom.pm25_injection > 0.0f) {
    simRoom.pm25_injection = fmaxf(0.0f, simRoom.pm25_injection - (simRoom.injection_decay * ticks));
  }

  float ventFactor = fanFrac + (relayOn ? 0.25f : 0.0f);
  float effTempTarget = simRoom.temp_target - (ventFactor * 1.8f);
  float effHumTarget = simRoom.humidity_target - (ventFactor * 6.5f);
  float approach = fminf(0.6f, 0.22f * ticks);

  simRoom.temp_c = fmaxf(10.0f, fminf(50.0f, simRoom.temp_c + (effTempTarget - simRoom.temp_c) * approach));
  simRoom.humidity = fmaxf(15.0f, fminf(99.0f, simRoom.humidity + (effHumTarget - simRoom.humidity) * approach));
}

static void applySimPreset(const String& presetRaw) {
  String key = presetRaw;
  key.trim();
  key.toLowerCase();

  simRoom.anchorPotRaw = analogRead(PIN_DUST_ADC);
  float curT = dht.readTemperature();
  float curH = dht.readHumidity();
  simRoom.anchorDhtTemp = isfinite(curT) ? curT : 23.5f;
  simRoom.anchorDhtHum = isfinite(curH) ? curH : 46.0f;

  if (key == "normal") {
    simRoom.active = false;
    simRoom.pm25 = 14.0f;
    simRoom.pm25_injection = 0.0f;
    simRoom.injection_decay = 0.0f;
    simRoom.temp_c = 23.5f;
    simRoom.temp_target = 23.5f;
    simRoom.humidity = 46.0f;
    simRoom.humidity_target = 46.0f;
    simRoom.occupied = true;
    simRoom.fault = "";
  } else if (key == "soldering_spike") {
    simRoom.active = true;
    simRoom.pm25 = 112.0f;
    simRoom.pm25_injection = 8.0f;
    simRoom.injection_decay = 1.5f;
    simRoom.temp_target = 26.0f;
    simRoom.humidity_target = 52.0f;
    simRoom.occupied = true;
    simRoom.fault = "";
  } else if (key == "humid_crowded") {
    simRoom.active = true;
    simRoom.pm25 = 48.0f;
    simRoom.pm25_injection = 2.0f;
    simRoom.injection_decay = 0.0f;
    simRoom.temp_c = 29.5f;
    simRoom.temp_target = 30.5f;
    simRoom.humidity = 75.5f;
    simRoom.humidity_target = 78.0f;
    simRoom.occupied = true;
    simRoom.fault = "";
  } else if (key == "empty_eco") {
    simRoom.active = true;
    simRoom.pm25 = 52.0f;
    simRoom.pm25_injection = 5.5f;
    simRoom.injection_decay = 0.0f;
    simRoom.temp_c = 26.5f;
    simRoom.temp_target = 26.5f;
    simRoom.humidity = 60.0f;
    simRoom.humidity_target = 60.0f;
    simRoom.occupied = false;
    simRoom.fault = "";
    lastMotionMs = millis() - OCCUPANCY_TIMEOUT_MS - 1000UL;
  } else if (key == "sensor_fault") {
    simRoom.active = true;
    simRoom.fault = "dht11_checksum";
  }
}

// ---------------------------------------------------------------------------
// Local Button Override & 15s Offline Safety Failsafe
// ---------------------------------------------------------------------------
static void triggerLocalOverrideToggle(unsigned long nowMs) {
  if (actState.mode != "auto") {
    actState.led = ledForAqi(actState.aqi_state);
    actState.buzzer = false;
    actState.mode = "auto";
    localOverrideUntilMs = 0;
    Serial.println("[BTN] Local override cleared -> auto");
  } else {
    actState.fan_pct = 100;
    actState.relay = true;
    actState.led = "blue";
    actState.buzzer = false;
    actState.mode = "force_on";
    localOverrideUntilMs = nowMs + OVERRIDE_DURATION_MS;
    Serial.println("[BTN] Local override active -> force_on (120s)");
  }
  applyActuators(actState);
}

static void evaluateOfflineFailsafe(
    float pm25,
    float tempC,
    float humidity,
    unsigned long nowMs) {
  if (mqttConnected || disconnectedSinceMs == 0) return;
  if ((nowMs - disconnectedSinceMs) < FAILSAFE_TIMEOUT_MS) return;

  if (!failsafeActive) {
    failsafeActive = true;
    Serial.println("[FAILSAFE] MQTT offline > 15s -> autonomous local control");
  }

  if (actState.mode == "force_on" && nowMs < localOverrideUntilMs) {
    return;
  }

  bool poorEntry = (pm25 >= PM25_POOR_ON || humidity >= HUM_POOR_ON || tempC >= TEMP_POOR_ON);
  bool poorExit = (pm25 <= PM25_POOR_OFF && humidity <= HUM_POOR_OFF && tempC <= TEMP_POOR_OFF);
  bool modEntry = (pm25 >= PM25_MODERATE_ON || humidity >= HUM_MODERATE_ON || tempC >= TEMP_MODERATE_ON);
  bool modExit = (pm25 <= PM25_MODERATE_OFF && humidity <= HUM_MODERATE_OFF && tempC <= TEMP_MODERATE_OFF);

  String prev = failsafeAqi;
  String aqi = "GOOD";
  if (poorEntry) {
    aqi = "POOR";
  } else if (prev == "POOR") {
    aqi = poorExit ? "MODERATE" : "POOR";
  } else if (prev == "MODERATE") {
    aqi = modExit ? "GOOD" : "MODERATE";
  } else {
    aqi = modEntry ? "MODERATE" : "GOOD";
  }
  failsafeAqi = aqi;

  bool unoccupiedEco = (nowMs - lastMotionMs) >= OCCUPANCY_TIMEOUT_MS;
  if (aqi == "POOR") {
    actState.fan_pct = 100;
    actState.relay = true;
    actState.led = "red";
    actState.buzzer = !unoccupiedEco;
  } else if (aqi == "MODERATE") {
    actState.fan_pct = unoccupiedEco ? 35 : 60;
    actState.relay = !unoccupiedEco;
    actState.led = "yellow";
    actState.buzzer = false;
  } else {
    actState.fan_pct = 0;
    actState.relay = false;
    actState.led = "green";
    actState.buzzer = false;
  }
  actState.mode = "failsafe";
  actState.aqi_state = aqi;
  applyActuators(actState);
}

// ---------------------------------------------------------------------------
// MQTT Event Handler (runs on esp-mqtt task; queues JSON for main loop)
// ---------------------------------------------------------------------------
static void publishStatus(bool online) {
  if (!mqttClient) return;
  JsonDocument doc;
  doc["online"] = online;
  doc["hw_mode"] = "wokwi";
  doc["uptime_s"] = (unsigned long)(millis() / 1000UL);
  doc["ts"] = utcNowIso();
  String out;
  serializeJson(doc, out);
  esp_mqtt_client_publish(mqttClient, TOPIC_STATUS.c_str(), out.c_str(), out.length(), 1, 1);
}

static void mqttEventHandler(
    void* handlerArgs,
    esp_event_base_t base,
    int32_t eventId,
    void* eventData) {
  esp_mqtt_event_handle_t event = (esp_mqtt_event_handle_t)eventData;

  switch ((esp_mqtt_event_id_t)eventId) {
    case MQTT_EVENT_CONNECTED: {
      mqttConnected = true;
      disconnectedSinceMs = 0;
      if (failsafeActive) {
        failsafeActive = false;
        if (actState.mode == "failsafe") {
          actState.mode = "auto";
        }
        Serial.println("[MQTT] Reconnected; leaving offline failsafe");
      }
      esp_mqtt_client_subscribe(mqttClient, TOPIC_CMD.c_str(), 1);
      esp_mqtt_client_subscribe(mqttClient, TOPIC_SIM_ENV.c_str(), 1);
      publishStatus(true);
      Serial.println("[MQTT] Connected over WSS and subscribed to /cmd and /sim/env");
      break;
    }

    case MQTT_EVENT_DISCONNECTED: {
      mqttConnected = false;
      if (disconnectedSinceMs == 0) {
        disconnectedSinceMs = millis();
      }
      Serial.println("[MQTT] Disconnected from broker");
      break;
    }

    case MQTT_EVENT_DATA: {
      if (!event->topic || !event->data) break;
      String topic;
      topic.reserve(event->topic_len + 1);
      for (int i = 0; i < event->topic_len; i++) topic += event->topic[i];

      String payload;
      payload.reserve(event->data_len + 1);
      for (int i = 0; i < event->data_len; i++) payload += (char)event->data[i];

      if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        if (topic == TOPIC_CMD) {
          pendingCmdJson = payload;
          hasPendingCmd = true;
        } else if (topic == TOPIC_SIM_ENV) {
          pendingSimEnvJson = payload;
          hasPendingSimEnv = true;
        }
        xSemaphoreGive(stateMutex);
      }
      break;
    }

    case MQTT_EVENT_ERROR: {
      Serial.println("[MQTT] Transport/TLS error");
      if (event->error_handle) {
        Serial.printf(
            "[MQTT] err_type=%d tls_esp=%d sock_errno=%d\n",
            (int)event->error_handle->error_type,
            event->error_handle->esp_tls_last_esp_err,
            event->error_handle->esp_transport_sock_errno);
      }
      if (!usingFallbackWs && strlen(MQTT_FALLBACK_WS_URI) > 0) {
        switchToFallbackWs = true;
      }
      break;
    }

    default:
      break;
  }
}

static void startMqttClient(const char* brokerUri) {
  static char lwtJson[128];
  String lwt = String("{\"online\":false,\"hw_mode\":\"wokwi\",\"uptime_s\":0,\"ts\":\"") +
               utcNowIso() + "\"}";
  strncpy(lwtJson, lwt.c_str(), sizeof(lwtJson) - 1);
  lwtJson[sizeof(lwtJson) - 1] = '\0';

  static String clientId = String("aeropulse-wokwi-") + DEVICE_ID;
  bool isTlsUri = (strncmp(brokerUri, "wss://", 6) == 0 || strncmp(brokerUri, "mqtts://", 8) == 0);

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
  esp_mqtt_client_config_t cfg = {};
  cfg.broker.address.uri = brokerUri;
  if (isTlsUri) {
    if (MQTT_ROOT_CA != nullptr) {
      cfg.broker.verification.certificate = MQTT_ROOT_CA;
    } else {
      cfg.broker.verification.crt_bundle_attach = esp_crt_bundle_attach;
    }
  }
  cfg.credentials.client_id = clientId.c_str();
  cfg.credentials.username = MQTT_USER;
  cfg.credentials.authentication.password = MQTT_PASS;
  cfg.session.last_will.topic = TOPIC_STATUS.c_str();
  cfg.session.last_will.msg = lwtJson;
  cfg.session.last_will.msg_len = strlen(lwtJson);
  cfg.session.last_will.qos = 1;
  cfg.session.last_will.retain = 1;
  cfg.session.keepalive = 30;
  cfg.network.timeout_ms = 20000;
  cfg.buffer.size = 2048;
#else
  esp_mqtt_client_config_t cfg = {};
  cfg.uri = brokerUri;
  if (isTlsUri) {
    if (MQTT_ROOT_CA != nullptr) {
      cfg.cert_pem = MQTT_ROOT_CA;
    } else {
      cfg.crt_bundle_attach = esp_crt_bundle_attach;
    }
  }
  cfg.client_id = clientId.c_str();
  cfg.username = MQTT_USER;
  cfg.password = MQTT_PASS;
  cfg.lwt_topic = TOPIC_STATUS.c_str();
  cfg.lwt_msg = lwtJson;
  cfg.lwt_msg_len = strlen(lwtJson);
  cfg.lwt_qos = 1;
  cfg.lwt_retain = 1;
  cfg.keepalive = 30;
  cfg.network_timeout_ms = 20000;
  cfg.buffer_size = 2048;
#endif

  mqttClient = esp_mqtt_client_init(&cfg);
  esp_mqtt_client_register_event(mqttClient, (esp_mqtt_event_id_t)ESP_EVENT_ANY_ID, mqttEventHandler, nullptr);
  esp_mqtt_client_start(mqttClient);
}

// ---------------------------------------------------------------------------
// Process Downlink /cmd and /sim/env Safely on Main Loop
// ---------------------------------------------------------------------------
static void processPendingCmd(const String& jsonStr) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, jsonStr);
  if (err) {
    Serial.printf("[CMD] JSON parse error: %s\n", err.c_str());
    return;
  }

  const char* cmdId = doc["cmd_id"] | "";
  const char* cmdTs = doc["ts"] | "";

  ActuatorState next;
  next.fan_pct = constrain((int)(doc["fan_pct"] | 0), 0, 100);
  next.relay = doc["relay"] | false;
  next.led = String(doc["led"] | "green");
  next.buzzer = doc["buzzer"] | false;
  next.mode = String(doc["mode"] | "auto");
  next.aqi_state = String(doc["aqi_state"] | "GOOD");

  actState = next;
  if (actState.mode == "auto") {
    localOverrideUntilMs = 0;
  }
  applyActuators(actState);

  float latencyMs = computeLatencyMs(cmdTs);
  if (mqttConnected && mqttClient) {
    JsonDocument ackDoc;
    ackDoc["cmd_id"] = cmdId;
    ackDoc["applied"] = true;
    ackDoc["latency_ms"] = latencyMs;
    ackDoc["ts"] = utcNowIso();
    String ackOut;
    serializeJson(ackDoc, ackOut);
    esp_mqtt_client_publish(mqttClient, TOPIC_ACK.c_str(), ackOut.c_str(), ackOut.length(), 1, 0);
  }

  Serial.printf(
      "[CMD] %s -> aqi=%s fan=%d%% relay=%s led=%s buzzer=%s mode=%s (lat=%.1fms)\n",
      cmdId,
      actState.aqi_state.c_str(),
      actState.fan_pct,
      actState.relay ? "true" : "false",
      actState.led.c_str(),
      actState.buzzer ? "true" : "false",
      actState.mode.c_str(),
      latencyMs);
}

static void processPendingSimEnv(const String& jsonStr) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, jsonStr);
  if (err) return;

  if (doc["preset"].is<const char*>()) {
    applySimPreset(String(doc["preset"].as<const char*>()));
  }

  if (!doc["pm25_injection"].isNull()) {
    simRoom.active = true;
    simRoom.pm25_injection = fmaxf(0.0f, doc["pm25_injection"].as<float>());
    simRoom.injection_decay = 0.0f;
    if (simRoom.pm25_injection > 15.0f) {
      float snappy = fminf(500.0f, simRoom.pm25_ambient + simRoom.pm25_injection * 3.0f);
      simRoom.pm25 = fmaxf(simRoom.pm25, snappy);
    }
  }
  if (!doc["humidity_target"].isNull()) {
    simRoom.active = true;
    simRoom.humidity_target = fmaxf(15.0f, fminf(99.0f, doc["humidity_target"].as<float>()));
  }
  if (!doc["temp_target"].isNull()) {
    simRoom.active = true;
    simRoom.temp_target = fmaxf(10.0f, fminf(50.0f, doc["temp_target"].as<float>()));
  }
  if (!doc["occupied"].isNull()) {
    simRoom.active = true;
    simRoom.occupied = doc["occupied"].as<bool>();
    if (!simRoom.occupied) {
      lastMotionMs = millis() - OCCUPANCY_TIMEOUT_MS - 1000UL;
    } else {
      lastMotionMs = millis();
    }
  }
  if (doc.containsKey("fault")) {
    if (doc["fault"].isNull()) {
      simRoom.fault = "";
    } else {
      simRoom.active = true;
      simRoom.fault = String(doc["fault"].as<const char*>());
    }
  }
  if (doc["button_press"] | false) {
    pendingVirtualButton = true;
  }
}

// ---------------------------------------------------------------------------
// Setup & 2.0-Second Super-Loop
// ---------------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== AeroPulse Wokwi ESP32 Booting ===");

  stateMutex = xSemaphoreCreateMutex();

  pinMode(PIN_DUST_LED, OUTPUT);
  digitalWrite(PIN_DUST_LED, LOW);
  pinMode(PIN_PIR, INPUT);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_FAN_PWM, OUTPUT);
  pinMode(PIN_RELAY, OUTPUT);
  pinMode(PIN_RGB_R, OUTPUT);
  pinMode(PIN_RGB_G, OUTPUT);
  pinMode(PIN_RGB_B, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  analogReadResolution(12);
  dht.begin();
  fanServo.attach(PIN_FAN_SERVO);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("AeroPulse Wokwi ");
  lcd.setCursor(0, 1);
  lcd.print("Connecting WiFi ");

  applyActuators(actState);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS, 6);
  Serial.printf("[WIFI] Connecting to %s", WIFI_SSID);
  while (WiFi.status() != WL_CONNECTED) {
    delay(250);
    Serial.print(".");
  }
  Serial.printf("\n[WIFI] Connected! IP=%s\n", WiFi.localIP().toString().c_str());

  lcd.setCursor(0, 1);
  lcd.print("Syncing NTP...  ");
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  time_t nowSec = time(nullptr);
  while (nowSec < 1700000000L) {
    delay(250);
    nowSec = time(nullptr);
  }
  Serial.printf("[NTP] Synced UTC: %s\n", utcNowIso().c_str());

  lastMotionMs = millis();
  disconnectedSinceMs = millis();

  lcd.setCursor(0, 1);
  lcd.print("Connecting MQTT ");
  startMqttClient(MQTT_WSS_URI);
}

void loop() {
  unsigned long nowMs = millis();

  if (switchToFallbackWs && !usingFallbackWs) {
    switchToFallbackWs = false;
    usingFallbackWs = true;
    Serial.println("[MQTT] Primary WSS failed in simulator -> switching to fallback WS tunnel");
    if (mqttClient) {
      esp_mqtt_client_stop(mqttClient);
      esp_mqtt_client_destroy(mqttClient);
      mqttClient = nullptr;
    }
    startMqttClient(MQTT_FALLBACK_WS_URI);
  }

  // Turn off the Sharp GP2Y1010 visual pulse indicator after 50ms flash
  if (dustPulseOffAtMs > 0 && nowMs >= dustPulseOffAtMs) {
    digitalWrite(PIN_DUST_LED, LOW);
    dustPulseOffAtMs = 0;
  }

  // Drain queued MQTT messages from mqtt_task safely
  String cmdCopy = "";
  String simCopy = "";
  bool runCmd = false;
  bool runSim = false;
  if (xSemaphoreTake(stateMutex, pdMS_TO_TICKS(10)) == pdTRUE) {
    if (hasPendingCmd) {
      cmdCopy = pendingCmdJson;
      hasPendingCmd = false;
      runCmd = true;
    }
    if (hasPendingSimEnv) {
      simCopy = pendingSimEnvJson;
      hasPendingSimEnv = false;
      runSim = true;
    }
    xSemaphoreGive(stateMutex);
  }
  if (runSim) processPendingSimEnv(simCopy);
  if (runCmd) processPendingCmd(cmdCopy);

  // Debounced physical Wokwi button (D22 parity)
  int btnRead = digitalRead(PIN_BUTTON);
  if (btnRead != lastButtonReading) {
    lastDebounceMs = nowMs;
  }
  if ((nowMs - lastDebounceMs) > 40UL && btnRead != stableButtonState) {
    stableButtonState = btnRead;
    if (stableButtonState == LOW) {
      triggerLocalOverrideToggle(nowMs);
    }
  }
  lastButtonReading = btnRead;

  if (pendingVirtualButton) {
    pendingVirtualButton = false;
    triggerLocalOverrideToggle(nowMs);
  }

  // Non-blocking audible alarm pulse
  updateBuzzerPulse(nowMs);

  // Expire local button override after 120s
  if (localOverrideUntilMs > 0 && nowMs >= localOverrideUntilMs && actState.mode == "force_on") {
    localOverrideUntilMs = 0;
    actState.mode = "auto";
  }

  // Fixed 2.0-second sensing, failsafe & telemetry publish cycle
  if (nowMs - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = nowMs;

    // 1. Sample physical Wokwi sensors (with Sharp GP2Y1010 visual IR pulse)
    digitalWrite(PIN_DUST_LED, HIGH);
    delayMicroseconds(280);
    int potRaw = analogRead(PIN_DUST_ADC);
    dustPulseOffAtMs = nowMs + 50UL;

    float dhtTemp = dht.readTemperature();
    float dhtHum = dht.readHumidity();
    bool pirHigh = (digitalRead(PIN_PIR) == HIGH);

    // Return to physical Wokwi controls if user turns knob or changes DHT/PIR during a dashboard preset
    if (simRoom.active) {
      bool potMoved = (simRoom.anchorPotRaw >= 0 && abs(potRaw - simRoom.anchorPotRaw) > 150);
      bool dhtMoved = (isfinite(dhtTemp) && isfinite(simRoom.anchorDhtTemp) &&
                       (fabsf(dhtTemp - simRoom.anchorDhtTemp) >= 0.5f ||
                        fabsf(dhtHum - simRoom.anchorDhtHum) >= 1.5f));
      if (potMoved || dhtMoved || pirHigh) {
        simRoom.active = false;
        simRoom.fault = "";
        Serial.println("[HYBRID] Wokwi hardware moved -> switched back to live Wokwi sensors");
      }
    }

    float dustV = 0.0f;
    float pm25 = 0.0f;
    float tempC = 0.0f;
    float humidity = 0.0f;
    bool occupied = false;
    String fault = "";

    if (simRoom.active) {
      stepSimPhysics(2.0f);
      dustV = pm25ToDustVoltage(simRoom.pm25);
      pm25 = dustVoltageToPm25(dustV);
      tempC = roundf(simRoom.temp_c * 10.0f) / 10.0f;
      humidity = roundf(simRoom.humidity * 10.0f) / 10.0f;
      occupied = simRoom.occupied;
      fault = simRoom.fault;
    } else {
      dustV = roundf(((float)potRaw / 4095.0f) * 3.3f * 1000.0f) / 1000.0f;
      pm25 = dustVoltageToPm25(dustV);
      if (isnan(dhtTemp) || isnan(dhtHum)) {
        tempC = 23.5f;
        humidity = 46.0f;
        fault = "dht22_read";
      } else {
        tempC = roundf(dhtTemp * 10.0f) / 10.0f;
        humidity = roundf(dhtHum * 10.0f) / 10.0f;
      }
      occupied = pirHigh;
    }

    if (occupied) {
      lastMotionMs = nowMs;
    }

    evaluateOfflineFailsafe(pm25, tempC, humidity, nowMs);
    updateLcd(pm25, tempC, humidity, actState, fault);

    JsonDocument telDoc;
    telDoc["ts"] = utcNowIso();
    telDoc["pm25"] = pm25;
    telDoc["dust_v"] = dustV;
    telDoc["temp_c"] = tempC;
    telDoc["humidity"] = humidity;
    telDoc["occupied"] = occupied;
    telDoc["fan_pct"] = actState.fan_pct;
    telDoc["relay"] = actState.relay;
    telDoc["led"] = actState.led;
    telDoc["buzzer"] = actState.buzzer;
    telDoc["mode"] = actState.mode;
    telDoc["aqi_state"] = actState.aqi_state;
    telDoc["current_ma"] = estimateCurrentMa(actState);
    telDoc["uptime_s"] = (unsigned long)(nowMs / 1000UL);
    if (fault.length() > 0) {
      telDoc["fault"] = fault;
    } else {
      telDoc["fault"] = nullptr;
    }

    String telOut;
    serializeJson(telDoc, telOut);

    if (mqttConnected && mqttClient) {
      esp_mqtt_client_publish(
          mqttClient,
          TOPIC_TELEMETRY.c_str(),
          telOut.c_str(),
          telOut.length(),
          1,
          0);
    }
    Serial.printf(
        "[TEL] pm25=%.1f dust_v=%.3f T=%.1f H=%.1f occ=%d aqi=%s fan=%d%% mode=%s\n",
        pm25,
        dustV,
        tempC,
        humidity,
        occupied ? 1 : 0,
        actState.aqi_state.c_str(),
        actState.fan_pct,
        actState.mode.c_str());
  }

  delay(10);
}
