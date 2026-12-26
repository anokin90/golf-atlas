#!/usr/bin/env bash
# Pictures of each screen on a round Wear OS emulator: shots.sh app.apk folder
set -euo pipefail
apk="$1"; out="$2"; id=io.github.anokin90.golfatlas; img="system-images;android-34;android-wear;x86_64"; mkdir -p "$out"; bin="$ANDROID_HOME/cmdline-tools/latest/bin"
export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME" # avdmanager and the emulator look in different places by default
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null; sudo udevadm control --reload-rules; sudo udevadm trigger --name-match=kvm
yes | "$bin/sdkmanager" --install "$img" emulator platform-tools >sdk.log 2>&1 || true
echo no | "$bin/avdmanager" create avd -f -n watch -k "$img" -d wearos_large_round >/dev/null
"$ANDROID_HOME/emulator/emulator" -avd watch -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > emu.log 2>&1 & pid=$!; trap 'kill $pid 2>/dev/null || true' EXIT
adb="$ANDROID_HOME/platform-tools/adb"
timeout 90 "$adb" wait-for-device || { echo "::error::the watch did not start: $(tail -c 1500 emu.log | tr '\n' ' ') | $("$bin/avdmanager" list avd -c | tr '\n' ' ') | $(tail -c 300 sdk.log | tr '\n' ' ')"; exit 1; }
timeout 300 bash -c "until [ \"\$('$adb' shell getprop sys.boot_completed | tr -d '\r')\" = 1 ]; do sleep 3; done"; sleep 15
"$adb" install -g "$apk"; "$adb" shell settings put global window_animation_scale 0; "$adb" shell dumpsys battery unplug; sleep 6
for s in home map green score more; do "$adb" shell am force-stop $id; "$adb" shell am start -W -n $id/.MainActivity --es demo $s >/dev/null; sleep 12; "$adb" exec-out screencap -p > "$out/$s.png"
  case $s in score|more) "$adb" shell input swipe 227 340 227 120 400; sleep 3; "$adb" exec-out screencap -p > "$out/$s-down.png";; esac; done
"$adb" logcat -d -s AndroidRuntime:E | tail -30
