#!/usr/bin/env bash
# Verify that a Stalwart JMAP server exposes all capabilities required by
# DuckWebmail (core, mail, submission, vacationresponse, sieve, contacts, calendars).
# WebSocket and eventSourceUrl are reported as informational lines. They do not fail the check.
# and optionally ensure the target user principal has the "user" role and
# "authenticate" permission enabled via Stalwart's /api/principal endpoint.
set -euo pipefail

JMAP_URL="${JMAP_URL:-https://localhost:10443}"
JMAP_USER="${JMAP_USER:-}"
JMAP_PASSWORD="${JMAP_PASSWORD:-}"
JMAP_INSECURE="${JMAP_INSECURE:-0}"

STALWART_ADMIN_URL="${STALWART_ADMIN_URL:-http://localhost:8080}"
STALWART_ADMIN_USER="${STALWART_ADMIN_USER:-admin}"
STALWART_ADMIN_SECRET="${STALWART_ADMIN_SECRET:-}"
FIX_USER=0

usage() {
  cat <<'EOF'
Usage: verify-stalwart-jmap.sh [options]

Checks /jmap/session for all JMAP capabilities used by DuckWebmail:
  - urn:ietf:params:jmap:core
  - urn:ietf:params:jmap:mail
  - urn:ietf:params:jmap:submission
  - urn:ietf:params:jmap:vacationresponse
  - urn:ietf:params:jmap:sieve
  - urn:ietf:params:jmap:contacts
  - urn:ietf:params:jmap:calendars

Informational only (a missing value does not fail the check):
  - urn:ietf:params:jmap:websocket
  - session.eventSourceUrl

Options:
  --jmap-url <url>        JMAP base URL (default: https://localhost:10443 or $JMAP_URL)
  --user <username>       JMAP login username / email ($JMAP_USER)
  --password <password>   JMAP login password ($JMAP_PASSWORD)
  --insecure              Allow self-signed TLS certificates (or $JMAP_INSECURE=1)
  --admin-url <url>       Stalwart Admin API URL (default: http://localhost:8080 or $STALWART_ADMIN_URL)
  --admin-user <user>     Stalwart admin user (default: admin or $STALWART_ADMIN_USER)
  --admin-secret <secret> Stalwart admin password/secret ($STALWART_ADMIN_SECRET)
  --fix-user              With admin credentials, ensure "user" role and "authenticate" permission on principal
  -h, --help              Show this help text

Environment variables:
  JMAP_URL, JMAP_USER, JMAP_PASSWORD, JMAP_INSECURE,
  STALWART_ADMIN_URL, STALWART_ADMIN_USER, STALWART_ADMIN_SECRET
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --jmap-url)
      JMAP_URL="${2:-}"
      shift 2
      ;;
    --user)
      JMAP_USER="${2:-}"
      shift 2
      ;;
    --password)
      JMAP_PASSWORD="${2:-}"
      shift 2
      ;;
    --insecure)
      JMAP_INSECURE=1
      shift
      ;;
    --admin-url)
      STALWART_ADMIN_URL="${2:-}"
      shift 2
      ;;
    --admin-user)
      STALWART_ADMIN_USER="${2:-}"
      shift 2
      ;;
    --admin-secret)
      STALWART_ADMIN_SECRET="${2:-}"
      shift 2
      ;;
    --fix-user)
      FIX_USER=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -z "$JMAP_USER" || -z "$JMAP_PASSWORD" ]]; then
  echo "Error: --user / JMAP_USER and --password / JMAP_PASSWORD are required." >&2
  exit 2
fi

if [[ "$FIX_USER" -eq 1 && -z "$STALWART_ADMIN_SECRET" ]]; then
  echo "Error: --fix-user requires --admin-secret or STALWART_ADMIN_SECRET." >&2
  exit 2
fi

for cmd in curl node; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: required command '$cmd' not found." >&2
    exit 1
  fi
done

JMAP_BASE="${JMAP_URL%/}"
ADMIN_BASE="${STALWART_ADMIN_URL%/}"

TMP_DIR="$(mktemp -d)"
chmod 700 "$TMP_DIR"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

make_curl_config() {
  local user="$1"
  local secret="$2"
  local insecure="$3"
  local cfg_path="$4"

  BASIC_AUTH_HEADER="$(
    AUTH_USER="$user" AUTH_PASS="$secret" node -e \
      'const u = process.env.AUTH_USER ?? ""; const p = process.env.AUTH_PASS ?? ""; process.stdout.write(Buffer.from(`${u}:${p}`, "utf8").toString("base64"));'
  )"
  umask 077
  {
    printf 'header = "Authorization: Basic %s"\n' "$BASIC_AUTH_HEADER"
    if [[ "$insecure" == "1" || "$insecure" == "true" ]]; then
      printf 'insecure\n'
    fi
  } > "$cfg_path"
}

fetch_session() {
  local out_file="$1"
  local cfg_file="$TMP_DIR/jmap-curl.cfg"
  make_curl_config "$JMAP_USER" "$JMAP_PASSWORD" "$JMAP_INSECURE" "$cfg_file"
  curl -fsS --connect-timeout 5 --max-time 15 -K "$cfg_file" \
    "${JMAP_BASE}/jmap/session" > "$out_file"
}

