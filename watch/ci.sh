#!/usr/bin/env bash
# Runs a watch app's tests beside the web app's own live.js and Firebase's local emulators: watch/ci.sh <command…>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; tmp="$(mktemp -d)"; pids=(); trap 'for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done' EXIT
cp "$here/../cloud/rules.json" "$tmp/rules.json"
echo '{"database":{"rules":"rules.json"},"emulators":{"auth":{"port":9099},"database":{"port":9000},"ui":{"enabled":false},"hub":{"port":4400},"logging":{"port":4500}}}' > "$tmp/firebase.json"
(cd "$tmp" && exec npx --yes firebase-tools@14 emulators:start --only auth,database --project demo-golf) > "$tmp/emu.log" 2>&1 & pids+=($!)
for _ in $(seq 1 300); do grep -q "All emulators ready" "$tmp/emu.log" && break; sleep 1; done; grep -q "All emulators ready" "$tmp/emu.log" || { tail -20 "$tmp/emu.log"; exit 1; }
node --experimental-eventsource --no-warnings "$here/phone.js" "$tmp/live" & phone=$!; pids+=("$phone")
export LIVE_DIR="$tmp/live"; "$@"; wait "$phone"
