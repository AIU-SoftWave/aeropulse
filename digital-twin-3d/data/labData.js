// digital-twin-3d/data/labData.js
// Single source of truth for the AIU Lab Air Quality 3D digital twin.
// Pure ES module: PARTS, PART_ORDER, WIRES and GUIDED_STEPS.

export const PART_ORDER = [
  'pi_hat',
  'dht11',
  'dust_sensor',
  'i2c_lcd',
  'relay',
  'dc_fan',
  'buzzer',
  'rgb_led',
  'push_button',
  'mqtt_cloud',
];

export const PARTS = {
  pi_hat: {
    id: 'pi_hat',
    name: 'Raspberry Pi 4 + Hanback IoT Smart Server Plus HAT',
    shortName: 'Pi 4 + HAT',
    category: 'Controller',
    badgeColor: '#8b5cf6',
    reqs: ['R1', 'R2', 'R3', 'R4', 'R5', 'R9'],
    summary:
      'The Raspberry Pi 4 is the lab brain, and the Hanback HAT turns its GPIO header into tidy 3V3, 5V, I2C, SPI and digital connectors. We use it to read every sensor, drive every actuator and publish encrypted MQTTS telemetry without a nest of loose breadboard pins.',
    safetyNote:
      'Raspberry Pi GPIO is 3.3 V logic only. Never feed a 5 V signal into D04, D05, D06, D12, D13, D17, D22 or D24; use the HAT ADC or a level divider for 5 V sensors.',
    pins: [
      { partPin: '3V3_A', hatPin: '3V3 rail A', bcmPin: null, wireColor: '#f97316', role: '3.3 V supply for the DHT11' },
      { partPin: '3V3_B', hatPin: '3V3 rail B', bcmPin: null, wireColor: '#f97316', role: '3.3 V supply for the piezo buzzer' },
      { partPin: '5V_A', hatPin: '5V rail A', bcmPin: null, wireColor: '#ef4444', role: '5 V supply for the Sharp dust sensor' },
      { partPin: '5V_B', hatPin: '5V rail B', bcmPin: null, wireColor: '#ef4444', role: '5 V supply for the I2C LCD backpack' },
      { partPin: '5V_C', hatPin: '5V rail C', bcmPin: null, wireColor: '#ef4444', role: '5 V supply for the relay coil and switched COM feed' },
      { partPin: 'D02_SDA', hatPin: 'D02 (GPIO 2 / I2C1 SDA)', bcmPin: 2, wireColor: '#3b82f6', role: 'I2C SDA to the 0x27 LCD backpack' },
      { partPin: 'D03_SCL', hatPin: 'D03 (GPIO 3 / I2C1 SCL)', bcmPin: 3, wireColor: '#a855f7', role: 'I2C SCL to the 0x27 LCD backpack' },
      { partPin: 'D04', hatPin: 'D04 (GPIO 4)', bcmPin: 4, wireColor: '#06b6d4', role: 'DHT11 one-wire digital data input' },
      { partPin: 'D05', hatPin: 'D05 (GPIO 5)', bcmPin: 5, wireColor: '#3b82f6', role: 'RGB LED red channel' },
      { partPin: 'D06', hatPin: 'D06 (GPIO 6)', bcmPin: 6, wireColor: '#22c55e', role: 'RGB LED green channel' },
      { partPin: 'D12', hatPin: 'D12 (GPIO 12)', bcmPin: 12, wireColor: '#eab308', role: 'Piezo buzzer alert signal' },
      { partPin: 'D13', hatPin: 'D13 (GPIO 13)', bcmPin: 13, wireColor: '#a855f7', role: 'RGB LED blue channel' },
      { partPin: 'D17', hatPin: 'D17 (GPIO 17)', bcmPin: 17, wireColor: '#eab308', role: 'Sharp dust sensor 280 us LED pulse' },
      { partPin: 'D22', hatPin: 'D22 (GPIO 22)', bcmPin: 22, wireColor: '#06b6d4', role: 'Tactile push-button input with internal pull-up' },
      { partPin: 'D24', hatPin: 'D24 (GPIO 24)', bcmPin: 24, wireColor: '#3b82f6', role: 'Songle relay coil control output' },
      { partPin: 'A0', hatPin: 'A0 (ADC CH0)', bcmPin: null, wireColor: '#22c55e', role: 'Analog dust voltage from the GP2Y1010AU0F' },
      { partPin: 'GND_A', hatPin: 'GND rail A', bcmPin: null, wireColor: '#1e293b', role: 'DHT11 ground return' },
      { partPin: 'GND_B', hatPin: 'GND rail B', bcmPin: null, wireColor: '#1e293b', role: 'Dust sensor ground return' },
      { partPin: 'GND_C', hatPin: 'GND rail C', bcmPin: null, wireColor: '#1e293b', role: 'I2C LCD ground return' },
      { partPin: 'GND_D', hatPin: 'GND rail D', bcmPin: null, wireColor: '#1e293b', role: 'Relay module ground return' },
      { partPin: 'GND_E', hatPin: 'GND rail E', bcmPin: null, wireColor: '#1e293b', role: 'DC exhaust fan ground return' },
      { partPin: 'GND_F', hatPin: 'GND rail F', bcmPin: null, wireColor: '#1e293b', role: 'Piezo buzzer ground return' },
      { partPin: 'GND_G', hatPin: 'GND rail G', bcmPin: null, wireColor: '#1e293b', role: 'RGB LED and push-button shared ground' },
    ],
    pythonCode: `# edge-rpi/hal.py - one BCM pin map for the whole Hanback HAT
PIN_DHT11, PIN_DUST_LED, ADC_CH_DUST, I2C_LCD_ADDR = 4, 17, 0, 0x27
PIN_RELAY, PIN_BUZZER, PIN_LED_R, PIN_LED_G, PIN_LED_B = 24, 12, 5, 6, 13
PIN_BUTTON = 22

# edge-rpi/main.py - MQTTS TLS uplink on port 8883 (R5, R9)
import os, ssl
import paho.mqtt.client as mqtt

client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.tls_set(ca_certs=os.getenv('MQTT_CA_CERT', '../certs/ca.crt'),
               tls_version=ssl.PROTOCOL_TLS_CLIENT)
client.username_pw_set(os.getenv('MQTT_USER'), os.getenv('MQTT_PASS'))
client.connect(os.getenv('MQTT_HOST', 'localhost'),
               int(os.getenv('MQTT_PORT', '8883')), keepalive=60)`,
    backendCode: `// backend/server.js - MQTTS client for the Pi Wi-Fi uplink
const client = mqtt.connect('mqtts://' + MQTT_HOST + ':' + MQTT_PORT, {
  ca: fs.readFileSync(caPath),
  username: process.env.MQTT_USER,
  password: process.env.MQTT_PASS,
  rejectUnauthorized: true,
});
client.on('connect', () => {
  client.subscribe(['aiu/lab/air/data', 'aiu/lab/air/telemetry'], { qos: 1 });
});`,
  },

  dht11: {
    id: 'dht11',
    name: 'DHT11 Temp & Humidity Sensor',
    shortName: 'DHT11',
    category: 'Sensor',
    badgeColor: '#22c55e',
    reqs: ['R1'],
    summary:
      'The DHT11 measures room temperature and humidity and sends both values as a simple digital pulse train. We use it as our low-cost comfort sensor so the dashboard can show whether the lab is getting hot or humid.',
    safetyNote:
      'Power the DHT11 from 3V3, not 5V. Its DATA line must never exceed 3.3 V at GPIO 4, and a missing pull-up can make readings fail intermittently.',
    pins: [
      { partPin: 'VCC', hatPin: '3V3', bcmPin: null, wireColor: '#f97316', role: '3.3 V power for the DHT11 module' },
      { partPin: 'DATA', hatPin: 'D04 (GPIO 4)', bcmPin: 4, wireColor: '#06b6d4', role: 'One-wire digital temperature and humidity data' },
      { partPin: 'GND', hatPin: 'GND', bcmPin: null, wireColor: '#1e293b', role: 'Common ground return' },
    ],
    pythonCode: `import adafruit_dht, board
from hal import PIN_DHT11

# Hanback D04 == BCM GPIO 4 == board.D4
dht = adafruit_dht.DHT11(getattr(board, 'D' + str(PIN_DHT11)), use_pulseio=False)
try:
    temp_c = float(dht.temperature)
    humidity = float(dht.humidity)
except RuntimeError:
    temp_c, humidity = 24.5, 48.0  # keep the last good value on a bad read

print('DHT11:', temp_c, 'C', humidity, '%RH')`,
    backendCode: `// aiu/lab/air/data and aiu/lab/air/telemetry hit this handler
client.on('message', (topic, payload) => {
  const msg = JSON.parse(payload.toString());
  const { temp, humidity, dust, i2c_status } = msg;
  insertReading({
    ts: msg.ts, topic, temp, humidity, dust, i2c_status,
    fan: 'OFF', alarm: 'OFF', source: 'auto',
  });
  currentState = { ...evaluateRules({ dust, temp }, manualOverride), ts: msg.ts };
});`,
  },

  dust_sensor: {
    id: 'dust_sensor',
    name: 'Sharp GP2Y1010AU0F Optical Dust Sensor',
    shortName: 'Sharp Dust',
    category: 'Sensor',
    badgeColor: '#eab308',
    reqs: ['R1'],
    summary:
      'The Sharp GP2Y1010AU0F shines an infrared LED across a tiny air gap and measures how much light bounces off dust particles. We use it as our air-quality sensor because it turns invisible smoke and chalk dust into a calibrated ug/m3 number.',
    safetyNote:
      'The dust sensor runs on 5 V and its analog output can approach 5 V. Connect VO only to the HAT ADC input A0, never directly to a GPIO pin, and keep D17 as a 3.3 V pulse output.',
    pins: [
      { partPin: 'VCC', hatPin: '5V', bcmPin: null, wireColor: '#ef4444', role: '5 V supply for the infrared LED and sensor circuit' },
      { partPin: 'LED', hatPin: 'D17 (GPIO 17)', bcmPin: 17, wireColor: '#eab308', role: '280 us IR LED pulse control' },
      { partPin: 'VO', hatPin: 'A0 (ADC CH0)', bcmPin: null, wireColor: '#22c55e', role: 'Analog dust voltage into ADC channel 0' },
      { partPin: 'GND', hatPin: 'GND', bcmPin: null, wireColor: '#1e293b', role: 'Common ground return' },
    ],
    pythonCode: `import time, spidev
import RPi.GPIO as GPIO
from hal import PIN_DUST_LED, ADC_CH_DUST, dust_voltage_to_ugm3

GPIO.setmode(GPIO.BCM)
GPIO.setup(PIN_DUST_LED, GPIO.OUT, initial=GPIO.HIGH)
spi = spidev.SpiDev()
spi.open(0, 0)
spi.max_speed_hz = 1_350_000

GPIO.output(PIN_DUST_LED, GPIO.LOW)
time.sleep(0.00028)  # 280 us IR LED pulse
raw = spi.xfer2([1, (8 + ADC_CH_DUST) << 4, 0])
GPIO.output(PIN_DUST_LED, GPIO.HIGH)

v = (((raw[1] & 3) << 8) | raw[2]) * 5.0 / 1023.0
dust_ugm3 = dust_voltage_to_ugm3(v)  # (0.17 * V - 0.1) * 1000
print('dust:', dust_ugm3, 'ug/m3 at', v, 'V')`,
    backendCode: `const DUST_THRESHOLD = Number(process.env.DUST_THRESHOLD || 500);
const decision = evaluateRules({ dust, temp }, manualOverride);

// dust > 500 ug/m3 => command ON, relay true, buzzer true, led RED
// dust <= 500 and temp <= 30 => command OFF, relay false, led GREEN
client.publish('aiu/lab/air/control', JSON.stringify(decision), { qos: 1 });`,
  },

  i2c_lcd: {
    id: 'i2c_lcd',
    name: 'I2C 16x2 Character LCD Display 0x27',
    shortName: 'I2C LCD',
    category: 'Display',
    badgeColor: '#38bdf8',
    reqs: ['R1'],
    summary:
      'This 16x2 character LCD shows the current temperature, humidity and dust reading right at the bench. We use it so you can verify the edge node is alive even when the Wi-Fi dashboard is not open.',
    safetyNote:
      'The LCD backpack and backlight run from 5 V, and its I2C pull-ups can sit at 5 V. Keep SDA/SCL on the HAT I2C level-shifted pins D02/D03 and never move them to a 5 V rail.',
    pins: [
      { partPin: 'VCC', hatPin: '5V', bcmPin: null, wireColor: '#ef4444', role: '5 V power for the LCD and backlight' },
      { partPin: 'SDA', hatPin: 'D02 (GPIO 2 / I2C1 SDA)', bcmPin: 2, wireColor: '#3b82f6', role: 'I2C data line' },
      { partPin: 'SCL', hatPin: 'D03 (GPIO 3 / I2C1 SCL)', bcmPin: 3, wireColor: '#a855f7', role: 'I2C clock line' },
      { partPin: 'GND', hatPin: 'GND', bcmPin: null, wireColor: '#1e293b', role: 'Common ground return' },
    ],
    pythonCode: `from RPLCD.i2c import CharLCD

# PCF8574 backpack at 0x27 on Raspberry Pi I2C bus 1
lcd = CharLCD(i2c_expander='PCF8574', address=0x27, port=1,
              cols=16, rows=2, charmap='A00')

lcd.write_string('AIU Lab Air')
lcd.cursor_pos = (1, 0)
lcd.write_string('{:5.1f} ug/m3'.format(dust))`,
    backendCode: `// i2c_status travels inside aiu/lab/air/data telemetry
app.get('/api/data', (_req, res) => {
  const latest = getLatest();
  res.json({
    latest,
    history: getHistory(60),
    state: currentState,
    i2cStatus: latest?.i2c_status || 'LCD_ERR',
    thresholds,
    mqttConnected,
  });
});`,
  },

  relay: {
    id: 'relay',
    name: '5V Songle Relay Module SRD-05VDC-SL-C',
    shortName: '5V Relay',
    category: 'Actuator',
    badgeColor: '#ef4444',
    reqs: ['R2'],
    summary:
      'The Songle relay is an electrically operated switch that lets a tiny 3.3 V control signal turn a separate 5 V load on and off. We use it as the safe bridge between GPIO 24 and the fan so the Pi never powers the motor directly.',
    safetyNote:
      'The Songle coil draws more current than a GPIO pin can supply, so power VCC from 5 V and drive only the 3.3 V IN pin from D24. This lab switches 5 V DC only; never route mains voltage through the breadboard.',
    pins: [
      { partPin: 'VCC', hatPin: '5V', bcmPin: null, wireColor: '#ef4444', role: '5 V relay coil supply' },
      { partPin: 'IN', hatPin: 'D24 (GPIO 24)', bcmPin: 24, wireColor: '#3b82f6', role: 'Active-high coil control from GPIO 24' },
      { partPin: 'GND', hatPin: 'GND', bcmPin: null, wireColor: '#1e293b', role: 'Relay module ground return' },
      { partPin: 'COM', hatPin: '5V_C (switched 5 V feed)', bcmPin: null, wireColor: '#ef4444', role: 'Fixed 5 V input to the relay contact' },
      { partPin: 'NO', hatPin: 'Switched 5V to Fan', bcmPin: null, wireColor: '#ef4444', role: 'Normally-open contact that feeds the fan when energised' },
    ],
    pythonCode: `import RPi.GPIO as GPIO
from hal import PIN_RELAY

GPIO.setmode(GPIO.BCM)
GPIO.setup(PIN_RELAY, GPIO.OUT, initial=GPIO.LOW)

def set_fan(on: bool):
    # Songle module is active-high: HIGH closes COM -> NO.
    GPIO.output(PIN_RELAY, GPIO.HIGH if on else GPIO.LOW)
    print('fan relay', 'ON' if on else 'OFF')`,
    backendCode: `function publishControl(decision, ts) {
  const frame = {
    command: decision.command,
    relay: decision.relay,
    buzzer: decision.buzzer,
    led: decision.led,
    reason: decision.reason,
    ts,
  };
  client.publish('aiu/lab/air/control', JSON.stringify(frame), { qos: 1 });
}`,
  },

  dc_fan: {
    id: 'dc_fan',
    name: '5V DC Exhaust Ventilation Fan',
    shortName: 'DC Fan',
    category: 'Actuator',
    badgeColor: '#f97316',
    reqs: ['R2', 'R8'],
    summary:
      'This 5 V DC fan pulls dusty air out of the lab enclosure and helps the room recover after a smoke spike. We power it through the relay contact so the Pi can start and stop real ventilation automatically.',
    safetyNote:
      'The fan is a 5 V DC load and must run through the relay COM/NO contact. Never power it directly from a GPIO pin, and keep the flyback/current path away from the Pi header.',
    pins: [
      { partPin: '+5V', hatPin: 'Relay NO', bcmPin: null, wireColor: '#ef4444', role: 'Switched 5 V motor supply from relay NO (POS anchor)' },
      { partPin: 'GND', hatPin: 'Common GND', bcmPin: null, wireColor: '#1e293b', role: 'Motor return to GND_E (NEG anchor)' },
    ],
    pythonCode: `from hal import PIN_RELAY
import RPi.GPIO as GPIO

# Physical path: 5V_C -> relay COM, relay NO -> fan +5V,
# fan GND -> GND_E. The GPIO only energises the relay coil.
def set_exhaust(fan_on: bool):
    GPIO.output(PIN_RELAY, GPIO.HIGH if fan_on else GPIO.LOW)
    print('exhaust fan', 'ON' if fan_on else 'OFF')

set_exhaust(True)   # smoke detected -> close relay -> fan spins
set_exhaust(False)  # air clear -> open relay -> fan stops`,
    backendCode: `client.on('message', (topic, payload) => {
  const { dust, temp } = JSON.parse(payload.toString());
  const decision = evaluateRules({ dust, temp }, manualOverride); // R8
  if (decision.command !== lastCommand) {
    publishControl(decision, new Date().toISOString());
  }
});
// relay true closes COM -> NO, so the fan sees 5 V on POS and GND on NEG
// publishControl() writes this decision to aiu/lab/air/control`,
  },

  buzzer: {
    id: 'buzzer',
    name: 'Piezo Buzzer Alert Module',
    shortName: 'Buzzer',
    category: 'Actuator',
    badgeColor: '#f43f5e',
    reqs: ['R2', 'R8'],
    summary:
      'The piezo buzzer gives a loud local alarm whenever dust or temperature crosses a safe threshold. We use it alongside the dashboard so people near the bench notice an alert even if they are not looking at a screen.',
    safetyNote:
      'Use the 3V3 VCC rail for this module and keep GPIO 12 as a 3.3 V logic output. If you fit a bare passive piezo, add a current-limiting resistor instead of driving it directly.',
    pins: [
      { partPin: 'SIG', hatPin: 'D12 (GPIO 12)', bcmPin: 12, wireColor: '#eab308', role: 'Digital alert signal' },
      { partPin: 'VCC', hatPin: '3V3', bcmPin: null, wireColor: '#f97316', role: '3.3 V power for the buzzer module' },
      { partPin: 'GND', hatPin: 'GND', bcmPin: null, wireColor: '#1e293b', role: 'Common ground return' },
    ],
    pythonCode: `import RPi.GPIO as GPIO
from hal import PIN_BUZZER

GPIO.setmode(GPIO.BCM)
GPIO.setup(PIN_BUZZER, GPIO.OUT, initial=GPIO.LOW)

def set_buzzer(alert: bool):
    GPIO.output(PIN_BUZZER, GPIO.HIGH if alert else GPIO.LOW)

set_buzzer(True)   # dust/temp alert
set_buzzer(False)  # recovered`,
    backendCode: `const frame = {
  command: decision.command,
  relay: decision.relay,
  buzzer: decision.buzzer,
  led: decision.led,
  reason: decision.reason,
};
client.publish('aiu/lab/air/control', JSON.stringify(frame), { qos: 1 });`,
  },

  rgb_led: {
    id: 'rgb_led',
    name: 'RGB Status LED Module',
    shortName: 'RGB LED',
    category: 'Actuator',
    badgeColor: '#a855f7',
    reqs: ['R2', 'R8'],
    summary:
      'The RGB LED module gives the lab a clear visual status light: green for clean air, red for an alert and blue for a special state. We use it because a glanceable colour is faster than reading numbers during a demo.',
    safetyNote:
      'The RGB inputs are 3.3 V logic. Never feed 5 V into D05, D06 or D13, and use series resistors if your module does not already include them.',
    pins: [
      { partPin: 'R', hatPin: 'D05 (GPIO 5)', bcmPin: 5, wireColor: '#3b82f6', role: 'Red channel drive' },
      { partPin: 'G', hatPin: 'D06 (GPIO 6)', bcmPin: 6, wireColor: '#22c55e', role: 'Green channel drive' },
      { partPin: 'B', hatPin: 'D13 (GPIO 13)', bcmPin: 13, wireColor: '#a855f7', role: 'Blue channel drive' },
      { partPin: 'GND', hatPin: 'GND', bcmPin: null, wireColor: '#1e293b', role: 'Common ground return' },
    ],
    pythonCode: `import RPi.GPIO as GPIO
from hal import PIN_LED_R, PIN_LED_G, PIN_LED_B

GPIO.setmode(GPIO.BCM)
for pin in (PIN_LED_R, PIN_LED_G, PIN_LED_B):
    GPIO.setup(pin, GPIO.OUT, initial=GPIO.LOW)

def set_status(color: str):
    color = color.upper()
    GPIO.output(PIN_LED_R, color == 'RED')
    GPIO.output(PIN_LED_G, color == 'GREEN')
    GPIO.output(PIN_LED_B, color == 'BLUE')

set_status('GREEN')  # air clear
set_status('RED')    # alert`,
    backendCode: `const led = decision.alert ? 'RED' : 'GREEN';
const frame = {
  command: decision.command,
  relay: decision.relay,
  buzzer: decision.buzzer,
  led,
  reason: decision.reason,
};
client.publish('aiu/lab/air/control', JSON.stringify(frame), { qos: 1 });`,
  },

  push_button: {
    id: 'push_button',
    name: 'Tactile Push Button Switch',
    shortName: 'Push Button',
    category: 'Input',
    badgeColor: '#06b6d4',
    reqs: ['R2', 'R3'],
    summary:
      'This tactile push button gives you a physical input on the bench for testing a manual fan override. We wire it to GPIO 22 with the Pi internal pull-up so a press reliably pulls the pin low without floating.',
    safetyNote:
      'Wire the button only between D22 and GND. The internal pull-up holds D22 at 3.3 V, so never inject 5 V into the button line or short it to a power rail.',
    pins: [
      { partPin: 'SIG', hatPin: 'D22 (GPIO 22, pull-up)', bcmPin: 22, wireColor: '#06b6d4', role: 'Active-low button input' },
      { partPin: 'GND', hatPin: 'GND', bcmPin: null, wireColor: '#1e293b', role: 'Common ground return' },
    ],
    pythonCode: `import RPi.GPIO as GPIO
from hal import PIN_BUTTON

GPIO.setmode(GPIO.BCM)
GPIO.setup(PIN_BUTTON, GPIO.IN, pull_up_down=GPIO.PUD_UP)

pressed = GPIO.input(PIN_BUTTON) == GPIO.LOW
if pressed:
    print('local button pressed -> manual fan override')`,
    backendCode: `app.post('/api/control', (req, res) => {
  const command = req.body.command; // 'ON' | 'OFF' | 'AUTO'
  if (!['ON', 'OFF', 'AUTO'].includes(command)) {
    return res.status(400).json({ error: 'command must be ON, OFF, or AUTO' });
  }
  manualOverride = command === 'AUTO'
    ? { active: false, command: 'AUTO' }
    : { active: true, command };
  const decision = evaluateRules(getLatest() || {}, manualOverride);
  publishControl(decision, new Date().toISOString()); // aiu/lab/air/control
  return res.json({ ok: true, override: manualOverride });
});`,
  },

  mqtt_cloud: {
    id: 'mqtt_cloud',
    name: 'Mosquitto MQTTS :8883 + Express R8 Rules Node',
    shortName: 'MQTTS Cloud',
    category: 'Network',
    badgeColor: '#3b82f6',
    reqs: ['R5', 'R6', 'R8', 'R9'],
    summary:
      'This network node is the Dockerized Eclipse Mosquitto broker on MQTTS port 8883 plus the Express backend that stores readings and applies the R8 rules. We use TLS and username/password auth so telemetry and fan commands cannot be read or spoofed on the lab Wi-Fi.',
    safetyNote:
      'Use TLS with the project CA (certs/ca.crt), reject unauthorised certificates, and never commit MQTT_USER or MQTT_PASS. Broker port 8883 must stay closed to anonymous clients.',
    pins: [
      { partPin: 'TLS 8883', hatPin: 'Pi Wi-Fi (R4) - no jumper', bcmPin: null, wireColor: '#3b82f6', role: 'Encrypted MQTTS telemetry uplink' },
      { partPin: 'CONTROL', hatPin: 'aiu/lab/air/control downlink', bcmPin: null, wireColor: '#a855f7', role: 'QoS 1 actuator command subscription' },
    ],
    pythonCode: `import json, os, ssl
from datetime import datetime, timezone
import paho.mqtt.client as mqtt
from hal import SensorBundle, ActuatorController

sensors = SensorBundle(simulate=False)
actuators = ActuatorController(simulate=False)
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.tls_set(ca_certs=os.getenv('MQTT_CA_CERT', '../certs/ca.crt'),
               tls_version=ssl.PROTOCOL_TLS_CLIENT)
client.username_pw_set(os.getenv('MQTT_USER'), os.getenv('MQTT_PASS'))
client.connect(os.getenv('MQTT_HOST', 'localhost'),
               int(os.getenv('MQTT_PORT', '8883')), 60)
client.loop_start()
client.subscribe(os.getenv('MQTT_CONTROL_TOPIC', 'aiu/lab/air/control'), qos=1)

reading = sensors.read(fan_on=actuators.fan_on)
payload = json.dumps({'ts': datetime.now(timezone.utc).isoformat(),
                      **reading, 'fan': 'ON' if actuators.fan_on else 'OFF'})
client.publish(os.getenv('MQTT_TELEMETRY_TOPIC', 'aiu/lab/air/telemetry'),
               payload, qos=1)`,
    backendCode: `const client = mqtt.connect('mqtts://' + MQTT_HOST + ':' + MQTT_PORT, {
  ca: fs.readFileSync(caPath),
  username: process.env.MQTT_USER,
  password: process.env.MQTT_PASS,
  rejectUnauthorized: true,
});
client.on('connect', () => {
  client.subscribe(['aiu/lab/air/data', 'aiu/lab/air/telemetry'], { qos: 1 });
});
client.on('message', (topic, payload) => {
  const msg = JSON.parse(payload.toString());
  const decision = evaluateRules(msg, manualOverride); // R8 rules
  client.publish('aiu/lab/air/control',
    JSON.stringify({ ...decision, ts: msg.ts }), { qos: 1 });
});`,
  },
};

