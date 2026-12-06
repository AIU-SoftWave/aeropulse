#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/.env"
set +a

FAILS=0
PUB=(docker exec aiu-mosquitto mosquitto_pub -h localhost -p 8883 --cafile /mosquitto/certs/ca.crt -t aiu/lab/air/data -m '{"test":1}')

if openssl s_client -connect localhost:8883 -CAfile "$ROOT_DIR/certs/ca.crt" -servername localhost </dev/null 2>&1 | grep -F "Verify return code: 0 (ok)" >/dev/null; then
  echo "[PASS] 1. TLS certificate verified (Verify return code: 0)"
else
  echo "[FAIL] 1. TLS handshake/certificate verification failed"
  FAILS=$((FAILS + 1))
fi

if ! "${PUB[@]}" >/dev/null 2>&1; then
  echo "[PASS] 2. Anonymous publish rejected"
else
  echo "[FAIL] 2. Anonymous publish unexpectedly succeeded"
  FAILS=$((FAILS + 1))
fi

if ! "${PUB[@]}" -u "$MQTT_USER" -P "wrong_pass_123" >/dev/null 2>&1; then
  echo "[PASS] 3. Wrong password rejected"
else
  echo "[FAIL] 3. Wrong password unexpectedly succeeded"
  FAILS=$((FAILS + 1))
fi

if "${PUB[@]}" -u "$MQTT_USER" -P "$MQTT_PASS" >/dev/null 2>&1; then
  echo "[PASS] 4. Valid TLS + credentials publish succeeded"
else
  echo "[FAIL] 4. Valid TLS + credentials publish failed"
  FAILS=$((FAILS + 1))
fi

[[ $FAILS -eq 0 ]]
