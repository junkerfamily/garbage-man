# The Garbage Man

A browser game about finishing a garbage route, Monday to Friday: tight alleys, fallen trees, wind, snow, and Mrs. Kowalski. Spend your pay in the garage between shifts.
Play: https://junkerfamily.github.io/garbage-man/

Press V, or tap "Driver's seat", to drive from the cab in 3D. `view3d.js` draws that view; the game itself runs the same either way.

Plain HTML, CSS and JavaScript with no build step. The 3D view uses three.js (MIT), kept in `vendor/`. Tuning numbers are at the top of `game.js`.
Run locally: `python3 -m http.server 8417`
