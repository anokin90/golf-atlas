# Golf atlas on a watch

Two small apps, one for Apple Watch and one for Wear OS 3 and later. Each works by itself once it has loaded the course: it finds the nearest course, shows the distance to the front, middle and back of the green, and keeps the score.

- **Swings.** It feels each full swing from the wrist's movement and notes where you were. A practice swing in the same spot is replaced by the real one. Near the green it also listens for putts.
- **Filled-in holes.** When you reach the green it shows the likely score and putts with a question mark. One tap saves them and moves on. If you walk to the next tee without tapping, the hole is kept for you to check before you finish.
- **Fixing it.** The score page has a − and + for shots it invented or missed. When you correct a score, it becomes slightly more or less sensitive.
- **Tempo and clubs.** It shows your average time back and down. When it is following a round from the phone, it also suggests a club from your own distances.
- **With the phone.** Start a shared round on the phone and type its code on the watch, or start on the watch and type its code on the phone. This needs live scoring to be [switched on](../README.md#switching-on-live-scoring-and-friends). Without it the watch still keeps its own score.

Wear the watch on the hand that leads the swing, the left for a right-handed player.

## What has been checked

Both apps are built on GitHub after every change. The tests there play made-up wrist movements through the same detector the web app uses, and play a shared round against a real copy of the web app's code. No one has tried the swing or putt detection on a real wrist yet. Throwing a ball counts as a swing, and putting is the harder of the two to detect.

## Putting it on a Wear OS watch

You need a computer with Android's [platform tools](https://developer.android.com/tools/releases/platform-tools) and the watch on the same Wi-Fi.

1. Download [golf-atlas-wear.apk](https://anokin90.github.io/golf-atlas/watch/golf-atlas-wear.apk).
2. On the watch, open Settings, then About, and tap the build number seven times. Then open Developer options and turn on ADB debugging and Wireless debugging.
3. Under Wireless debugging choose Pair new device. On the computer run `adb pair` with the address it shows and enter the code, then `adb connect` with the address on the main Wireless debugging page.
4. Run `adb install golf-atlas-wear.apk`.

To update, remove the old app from the watch first. Each build is signed with a new test key, so a watch will not install one over another.

## Putting it on an Apple Watch

Apple only allows this from a Mac with Xcode, or through TestFlight with a paid Apple Developer account.

Check the Mac first. Xcode can only put an app on a watch whose watchOS is no newer than that Xcode's own generation, and Intel Macs stop at Xcode 26. So:

- MacBook Pro from 2016 or 2017: too old for the Xcode this project needs (16 or later).
- Intel Mac from 2018 to 2020: works only while the watch is on watchOS 26 or earlier.
- Mac with an Apple chip: works, including with watchOS 27.

Otherwise TestFlight is the way. It needs no Mac of your own, and each build lasts 90 days. The upload to TestFlight is not set up in this repository yet.

1. Open `watch/apple/GolfAtlas.xcodeproj` in Xcode.
2. Under Signing & Capabilities choose your own team. If the bundle identifier is taken, change it to something of yours.
3. Pair the watch's iPhone with the Mac, choose the watch at the top of the window and press Run. The watch will ask you to turn on Developer Mode the first time.

With a free Apple account the app stops opening after 7 days and has to be put on again.

## Working on it

`apple/Core` and `wear/src/main/kotlin/core` hold the same logic in Swift and Kotlin, and `node test-swing.js write` and `node watch/make-vectors.js` write the examples both are tested on. `ci.sh` starts Firebase's local emulators and `phone.js`, which plays the phone's side, and then runs the tests given to it.
