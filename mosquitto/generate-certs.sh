#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="$ROOT_DIR/certs"
CONF_DIR="$ROOT_DIR/mosquitto/config"

if [[ ! -f "$ROOT_DIR/.env" ]]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  PASS="$(openssl rand -hex 12)"
  sed -i "s/CHANGE_ME_STRONG_PASS/${PASS}/" "$ROOT_DIR/.env"
fi

set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/.env"
set +a

mkdir -p "$CERT_DIR"

openssl req -x509 -new -nodes -newkey rsa:2048 -days 365 \
  -keyout "$CERT_DIR/ca.key" -out "$CERT_DIR/ca.crt" \
  -subj "/CN=AIU-Lab-CA"

SAN="DNS:localhost,DNS:mosquitto,IP:127.0.0.1"
[[ -n "${BROKER_IP:-}" ]] && SAN="${SAN},IP:${BROKER_IP}"
EXT_FILE="$CERT_DIR/server.ext"
printf "subjectAltName=%s\n" "$SAN" > "$EXT_FILE"

openssl req -new -nodes -newkey rsa:2048 \
  -keyout "$CERT_DIR/server.key" -out "$CERT_DIR/server.csr" \
  -subj "/CN=localhost"
openssl x509 -req -in "$CERT_DIR/server.csr" \
  -CA "$CERT_DIR/ca.crt" -CAkey "$CERT_DIR/ca.key" -CAcreateserial \
  -out "$CERT_DIR/server.crt" -days 365 -sha256 -extfile "$EXT_FILE"
rm -f "$CERT_DIR/server.csr" "$CERT_DIR/ca.srl" "$EXT_FILE"

rm -f "$CONF_DIR/passwd"
docker run --rm -u "$(id -u):$(id -g)" -v "${CONF_DIR}:/work" \
  eclipse-mosquitto:2 mosquitto_passwd -b -c /work/passwd "${MQTT_USER}" "${MQTT_PASS}"

chmod 644 "$CERT_DIR/ca.crt" "$CERT_DIR/server.crt" "$CERT_DIR/server.key" "$CONF_DIR/passwd"
chmod 600 "$CERT_DIR/ca.key"
echo "Generated TLS certs ($SAN) and Mosquitto password file for '$MQTT_USER'."
