#!/usr/bin/env bash
# Ensure local GitHub Packages auth for @pretorianx/* (public packages still require a token).
#
# Usage:
#   eval "$(./scripts/ensure-github-packages-auth.sh --export)"
#   ./scripts/ensure-github-packages-auth.sh --print-token
#   ./scripts/ensure-github-packages-auth.sh --json-env   # Cursor sessionStart / hooks
set -euo pipefail

SCOPES="read:packages,repo,workflow,read:org"
MODE="${1:---export}"

if [[ "${CI:-}" == "true" || "${GITHUB_ACTIONS:-}" == "true" ]]; then
  case "$MODE" in
    --json-env) echo '{}' ;;
    --export) ;;
    --print-token) [[ -n "${NODE_AUTH_TOKEN:-}" ]] && printf '%s\n' "$NODE_AUTH_TOKEN" ;;
  esac
  exit 0
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "gh CLI is required for GitHub Packages auth" >&2
  exit 1
fi

has_scope() {
  local scope="$1"
  local status="$2"
  grep -Eq "('|\")${scope}('|\")" <<<"$status"
}

status="$(gh auth status --active -h github.com 2>&1 || true)"
need_refresh=0
for scope in read:packages repo workflow read:org; do
  if ! has_scope "$scope" "$status"; then
    need_refresh=1
    break
  fi
done

# Device-flow refresh needs a real terminal. Hooks/agents pass JSON on stdin and would hang.
can_refresh=0
if [[ -t 0 && -t 1 && -z "${CURSOR_VERSION:-}" ]]; then
  can_refresh=1
fi

if [[ "$need_refresh" -eq 1 ]]; then
  if [[ "$can_refresh" -eq 1 ]]; then
    gh auth refresh -h github.com -s "$SCOPES"
  elif [[ "$MODE" == "--export" ]]; then
    echo "GitHub token is missing scopes (${SCOPES})." >&2
    echo "Run in an interactive terminal:" >&2
    echo "  gh auth refresh -h github.com -s ${SCOPES}" >&2
    echo "  eval \"\$(./scripts/ensure-github-packages-auth.sh --export)\"" >&2
  fi
fi

token="$(gh auth token 2>/dev/null || true)"
if [[ -z "$token" ]]; then
  if [[ "$MODE" == "--json-env" ]]; then
    echo '{}'
    exit 0
  fi
  echo "failed to read gh auth token" >&2
  exit 1
fi

case "$MODE" in
  --export)
    printf 'export NODE_AUTH_TOKEN=%q\n' "$token"
    ;;
  --print-token)
    printf '%s\n' "$token"
    ;;
  --json-env)
    python3 -c 'import json,sys; print(json.dumps({"env":{"NODE_AUTH_TOKEN":sys.argv[1]}}))' "$token"
    ;;
  *)
    echo "usage: $0 [--export|--print-token|--json-env]" >&2
    exit 2
    ;;
esac
