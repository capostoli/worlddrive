# WorldDrive

**Drive the real world.** A browser road-trip game played on actual OpenStreetMap streets, under each city's live sky from Open-Meteo. Pick one of ten hand-picked cities or type almost any town on Earth and WorldDrive fetches its streets, buildings, parks, water and landmarks live, turns them into a drivable miniature and gives you three real landmarks to deliver postcards to.

No API keys. No install. No fake maps.

**Play now:** [capostoli.github.io/worlddrive](https://capostoli.github.io/worlddrive/)  
**Source:** [github.com/capostoli/worlddrive](https://github.com/capostoli/worlddrive)

![WorldDrive world atlas](docs/atlas.jpg)

| Paris, live rain at night | Tokyo, live clear midday |
| --- | --- |
| ![Paris at night in the rain](docs/paris-rain.jpg) | ![Tokyo in daylight](docs/tokyo-day.jpg) |

![Finish certificate](docs/finish.jpg)

---

## What's in the game

- **10 real cities, 6 continents** — New York, Paris, London, Tokyo, Sydney, Rio de Janeiro, Reykjavík, Cape Town, Rome and Singapore. Every road, building footprint, park, lake, river, tree and landmark is real OpenStreetMap data pulled with the Overpass API and baked into compact offline snapshots (453–825 KB each).
- **Anywhere on Earth (live)** — type a city into the atlas search and WorldDrive geocodes it with Nominatim, fetches real OSM geometry from Overpass in the browser, picks six promising landmarks, and routes you to the best three that are actually reachable by car.
- **Real turn-by-turn routing** — A* pathfinding over the real road graph, coral route line with flowing chevrons, next-turn instructions with real street names, automatic re-routing if you wander off, and a proper target beacon snapped to a comfortable street near each landmark.
- **Real weather, not a skin** — current temperature, weather code, wind and day/night come live from Open-Meteo (batched in one request for the whole atlas, cached for 10 minutes). Rain, drizzle, thunder, snow, fog, overcast and clear skies all change the lighting, palette, particles and driving grip. Snow and rain genuinely reduce grip; the pause card shows the current road conditions.
- **Live local time with preview override** — the world uses each city's real local time. Want to see Tokyo after dark or Paris at noon? Cycle **Live / Day / Night** from the city card, the HUD sky button or the pause menu. Grip and precipitation stay tied to live weather; only lighting is previewed.
- **Arcade handling that rewards a handbrake** — weight-transfer-ish bicycle model, speed-sensitive steering, handbrake drifts with skid marks and tyre smoke, off-road drag, building collisions with sparks and camera shake, water hazards that dunk you back to the last dry stretch, and an `R` / touch-button recovery to the nearest road.
- **Passport & paint shop** — deliver all three postcards to stamp a city in your saved passport, keep a best time per city, and unlock nothing (you already own all five car paints: Sunset Coral, Golden Mustard, Harbour Teal, Atlas Cream, Midnight Blue).
- **Procedural audio** — no sample files: a 5-speed engine synth, wind/road noise, tyre squeal, weather ambience, UI ticks, delivery chimes, crash thuds, splash and a finish fanfare, all synthesised in the Web Audio API. Mute with `M` or the speaker button.
- **Made for desktop and touch** — compact HUD, steer/gas/brake/handbrake/recover touch pads, safe-area spacing and responsive layouts for phones, tablets and desktops. Gamepads work too (standard mapping).
- **Respectful defaults** — no account, no tracking, progress is only localStorage. All external requests go directly to OpenStreetMap, Open-Meteo and (for live cities) Overpass.

---

## Run it

Requires Node.js 20+ (developed on Node 25).

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # type-check + production build in dist/
npm run preview    # serve the production build locally
```

The ten prefetched cities live in `public/data/cities/`, so they work offline after the page assets load. Live weather needs internet access to `api.open-meteo.com`; if it's unreachable WorldDrive falls back to a clearly-labelled offline estimate derived from latitude, season and a rough local clock. Typing an arbitrary city needs internet access to Nominatim and Overpass.

### Deployment

The live site is served from GitHub Pages at **https://capostoli.github.io/worlddrive/**.

Every push to `main` triggers `.github/workflows/deploy.yml`, which installs dependencies with `npm ci`, validates all ten city snapshots, builds the production bundle and deploys `dist/` with the official GitHub Pages actions (`configure-pages`, `upload-pages-artifact`, `deploy-pages`). Vite's `base: './'` plus `import.meta.env.BASE_URL` keeps every asset, font and city snapshot relative, so the same build works at a username root, a project sub-path like `/worlddrive/`, or any static host. To deploy your own fork, enable **Settings → Pages → Build and deployment → Source: GitHub Actions** and push to `main`.

### Controls

| Action | Keyboard | Touch | Gamepad |
| --- | --- | --- | --- |
| Accelerate | `W` / `↑` | ▲ coral button | RT |
| Brake / reverse | `S` / `↓` | ▼ cream button | LT |
| Steer | `A` `D` / `←` `→` | ◀ ▶ buttons | Left stick |
| Handbrake drift | `Space` | Ⓟ button | A / B |
| Recover to nearest road | `R` | ↺ button | — |
| Pause / resume | `Esc` or `P` | pause button | — |
| Mute | `M` | speaker button / pause menu | — |

The pause menu has a close button, backdrop click, **Resume**, **Restart from scratch**, **Back to atlas**, lighting preview and sound toggle. Clicking the back arrow in-game pauses first so you never leave a run by accident.

**Field notes**

- Delivery triggers when you enter the pulsing beacon ring on the road. The landmark itself sits at its true OSM position; a dashed coral link joins the two if they aren't on top of each other.
- Every leg automatically recalculates if you wander more than ~23 m off the route. There is no penalty for exploring; `R` repositions you onto the nearest comfortable street and faces you along the next leg.
- Handbrake + steering at 30–60 km/h starts a drift; snowy and rainy streets slide much earlier. Skid marks fade, smoke clears, and the finish card records how far you drifted sideways.
- The finish card's primary button jumps straight to the next unstamped city. After all ten stamps, it invites you back to the atlas.
- Typing a live city can take a while on busy Overpass days — the **Cancel live fetch** button (or `Esc`) returns you to the atlas immediately.

---

## The cities

| City | Country | Postcard stops (real OSM landmarks) | Snapshot |
| --- | --- | --- | --- |
| New York | United States | Times Square · Grand Central Terminal · Empire State Building | 453 KB |
| Paris | France | Notre-Dame Cathedral · The Louvre · Musée d'Orsay | 659 KB |
| London | United Kingdom | Big Ben · London Eye · Buckingham Palace | 672 KB |
| Tokyo | Japan | Tokyo Station · Mitsubishi Ichigokan Museum · Kabukiza Theatre | 472 KB |
| Sydney | Australia | Sydney Opera House · Sydney Harbour Bridge · Sydney Tower Eye | 329 KB |
| Rio de Janeiro | Brazil | Copacabana Palace · Forte de Copacabana · Arpoador | 356 KB |
| Reykjavík | Iceland | Harpa Concert Hall · Sun Voyager · Hallgrímskirkja | 497 KB |
| Cape Town | South Africa | Bo-Kaap · Castle of Good Hope · Company's Garden | 614 KB |
| Rome | Italy | Colosseum · Pantheon · Trevi Fountain | 714 KB |
| Singapore | Singapore | Chinatown · Merlion Park · Gardens by the Bay | 397 KB |

Snapshots were generated from OpenStreetMap via the Overpass API on 2026-12-18. Each covers a ~1.3–1.5 km radius around its city centre, projected into local metres (x east, y south) so the gameplay is real-scale: a 7 m street is 7 m wide, the car is a 4.6 m hatchback and speed is in real km/h.

### Typing any city on Earth

The search field in the atlas header runs a live pipeline:

1. **Nominatim** geocodes the place name (`https://nominatim.openstreetmap.org`).
2. **Overpass** fetches roads, rivers/lakes/canals, plazas, parks, trees, buildings and landmark POIs within ~1.3 km. Four queries (roads/water, green+landmarks in parallel, buildings) are attempted against public Overpass mirrors with retries (`overpass-api.de`, `maps.mail.ru`, `kumi.systems`, `private.coffee`).
3. The browser does the same simplification, clipping, polygon-ring stitching and projection as the prefetch script, then merges POIs with named parks and public squares so a single failed query doesn't sink a drive.
4. Up to six real named landmarks are chosen with a spread heuristic; the game snaps to the best three that sit within walking distance of a drivable street.
5. Live weather and local time are fetched from Open-Meteo and you're driving.

Public Overpass servers are donated infrastructure and can be slow or busy (30–120 seconds is normal for a new live city, and occasionally all mirrors refuse a request). The loading screen narrates each step and shows an honest error with advice if a place can't be built; the ten snapshot cities are always instant. Re-driving a live city you just fetched reuses the data already in memory.

![Lisbon fetched live from OpenStreetMap, driven at night in the rain](docs/lisbon-live.jpg)

---

## How the real data becomes a game

```
scripts/fetch-cities.mjs   Overpass → project → simplify/clip → compact JSON snapshots
scripts/patch-spawns.mjs   (utility) re-pick wide, building-free spawn nodes
scripts/validate-data.mjs  schema + connectivity + reachability checks for every snapshot
src/
  main.ts                  app state, atlas, search, HUD, pause/finish, audio wiring
  style.css                editorial-atlas design system + responsive/touch layouts
  data/
    cities.json            source of truth for city metadata, spawn points, landmark configs
    cities.ts              snapshot loader, weather batching, landmark selection
    weather.ts             Open-Meteo client, WMO codes, grip/notes, offline estimates
    customCity.ts          Nominatim geocoder + live Overpass fetch + in-browser OSM processing
  game/
    world.ts               CityWorld: Path2D geometry, spatial hashes, road graph, A*, collision, water
    engine.ts              Game loop, arcade physics, input, routing, missions, hazards, callbacks
    render.ts              Canvas renderer: layered city, day/night/weather themes, car, lights, labels, minimap
    audio.ts               Procedural Web Audio engine, weather ambience, UI/event stings
  ui/
    worldMap.ts            d3-geo + Natural Earth SVG atlas with weather-aware city pins
    icons.ts               Inline SVG icon set and weather glyphs
public/
  data/cities/*.json       The ten prefetched real-city snapshots
  favicon.svg
```

### Snapshot schema (compact by design)

Coordinates are flat `[x0,y0,x1,y1,…]` metre arrays rounded to 0.1 m, so 3,450 buildings fit in roughly 400 KB. Roads carry a class index into `ROAD_CLASSES`, width in metres, name index, one-way flag and polyline. Landmarks carry the curated display name, optional local-script name, kind, blurb and OSM-derived position.

```jsonc
{
  "id": "paris",
  "center": [48.8575, 2.342],
  "radius": 1350,
  "roadNames": ["Rue de Rivoli", "…"],
  "roads": [{ "c": 3, "w": 11.0, "n": 42, "o": 1, "p": [12.3, -45.6, "…"] }],
  "buildings": [{ "p": [0, 0, "…"], "h": 18.4, "k": 1, "n": "Musée du Louvre" }],
  "areas": [{ "p": [0, 0, "…"], "k": 2, "n": "Jardin des Tuileries" }],
  "waterways": [{ "p": [0, 0, "…"], "w": 18 }],
  "landmarks": [{ "id": "notre-dame", "n": "Notre-Dame Cathedral", "l": "Cathédrale Notre-Dame de Paris", "k": "cathedral", "x": 576.4, "y": 504.4, "b": "…" }],
  "spawn": { "x": 497.5, "y": 6.2, "a": 0.38 },
  "trees": [0, 0, "…"],
  "attribution": "© OpenStreetMap contributors (ODbL)"
}
```

Area kinds: `0 grass · 1 forest · 2 park · 3 garden · 4 pitch · 5 sand · 6 cemetery · 7 plaza · 8 water`.
Road classes: `0 motorway · 1 trunk · 2 primary · 3 secondary · 4 tertiary · 5 residential · 6 living_street · 7 service · 8 unclassified · 9 link`.

### How routing and driving use the data

- **Road graph** — every consecutive pair of road vertices becomes a weighted edge in an undirected graph (quantised coordinates join shared OSM nodes into intersections). Edge cost is length × a small road-class multiplier, so A* prefers real through-streets over service lanes.
- **Target snapping** — each landmark's true OSM position gets a map pin, while its postcard beacon snaps to the nearest reachable node in the main connected component that sits on a street at least 6.2 m wide (class ≤ residential). A dashed coral line links the beacon to the landmark. That keeps drop-offs off 4 m service alleys while keeping them within ~10–250 m of the real landmark.
- **Collision** — buildings and water polygons are indexed in a 44 m spatial hash; the car is a 1.62 m circle with iterative polygon resolution. Bridges are respected: water only hazards you when you leave the carriageway.
- **Surfaces** — a 32 m road-segment hash finds the nearest street each frame; on-road gives full grip and speed, off-road/parks/plazas add drag and cap speed. Rain, drizzle, snow and thunderstorms reduce lateral grip (82%, 90%, 66% and 76% of normal), so the car slides earlier and drifts longer. Handbrake drops lateral grip to roughly 1.5/s. If you end up in the river, harbour or a lake you're dunked back to the last dry stretch of road.
- **Rendering** — `Path2D` geometry is cached once per road, building and area. The renderer culls to a visible radius, applies parallax-free extrusion (pseudo-3D walls + soft shadows), draws inset parapets and rooftop plant, street-lamp glow pools and headlight beams at night, animated water ripples, snow caps, skid marks, tyre smoke, sparks, license-free labels and a rotating minimap. Day, night and snow/rain/fog/overcast themes are generated from base palettes and cached.

### Weather mapping

| WMO codes | Condition | Driving grip | Visual treatment |
| --- | --- | --- | --- |
| 0 | Clear | 100% | Warm sun wash, crisp shadows |
| 1–3 | Partly / overcast | 100% | Cloud veil, softer shadows |
| 45, 48 | Fog | 94% | Drifting fog banks, washed contrast |
| 51–57 | Drizzle | 90% | Light streaks, damp palette |
| 61–67, 80–82 | Rain | 82% | Wet roads & cool palette, rain streaks, stronger lamp/headlight glow |
| 71–77, 85–86 | Snow | 66% | Snow-covered roofs/parks, snowflakes, slow traction |
| 95–99 | Thunderstorm | 76% | Heavy rain, cloud darkness, lightning flicker |

Weather values are cached in `sessionStorage` for 10 minutes. If Open-Meteo fails, WorldDrive builds an honest seasonal/latitude estimate and tags it `Offline estimate` in the UI.

---

## Rebuilding the city snapshots

```bash
npm run fetch:cities                       # all ten cities (Overpass; slow and rate-limited by nature)
node scripts/fetch-cities.mjs --only paris # one city
node scripts/validate-data.mjs             # validate schema, spawn, graph connectivity, reachability
```

`fetch-cities.mjs` queries Overpass with `out geom`, stitches multipolygon outer rings, clips oversized relations (rivers, huge parks) to a square around the city centre, simplifies buildings/areas to sub-metre tolerances, thins tree points, attaches curated landmark metadata by matching OSM names/aliases, picks a wide building-free spawn on the largest connected component, and records reachability. The game also defensively filters unreachable landmarks at load time. `patch-spawns.mjs` is the extracted spawn-selection utility that was used to refine the shipped snapshots; the same logic is integrated in the fetcher.

Landmark resolution is name-driven: `src/data/cities.json` lists aliases and local-script names for every landmark, and the build reports any name that OSM doesn't contain. Landmark positions in the snapshots are OSM centres, not hand-placed game coordinates.

---

## QA and verification

While building, the game was exercised with headless Chrome via Playwright across desktop and emulated touch devices:

- **All ten snapshots** pass `scripts/validate-data.mjs` (schema, 3 reachable landmarks each, spawn on a wide building-free road in the main component). All ten were also started through the real loading/engine pipeline and rendered with zero console errors; every first turn instruction and target showed up sensibly.
- **Full keyboard-driven autopilot runs** using real key events (no simulation shortcuts, steering decided from the live route lookahead, `R` used when wedged) delivered all three postcards and triggered the finish certificate in two cities:
  - **Reykjavík, live night:** 1:54 game time, 1.59 km, 0 resets. Clicking *Back to atlas* returned to the atlas with Reykjavík stamped, a 1/10 passport header, and the next uncompleted city selected.
  - **Tokyo, daylight:** 3:24 game time, 2.56 km, 1 reset, primary finish button offering *Next stop · Sydney*.
  The autopilot deliberately caps itself at about 53 km/h, so human runs can be much quicker.
- **Live "anywhere" pipeline** verified end-to-end by searching **Lisbon** in the UI: Nominatim → Overpass roads, green, landmarks and buildings → in-browser processing → live weather → three real Lisbon stops (Elevador de Santa Justa, Castelo de São Jorge, Museu de Lisboa - Teatro Romano) → drivable night-rain game. Searching **Porto** then pressing *Cancel live fetch* returned to the atlas cleanly; a nonsense query produced a friendly "No place called…" error.
- **Weather variants** forced for visual QA: daylight snow, night fog, live night rain in Paris, live day drizzle in Singapore, overcast day in Sydney and Cape Town, and daytime/night-time thunderstorms. Pause, lighting override, sound toggle, seeded passport/paint states, touch throttle and the mobile pause overlay were checked.
- **Responsive layout metrics** at 1440×900, 1366×768, 1280×720, 1024×768 touch, 820×1180, 844×390 landscape and 360×740: no horizontal overflow, the desktop rail fits without scrolling, mission card and HUD clusters don't collide, compact touch speedometer sits clear of the controls.
- **Renderer performance:** 165 fps measured in headless Chrome at 1440×900 in Paris (rain/night) and London; DPR is capped at 2.

---

## Known limitations & honest notes

- **One-way streets aren't enforced.** The router treats the graph as undirected so a badly mapped one-way loop can never strand a player. Streets look real; traffic law is arcade.
- **No live traffic, pedestrians or traffic lights.** The streets are yours. Buildings block you, water dunks you, lamps and weather keep you company.
- **Snapshots are snapshots.** The ten cities reflect OpenStreetMap on 2026-12-18. Search a city live to get today's data.
- **Point-of-interest selection for live cities is heuristic.** With no curated list, WorldDrive scores named tourism/historic/amenity/park/square features with spread selection. It favours well-known, named, Wikidata-tagged sights, but it can't guarantee your favourite museum makes the three-stop cut in every town.
- **Overpass is best-effort.** Public mirrors throttle and fail; the loader retries across four mirrors and gives a clear next step if all decline. Live fetch duration depends entirely on those servers.
- **Off-road shortcuts are deliberately slow** (capped around 52 km/h with heavy drag) and water resets you to the last safe road point. Manual `R` recovery costs no time penalty and counts as a reset on the finish card.
- **Lighting override is visual only.** Grip and weather effects follow the live Open-Meteo conditions either way, so "Night" on a sunny day gives you night lights without inventing snow.
- **No backend.** Everything runs client-side as static files. Progress lives in `localStorage` under `worlddrive.save.v2`; weather cache in `sessionStorage`; live city fetches stay in memory for the session.

---

## Data attribution & licences

- **Map data, streets, buildings, parks, water, landmarks:** © [OpenStreetMap](https://www.openstreetmap.org/) contributors, available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). Attribution is shown in the atlas, loading screen, in-game HUD and finish flow.
- **Weather and local time:** [Open-Meteo.com](https://open-meteo.com/) (free, no API key). Weather data by Open-Meteo.com, CC BY 4.0. The free endpoint is intended for non-commercial use — check Open-Meteo's current terms or commercial plan before deploying this commercially.
- **Place search:** [Nominatim](https://nominatim.org/) courtesy of the OpenStreetMap Foundation; queries are user-triggered.
- **Country outlines on the atlas:** [Natural Earth](https://www.naturalearthdata.com/) via the `world-atlas` package, public domain.
- **Fonts:** Fraunces, Space Grotesk and JetBrains Mono via `@fontsource` (SIL Open Font License 1.1).
- **Runtime libraries:** `d3-geo`, `topojson-client`, `world-atlas`.
- **Game code:** MIT — see [LICENSE](LICENSE).

WorldDrive is an independent hobby project and is not affiliated with or endorsed by OpenStreetMap, Open-Meteo or Nominatim. Please be considerate of community-run APIs if you fork or deploy it publicly: respect their usage policies, keep live-search traffic modest, and keep attribution visible.
