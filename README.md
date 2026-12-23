# Golf atlas Australia

A golf scorecard and GPS app for 1,535 Australian courses. It runs in a phone browser and can be added to the home screen.

- Finds the course you are at when it opens
- Hole-by-hole scoring for up to four players, with Stableford, skins and match play
- Distances to the front, middle and back of the green, and to the start, middle and end of the fairway
- Club suggestions from your own distances, allowing for lie, wind and slope
- Strokes gained against tour professionals, scratch golfers and chosen handicaps
- A handicap estimate using the Australian Daily Handicap method. It is not an official GA Handicap

Scores are saved only on the phone that entered them. Nothing is sent to a server. Settings has a backup file for moving to another phone.

## Running it

There is no build step. Serve the folder over HTTPS (GitHub Pages works), because browsers only share location with secure sites. After the first visit it also opens without a signal.

`node test.js` checks scoring and handicaps. `node test-caddie.js` checks strokes gained and club suggestions.

## Before you rely on it

Pars and stroke indexes start as a guess for most courses. Check them against the club's card; the app remembers corrections. 770 courses have detailed hole maps. About 80 come only from business listings and may have closed.

## Credits

- Course maps © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/), through the [Overture Maps Foundation](https://overturemaps.org). The files in `data/` are offered under the same licence.
- Strokes gained tables published by Mark Broadie, with handicap levels from [shottogolf/strokes-gained](https://github.com/shottogolf/strokes-gained) (MIT, © 2026 Shotto).

Not affiliated with 18Birdies, Golf Australia or any club.
