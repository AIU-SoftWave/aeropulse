import json, subprocess, sys, time, urllib.request
from pathlib import Path

BASE = "http://localhost:3000"
ROOT = Path(__file__).resolve().parent.parent


def req(path: str, payload: dict | None = None) -> dict:
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    r = urllib.request.Request(f"{BASE}{path}", data=data, headers=headers)
    with urllib.request.urlopen(r, timeout=5) as resp:
        return json.loads(resp.read().decode())


def main() -> None:
    health = req("/api/health")
    assert health.get("mqttConnected") is True, f"MQTTS disconnected: {health}"

    cmd = [sys.executable, str(ROOT / "edge-rpi/main.py"), "--simulate", "--interval", "1", "--spike-after", "2", "--spike-duration", "3", "--cycles", "7"]
    proc = subprocess.run(cmd, cwd=ROOT, check=False)
    assert proc.returncode == 0, f"edge-rpi exited {proc.returncode}"

    time.sleep(0.3)
    hist = req("/api/data").get("history", [])
    assert len(hist) >= 5, f"Expected >=5 readings, got {len(hist)}"
    spikes = [r for r in hist if (r.get("dust") or 0) > 500 and r.get("fan") == "ON"]
    assert spikes, f"No spike with dust>500 and fan=ON in history: {hist}"

    for mode in ("ON", "OFF", "AUTO"):
        res = req("/api/control", {"command": mode})
        assert res.get("ok") is True, f"Control {mode} failed: {res}"

    print(f"[PASS] E2E verified: {len(hist)} readings, peak dust={max(r['dust'] for r in hist)} ug/m3, ON/OFF/AUTO ok")


if __name__ == "__main__":
    main()