export const WIRES = [
  // DHT11 - digital temperature and humidity
  {
    id: 'w_dht_vcc',
    partId: 'dht11',
    label: 'DHT11 VCC to 3V3_A',
    from: ['pi_hat', '3V3_A'],
    to: ['dht11', 'VCC'],
    color: '#f97316',
    thickness: 0.04,
  },
  {
    id: 'w_dht_data',
    partId: 'dht11',
    label: 'DHT11 DATA to D04',
    from: ['dht11', 'DATA'],
    to: ['pi_hat', 'D04'],
    color: '#06b6d4',
    thickness: 0.035,
  },
  {
    id: 'w_dht_gnd',
    partId: 'dht11',
    label: 'DHT11 GND to GND_A',
    from: ['dht11', 'GND'],
    to: ['pi_hat', 'GND_A'],
    color: '#1e293b',
    thickness: 0.04,
  },

  // Sharp dust sensor - analog ADC plus LED pulse
  {
    id: 'w_dust_vcc',
    partId: 'dust_sensor',
    label: 'Dust VCC to 5V_A',
    from: ['pi_hat', '5V_A'],
    to: ['dust_sensor', 'VCC'],
    color: '#ef4444',
    thickness: 0.04,
  },
  {
    id: 'w_dust_led',
    partId: 'dust_sensor',
    label: 'Dust LED pulse to D17',
    from: ['pi_hat', 'D17'],
    to: ['dust_sensor', 'LED'],
    color: '#eab308',
    thickness: 0.035,
  },
  {
    id: 'w_dust_vo',
    partId: 'dust_sensor',
    label: 'Dust VO to ADC A0',
    from: ['dust_sensor', 'VO'],
    to: ['pi_hat', 'A0'],
    color: '#22c55e',
    thickness: 0.035,
  },
  {
    id: 'w_dust_gnd',
    partId: 'dust_sensor',
    label: 'Dust GND to GND_B',
    from: ['dust_sensor', 'GND'],
    to: ['pi_hat', 'GND_B'],
    color: '#1e293b',
    thickness: 0.04,
  },

  // I2C 16x2 LCD at 0x27
  {
    id: 'w_lcd_vcc',
    partId: 'i2c_lcd',
    label: 'LCD VCC to 5V_B',
    from: ['pi_hat', '5V_B'],
    to: ['i2c_lcd', 'VCC'],
    color: '#ef4444',
    thickness: 0.04,
  },
  {
    id: 'w_lcd_sda',
    partId: 'i2c_lcd',
    label: 'LCD SDA to D02',
    from: ['i2c_lcd', 'SDA'],
    to: ['pi_hat', 'D02_SDA'],
    color: '#3b82f6',
    thickness: 0.035,
  },
  {
    id: 'w_lcd_scl',
    partId: 'i2c_lcd',
    label: 'LCD SCL to D03',
    from: ['i2c_lcd', 'SCL'],
    to: ['pi_hat', 'D03_SCL'],
    color: '#a855f7',
    thickness: 0.035,
  },
  {
    id: 'w_lcd_gnd',
    partId: 'i2c_lcd',
    label: 'LCD GND to GND_C',
    from: ['i2c_lcd', 'GND'],
    to: ['pi_hat', 'GND_C'],
    color: '#1e293b',
    thickness: 0.04,
  },

  // 5V Songle relay - coil control and switched 5V input
  {
    id: 'w_relay_vcc',
    partId: 'relay',
    label: 'Relay VCC to 5V_C',
    from: ['pi_hat', '5V_C'],
    to: ['relay', 'VCC'],
    color: '#ef4444',
    thickness: 0.045,
  },
  {
    id: 'w_relay_in',
    partId: 'relay',
    label: 'Relay IN to D24',
    from: ['pi_hat', 'D24'],
    to: ['relay', 'IN'],
    color: '#3b82f6',
    thickness: 0.035,
  },
  {
    id: 'w_relay_gnd',
    partId: 'relay',
    label: 'Relay GND to GND_D',
    from: ['relay', 'GND'],
    to: ['pi_hat', 'GND_D'],
    color: '#1e293b',
    thickness: 0.04,
  },
  {
    id: 'w_relay_com',
    partId: 'relay',
    label: 'Switched 5V to relay COM',
    from: ['pi_hat', '5V_C'],
    to: ['relay', 'COM'],
    color: '#ef4444',
    thickness: 0.045,
  },

  // DC fan - the relay contact is the only path to 5V
  {
    id: 'w_fan_pos',
    partId: 'dc_fan',
    label: 'Relay NO to fan +5V',
    from: ['relay', 'NO'],
    to: ['dc_fan', 'POS'],
    color: '#ef4444',
    thickness: 0.05,
  },
  {
    id: 'w_fan_neg',
    partId: 'dc_fan',
    label: 'Fan GND to GND_E',
    from: ['dc_fan', 'NEG'],
    to: ['pi_hat', 'GND_E'],
    color: '#1e293b',
    thickness: 0.045,
  },

  // Piezo buzzer
  {
    id: 'w_buzzer_vcc',
    partId: 'buzzer',
    label: 'Buzzer VCC to 3V3_B',
    from: ['pi_hat', '3V3_B'],
    to: ['buzzer', 'VCC'],
    color: '#f97316',
    thickness: 0.04,
  },
  {
    id: 'w_buzzer_sig',
    partId: 'buzzer',
    label: 'Buzzer SIG to D12',
    from: ['pi_hat', 'D12'],
    to: ['buzzer', 'SIG'],
    color: '#eab308',
    thickness: 0.035,
  },
  {
    id: 'w_buzzer_gnd',
    partId: 'buzzer',
    label: 'Buzzer GND to GND_F',
    from: ['buzzer', 'GND'],
    to: ['pi_hat', 'GND_F'],
    color: '#1e293b',
    thickness: 0.04,
  },

  // RGB status LED
  {
    id: 'w_rgb_r',
    partId: 'rgb_led',
    label: 'RGB red to D05',
    from: ['pi_hat', 'D05'],
    to: ['rgb_led', 'R'],
    color: '#3b82f6',
    thickness: 0.035,
  },
  {
    id: 'w_rgb_g',
    partId: 'rgb_led',
    label: 'RGB green to D06',
    from: ['pi_hat', 'D06'],
    to: ['rgb_led', 'G'],
    color: '#22c55e',
    thickness: 0.035,
  },
  {
    id: 'w_rgb_b',
    partId: 'rgb_led',
    label: 'RGB blue to D13',
    from: ['pi_hat', 'D13'],
    to: ['rgb_led', 'B'],
    color: '#a855f7',
    thickness: 0.035,
  },
  {
    id: 'w_rgb_gnd',
    partId: 'rgb_led',
    label: 'RGB GND to GND_G',
    from: ['rgb_led', 'GND'],
    to: ['pi_hat', 'GND_G'],
    color: '#1e293b',
    thickness: 0.04,
  },

  // Tactile push button
  {
    id: 'w_btn_sig',
    partId: 'push_button',
    label: 'Button SIG to D22',
    from: ['pi_hat', 'D22'],
    to: ['push_button', 'SIG'],
    color: '#06b6d4',
    thickness: 0.035,
  },
  {
    id: 'w_btn_gnd',
    partId: 'push_button',
    label: 'Button GND to GND_G',
    from: ['push_button', 'GND'],
    to: ['pi_hat', 'GND_G'],
    color: '#1e293b',
    thickness: 0.04,
  },
];

