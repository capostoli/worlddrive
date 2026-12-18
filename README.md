# WorldDrive

**Drive the real world — now in full 3D.** A browser road-trip game played on actual OpenStreetMap streets, rendered as a living third-person 3D city under each city's live sky from Open-Meteo. Pick one of ten hand-picked cities or type almost any town on Earth; WorldDrive fetches its real streets, buildings, parks, water and landmarks, raises them into a drivable 3D miniature, fills the lanes with ambient traffic and gives you three real landmarks to deliver postcards to.

No API keys. No install. No fake maps.

**Play now:** [capostoli.github.io/worlddrive](https://capostoli.github.io/worlddrive/)  
**Source:** [github.com/capostoli/worlddrive](https://github.com/capostoli/worlddrive)

![WorldDrive world atlas](docs/atlas.jpg)

| Reykjavík, clear day, drone camera | New York, live night |
| --- | --- |
| ![Reykjavik in daylight](docs/reykjavik-clear.jpg) | ![New York at night](docs/nyc-night.jpg) |

| Handbrake drift in Reykjavík | Finish certificate |
| --- | --- |
| ![Drifting on a Reykjavik street](docs/drift.jpg) | ![Finish certificate](docs/finish.jpg) |

---

## What's in the game

- **A real 3D city, not a flat map** — every city is rebuilt in WebGL 2 with Three.js from real OpenStreetMap geometry: thousands of extruded building footprints with procedural facades, lit windows, shop awnings and rooftop plant; real roads with asphalt grain, lane dashes and graph-derived zebra crossings; parks, plazas, pitches, beaches and animated water; instanced street trees, lamp posts with warm glow pools, and real-scale landmarks picked out with warm accent architecture and crowns.
- **Third-person driving with three cameras** — a chase camera that leans into speed and drifts and dodges buildings, a windscreen/hood camera just above the bonnet, and a high drone camera for skyline views. Press `C` or the camera pill to cycle. Drag the view to orbit around the car, scroll to zoom, and enjoy a short cinematic sweep into the chase position during the countdown.
- **Live 3D traffic** — up to 14 ambient cars follow the real road graph, keep to the correct side of the road (left-hand traffic in London, Tokyo, Sydney, Cape Town and Singapore), slow for bends, brake for the player and each other, and never create a polite stand-off: after a short pause they creep past. Thread past them for **near-miss** bonuses.
- **Style & flow chain** — hold a drift or pass close to traffic to build a flow multiplier up to **×5**. Drifts, near misses and postcard deliveries score multiplied points; heavy crashes, splashes and manual recoveries break the chain. The best style score is saved with each passport stamp, and the finish certificate shows Style alongside time, distance, top speed and drifting.
- **10 real cities, 6 continents** — New York, Paris, London, Tokyo, Sydney, Rio de Janeiro, Reykjavík, Cape Town, Rome and Singapore. Every road, building footprint, park, lake, river, tree and landmark is real OpenStreetMap data pulled with the Overpass API and baked into compact offline snapshots (329–714 KB each).
- **Anywhere on Earth (live)** — type a city into the atlas search and WorldDrive geocodes it with Nominatim, fetches real OSM geometry from Overpass in the browser, picks six promising landmarks, and routes you to the best three that are actually reachable by car.
- **Real turn-by-turn routing** — A* pathfinding over the real road graph, a floating coral route ribbon with animated chevrons, next-turn instructions with real street names, automatic re-routing if you wander off, a pulsing beacon ring and light pillar at the drop-off point, and an off-screen arrow that always knows where your postcard stop is.
- **Real weather, in 3D** — current temperature, weather code, wind and day/night come live from Open-Meteo (batched in one request for the atlas, cached for 10 minutes). Rain, drizzle, thunder, snow, fog, overcast and clear skies all change the sky dome, lighting, fog, wet-road reflections, window glow, snow-capped roofs and frosted trees, GPU precipitation particles and driving grip. Snow and rain genuinely reduce grip.
- **A 3D paint shop** — five paint schemes (Sunset Coral, Golden Mustard, Harbour Teal, Atlas Cream, Midnight Blue) with contrasting retro roof panels and stripes. The home page shows the actual in-game 3D hatchback on a slow WebGL turntable; pick a colour and it's the car you drive.
- **Arcade handling that rewards a handbrake** — speed-sensitive steering, handbrake drifts with fading skid marks, tyre smoke and body roll, off-road drag, building and traffic collisions with sparks and camera shake, water hazards that dunk you back to the last dry stretch, and an `R` / touch-button recovery to the nearest road.
- **Passport & postcards** — deliver all three postcards to stamp a city in your saved passport, keep a best time and best style score per city, and see all ten stamps fill up.
- **Procedural audio** — no sample files: a 5-speed engine synth, wind/road noise, tyre squeal, weather ambience, near-miss whoosh, UI ticks, delivery chimes, crash thuds, splash and a finish fanfare, all synthesised in the Web Audio API. Mute with `M` or the speaker button.
- **Made for desktop, touch and gamepads** — compact HUD, steer/gas/brake/handbrake/recover touch pads, safe-area spacing and responsive layouts. If a machine can't hold a smooth frame rate, the renderer automatically steps down resolution/shadows/bloom; force a tier with `?quality=high`, `?quality=medium` or `?quality=low`.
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

The 3D view needs **WebGL 2** (any current Chrome, Edge, Firefox or Safari with hardware acceleration). On weak integrated GPUs, use `?quality=medium` or `?quality=low`, or let the automatic quality tracker do it for you.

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
| Cycle camera (Chase → Hood → Drone) | `C` | camera pill | — |
| Look around / zoom | Drag the view / mouse wheel | Drag the view | — |
| Recover to nearest road | `R` | ↺ button | — |
| Pause / resume | `Esc` or `P` | pause button | — |
| Mute | `M` | speaker button / pause menu | — |

The pause menu has a close button, backdrop click, **Resume**, **Restart from scratch**, **Back to atlas**, lighting preview and sound toggle. Clicking the back arrow in-game pauses first so you never leave a run by accident.

**Field notes**

- Delivery triggers when you enter the pulsing coral ring and light pillar on the road. The landmark itself sits at its true OSM position (marked with a floating pin and connected by a dashed line); the drop-off is snapped to the nearest comfortable reachable street. When the target leaves the screen, an edge arrow with distance points the way.
- Every leg automatically recalculates if you wander more than ~23 m off the route. There is no penalty for exploring; `R` repositions you onto the nearest comfortable street and faces you along the next leg.
- Handbrake + steering at 30–60 km/h starts a drift; wet and snowy streets slide much earlier. Holding a drift rewards a style tick every ~1.1 s; passing within ~3–5.5 m of moving traffic at speed scores a **NEAR MISS**. Consecutive events raise the flow multiplier (up to ×5) and keep the chain alive for 4.6 s. A hit harder than roughly 16 km/h (or a splash or manual `R`) breaks the chain.
- Ambient traffic keeps left in the UK, Japan, Australia, Singapore, South Africa, Ireland, India, New Zealand and several other countries, and right elsewhere, based on the city's country code. Traffic slows or pauses for you, and creeps past after a short wait so narrow streets never deadlock.
- The finish card's primary button jumps straight to the next unstamped city. After all ten stamps, it invites you back to the atlas.
- Typing a live city can take a while on busy Overpass days — the **Cancel live fetch** button (or `Esc`) returns you to the atlas immediately.
- Add `?debug=1` to the URL to expose a read-only diagnostics handle (`window.__worlddrive`) used by the automated playtests. Nothing is exposed without that flag.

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

Snapshots were generated from OpenStreetMap via the Overpass API in December 2026. Each covers a ~1.25–1.5 km radius around its city centre, projected into local metres (x east, y south → Three.js X east, Z south, Y up) so the gameplay is real-scale: a 7 m street is 7 m wide, the car is a ~4.3 m hatchback and speed is in real km/h.

### Typing any city on Earth

The search field in the atlas header runs a live pipeline:

1. **Nominatim** geocodes the place name (`https://nominatim.openstreetmap.org`).
2. **Overpass** fetches roads, rivers/lakes/canals, plazas, parks, trees, buildings and landmark POIs within ~1.3 km. Four queries (roads/water, green+landmarks in parallel, buildings) are attempted against public Overpass mirrors with retries (`overpass-api.de`, `maps.mail.ru`, `kumi.systems`, `private.coffee`).
3. The browser does the same simplification, clipping, polygon-ring stitching and projection as the prefetch script, then merges POIs with named parks and public squares so a single failed query doesn't sink a drive.
4. Up to six real named landmarks are chosen with a spread heuristic; the game snaps to the best three that sit within walking distance of a drivable street.
5. Live weather and local time are fetched from Open-Meteo and the same 3D city builder raises the streets, blocks and traffic around you.

Public Overpass servers are donated infrastructure and can be slow or busy (30–120 seconds is normal for a new live city, and occasionally all mirrors refuse a request). The loading screen narrates each step and shows an honest error with advice if a place can't be built; the ten snapshot cities are always instant. Re-driving a live city you just fetched reuses the data already in memory.

---

## How the real data becomes a 3D game

```
scripts/fetch-cities.mjs   Overpass → project → simplify/clip → compact JSON snapshots
scripts/patch-spawns.mjs   (utility) re-pick wide, building-free spawn nodes
scripts/validate-data.mjs  schema + connectivity + reachability checks for every snapshot
src/
  main.ts                  app state, atlas, search, HUD, pause/finish, audio wiring
  style.css                editorial-atlas design system + 3D HUD + responsive/touch layouts
  data/
    cities.json            source of truth for city metadata, spawn points, landmark configs
    cities.ts              snapshot loader, weather batching, landmark selection
    weather.ts             Open-Meteo client, WMO codes, grip/notes, offline estimates
    customCity.ts          Nominatim geocoder + live Overpass fetch + in-browser OSM processing
  game/
    world.ts               CityWorld: Path2D geometry, spatial hashes, road graph, A*, collision, water
    engine.ts              Game loop, arcade physics, traffic hooks, style chain, routing, missions, hazards
    traffic.ts             graph-following ambient traffic, lane side by country, yielding, collisions
    city3d.ts              Three.js static city builder: buildings/facades, roads, crossings, water, trees, lamps
    carModel.ts            procedural 3D hero hatchback + paint palettes + per-frame car animation
    paintPreview.ts        home-page WebGL paint turntable
    render.ts              WebGL renderer, sky/weather/lights, cameras, route ribbon, beacon, particles, overlay, minimap
    audio.ts               Procedural Web Audio engine, weather ambience, UI/event stings
  ui/
    worldMap.ts            d3-geo + Natural Earth SVG atlas with weather-aware city pins
    icons.ts               Inline SVG icon set and weather glyphs
public/
  data/cities/*.json       The ten prefetched real-city snapshots
  favicon.svg
```

### Snapshot schema (compact by design)

Coordinates are flat `[x0,y0,x1,y1,…]` metre arrays rounded to 0.1 m, so 3,450 buildings fit in roughly 400–500 KB. Roads carry a class index into `ROAD_CLASSES`, width in metres, name index, one-way flag and polyline. Landmarks carry the curated display name, optional local-script name, kind, blurb and OSM-derived position.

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

### How routing, driving and building use the data

- **Road graph** — every consecutive pair of road vertices becomes a weighted edge in an undirected graph (quantised coordinates join shared OSM nodes into intersections). Edge cost is length × a small road-class multiplier, so A* prefers real through-streets over service lanes.
- **Target snapping** — each landmark's true OSM position gets a map pin, while its postcard beacon snaps to the nearest reachable node in the main connected component that sits on a street at least 6.2 m wide (class ≤ residential). A dashed coral link/pin marks the real landmark; the beacon ring and light pillar sit at the comfortable drop-off.
- **Collision** — buildings and water polygons are indexed in a 44 m spatial hash; the car is treated as a forgiving 1.42 m circle resolved iteratively against building polygons. Bridges are respected: water only hazards you when you leave the carriageway. Traffic uses oriented-box collision against the player's two-circle hull, with deflection, sparks, shake and a crash thud.
- **Surfaces & grip** — a 32 m road-segment hash finds the nearest street each frame; on-road gives full grip and speed, off-road/parks/plazas add drag and cap speed. Rain, drizzle, snow and thunderstorms reduce lateral grip (82%, 90%, 66% and 76% of normal), so the car slides earlier and drifts longer. Handbrake drops lateral grip to roughly 1.5/s.
- **Static 3D city builder (`city3d.ts`)** — merges the whole city into a handful of draw calls:
  - *Buildings*: every footprint is extruded into outward-facing wall quads + triangulated roof. One `MeshStandardMaterial` carries vertex colours for walls/roofs and a derivative-aware procedural facade shader: four window styles (punched, ribbon office, curtain wall, small hotel), mullions, ground-floor shopfronts with door posts/transoms, striped awnings, night window emission, day glass and snow caps. Larger roofs get mechanical boxes, tanks, penthouses and antennas; landmarks get warm accent walls, crowns and spires.
  - *Roads & crossings*: mitred ribbon strips with per-class heights (so intersecting roads never z-fight), tiled grain maps, a wider sidewalk ribbon, centre dashes and zebra crossings generated from the road graph's intersections.
  - *Water*: merged polygons + waterway ribbons with vertex-colour depth tint and a seamlessly tiled procedural normal map that scrolls slowly.
  - *Trees, lamps & light pools*: instanced low-poly canopies + trunks with per-theme colours; instanced lamp poles with arms, HDR globes and additive ground pools that switch on at night or in gloomy weather.
- **Renderer (`render.ts`)** — Three.js WebGL 2, ACES Filmic tone mapping, HalfFloat HDR pipeline, 4× MSAA (high) + selective UnrealBloom, PCF directional shadows following the car, PMREM sky environment for wet-road and car-paint reflections, a shader sky dome (day clouds, horizon haze, sun/moon disc, stars, lightning flashes), GPU-wrapped rain/snow particles, additive beacon pillar, ribbon route with scrolling chevrons, dynamic skid quads, smoke/spark point shaders, and a 2D overlay canvas for DOM-speed landmark pins, off-screen target arrows, floating style popups, delivery bursts, speed streaks and confetti.
- **Hero car (`carModel.ts`)** — an extruded beveled hatchback silhouette with clearcoat paint, contrasting roof panel and rally stripes, tinted glass, mirrors, grille, wheels with steering front pivots, HDR head/tail lights, brake-light boost, soft contact shadow and a working spot light. The same builder drives the home-page paint turntable.
- **Minimap** — rotatable circular 2D minimap drawn from the same data: parks/water, roads, route, landmarks, car arrow and a north marker.
- **Performance & quality** — `high` uses 1.75× DPR, 4× MSAA, 2048 shadows and bloom; `medium` (default on touch) 1.25× DPR, 2× MSAA and 1024 shadows; `low` drops post-processing and shadows and renders directly. Unless a quality tier is forced in the URL, the renderer watches frame times and steps down automatically.

### Weather mapping

| WMO codes | Condition | Driving grip | 3D treatment |
| --- | --- | --- | --- |
| 0 | Clear | 100% | Rich blue sky dome, sun disc + warm key light, crisp long shadows, starry moonlit night |
| 1–3 | Partly / overcast | 100% | Cloud veil, softer sun, lamps on in overcast gloom |
| 45, 48 | Fog | 94% | Dense exponential fog, washed sky, glowing lamps and windows |
| 51–57 | Drizzle | 90% | Light streaks, damp palette, glossy tarmac, drop/decode headlights |
| 61–67, 80–82 | Rain | 82% | Wet dark roads with environment reflections, rain streaks, stronger lamp/headlight glow |
| 71–77, 85–86 | Snow | 66% | Snow-capped roofs/roof boxes, frosted trees, snowy tarmac, drifting flakes, slow traction |
| 95–99 | Thunderstorm | 76% | Heavy rain, darkest sky, random lightning flashes across sky/lights/overlay |

Weather values are cached in `sessionStorage` for 10 minutes. If Open-Meteo fails, WorldDrive builds an honest seasonal/latitude estimate and tags it `Offline estimate` in the UI.

---

## Rebuilding the city snapshots

```bash
npm run fetch:cities                       # all ten cities (Overpass; slow and rate-limited by nature)
node scripts/fetch-cities.mjs --only paris # one city
node scripts/validate-data.mjs             # validate schema, spawn, graph connectivity, reachability
```

`fetch-cities.mjs` queries Overpass with `out geom`, stitches multipolygon outer rings, clips oversized relations (rivers, huge parks) to a square around the city centre, simplifies buildings/areas to sub-metre tolerances, thins tree points, attaches curated landmark metadata by matching OSM names/aliases, picks a wide building-free spawn on the largest connected component, and records reachability. The 3D renderer consumes those compact snapshots unchanged. `patch-spawns.mjs` is the extracted spawn-selection utility that was used to refine the shipped snapshots; the same logic is integrated in the fetcher.

Landmark resolution is name-driven: `src/data/cities.json` lists aliases and local-script names for every landmark, and the build reports any name that OSM doesn't contain. Landmark positions in the snapshots are OSM centres, not hand-placed game coordinates.

---

## QA and verification

Exercised in headless Chrome (real RTX 4060 GPU via ANGLE/D3D11) with Playwright against both the dev server and the production build:

- **Full keyboard-driven autopilot playthrough** using real key events (steering decided from the live route lookahead; `R` only if wedged) delivered all three postcards and triggered the finish certificate in **Reykjavík** (live overcast night): **01:46**, 1.63 km, **0 resets**, **5,750 style points** (flow state, ×2 multiplier), 55 km/h average, 63 km/h top speed, and confirmed the stamped passport / next-stop flow. Additional **Sydney** sessions verified the harbour causeway and animated water shader, the 2.94 km Opera House approach with ambient traffic, first-postcard delivery, and the near-miss chain; a short teleport-assisted pass verified every other city's load/render pipeline.
- **Style & drift checks:** handbrake drift produced skid quads, smoke plumes, body roll, style ticks and a ×2 flow chain; near misses incremented the chain and triggered the whoosh.
- **End-to-end UI flow:** pause/resume, camera pill and `C` cycling (Chase → Hood → Drone → Chase), drag orbit, wheel zoom, 7-control pause grid, finish stats (Time, Distance, Top speed, Drifting, Style), Drive again, Back to atlas, Next stop and a second city starting cleanly on the same WebGL canvas after the first was destroyed.
- **Weather & lighting variants** rendered and inspected across day/night: clear, partly, overcast, fog, drizzle, rain, snow and thunderstorm, including wet surfaces, snow caps, lit windows, lamp pools and lightning-safe beacon shader (no NaNs in bloom).
- **Responsive/touch checks** at 1440×900, 390×844 portrait touch and 844×390 landscape touch: no horizontal overflow, touch pads + compact speedo clear of the mission card/HUD, touch throttle actually drives the car, camera/pause controls work by tap, and the landscape top bar no longer collides with the weather chip.
- **Performance:** the autopilot run averaged **~130 fps** at 1440×900 on `high` quality on the test machine; automatic quality stepping and explicit `?quality=low/medium/high` tiers are available for weaker GPUs.
- **All ten cities load and render on the production build:** each snapshot was launched in turn, sampled for non-blank/multi-colour WebGL output, checked for its three postcard targets and for zero console errors or lost contexts. `npm run validate:data` still validates every snapshot schema, spawn, connectivity and landmark reachability; no snapshot format changes were needed.

---

## Known limitations & honest notes

- **Buildings are real footprints with procedural architecture, not photogrammetry.** The shader adds facades, shopfronts, awnings, rooftop plant, crowns and spires, but the Eiffel Tower or Opera House won't look like their real silhouettes; real landmarks are identified by true OSM-position pins, accent architecture and the delivery beacon.
- **Traffic is ambient and kinematic.** Cars follow the real road graph, keep correct side by country, yield and collide with the player, but they don't negotiate traffic lights, indicate, honk or park. There are no pedestrians yet.
- **One-way streets aren't enforced for the player.** The router and player treat the graph as undirected so a badly mapped one-way loop can never strand you. Streets look real; traffic law is arcade.
- **Snapshots are snapshots.** The ten cities reflect OpenStreetMap in December 2026. Search a city live to get today's data.
- **Point-of-interest selection for live cities is heuristic.** With no curated list, WorldDrive scores named tourism/historic/amenity/park/square features with spread selection. It favours well-known, named, Wikidata-tagged sights, but it can't guarantee your favourite museum makes the three-stop cut in every town.
- **Overpass is best-effort.** Public mirrors throttle and fail; the loader retries across four mirrors and gives a clear next step if all decline. Live fetch duration depends entirely on those servers.
- **Off-road shortcuts are deliberately slow** (capped around 52 km/h with heavy drag) and water resets you to the last safe road point. Manual `R` recovery costs no time penalty and counts as a reset on the finish card.
- **Lighting override is visual only.** Grip and weather particles follow live Open-Meteo conditions either way, so "Daylight" on a rainy night gives you daylight lighting and rain together.
- **WebGL 2 is required for the 3D view.** There is no 2D fallback renderer; on machines without hardware acceleration WorldDrive shows a friendly error instead. Mobile/touch defaults to the medium tier.
- **No backend.** Everything runs client-side as static files. Progress lives in `localStorage` under `worlddrive.save.v2`; weather cache in `sessionStorage`; live city fetches stay in memory for the session.

---

## Data attribution & licences

- **Map data, streets, buildings, parks, water, landmarks:** © [OpenStreetMap](https://www.openstreetmap.org/) contributors, available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). Attribution is shown in the atlas, loading screen, in-game HUD and finish flow.
- **Weather and local time:** [Open-Meteo.com](https://open-meteo.com/) (free, no API key). Weather data by Open-Meteo.com, CC BY 4.0. The free endpoint is intended for non-commercial use — check Open-Meteo's current terms or commercial plan before deploying this commercially.
- **Place search:** [Nominatim](https://nominatim.org/) courtesy of the OpenStreetMap Foundation; queries are user-triggered.
- **Country outlines on the atlas:** [Natural Earth](https://www.naturalearthdata.com/) via the `world-atlas` package, public domain.
- **Fonts:** Fraunces, Space Grotesk and JetBrains Mono via `@fontsource` (SIL Open Font License 1.1).
- **Runtime libraries:** `three` (MIT) incl. `EffectComposer`, `UnrealBloomPass`, `OutputPass`, `RoundedBoxGeometry`, `RoomEnvironment`, `BufferGeometryUtils`; `d3-geo`; `topojson-client`; `world-atlas`.
- **Game code:** MIT — see [LICENSE](LICENSE).

WorldDrive is an independent hobby project and is not affiliated with or endorsed by OpenStreetMap, Open-Meteo or Nominatim. Please be considerate of community-run APIs if you fork or deploy it publicly: respect their usage policies, keep live-search traffic modest, and keep attribution visible.
