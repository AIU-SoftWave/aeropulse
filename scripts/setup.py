#!/usr/bin/env python3
"""Bootstrap local secrets, TLS 1.2/1.3 certificates, and Mosquitto passwd.

Generates:
  - ``.env`` from ``.env.example`` with strong random URL-safe passwords
  - ``certs/ca.key``, ``certs/ca.crt`` (AeroPulse Root CA, valid 825 days)
  - ``certs/server.key``, ``certs/server.crt`` (CN=mosquitto with SANs)
  - ``mosquitto/config/passwd`` using pure-Python PBKDF2-SHA512 ($7$101$)

Usage:
  python3 scripts/setup.py
  python3 scripts/setup.py --host-ip 192.168.137.1
  python3 scripts/setup.py --rotate
  python3 scripts/setup.py --ci
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import ipaddress
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

PLACEHOLDER_SECRET = "CHANGE_ME_VIA_SETUP_SCRIPT"
SECRET_ENV_KEYS = frozenset({"MQTT_PI_PASS", "MQTT_BACKEND_PASS"})
DEFAULT_PI_USER = "pi_node"
DEFAULT_BACKEND_USER = "backend_service"
PBKDF2_ITERATIONS = 101
PBKDF2_SALT_BYTES = 12
CERT_VALIDITY_DAYS = 825
RSA_KEY_BITS = 2048
REPO_ROOT = Path(__file__).resolve().parent.parent


def generate_secret() -> str:
    """Return a cryptographically strong URL-safe random password."""
    return secrets.token_urlsafe(20)


def validate_host_ip(host_ip: str) -> str:
    """Validate and normalize an IPv4 or IPv6 address for certificate SANs."""
    try:
        return str(ipaddress.ip_address(host_ip.strip()))
    except ValueError as exc:
        raise ValueError(f"Invalid --host-ip value '{host_ip}': {exc}") from exc


def build_san_entries(host_ip: str | None) -> list[str]:
    """Build Subject Alternative Name entries for the Mosquitto server cert."""
    entries = ["DNS:mosquitto", "DNS:localhost", "IP:127.0.0.1"]
    if host_ip is not None:
        normalized_ip = validate_host_ip(host_ip)
        ip_entry = f"IP:{normalized_ip}"
        if ip_entry not in entries:
            entries.append(ip_entry)
    return entries


def parse_env_file(path: Path) -> dict[str, str]:
    """Parse KEY=VALUE pairs from a dotenv file."""
    values: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        values[key] = value
    return values


def _replace_env_lines(lines: list[str], *, rotate: bool) -> tuple[list[str], bool]:
    """Replace placeholder or rotatable secret lines while preserving formatting."""
    updated_lines: list[str] = []
    changed = False
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            updated_lines.append(line)
            continue
        key, raw_value = line.split("=", 1)
        clean_key = key.strip()
        clean_value = raw_value.strip()
        should_replace = clean_value == PLACEHOLDER_SECRET or (
            rotate and clean_key in SECRET_ENV_KEYS
        )
        if should_replace:
            updated_lines.append(f"{clean_key}={generate_secret()}")
            changed = True
        else:
            updated_lines.append(line)
    return updated_lines, changed


def prepare_env_file(
    template_path: Path,
    env_path: Path,
    *,
    rotate: bool,
) -> dict[str, str]:
    """Create or update .env from .env.example while preserving existing secrets."""
    if not template_path.is_file():
        raise FileNotFoundError(f"Environment template not found: {template_path}")

    if not env_path.exists():
        template_lines = template_path.read_text(encoding="utf-8").splitlines()
        new_lines, _ = _replace_env_lines(template_lines, rotate=True)
        env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
        print(f"[setup] Created {env_path} with random MQTT credentials.")
    else:
        existing_lines = env_path.read_text(encoding="utf-8").splitlines()
        new_lines, changed = _replace_env_lines(existing_lines, rotate=rotate)
        if changed:
            env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
            action = "Rotated credentials in" if rotate else "Populated placeholders in"
            print(f"[setup] {action} {env_path}.")
        else:
            print(f"[setup] Preserved existing credentials in {env_path}.")

    return parse_env_file(env_path)


def hash_mosquitto_password(password: str) -> str:
    """Hash a password into Mosquitto's native PBKDF2-SHA512 ($7$101$) format."""
    salt = secrets.token_bytes(PBKDF2_SALT_BYTES)
    derived_key = hashlib.pbkdf2_hmac(
        "sha512",
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    dk_b64 = base64.b64encode(derived_key).decode("ascii")
    return f"$7${PBKDF2_ITERATIONS}${salt_b64}${dk_b64}"


def _set_file_mode(path: Path, mode: int) -> None:
    """Apply POSIX file permissions where supported by the host OS."""
    try:
        os.chmod(path, mode)
    except OSError:
        pass


def write_mosquitto_passwd(
    passwd_path: Path,
    credentials: list[tuple[str, str]],
) -> None:
    """Write Mosquitto PBKDF2-SHA512 password file with Docker-readable mode 0644."""
    passwd_path.parent.mkdir(parents=True, exist_ok=True)
    entries = [
        f"{username}:{hash_mosquitto_password(password)}"
        for username, password in credentials
    ]
    passwd_path.write_text("\n".join(entries) + "\n", encoding="utf-8")
    _set_file_mode(passwd_path, 0o644)
    print(
        f"[setup] Wrote Mosquitto password file to {passwd_path} "
        f"({len(credentials)} users)."
    )


def _run_openssl(args: list[str]) -> subprocess.CompletedProcess[str]:
    """Execute an OpenSSL CLI command and raise a clear error on failure."""
    openssl_bin = shutil.which("openssl")
    if openssl_bin is None:
        raise RuntimeError(
            "OpenSSL CLI ('openssl') was not found on PATH. "
            "Install OpenSSL and re-run setup."
        )
    try:
        return subprocess.run(
            [openssl_bin, *args],
            check=True,
            capture_output=True,
            text=True,
        )
    except subprocess.CalledProcessError as exc:
        stderr_msg = exc.stderr.strip() or exc.stdout.strip()
        cmd_str = " ".join(args)
        raise RuntimeError(f"OpenSSL command failed ({cmd_str}): {stderr_msg}") from exc


def generate_tls_certificates(
    certs_dir: Path,
    *,
    host_ip: str | None,
    rotate: bool,
) -> list[str]:
    """Generate Root CA and Mosquitto server TLS 1.2/1.3 certificates."""
    certs_dir.mkdir(parents=True, exist_ok=True)
    ca_key = certs_dir / "ca.key"
    ca_crt = certs_dir / "ca.crt"
    server_key = certs_dir / "server.key"
    server_crt = certs_dir / "server.crt"

    san_entries = build_san_entries(host_ip)
    san_value = ",".join(san_entries)

    need_ca = rotate or not (ca_key.is_file() and ca_crt.is_file())
    need_server = (
        need_ca
        or rotate
        or host_ip is not None
        or not (server_key.is_file() and server_crt.is_file())
    )

    with tempfile.TemporaryDirectory(prefix="aeropulse-openssl-") as tmp_str:
        tmp_dir = Path(tmp_str)

        if need_ca:
            ca_cnf = tmp_dir / "ca.cnf"
            ca_cnf.write_text(
                "\n".join(
                    [
                        "[req]",
                        "distinguished_name = req_dn",
                        "x509_extensions = v3_ca",
                        "prompt = no",
                        "",
                        "[req_dn]",
                        "CN = AeroPulse Root CA",
                        "",
                        "[v3_ca]",
                        "subjectKeyIdentifier = hash",
                        "authorityKeyIdentifier = keyid:always,issuer",
                        "basicConstraints = critical, CA:TRUE",
                        "keyUsage = critical, digitalSignature, cRLSign, keyCertSign",
                        "",
                    ]
                ),
                encoding="utf-8",
            )
            _run_openssl(["genrsa", "-out", str(ca_key), str(RSA_KEY_BITS)])
            _run_openssl(
                [
                    "req",
                    "-x509",
                    "-new",
                    "-nodes",
                    "-key",
                    str(ca_key),
                    "-sha256",
                    "-days",
                    str(CERT_VALIDITY_DAYS),
                    "-out",
                    str(ca_crt),
                    "-config",
                    str(ca_cnf),
                ]
            )
            print(f"[setup] Generated Root CA certificate in {certs_dir}.")
        else:
            print(f"[setup] Preserved existing Root CA in {certs_dir}.")

        if need_server:
            server_req_cnf = tmp_dir / "server_req.cnf"
            server_req_cnf.write_text(
                "\n".join(
                    [
                        "[req]",
                        "distinguished_name = req_dn",
                        "prompt = no",
                        "",
                        "[req_dn]",
                        "CN = mosquitto",
                        "",
                    ]
                ),
                encoding="utf-8",
            )
            server_ext_cnf = tmp_dir / "server_ext.cnf"
            server_ext_cnf.write_text(
                "\n".join(
                    [
                        "basicConstraints = CA:FALSE",
                        "keyUsage = critical, digitalSignature, keyEncipherment",
                        "extendedKeyUsage = serverAuth",
                        "subjectKeyIdentifier = hash",
                        "authorityKeyIdentifier = keyid,issuer",
                        f"subjectAltName = {san_value}",
                        "",
                    ]
                ),
                encoding="utf-8",
            )
            server_csr = tmp_dir / "server.csr"
            ca_srl = tmp_dir / "ca.srl"

            _run_openssl(["genrsa", "-out", str(server_key), str(RSA_KEY_BITS)])
            _run_openssl(
                [
                    "req",
                    "-new",
                    "-key",
                    str(server_key),
                    "-out",
                    str(server_csr),
                    "-config",
                    str(server_req_cnf),
                ]
            )
            _run_openssl(
                [
                    "x509",
                    "-req",
                    "-in",
                    str(server_csr),
                    "-CA",
                    str(ca_crt),
                    "-CAkey",
                    str(ca_key),
                    "-CAcreateserial",
                    "-CAserial",
                    str(ca_srl),
                    "-out",
                    str(server_crt),
                    "-days",
                    str(CERT_VALIDITY_DAYS),
                    "-sha256",
                    "-extfile",
                    str(server_ext_cnf),
                ]
            )
            print(
                f"[setup] Generated Mosquitto server certificate with SANs: {san_value}"
            )
        else:
            print(f"[setup] Preserved existing server certificate in {certs_dir}.")

    _set_file_mode(ca_key, 0o600)
    _set_file_mode(ca_crt, 0o644)
    _set_file_mode(server_crt, 0o644)
    _set_file_mode(server_key, 0o644)

    return san_entries


def validate_artifacts(
    certs_dir: Path,
    passwd_path: Path,
    expected_users: list[str],
    expected_sans: list[str],
) -> None:
    """Validate generated certificates with OpenSSL and check passwd hash format."""
    ca_crt = certs_dir / "ca.crt"
    server_crt = certs_dir / "server.crt"

    ca_text = _run_openssl(["x509", "-in", str(ca_crt), "-noout", "-text"]).stdout
    if "AeroPulse Root CA" not in ca_text or "CA:TRUE" not in ca_text:
        raise RuntimeError(
            "Root CA certificate validation failed: missing expected CN or CA:TRUE."
        )

    server_text = _run_openssl(
        ["x509", "-in", str(server_crt), "-noout", "-text"]
    ).stdout
    if "mosquitto" not in server_text or "CA:FALSE" not in server_text:
        raise RuntimeError(
            "Server certificate validation failed: missing expected CN or CA:FALSE."
        )

    server_text_lower = server_text.lower()
    for entry in expected_sans:
        if entry.startswith("IP:"):
            ip_obj = ipaddress.ip_address(entry.removeprefix("IP:"))
            candidates = {f"ip address:{ip_obj}"}
            if isinstance(ip_obj, ipaddress.IPv6Address):
                openssl_v6 = ":".join(
                    f"{int(part, 16):x}" for part in ip_obj.exploded.split(":")
                )
                candidates.add(f"ip address:{openssl_v6}")
                candidates.add(f"ip address:{ip_obj.exploded}")
            if not any(token in server_text_lower for token in candidates):
                raise RuntimeError(
                    f"Server certificate validation failed: missing SAN '{entry}'."
                )
        elif entry.lower() not in server_text_lower:
            raise RuntimeError(
                f"Server certificate validation failed: missing SAN '{entry}'."
            )

    _run_openssl(["verify", "-CAfile", str(ca_crt), str(server_crt)])

    passwd_lines = [
        line.strip()
        for line in passwd_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    found_users: set[str] = set()
    for line in passwd_lines:
        user, sep, digest = line.partition(":")
        if not sep or not digest.startswith(f"$7${PBKDF2_ITERATIONS}$"):
            raise RuntimeError(f"Invalid Mosquitto PBKDF2 entry in {passwd_path}.")
        parts = digest.split("$")
        if len(parts) != 5:
            raise RuntimeError(
                f"Malformed Mosquitto password digest for user '{user}'."
            )
        found_users.add(user)

    missing_users = set(expected_users) - found_users
    if missing_users:
        missing_str = ", ".join(sorted(missing_users))
        raise RuntimeError(f"Missing expected users in {passwd_path}: {missing_str}")


def run_setup(
    target_root: Path,
    *,
    template_path: Path,
    host_ip: str | None,
    rotate: bool,
    validate: bool,
) -> None:
    """Provision environment secrets, TLS certificates, and Mosquitto passwd."""
    env_path = target_root / ".env"
    certs_dir = target_root / "certs"
    passwd_path = target_root / "mosquitto" / "config" / "passwd"

    env_values = prepare_env_file(template_path, env_path, rotate=rotate)

    pi_user = env_values.get("MQTT_PI_USER", DEFAULT_PI_USER) or DEFAULT_PI_USER
    pi_pass = env_values.get("MQTT_PI_PASS", "")
    backend_user = (
        env_values.get("MQTT_BACKEND_USER", DEFAULT_BACKEND_USER)
        or DEFAULT_BACKEND_USER
    )
    backend_pass = env_values.get("MQTT_BACKEND_PASS", "")

    if not pi_pass or pi_pass == PLACEHOLDER_SECRET:
        raise ValueError("MQTT_PI_PASS is missing or uninitialized in .env.")
    if not backend_pass or backend_pass == PLACEHOLDER_SECRET:
        raise ValueError("MQTT_BACKEND_PASS is missing or uninitialized in .env.")

    san_entries = generate_tls_certificates(certs_dir, host_ip=host_ip, rotate=rotate)
    write_mosquitto_passwd(
        passwd_path,
        [(pi_user, pi_pass), (backend_user, backend_pass)],
    )

    if validate:
        validate_artifacts(
            certs_dir=certs_dir,
            passwd_path=passwd_path,
            expected_users=[pi_user, backend_user],
            expected_sans=san_entries,
        )
        print(
            "[setup] OpenSSL x509 + chain verification and passwd format checks passed."
        )


def build_parser() -> argparse.ArgumentParser:
    """Create the CLI argument parser."""
    parser = argparse.ArgumentParser(
        description=(
            "Provision AeroPulse .env credentials, TLS certs, and Mosquitto passwd."
        ),
    )
    parser.add_argument(
        "--host-ip",
        type=str,
        default=None,
        help="Optional host LAN or hotspot IP to add to the server cert SAN list.",
    )
    parser.add_argument(
        "--rotate",
        action="store_true",
        help="Rotate MQTT passwords in .env and regenerate Root CA + server TLS certs.",
    )
    parser.add_argument(
        "--ci",
        action="store_true",
        help="Run generation and OpenSSL validation in a temp dir (no repo changes).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entry point."""
    args = build_parser().parse_args(argv)
    template_path = REPO_ROOT / ".env.example"

    try:
        if args.ci:
            with tempfile.TemporaryDirectory(prefix="aeropulse-setup-ci-") as tmp_dir:
                print("[setup] Running in --ci mode (ephemeral temporary directory).")
                run_setup(
                    Path(tmp_dir),
                    template_path=template_path,
                    host_ip=args.host_ip,
                    rotate=True,
                    validate=True,
                )
            print(
                "[setup] CI self-test succeeded with zero files written to repository."
            )
        else:
            run_setup(
                REPO_ROOT,
                template_path=template_path,
                host_ip=args.host_ip,
                rotate=args.rotate,
                validate=True,
            )
            print("[setup] AeroPulse local security provisioning complete.")
    except (FileNotFoundError, RuntimeError, ValueError) as exc:
        print(f"[setup] ERROR: {exc}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
