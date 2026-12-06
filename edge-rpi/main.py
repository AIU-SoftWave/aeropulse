import argparse, json, os, ssl, time
from contextlib import suppress
from datetime import datetime, timezone
from pathlib import Path
import paho.mqtt.client as mqtt
from dotenv import load_dotenv
from hal import ActuatorController, SensorBundle

EDGE_DIR = Path(__file__).resolve().parent
load_dotenv(EDGE_DIR.parent / ".env")

class EdgeNode:
    """MQTTS edge client publishing telemetry and applying control commands."""
    def __init__(self, simulate: bool = True):
        self.simulate, self.connected = simulate, False
        self.sensors, self.actuators = SensorBundle(simulate), ActuatorController(simulate)
        self.control_topic = os.getenv("MQTT_CONTROL_TOPIC", "aiu/lab/air/control")
        ca_path = str((EDGE_DIR / os.getenv("MQTT_CA_CERT", "../certs/ca.crt")).resolve())
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        self.client.tls_set(ca_certs=ca_path, tls_version=ssl.PROTOCOL_TLS_CLIENT)
        self.client.username_pw_set(os.getenv("MQTT_USER"), os.getenv("MQTT_PASS"))
        self.client.on_connect, self.client.on_message = self._on_connect, self._on_message

    def _on_connect(self, client, _ud, _flags, rc, _props):
        self.connected = not rc.is_failure
        if self.connected:
            client.subscribe(self.control_topic, qos=1)
        print(f"[MQTT] Connected MQTTS :{os.getenv('MQTT_PORT', '8883')} -> {self.control_topic}" if self.connected else f"[MQTT] Connection failed: {rc}", flush=True)

    def _on_message(self, _client, _ud, msg):
        with suppress(Exception):
            data = json.loads(msg.payload.decode("utf-8"))
            cmd = str(data.get("command") or ("ON" if data.get("relay") else "OFF")).upper()
            led = str(data.get("led") or ("RED" if cmd == "ON" else "GREEN")).upper()
            self.actuators.apply(cmd, led=led, buzzer=data.get("buzzer"))
            print(f"[CTRL] {msg.topic} -> {cmd} (fan={'ON' if self.actuators.fan_on else 'OFF'}, led={self.actuators.led})", flush=True)

    def run(self, interval: float, topic: str, spike_after: float, spike_duration: float, cycles: int) -> None:
        self.client.connect(os.getenv("MQTT_HOST", "localhost"), int(os.getenv("MQTT_PORT", "8883")), keepalive=60)
        self.client.loop_start()
        deadline = time.monotonic() + 3.0
        while not self.connected and time.monotonic() < deadline: time.sleep(0.05)
        start = next_tick = time.monotonic()
        sent = 0
        try:
            with suppress(KeyboardInterrupt):
                while cycles <= 0 or sent < cycles:
                    now = time.monotonic()
                    if now >= next_tick:
                        elapsed = now - start
                        spike = spike_after > 0 and spike_after <= elapsed < (spike_after + spike_duration)
                        r = self.sensors.read(fan_on=self.actuators.fan_on, inject_spike=spike)
                        fan = "ON" if self.actuators.fan_on else "OFF"
                        self.client.publish(topic, json.dumps({"ts": datetime.now(timezone.utc).isoformat(), **r, "fan": fan, "mode": "sim" if self.simulate else "rpi"}), qos=1)
                        print(f"[{sent + 1}] {topic} dust={r['dust']} temp={r['temp']}C hum={r['humidity']}% fan={fan} led={self.actuators.led}", flush=True)
                        sent, next_tick = sent + 1, next_tick + interval
                    time.sleep(0.1)
                time.sleep(0.3)
        finally:
            self.client.loop_stop()
            self.client.disconnect()
            self.actuators.cleanup()

def main() -> None:
    p = argparse.ArgumentParser(description="AIU Lab Air Quality MQTTS Edge Node")
    p.add_argument("--simulate", action="store_true", help="Run closed-loop room physics simulator")
    for flag, val, typ in (("--interval", 2.0, float), ("--spike-after", 0.0, float), ("--spike-duration", 6.0, float), ("--cycles", 0, int)):
        p.add_argument(flag, type=typ, default=val)
    p.add_argument("--topic", default=os.getenv("MQTT_TELEMETRY_TOPIC", "aiu/lab/air/telemetry"))
    a = p.parse_args()
    EdgeNode(simulate=a.simulate).run(a.interval, a.topic, a.spike_after, a.spike_duration, a.cycles)

if __name__ == "__main__":
    main()
