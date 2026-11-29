#!/usr/bin/env bash
# Cursor hooks: inject NODE_AUTH_TOKEN for GitHub Packages installs.
set -euo pipefail

ROOT="${CURSOR_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
SCRIPT="$ROOT/scripts/ensure-github-packages-auth.sh"
input="$(cat || true)"

if [[ ! -x "$SCRIPT" ]]; then
  chmod +x "$SCRIPT" 2>/dev/null || true
fi

DUCKWEBMAIL_ENSURE_GH_PACKAGES_AUTH="$SCRIPT" DUCKWEBMAIL_HOOK_INPUT="$input" python3 - <<'PY'
import json, os, re, subprocess, sys

script = os.environ["DUCKWEBMAIL_ENSURE_GH_PACKAGES_AUTH"]
raw = os.environ.get("DUCKWEBMAIL_HOOK_INPUT", "").strip() or "{}"
try:
    payload = json.loads(raw)
except json.JSONDecodeError:
    payload = {}


def emit(obj):
    print(json.dumps(obj))
    raise SystemExit(0)


# sessionStart payload has session_id and no tool_name
if "session_id" in payload and "tool_name" not in payload:
    out = subprocess.check_output([script, "--json-env"], text=True)
    print(out.strip())
    raise SystemExit(0)

if payload.get("tool_name") != "Shell":
    emit({})

tool_input = payload.get("tool_input") or {}
if isinstance(tool_input, str):
    tool_input = json.loads(tool_input)

command = tool_input.get("command") or ""
needs_auth = bool(
    re.search(
        r"(?:^|[;&|]\s*)(?:npm|pnpm|yarn)\s+(?:ci|install|i|update|outdated)\b",
        command,
    )
    or re.search(r"\bdocker\s+compose\b", command)
)
if not needs_auth:
    emit({})

token = subprocess.check_output([script, "--print-token"], text=True).strip()
updated = dict(tool_input)
updated["command"] = f"export NODE_AUTH_TOKEN={token!r}; {command}"
emit({"permission": "allow", "updated_input": updated})
PY