fix_user_principal() {
  local admin_cfg="$TMP_DIR/admin-curl.cfg"
  local principal_file="$TMP_DIR/principal.json"
  local patch_file="$TMP_DIR/patch.json"
  local patch_resp="$TMP_DIR/patch-resp.json"
  local encoded_user

  encoded_user="$(
    TARGET_USER="$JMAP_USER" node -e \
      'const u = (process.env.TARGET_USER ?? "").trim().toLowerCase(); process.stdout.write(encodeURIComponent(u));'
  )"

  make_curl_config "$STALWART_ADMIN_USER" "$STALWART_ADMIN_SECRET" "$JMAP_INSECURE" "$admin_cfg"

  curl -fsS --connect-timeout 5 --max-time 15 -K "$admin_cfg" \
    "${ADMIN_BASE}/api/principal/${encoded_user}" > "$principal_file"

  local needs_patch
  needs_patch="$(
    node -e '
      const fs = require("fs");
      const body = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      if (body.error) {
        console.error(`Admin GET /api/principal failed: ${body.error}`);
        process.exit(1);
      }
      const data = body.data || {};
      const roles = Array.isArray(data.roles) ? data.roles : [];
      const enabled = Array.isArray(data.enabledPermissions) ? data.enabledPermissions : [];
      const disabled = Array.isArray(data.disabledPermissions) ? data.disabledPermissions : [];
      const ops = [];
      if (!roles.includes("user")) {
        ops.push({ action: "addItem", field: "roles", value: "user" });
      }
      if (disabled.includes("authenticate")) {
        ops.push({ action: "removeItem", field: "disabledPermissions", value: "authenticate" });
      }
      if (!enabled.includes("authenticate")) {
        ops.push({ action: "addItem", field: "enabledPermissions", value: "authenticate" });
      }
      fs.writeFileSync(process.argv[2], JSON.stringify(ops));
      process.stdout.write(ops.length > 0 ? "1" : "0");
    ' "$principal_file" "$patch_file"
  )"

  if [[ "$needs_patch" == "1" ]]; then
    echo "Updating Stalwart principal roles/permissions via ${ADMIN_BASE}/api/principal/${encoded_user}..."
    curl -fsS --connect-timeout 5 --max-time 15 -K "$admin_cfg" \
      -X PATCH -H "Content-Type: application/json" \
      --data-binary "@${patch_file}" \
      "${ADMIN_BASE}/api/principal/${encoded_user}" > "$patch_resp"

    node -e '
      const fs = require("fs");
      const body = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      if (body.error) {
        console.error(`Admin PATCH /api/principal failed: ${JSON.stringify(body)}`);
        process.exit(1);
      }
    ' "$patch_resp"
  else
    echo "Stalwart principal already has \"user\" role and \"authenticate\" permission enabled."
  fi
}

inspect_session() {
  local session_file="$1"
  node -e '
    const fs = require("fs");
    const session = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const caps = session && typeof session.capabilities === "object" && session.capabilities ? session.capabilities : {};
    const accounts = session && typeof session.accounts === "object" && session.accounts ? session.accounts : {};
    const primary = session && typeof session.primaryAccounts === "object" && session.primaryAccounts ? session.primaryAccounts : {};
    const primaryAccountId =
      primary["urn:ietf:params:jmap:mail"] ||
      Object.values(primary)[0] ||
      Object.keys(accounts)[0] ||
      null;
    const acctCaps =
      primaryAccountId && accounts[primaryAccountId] && typeof accounts[primaryAccountId].accountCapabilities === "object"
        ? accounts[primaryAccountId].accountCapabilities
        : {};

    const required = [
      { urn: "urn:ietf:params:jmap:core", fallback: "none (core JMAP required)" },
      { urn: "urn:ietf:params:jmap:mail", fallback: "none (Mail view required)" },
      { urn: "urn:ietf:params:jmap:submission", fallback: "none (sending mail required)" },
      { urn: "urn:ietf:params:jmap:vacationresponse", fallback: "Auto-reply disabled if absent" },
      { urn: "urn:ietf:params:jmap:sieve", fallback: "Filters fall back to localStorage" },
      { urn: "urn:ietf:params:jmap:contacts", fallback: "Contacts fall back to localStorage" },
      { urn: "urn:ietf:params:jmap:calendars", fallback: "Calendar falls back to localStorage" }
    ];

    console.log(`JMAP session account: ${primaryAccountId || "<none>"}`);
    const missing = [];
    for (const item of required) {
      const inSession = Object.prototype.hasOwnProperty.call(caps, item.urn);
      const inAccount = Object.prototype.hasOwnProperty.call(acctCaps, item.urn);
      const ok = item.urn === "urn:ietf:params:jmap:core" ? inSession : (inSession || inAccount);
      const status = ok ? "OK     " : "MISSING";
      const note = ok ? "" : ` (${item.fallback})`;
      console.log(`  [${status}] ${item.urn}${note}`);
      if (!ok) {
        missing.push(item.urn);
      }
    }

    const websocketOk = Object.prototype.hasOwnProperty.call(caps, "urn:ietf:params:jmap:websocket");
    console.log(`  [${websocketOk ? "OK     " : "MISSING"}] urn:ietf:params:jmap:websocket`);
    const eventSourceOk = typeof session.eventSourceUrl === "string" && session.eventSourceUrl.length > 0;
    console.log(`  [${eventSourceOk ? "OK     " : "MISSING"}] session.eventSourceUrl`);

    if (missing.length > 0) {
      console.error("");
      console.error(`Missing ${missing.length} JMAP capability(ies).`);
      console.error("Ensure the Stalwart user has the \"user\" role and \"authenticate\" permission, or re-run with --fix-user and admin credentials.");
      process.exit(1);
    }
  ' "$session_file"
}

if [[ "$FIX_USER" -eq 1 ]]; then
  fix_user_principal
fi

SESSION_JSON="$TMP_DIR/session.json"
fetch_session "$SESSION_JSON"
inspect_session "$SESSION_JSON"
