# Golf atlas Australia

A golf scorecard and GPS app for 1,535 Australian courses. It runs in a phone browser and can be added to the home screen.

- Finds the course you are at when it opens
- Hole-by-hole scoring for up to four players, with Stableford, skins, match play, Nassau, best ball pairs, Vegas, sixes, nines, wolf and dots, and team rounds in Ambrose, foursomes or greensomes
- Live scoring: everyone in the group joins with a code and sees each score as it goes in
- Friends: news of finished rounds, a leaderboard, comments and messages, and club days across several groups
- A full-screen map of each hole, turned so the green is at the top, over an aerial photo in NSW, the ACT, Queensland and Tasmania
- Distances to the front, middle and back of the green, a target you can drag, arcs every 50 m, and the carry over bunkers and water
- Moves to the next hole by itself when you reach its tee
- Club suggestions from your own distances, allowing for lie, wind, temperature and slope. Competition rounds show distances only
- Fills in each hole for you: score, putts, first putt, tee shot, bunker and the shots on the map, from where you walked and what your watch felt. Suggestions are dashed, and Next hole accepts them
- [Apps for Apple Watch and Wear OS](watch/README.md) that show distances, feel your swings and putts, and share a round with the phone
- Swing tempo by club, from the swings your watch felt
- A compass for shots where the green is out of sight, and your shot pattern with each club
- Strokes gained against tour professionals, scratch golfers and chosen handicaps
- A handicap estimate using the Australian Daily Handicap method. It is not an official GA Handicap

Scores are saved on the phone that entered them. Settings has a backup file for moving to another phone.

What leaves the phone: the middle of the course you are viewing goes to Open-Meteo for the weather and heights, and map and photo pages are loaded from their owners. Your own position is not sent, with one exception: a watch that joins a shared round saves the places where it felt a swing or a putt in that round. Your club distances are saved in it too, so the watch can suggest a club. The others in the round could read both. If you share a round or add friends, those scores, posts and messages go to the database below, where only the people you shared with can read them. Club day leaderboards are open to anyone with the code.

## Running it

There is no build step. Serve the folder over HTTPS (GitHub Pages works), because browsers only share location with secure sites. After the first visit it also opens without a signal.

`node test.js` checks scoring and handicaps, `test-caddie.js` strokes gained and club suggestions, `test-formats.js` the games, `test-tools.js` wind and distance, and `test-swing.js` swing and putt detection and the filled-in holes. The motion and the golf in that last test are made up, so it proves the rules do what they say and not how well they do on a real wrist.

## Switching on live scoring and friends

These need a free [Firebase](https://console.firebase.google.com) project. Until `cloud.json` is filled in, everything else works and the Friends page says it isn't connected.

1. Create a project and add a Realtime Database (Singapore is the closest region to Australia).
2. Under Authentication, enable Anonymous and Email/Password sign-in.
3. Paste `cloud/rules.json` into the database's Rules tab and publish it. The rules decide who can read what, so don't skip this.
4. Put the project's web API key and the database address in `cloud.json`. The key only names the project and is not a secret.

`test-live.js` checks live scoring and every access rule against Firebase's local emulators: `node --experimental-eventsource test-live.js`.

## Before you rely on it

579 courses open with every hole's real order, line and length, and 36 more with most of them. On 383 of those every par comes from the map; the rest are partly estimated from hole length. Stroke indexes are a guess on nearly all courses. Check them against the club's card; the app remembers corrections. About 80 clubs come only from business listings and may have closed.

## Credits

- Course maps © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/), through the [Overture Maps Foundation](https://overturemaps.org). The files in `data/` are offered under the same licence.
- Aerial photos, loaded from the state governments as you use the app and not stored in this repository: © State of New South Wales (Spatial Services), [CC BY](https://creativecommons.org/licenses/by/4.0/); © State of Queensland and Planet Labs, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/); © State of Tasmania (theLIST), [CC BY-NC-ND 3.0 AU](https://creativecommons.org/licenses/by-nc-nd/3.0/au/). The Queensland and Tasmanian licences do not allow commercial use, so remove those two from `photos.js` before charging for the app or putting ads in it.
- Weather and heights by [Open-Meteo](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), free for non-commercial use. Heights come from the Copernicus DEM (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA).
- Strokes gained tables published by Mark Broadie, with handicap levels from [shottogolf/strokes-gained](https://github.com/shottogolf/strokes-gained) (MIT, © 2026 Shotto).

Not affiliated with 18Birdies, Golf Australia or any club.
