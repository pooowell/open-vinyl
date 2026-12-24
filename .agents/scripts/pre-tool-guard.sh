#!/usr/bin/env bash
set -euo pipefail

# Antigravity PreToolUse hook: block direct pushes to main/master/qa and force pushes.
payload="$(cat)"
cmd="$(printf '%s' "$payload" | python3 -c 'import json,sys; d=json.load(sys.stdin); print((d.get("toolCall") or {}).get("args",{}).get("CommandLine",""))' 2>/dev/null || true)"

if printf '%s' "$cmd" | grep -Eq '(^|[;&|[:space:]])git[[:space:]]+push([^;&|]*([[:space:]]--force([[:space:]]|$)|[[:space:]]-f([[:space:]]|$)|[[:space:]](main|master|qa)([[:space:]]|$)|:refs/heads/(main|master|qa)))'; then
  printf '{"decision":"deny","reason":"Balanced autonomy guard: push to a feature branch and open a PR targeting qa instead of force-pushing or pushing directly to main/master/qa."}\n'
  exit 0
fi

printf '{}\n'
