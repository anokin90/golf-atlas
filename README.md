# Golf atlas Australia

A golf scorecard and GPS app for 1,535 Australian courses. It runs in a phone browser and can be added to the home screen.

- Finds the course you are at when it opens
- Hole-by-hole scoring for up to four players, with Stableford, skins and match play
- A full-screen map of each hole, turned so the green is at the top, over an aerial photo in NSW, the ACT, Queensland and Tasmania
- Distances to the front, middle and back of the green, a target you can drag, arcs every 50 m, and the carry over bunkers and water
- Moves to the next hole by itself when you reach its tee
- Club suggestions from your own distances, allowing for lie, wind and slope
- Strokes gained against tour professionals, scratch golfers and chosen handicaps
- A handicap estimate using the Australian Daily Handicap method. It is not an official GA Handicap

Scores are saved only on the phone that entered them. Nothing is sent to a server. Settings has a backup file for moving to another phone.

## Running it

There is no build step. Serve the folder over HTTPS (GitHub Pages works), because browsers only share location with secure sites. After the first visit it also opens without a signal.

`node test.js` checks scoring and handicaps. `node test-caddie.js` checks strokes gained and club suggestions.

## Before you rely on it

579 courses open with every hole's real order, line and length, and 36 more with most of them. On 383 of those every par comes from the map; the rest are partly estimated from hole length. Stroke indexes are a guess on nearly all courses. Check them against the club's card; the app remembers corrections. About 80 clubs come only from business listings and may have closed.

## Credits

- Course maps © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/), through the [Overture Maps Foundation](https://overturemaps.org). The files in `data/` are offered under the same licence.
- Aerial photos, loaded from the state governments as you use the app and not stored in this repository: © State of New South Wales (Spatial Services), [CC BY](https://creativecommons.org/licenses/by/4.0/); © State of Queensland and Planet Labs, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/); © State of Tasmania (theLIST), [CC BY-NC-ND 3.0 AU](https://creativecommons.org/licenses/by-nc-nd/3.0/au/). The Queensland and Tasmanian licences do not allow commercial use, so remove those two from `photos.js` before charging for the app or putting ads in it.
- Strokes gained tables published by Mark Broadie, with handicap levels from [shottogolf/strokes-gained](https://github.com/shottogolf/strokes-gained) (MIT, © 2026 Shotto).

Not affiliated with 18Birdies, Golf Australia or any club.
