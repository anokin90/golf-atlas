#!/usr/bin/env bash
# Pictures of each screen on a watch simulator: shots.sh GolfAtlas.app folder
set -euo pipefail
app="$1"; out="$2"; id=io.github.anokin90.golfatlas; mkdir -p "$out"
dev=$(xcrun simctl list devices available -j | python3 -c "import json,sys;d=json.load(sys.stdin)['devices'];a=[x for k,v in d.items() if 'watchOS' in k for x in v];print(next((x for x in a if '42mm' in x['name'] or '41mm' in x['name']),a[-1])['udid'])")
xcrun simctl boot "$dev" || true; xcrun simctl bootstatus "$dev" -b >/dev/null; xcrun simctl install "$dev" "$app"
for g in location motion; do xcrun simctl privacy "$dev" grant $g $id || true; done
for s in home map green score more; do xcrun simctl terminate "$dev" $id 2>/dev/null || true; xcrun simctl launch "$dev" $id -demo $s; sleep 14; xcrun simctl io "$dev" screenshot "$out/$s.png"; done