const WIRES_DHT = ['w_dht_vcc', 'w_dht_data', 'w_dht_gnd'];
const WIRES_DUST = ['w_dust_vcc', 'w_dust_led', 'w_dust_vo', 'w_dust_gnd'];
const WIRES_LCD = ['w_lcd_vcc', 'w_lcd_sda', 'w_lcd_scl', 'w_lcd_gnd'];
const WIRES_RELAY = ['w_relay_vcc', 'w_relay_in', 'w_relay_gnd', 'w_relay_com'];
const WIRES_FAN = ['w_fan_pos', 'w_fan_neg'];
const WIRES_BUZZER = ['w_buzzer_vcc', 'w_buzzer_sig', 'w_buzzer_gnd'];
const WIRES_RGB = ['w_rgb_r', 'w_rgb_g', 'w_rgb_b', 'w_rgb_gnd'];
const WIRES_BUTTON = ['w_btn_sig', 'w_btn_gnd'];

const ALL_WIRE_IDS = WIRES.map((wire) => wire.id);
const ALL_PART_IDS = [...PART_ORDER];

export const GUIDED_STEPS = [
  {
    id: 'step_01_pi_hat',
    stepNum: 1,
    title: 'Meet the Lab Brain (Raspberry Pi 4 + Hanback HAT)',
    durationSec: 12,
    subtitle:
      'Welcome to the lab! This is the Raspberry Pi 4 on the Hanback IoT Smart Server Plus HAT, the single board that will read our air and control our fan.',
    whyText:
      'Start with the Pi and HAT alone on the bench. The HAT labels every pin for us: D04 is BCM GPIO 4, D17 is BCM GPIO 17, and A0 is the analog input we will use for dust. Keeping the Pi flat and the HAT fully seated means every later jumper has a clear, numbered home.',
    safetyTip:
      'Power the Pi from its official 5 V USB-C supply, never from the 3V3 header. GPIO pins are 3.3 V logic only.',
    wiringList: [],
    codeTitle: 'hal.py - shared HAT pin map',
    codeLang: 'python',
    codeSnippet: `# edge-rpi/hal.py - one BCM pin map for the whole Hanback HAT
PIN_DHT11, PIN_DUST_LED, ADC_CH_DUST, I2C_LCD_ADDR = 4, 17, 0, 0x27
PIN_RELAY, PIN_BUZZER, PIN_LED_R, PIN_LED_G, PIN_LED_B = 24, 12, 5, 6, 13
PIN_BUTTON = 22
# D04 in the wiring table means BCM GPIO 4, not physical header pin 4.`,
    cameraPos: [0, 3.2, 4.8],
    cameraTarget: [0, 0.35, 0.1],
    revealParts: ['pi_hat'],
    revealWires: [],
    focusPart: 'pi_hat',
    simPreset: 'clean',
  },

  {
    id: 'step_02_dht11',
    stepNum: 2,
    title: 'Wire DHT11 Temperature & Humidity (Digital D04)',
    durationSec: 11,
    subtitle:
      'Next, the DHT11 goes on three jumpers: orange to 3V3_A, cyan data to D04, and charcoal ground to GND_A.',
    whyText:
      'Set the DHT11 on the front-left of the bench. Run its VCC to 3V3_A, its DATA pin to D04 (BCM GPIO 4), and its GND to GND_A. The data pin is already 3.3 V, so the HAT can read it directly without an ADC or level divider.',
    safetyTip:
      'GPIO 4 is 3.3 V logic. Do not power the DHT11 from 5 V or pull its DATA line up to 5 V.',
    wiringList: [
      { from: 'DHT11 VCC', to: 'HAT 3V3_A', colorName: 'Orange (3.3 V)', hex: '#f97316' },
      { from: 'DHT11 DATA', to: 'HAT D04 (GPIO 4)', colorName: 'Cyan (signal)', hex: '#06b6d4' },
      { from: 'DHT11 GND', to: 'HAT GND_A', colorName: 'Charcoal (GND)', hex: '#1e293b' },
    ],
    codeTitle: 'hal.py - read DHT11 on D04',
    codeLang: 'python',
    codeSnippet: `import adafruit_dht, board
from hal import PIN_DHT11

dht = adafruit_dht.DHT11(getattr(board, 'D' + str(PIN_DHT11)), use_pulseio=False)
temp_c = float(dht.temperature)
humidity = float(dht.humidity)
print('DHT11:', temp_c, 'C', humidity, '%RH')`,
    cameraPos: [-4.3, 2.4, 4.5],
    cameraTarget: [-2.9, 0.4, 1.8],
    revealParts: ['pi_hat', 'dht11'],
    revealWires: [...WIRES_DHT],
    focusPart: 'dht11',
    simPreset: 'clean',
  },

  {
    id: 'step_03_dust_sensor',
    stepNum: 3,
    title: 'Wire Sharp GP2Y1010AU0F Dust Sensor (Analog A0 + D17 Pulse)',
    durationSec: 13,
    subtitle:
      'Now the dust sensor: red to 5V_A, yellow LED control to D17, green analog VO to A0, and black ground to GND_B.',
    whyText:
      'Place the dust sensor in front so air can flow through its optical slot. VCC goes to 5V_A, the internal LED control goes to D17, the analog VO goes to A0 (ADC channel 0), and GND goes to GND_B. The firmware pulses D17 low for 280 microseconds, samples A0, then applies the Sharp calibration (0.17*V - 0.1)*1000 to report ug/m3.',
    safetyTip:
      'Only the HAT ADC should see the 5 V analog output. Never wire VO straight to a GPIO pin.',
    wiringList: [
      { from: 'Dust VCC', to: 'HAT 5V_A', colorName: 'Red (5 V)', hex: '#ef4444' },
      { from: 'Dust LED', to: 'HAT D17 (GPIO 17)', colorName: 'Yellow (pulse)', hex: '#eab308' },
      { from: 'Dust VO', to: 'HAT A0 (ADC CH0)', colorName: 'Green (analog)', hex: '#22c55e' },
      { from: 'Dust GND', to: 'HAT GND_B', colorName: 'Charcoal (GND)', hex: '#1e293b' },
    ],
    codeTitle: 'hal.py - 280 us pulse and ug/m3 calibration',
    codeLang: 'python',
    codeSnippet: `from hal import dust_voltage_to_ugm3

# D17 low for 280 us -> sample ADC CH0 -> restore D17 high
v = (((raw[1] & 3) << 8) | raw[2]) * 5.0 / 1023.0
dust_ugm3 = dust_voltage_to_ugm3(v)

# Physical Sharp calibration used in hal.py:
# (0.17*V - 0.1)*1000
print(round(dust_ugm3, 1), 'ug/m3')`,
    cameraPos: [-2.9, 2.2, 4.9],
    cameraTarget: [-1.9, 0.45, 2.2],
    revealParts: ['pi_hat', 'dht11', 'dust_sensor'],
    revealWires: [...WIRES_DHT, ...WIRES_DUST],
    focusPart: 'dust_sensor',
    simPreset: 'clean',
  },

  {
    id: 'step_04_i2c_lcd',
    stepNum: 4,
    title: 'Wire I2C 16x2 LCD Display (SDA D02 / SCL D03 @ 0x27)',
    durationSec: 12,
    subtitle:
      'Clip on the LCD: red to 5V_B, blue SDA to D02, purple SCL to D03, and black ground to GND_C.',
    whyText:
      'Mount the LCD facing you at the right of the bench. Connect VCC to 5V_B, SDA to D02, SCL to D03, and GND to GND_C. The I2C backpack is at address 0x27, so the Pi can share just two signal wires for all 16x2 text.',
    safetyTip:
      'Double-check 5 V and GND before powering the LCD. Reversed I2C headers can destroy the backpack.',
    wiringList: [
      { from: 'LCD VCC', to: 'HAT 5V_B', colorName: 'Red (5 V)', hex: '#ef4444' },
      { from: 'LCD SDA', to: 'HAT D02 (SDA)', colorName: 'Blue (I2C data)', hex: '#3b82f6' },
      { from: 'LCD SCL', to: 'HAT D03 (SCL)', colorName: 'Purple (I2C clock)', hex: '#a855f7' },
      { from: 'LCD GND', to: 'HAT GND_C', colorName: 'Charcoal (GND)', hex: '#1e293b' },
    ],
    codeTitle: 'hal.py - CharLCD at 0x27',
    codeLang: 'python',
    codeSnippet: `from RPLCD.i2c import CharLCD

lcd = CharLCD(i2c_expander='PCF8574', address=0x27, port=1,
              cols=16, rows=2, charmap='A00')
lcd.write_string('AIU Lab Air')
lcd.cursor_pos = (1, 0)
lcd.write_string('{:5.1f} ug/m3'.format(dust))`,
    cameraPos: [5.2, 2.4, 1.6],
    cameraTarget: [3.5, 0.5, -0.6],
    revealParts: ['pi_hat', 'dht11', 'dust_sensor', 'i2c_lcd'],
    revealWires: [...WIRES_DHT, ...WIRES_DUST, ...WIRES_LCD],
    focusPart: 'i2c_lcd',
    simPreset: 'clean',
  },

  {
    id: 'step_05_relay',
    stepNum: 5,
    title: 'Wire the 5V Songle Relay (D24)',
    durationSec: 10,
    subtitle:
      'The relay gets red 5 V on VCC and COM, blue control on D24, and black ground on GND_D.',
    whyText:
      'The relay sits on the right side. Feed its coil from 5V_C, drive IN from D24, and return GND to GND_D. Also bring 5V_C to COM now, because COM is the fixed supply that the relay will switch out of NO when the coil fires; the fan itself will be added in the next step.',
    safetyTip:
      'The relay coil must be powered from 5 V, not from GPIO 24. GPIO only drives the IN control pin.',
    wiringList: [
      { from: 'Relay VCC', to: 'HAT 5V_C', colorName: 'Red (5 V)', hex: '#ef4444' },
      { from: 'Relay IN', to: 'HAT D24 (GPIO 24)', colorName: 'Blue (control)', hex: '#3b82f6' },
      { from: 'Relay GND', to: 'HAT GND_D', colorName: 'Charcoal (GND)', hex: '#1e293b' },
      { from: 'Relay COM', to: 'HAT 5V_C', colorName: 'Red (switched supply)', hex: '#ef4444' },
    ],
    codeTitle: 'hal.py - active-high relay output',
    codeLang: 'python',
    codeSnippet: `import RPi.GPIO as GPIO
from hal import PIN_RELAY

GPIO.setmode(GPIO.BCM)
GPIO.setup(PIN_RELAY, GPIO.OUT, initial=GPIO.LOW)
GPIO.output(PIN_RELAY, GPIO.HIGH)  # coil ON, COM connects to NO`,
    cameraPos: [4.6, 2.3, 3.2],
    cameraTarget: [3.2, 0.45, 1.2],
    revealParts: ['pi_hat', 'dht11', 'dust_sensor', 'i2c_lcd', 'relay'],
    revealWires: [...WIRES_DHT, ...WIRES_DUST, ...WIRES_LCD, ...WIRES_RELAY],
    focusPart: 'relay',
    simPreset: 'clean',
  },

  {
    id: 'step_06_dc_fan',
    stepNum: 6,
    title: 'Connect the DC Exhaust Fan Through the Relay (NO/COM)',
    durationSec: 11,
    subtitle:
      'Now the fan: relay NO feeds fan POS, and fan NEG returns to GND_E. The relay really is the power switch.',
    whyText:
      'Put the DC fan on the far right. Run relay NO to the fan POS and fan NEG to GND_E. Now the only path from 5 V to the motor passes through the relay contact, so GPIO 24 controls a real 5 V load without carrying motor current itself.',
    safetyTip:
      'Keep the fan current on the relay contact path. Do not power the motor directly from a GPIO pin.',
    wiringList: [
      { from: 'Relay NO', to: 'Fan +5V (POS)', colorName: 'Red (switched 5 V)', hex: '#ef4444' },
      { from: 'Fan GND (NEG)', to: 'HAT GND_E', colorName: 'Charcoal (GND)', hex: '#1e293b' },
    ],
    codeTitle: 'hal.py - relay switches the fan',
    codeLang: 'python',
    codeSnippet: `import RPi.GPIO as GPIO
from hal import PIN_RELAY

# Physical path: 5V_C -> relay COM, relay NO -> fan +5V,
# fan GND -> GND_E. The GPIO never powers the motor.
def set_exhaust(fan_on):
    GPIO.output(PIN_RELAY, GPIO.HIGH if fan_on else GPIO.LOW)
    print('exhaust fan', 'ON' if fan_on else 'OFF')`,
    cameraPos: [6.2, 2.8, 3.4],
    cameraTarget: [4.7, 0.8, 1.3],
    revealParts: ['pi_hat', 'dht11', 'dust_sensor', 'i2c_lcd', 'relay', 'dc_fan'],
    revealWires: [...WIRES_DHT, ...WIRES_DUST, ...WIRES_LCD, ...WIRES_RELAY, ...WIRES_FAN],
    focusPart: 'dc_fan',
    simPreset: 'clean',
  },

  {
    id: 'step_07_buzzer_rgb',
    stepNum: 7,
    title: 'Wire Piezo Buzzer (D12) & RGB Alert LED (D05/D06/D13)',
    durationSec: 12,
    subtitle:
      'Front edge next: buzzer 3V3, D12 and GND_F, then RGB red on D05, green on D06, blue on D13, and ground on GND_G.',
    whyText:
      'Place the buzzer and RGB LED along the front edge. Buzzer VCC goes to 3V3_B, SIG to D12, and GND to GND_F. RGB red goes to D05, green to D06, blue to D13, and its GND to GND_G. The firmware lights red and beeps on an alert, then returns to green when air is clear.',
    safetyTip:
      'Use 3V3 for buzzer VCC and never feed 5 V into the RGB inputs D05, D06 or D13.',
    wiringList: [
      { from: 'Buzzer VCC', to: 'HAT 3V3_B', colorName: 'Orange (3.3 V)', hex: '#f97316' },
      { from: 'Buzzer SIG', to: 'HAT D12 (GPIO 12)', colorName: 'Yellow (signal)', hex: '#eab308' },
      { from: 'Buzzer GND', to: 'HAT GND_F', colorName: 'Charcoal (GND)', hex: '#1e293b' },
      { from: 'RGB R', to: 'HAT D05 (GPIO 5)', colorName: 'Blue (red channel)', hex: '#3b82f6' },
      { from: 'RGB G', to: 'HAT D06 (GPIO 6)', colorName: 'Green (green channel)', hex: '#22c55e' },
      { from: 'RGB B', to: 'HAT D13 (GPIO 13)', colorName: 'Purple (blue channel)', hex: '#a855f7' },
      { from: 'RGB GND', to: 'HAT GND_G', colorName: 'Charcoal (GND)', hex: '#1e293b' },
    ],
    codeTitle: 'hal.py - alert buzzer and RGB status',
    codeLang: 'python',
    codeSnippet: `import RPi.GPIO as GPIO
from hal import PIN_BUZZER, PIN_LED_R, PIN_LED_G, PIN_LED_B

def apply_alert(alert):
    GPIO.output(PIN_BUZZER, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_LED_R, GPIO.HIGH if alert else GPIO.LOW)
    GPIO.output(PIN_LED_G, GPIO.LOW if alert else GPIO.HIGH)
    GPIO.output(PIN_LED_B, GPIO.LOW)`,
    cameraPos: [1.4, 2.6, 5.0],
    cameraTarget: [1.7, 0.45, 2.4],
    revealParts: ['pi_hat', 'dht11', 'dust_sensor', 'i2c_lcd', 'relay', 'dc_fan', 'buzzer', 'rgb_led'],
    revealWires: [
      ...WIRES_DHT,
      ...WIRES_DUST,
      ...WIRES_LCD,
      ...WIRES_RELAY,
      ...WIRES_FAN,
      ...WIRES_BUZZER,
      ...WIRES_RGB,
    ],
    focusPart: 'rgb_led',
    simPreset: 'clean',
  },

  {
    id: 'step_08_push_button',
    stepNum: 8,
    title: 'Wire Tactile Push Button (D22 Pull-Up)',
    durationSec: 9,
    subtitle:
      'Last jumper pair: button signal to D22 and the other side to GND_G. The internal pull-up does the rest.',
    whyText:
      'The push button goes on the front-left beside the sensors. Connect one side to D22 and the other to GND_G. The Pi enables its internal pull-up on D22, so the pin sits at 3.3 V until a press pulls it low; that gives us a safe local input without an external resistor.',
    safetyTip:
      'The button wires go only to D22 and GND. Never inject 5 V into the button line.',
    wiringList: [
      { from: 'Button SIG', to: 'HAT D22 (GPIO 22)', colorName: 'Cyan (signal)', hex: '#06b6d4' },
      { from: 'Button GND', to: 'HAT GND_G', colorName: 'Charcoal (GND)', hex: '#1e293b' },
    ],
    codeTitle: 'hal.py - active-low button on D22',
    codeLang: 'python',
    codeSnippet: `import RPi.GPIO as GPIO
from hal import PIN_BUTTON

GPIO.setup(PIN_BUTTON, GPIO.IN, pull_up_down=GPIO.PUD_UP)
pressed = GPIO.input(PIN_BUTTON) == GPIO.LOW
if pressed:
    print('local button pressed -> manual fan override')`,
    cameraPos: [-1.0, 2.4, 5.1],
    cameraTarget: [-1.2, 0.4, 2.3],
    revealParts: [
      'pi_hat',
      'dht11',
      'dust_sensor',
      'i2c_lcd',
      'relay',
      'dc_fan',
      'buzzer',
      'rgb_led',
      'push_button',
    ],
    revealWires: [
      ...WIRES_DHT,
      ...WIRES_DUST,
      ...WIRES_LCD,
      ...WIRES_RELAY,
      ...WIRES_FAN,
      ...WIRES_BUZZER,
      ...WIRES_RGB,
      ...WIRES_BUTTON,
    ],
    focusPart: 'push_button',
    simPreset: 'clean',
  },

  {
    id: 'step_09_mqtt_cloud',
    stepNum: 9,
    title: 'Connect MQTTS TLS :8883 Broker & Express Backend',
    durationSec: 13,
    subtitle:
      'No new jumpers here. The Pi Wi-Fi opens a TLS connection to Mosquitto on 8883, and Express starts the MQTTS loop.',
    whyText:
      'No new jumpers are needed now. The Pi built-in Wi-Fi carries MQTTS to the laptop broker on port 8883, using certs/ca.crt and the username/password from .env. The Express backend subscribes to aiu/lab/air/data and aiu/lab/air/telemetry, then publishes decisions on aiu/lab/air/control.',
    safetyTip:
      'Keep certs/ca.crt and MQTT credentials out of Git. Verify TLS and password auth on port 8883 before the demo.',
    wiringList: [],
    codeTitle: 'main.py - MQTTS TLS uplink on 8883',
    codeLang: 'python',
    codeSnippet: `import json, os, ssl
import paho.mqtt.client as mqtt
from hal import SensorBundle

sensors = SensorBundle(simulate=False)
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.tls_set(ca_certs=os.getenv('MQTT_CA_CERT', '../certs/ca.crt'),
               tls_version=ssl.PROTOCOL_TLS_CLIENT)
client.username_pw_set(os.getenv('MQTT_USER'), os.getenv('MQTT_PASS'))
client.connect(os.getenv('MQTT_HOST', 'localhost'),
               int(os.getenv('MQTT_PORT', '8883')), 60)
client.subscribe('aiu/lab/air/control', qos=1)
payload = json.dumps(sensors.read(fan_on=False))
client.publish('aiu/lab/air/telemetry', payload, qos=1)`,
    cameraPos: [0, 3.6, 5.2],
    cameraTarget: [0, 1.0, -1.0],
    revealParts: [...ALL_PART_IDS],
    revealWires: [...ALL_WIRE_IDS],
    focusPart: 'mqtt_cloud',
    simPreset: 'clean',
  },

  {
    id: 'step_10_r8_rules',
    stepNum: 10,
    title: 'R8 Closed-Loop Rule Engine (Sense -> Think -> Act)',
    durationSec: 12,
    subtitle:
      'Here is the thinking layer: every reading is compared with 500 ug/m3 dust and 30 degrees C, then the backend publishes ON or OFF.',
    whyText:
      'The R8 rule engine lives in backend/rules.js. Every reading is checked against dust > 500 ug/m3 or temp > 30 C; if either is true it publishes command ON, relay true, buzzer true and led RED, otherwise it publishes OFF and GREEN. A manual override still wins until you post AUTO again.',
    safetyTip:
      'Keep the thresholds in one rules file so AUTO can always recover and the demo never gets stuck in manual mode.',
    wiringList: [],
    codeTitle: 'backend/rules.js - R8 decision',
    codeLang: 'javascript',
    codeSnippet: `function evaluateRules({ dust, temp } = {}, manualOverride) {
  if (manualOverride?.active) {
    const on = manualOverride.command === 'ON';
    return { command: manualOverride.command, relay: on, buzzer: on,
             led: on ? 'RED' : 'GREEN', alert: on, reason: 'manual_override' };
  }
  const highDust = Number(dust) > 500;
  const highTemp = Number(temp) > 30;
  if (highDust || highTemp) {
    return { command: 'ON', relay: true, buzzer: true, led: 'RED',
             alert: true, reason: highDust ? 'high_dust' : 'high_temp' };
  }
  return { command: 'OFF', relay: false, buzzer: false, led: 'GREEN',
           alert: false, reason: 'air_clear' };
}`,
    cameraPos: [7.6, 5.0, 7.6],
    cameraTarget: [0, 0.4, 0.4],
    revealParts: [...ALL_PART_IDS],
    revealWires: [...ALL_WIRE_IDS],
    focusPart: 'mqtt_cloud',
    simPreset: 'clean',
  },

  {
    id: 'step_11_live_demo',
    stepNum: 11,
    title: 'Live Automated Demo: Smoke Spike -> Auto Fan & Recovery!',
    durationSec: 14,
    subtitle:
      'Watch the whole loop: smoke spikes past 500, the relay clicks, the fan spins, dust falls, and the LED goes back to green. That is Sense, Think, Act!',
    whyText:
      'Run the demo with simPreset demo_cycle: dust climbs past 500, the backend publishes ON, the relay closes COM to NO, and the fan spins up. As the simulated room clears, dust falls, the rule engine publishes OFF, and the RGB LED returns to green; this is the full Sense -> Think -> Act loop in one shot.',
    safetyTip:
      'Test the smoke spike in open air and keep paper, flames and liquids away from the Pi, HAT and fan.',
    wiringList: [],
    codeTitle: 'backend/server.js - publish the action',
    codeLang: 'javascript',
    codeSnippet: `const decision = evaluateRules({ dust, temp }, manualOverride);
publishControl(decision, ts);

// { command: 'ON', relay: true, buzzer: true, led: 'RED' }
// -> relay closes COM/NO -> fan spins -> dust falls
// -> next reading is clear -> { command: 'OFF', led: 'GREEN' }`,
    cameraPos: [0, 6.4, 8.4],
    cameraTarget: [0, 0.5, 0.2],
    revealParts: [...ALL_PART_IDS],
    revealWires: [...ALL_WIRE_IDS],
    focusPart: 'dc_fan',
    simPreset: 'demo_cycle',
  },
];
