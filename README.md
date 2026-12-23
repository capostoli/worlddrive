# WorldDrive

**Drive the real world — now in full 3D.** A browser road-trip game played on actual OpenStreetMap streets, rendered as a living third-person 3D city under each city's live sky from Open-Meteo. Pick one of ten hand-picked cities, 28 surveyed places in Lee County, Florida, or type almost any town on Earth; WorldDrive fetches its real streets, buildings, parks, water and landmarks, raises them into a drivable 3D miniature with **50 hand-modelled landmarks**, fills the lanes with ambient traffic and gives you three real landmarks to deliver postcards to.

No API keys. No install. No fake maps.

**Play now:** [capostoli.github.io/worlddrive](https://capostoli.github.io/worlddrive/)  
**Source:** [github.com/capostoli/worlddrive](https://github.com/capostoli/worlddrive)

![WorldDrive world atlas](docs/atlas.jpg)

| Reykjavík, clear day | New York, rainy night |
| --- | --- |
| ![Reykjavik in daylight](docs/reykjavik-clear.jpg) | ![New York at night](docs/nyc-night.jpg) |

| Handbrake drift in Reykjavík | Finish certificate |
| --- | --- |
| ![Drifting on a Reykjavik street](docs/drift.jpg) | ![Finish certificate](docs/finish.jpg) |

---

## Vehicle references

The player cars use reference lengths and wheelbases from the [Mazda CX-30 manual](https://www.mazdausa.com/static/manuals/2025/cx-30/contents/70070100.html), [Volkswagen Golf brochure](https://www.volkswagen.com.au/idhub/content/dam/onehub_pkw/importers/au/pdfs/showroom-brochures-live/my23-5/my23.5-golf-full-brochure.pdf#page=30), [BMW 330i specifications](https://www.press.bmwgroup.com/spain/article/attachment/T0285540ES/415954#page=1), [Porsche Cayenne technical data](https://pnr-prd2-pub1.newsroom.porsche.com/dam/jcr%3Abb376133-788c-4e9c-8e92-9630383cc062/pag-cayenne-td-en.pdf#page=3), [Ford Ranger brochure](https://www.ford.co.uk/content/dam/guxeu/uk/documents/brochures/commercial-vehicles/BRO-Ranger.pdf#page=35) and [Transit Custom L2 data](https://www.ford.co.uk/content/dam/guxeu/uk/documents/price-list/commercial-vehicles/PL-New_Transit_Custom-20_January_2023.pdf#page=26). Body contours, trim, colours and performance are approximate. Run `node scripts/validate-garage.mjs` with Node 22.18+ to check dimensions, axle positions and mesh integrity.

## Lee County, Florida

Fort Myers, Cape Coral, Fort Myers Beach, Sanibel, Bell Tower, Matlacha, Alico Road, Estero, Coconut Point, Bonita Springs, Bonita Beach and seventeen more places, about one for each zip code, are built from survey data instead of a city style:

| First Street, Fort Myers | Over the Matanzas Pass Bridge |
| --- | --- |
| ![First Street](docs/lee/fm-first-street.jpg) | ![Fort Myers Beach](docs/lee/fmb-chase.jpg) |
| ![McGregor Boulevard](docs/lee/fm-mcgregor.jpg) | ![Sanibel Lighthouse](docs/lee/sanibel-lighthouse.jpg) |
| ![Matlacha](docs/lee/matlacha-air.jpg) | ![Bell Tower](docs/lee/belltower-air.jpg) |
| ![Alico Road and Gulf Coast Town Center](docs/lee/alico-air.jpg) | ![Bonita Beach](docs/lee/bonita-beach-air.jpg) |

| Layer | Source | Used for |
| --- | --- | --- |
| Streets, shops, pavements, parking aisles, coastline | OpenStreetMap (ODbL) | roads, names, sea and canals, islands |
| 30 cm aerial photographs, April 2025 | USDA NAIP via Microsoft Planetary Computer (public domain) | the ground itself, roof colours, water tint, lots left empty by Hurricane Ian |
| 2018 lidar, about 18 points per m² | USGS 3DEP (public domain) | building heights, every roof wing, individual trees and palms with their height, hedges, shrub beds and wild undergrowth, screened pool cages, driveways, bridge decks |

Street View was only looked at, to check the result; no Google or Bing imagery is stored or used. Shop names, signs, wall colours and roadside pylons are being corrected zip code by zip code from what the street shows (`public/data/lee`, see [scripts/lee/SURVEY.md](scripts/lee/SURVEY.md)). Shop names and logos belong to their owners and appear only because those shops stand there; WorldDrive is not affiliated with or endorsed by any of them. Facades, windows, garage doors and house colours are still generated, because no open source records them.

To rebuild a place (Python needs `numpy scipy pillow opencv-python rasterio laspy[lazrs] pyproj`):

```bash
node scripts/fetch-cities.mjs --only sanibel      # OpenStreetMap
python scripts/lee/aerial.py sanibel              # photographs
python scripts/lee/lidar.py <folder of .laz tiles> sanibel
npm run validate:data
```

The lidar tiles (FL_Southwest_2018_D18) come from the [USGS National Map](https://apps.nationalmap.gov/downloader/). They are about 45 MB each and are not kept in the repository.

## What's in the game

- **A real 3D city, not a flat map** — every city is rebuilt in WebGL 2 with Three.js from real OpenStreetMap geometry and city-specific architecture: limestone Haussmann blocks with zinc mansards, brick pre-war blocks, curtain-wall towers, pastel stucco, corrugated Nordic roofs and clay pantiles; PBR limestone, brick and panel facades with bump-mapped reveals, glass, mullions, shutters, balconies, shopfronts, awnings and roll-down grilles; raised clipped-curb pavements, tiled PBR asphalt and cobbles, lane paint, double-yellow centres, zebra crossings and stop bars; real parks and animated water; leafy card-based street trees (broadleaf, palm or Nordic) and instanced street lamps.
- **50 hand-modelled landmarks** — five real icons in every snapshot city, built from real dimensions and checked against Google Maps Street View: the Empire State's Art Deco setbacks and mast, Grand Central's three great arches, the Chrysler crown, the Louvre pyramid and palace wings, Notre-Dame's twin towers and flying buttresses, Big Ben's clock stage, the London Eye's 32 capsules, the Sydney Opera House's sail shells, the Harbour Bridge arch, the Colosseum's arcades, the Pantheon's portico and dome, Rome's Trevi Fountain, the Marina Bay Sands SkyPark and Supertrees, and more. The 30 postcard stops are joined by 20 bonus drive-by landmarks marked with small discovery pins and minimap diamonds. All 50 models merge into a handful of vertex-coloured draw calls per city.
- **Living street furniture** — traffic signals with lit lenses, enamel street-name blades carrying the real OSM street names, and city-specific pavement details (NYC subway entrances and steam vents, Paris Morris columns and café terraces, London red phone boxes and pillar boxes, Tokyo vending machines, Roman drinking fountains, Singapore bus shelters and more).
- **Four driving cameras** — Chase, Hood, Street and Drone. Press `C` twice from Chase for a stabilised panoramic view 2.48 m above the road. Street hides the route ribbon and pins while keeping turn directions and the minimap. Stop to hold a view, then drive to recenter. The city is rendered from map data without photographic panoramas. Press `C` or the camera pill to cycle. Drag the view to orbit around the car, scroll to zoom, and enjoy a short cinematic sweep into the chase position during the countdown.
- **Living streets & traffic** — 34 ambient cars (four lofted body styles: hatchback, saloon, SUV and city van/taxi) follow the real road graph, keep to the correct side of the road (left-hand traffic in London, Tokyo, Sydney, Cape Town and Singapore), slow for bends, stop at red lights, queue at their real length, take turns through junctions and brake for the player. Kerbside-parked cars line the wide avenues, animated pedestrians walk the pavements, and every nearby collision matches the body you can see. Thread past moving traffic at speed for **near-miss** bonuses.
- **Style & flow chain** — hold a drift or pass close to traffic to build a flow multiplier up to **×5**. Drifts, near misses and postcard deliveries score multiplied points; crashes, splashes and manual recoveries break the chain and cost points. The best style score is saved with each passport stamp, and the finish certificate shows Style alongside time, distance, top speed and drifting.
- **10 real cities, 6 continents** — New York, Paris, London, Tokyo, Sydney, Rio de Janeiro, Reykjavík, Cape Town, Rome and Singapore. Every road, building footprint, park, lake, river, tree and landmark is real OpenStreetMap data pulled with the Overpass API and baked into compact offline snapshots (330 KB to 1.3 MB each).
- **Anywhere on Earth (live)** — type a city into the atlas search and WorldDrive geocodes it with Nominatim, fetches real OSM geometry from Overpass in the browser, picks six promising landmarks, and routes you to the best three that are actually reachable by car.
- **Real turn-by-turn routing** — A* pathfinding over the real road graph, a floating coral route ribbon with animated chevrons, next-turn instructions with real street names, automatic re-routing if you wander off, a pulsing beacon ring and light pillar at the drop-off point, and an off-screen arrow that always knows where your postcard stop is.
- **Real weather, in 3D** — current temperature, weather code, wind and day/night come live from Open-Meteo (batched in one request for the atlas, cached for 10 minutes). Rain, drizzle, thunder, snow, fog, overcast and clear skies all change the sky dome, lighting, fog, wet-road reflections, window glow, snow-capped roofs and frosted trees, GPU precipitation particles and driving grip. Snow and rain genuinely reduce grip.
- **Make it yours** — one Customize panel, opened from the atlas or from a paused drive, where changes show up in the street straight away:
  - **Car:** choose a Mazda CX-30, Volkswagen Golf GTI, BMW 330i, Porsche Cayenne, Ford Ranger or Ford Transit Custom. These are procedural interpretations with game-tuned performance and model-specific wheelbases, braking, acceleration and trim. Choosing a model sets its rims and engine voice. Use Front, Side and Rear to inspect the body. Restore showroom look resets the appearance while preserving the number plate and handling setup. Customize them further with 16 paint schemes or any colours you like; six finishes; stripes, wheels, calipers, window tint, headlight colour, underglow, spoilers, roof racks, ride height, your own number plate, and four handling set-ups.
  - **Sound:** seven volume sliders, six engines (four-cylinder, V6, V8, V10, classic twin, electric), exhaust pops and five horns.
  - **Weather:** follow the live sky or set your own condition, intensity, wind and temperature, at sunrise, daylight, golden hour, dusk or night. Lightning flashes can be turned off.
  - **Driving:** km/h or mph, graphics quality and remappable keys.
- **Accurate arcade handling** — speed-sensitive steering, handbrake drifts with fading skid marks, tyre smoke and body roll, off-road drag, five-disc oriented-hull collision against real building footprints, parked cars and ambient traffic with sparks and camera shake, water hazards that dunk you back to the last dry stretch, and an `R` / touch-button recovery to the nearest road. No phantom walls: collision geometry and rendered geometry are the same polygons.
- **Passport & postcards** — deliver all three postcards to stamp a city in your saved passport, keep a best time and best style score per city, and see all ten stamps fill up.
- **Procedural audio** — no sample files: an engine and 7-speed gearbox synth with six voices, wind/road noise, tyre squeal, weather ambience, near-miss whoosh, UI ticks, delivery chimes, crash thuds, splash and a finish fanfare, all synthesised in the Web Audio API. Mute with `M` or the speaker button, and sound your own horn with `H`.
- **Made for desktop, touch and gamepads** — compact HUD, steer/gas/brake/handbrake/recover touch pads, safe-area spacing and responsive layouts. High/medium use HDR MSAA, GTAO ambient occlusion, bloom and a filmic colour-grade pass; low renders directly without post-processing or shadows. If a machine can't hold a smooth frame rate, the renderer automatically steps down; pick a tier under Customize → Driving, or force one with `?quality=high`, `?quality=medium` or `?quality=low` (optional switches: `?gtao=0`, `?bloom=0`, `?grade=0`).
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

The 21 prefetched places live in `public/data/cities/`, so they work offline after the page assets load. Live weather needs internet access to `api.open-meteo.com`; if it's unreachable WorldDrive falls back to a clearly-labelled offline estimate derived from latitude, season and a rough local clock. Typing an arbitrary city needs internet access to Nominatim and Overpass.

The 3D view needs **WebGL 2** (any current Chrome, Edge, Firefox or Safari with hardware acceleration). On weak integrated GPUs, use `?quality=medium` or `?quality=low`, or let the automatic quality tracker do it for you.

### Deployment

The live site is served from GitHub Pages at **https://capostoli.github.io/worlddrive/**.

Every push to `main` triggers `.github/workflows/deploy.yml`, which installs dependencies with `npm ci`, validates every city snapshot, builds the production bundle and deploys `dist/` with the official GitHub Pages actions (`configure-pages`, `upload-pages-artifact`, `deploy-pages`). Vite's `base: './'` plus `import.meta.env.BASE_URL` keeps every asset, font and city snapshot relative, so the same build works at a username root, a project sub-path like `/worlddrive/`, or any static host. To deploy your own fork, enable **Settings → Pages → Build and deployment → Source: GitHub Actions** and push to `main`.

### Controls

| Action | Keyboard | Touch | Gamepad |
| --- | --- | --- | --- |
| Accelerate | `W` / `↑` | ▲ coral button | RT |
| Brake / reverse | `S` / `↓` | ▼ cream button | LT |
| Steer | `A` `D` / `←` `→` | ◀ ▶ buttons | Left stick |
| Handbrake drift | `Space` | Ⓟ button | A / B |
| Cycle camera (Chase → Hood → Street → Drone) | `C` | camera pill | — |
| Look around / zoom | Drag the view / mouse wheel | Drag the view | — |
| Recover to nearest road | `R` | ↺ button | — |
| Horn | `H` | Horn button | X |
| Pause / resume | `Esc` or `P` | pause button | — |
| Mute | `M` | speaker button / pause menu | — |

The pause menu has a close button, backdrop click, **Resume**, **Restart from scratch**, **Back to atlas**, lighting preview and sound toggle. Clicking the back arrow in-game pauses first so you never leave a run by accident.

**Field notes**

- Every delivery ends in a posed picture of the landmark, which is kept for the finish card. Accelerate to skip it.
- **Medals:** gold, silver and bronze times are worked out from the length and turns of each route. Recovering the car costs 5 seconds; driving past a bonus landmark takes 15 off.
- **Run errands instead** (finish card) sends you to three real businesses in the same place, a different set each time.
- Trees stop the car. Lamp posts snap if you hit them fast enough.
- Delivery triggers when you enter the pulsing coral ring and light pillar on the road. The landmark itself sits at its true OSM position (marked with a floating pin and connected by a dashed line); the drop-off is snapped to the nearest comfortable reachable street. When the target leaves the screen, an edge arrow with distance points the way.
- Every leg automatically recalculates if you wander more than ~23 m off the route. There is no penalty for exploring; `R` repositions you onto the nearest comfortable street and faces you along the next leg.
- Handbrake + steering at 30–60 km/h starts a drift; wet and snowy streets slide much earlier. Holding a drift rewards a style tick every ~1.1 s; passing within a metre of a moving car's bodywork, above about 35 km/h and without touching it, scores a **NEAR MISS** (faster and tighter pays more). Consecutive events raise the flow multiplier (up to ×5) and keep the chain alive for 4.6 s. A hit harder than roughly 9 km/h (or a splash or manual `R`) breaks the chain and takes style points away.
- Ambient traffic keeps left in the UK, Japan, Australia, Singapore, South Africa, Ireland, India, New Zealand and several other countries, and right elsewhere, based on the city's country code. Traffic slows and stops for you; a car that stays hemmed in is recycled once it is out of sight, and streets too narrow for two lanes carry traffic one way only, so nothing deadlocks. Parked cars and pedestrians are part of the scene too: parked cars are solid and collide with your hull; pedestrians are animated pavement walkers that respawn near you and do not block the car.
- Leaving the real street data, the city eases into a ring of parkland, cycle paths and riverside promenade. The playable edge is a visible river (with a quay wall) — drive into it and you get the splash reset, never an invisible wall. Beyond the river a procedural skyline gives every long avenue a horizon.
- The finish card's primary button jumps straight to the next unstamped city. After all ten stamps, it invites you back to the atlas.
- Typing a live city can take a while on busy Overpass days — the **Cancel live fetch** button (or `Esc`) returns you to the atlas immediately.
- Add `?debug=1` to the URL to expose a read-only diagnostics handle (`window.__worlddrive`) used by the automated playtests. Nothing is exposed without that flag.

---

## The cities

| City | Country | Postcard stops (real OSM landmarks) | Bonus drive-by landmarks | Snapshot |
| --- | --- | --- | --- | --- |
| New York | United States | Times Square · Grand Central Terminal · Empire State Building | Chrysler Building · New York Public Library | 1.3 MB |
| Paris | France | Notre-Dame Cathedral · The Louvre · Musée d'Orsay | Sainte-Chapelle · Centre Pompidou | 659 KB |
| London | United Kingdom | Big Ben · London Eye · Buckingham Palace | Westminster Abbey · Trafalgar Square | 672 KB |
| Tokyo | Japan | Tokyo Station · Mitsubishi Ichigokan Museum · Kabukiza Theatre | Imperial Palace Nijubashi Bridge · Ginza Wako | 472 KB |
| Sydney | Australia | Sydney Opera House · Sydney Harbour Bridge · Sydney Tower Eye | Queen Victoria Building · St Mary's Cathedral | 329 KB |
| Rio de Janeiro | Brazil | Copacabana Palace · Forte de Copacabana · Arpoador | Copacabana Beach Promenade · Ipanema Beach | 356 KB |
| Reykjavík | Iceland | Harpa Concert Hall · Sun Voyager · Hallgrímskirkja | Tjörnin & City Hall · Alþingi | 497 KB |
| Cape Town | South Africa | Bo-Kaap · Castle of Good Hope · Company's Garden | Cape Town City Hall · St George's Cathedral | 614 KB |
| Rome | Italy | Colosseum · Pantheon · Trevi Fountain | Roman Forum · Vittoriano | 714 KB |
| Singapore | Singapore | Chinatown · Merlion Park · Gardens by the Bay | Marina Bay Sands · Singapore Flyer | 397 KB |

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
    landmarks/
      kit.ts               Merged vertex-coloured landmark geometry kit + canvas billboard atlas (5 material buckets + sign pages)
      registry.ts          The 50-landmark registry: snapshot ids, WGS84 coords, clear zones, yaw defaults
      models_a.ts          25 bespoke models: New York, Paris, London, Reykjavik, Cape Town
      models_b.ts          25 bespoke models: Tokyo, Sydney, Rio de Janeiro, Rome, Singapore
      index.ts             Resolution, per-city batching and build orchestration
    streetFurniture.ts     Traffic signals, real street-name blades and city-specific pavement props (merged/instanced)
    world.ts               CityWorld: Path2D geometry, spatial hashes, road graph (building-blocked edges removed), A*, oriented-hull building/parked collision, water, play radius
    engine.ts              Game loop, arcade physics with substepped hull collision, traffic hooks, style chain, routing, missions, hazards
    traffic.ts             graph-following ambient traffic, lane side by country, yielding, collisions
    cityStyle.ts           ten city-specific architecture palettes, facade mixes, roof/lamp/tree identities
    surfaceAssets.ts       loads the authored ground materials, wall weathering map and Blender foliage in public/assets
    vegetation.ts          leaf and bark materials: wind, translucency, crown shading, alpha-to-coverage
    peopleBody.ts          lofted pedestrian anatomy (heads, garments, limbs, hands, hair)
    procTextures.ts        procedural PBR fallbacks for every authored material, meadow, water normals
    streetLife.ts          instanced animated pedestrians with pavement paths and proximity respawns
    city3d.ts              Three.js static city builder: PBR facades/buildings, clipped sidewalks, roads/markings, water, park belt, trees, lamps, pedestrians, skyline
    carModel.ts            procedural lofted hero hatchback, four traffic vehicle variants, paint palettes, animation
    paintPreview.ts        home-page WebGL paint turntable
    render.ts              WebGL renderer, sky/weather/lights, GTAO/bloom/grade, cameras, traffic & parked fleets, route ribbon, beacon, particles, overlay, minimap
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

- **Road graph** — every consecutive pair of road vertices becomes a weighted edge in a directed graph that respects one-way streets (quantised coordinates join shared OSM nodes into intersections). Edge cost is length × a small road-class multiplier, so A* prefers real through-streets over service lanes. Any edge whose centreline passes within **1.02 m of a building footprint** (including clipped OSM tunnels/arcades that run under buildings) is left out before connected components are computed, so routing, traffic and recovery never guide you into a facade.
- **Target snapping** — each landmark's true OSM position gets a map pin, while its postcard beacon snaps to the nearest reachable node in the main connected component that sits on a street at least 6.2 m wide (class ≤ residential). A dashed coral pin marks the real landmark; the beacon ring and light pillar sit at the comfortable drop-off.
- **Collision that matches the picture** — buildings and water polygons are indexed in a 44 m spatial hash. The old 1.42 m single-circle hull and a scrambled polygon-edge index were the root cause of "invisible walls"; the car is now a **five-disc oriented hull (4.36 × 1.88 m)** resolved iteratively against the real footprint polygons and sub-stepped each frame so it cannot tunnel through thin corners. Kerbside parked cars and ambient traffic collide as oriented boxes with similar sub-stepping. Bridges are respected: water only hazards you when you leave the carriageway. The playable boundary is a **visible river ring 360 m beyond the outermost real geometry**, preceded by a green park belt and quay — walk/drive onto the quay and into the water and you get the splash reset rather than hitting an invisible wall.
- **Surfaces & grip** — a 32 m road-segment hash finds the nearest street each frame; on-road gives full grip and speed, off-road/parks/plazas add drag and cap speed. Rain, drizzle, snow and thunderstorms reduce lateral grip (82%, 90%, 66% and 76% of normal), so the car slides earlier and drifts longer. Handbrake drops lateral grip to roughly 1.5/s.
- **Static 3D city builder (`city3d.ts`, `cityStyle.ts`, `procTextures.ts`)** — merges the city into a handful of draw calls:
  - *Buildings & facades*: every footprint is extruded into wall quads + triangulated roof with setback tiers for towers, mansard zinc roofs and dormers, clay hip roofs, slate roofs, corrugated metal roofs, projecting cornices and string courses, rooftop plant, wooden water tanks, antennas, landmark crowns and spires. One custom `MeshStandardMaterial` shader evaluates city-specific facade archetypes (Haussmann limestone, brick, glass curtain wall, ribbon concrete, stucco with shutters, tile/panel, corrugated metal) with ashlar/brick/tile relief, bump-mapped frames/sills/lintels, balconies, anti-aliased glass panes with blinds and varied reflections, ground-floor shopfronts with joinery, signs, striped awnings and occasional roll-down grilles, warm night interior emission and snow. City palettes and mixing rules live in `cityStyle.ts`.
  - *Roads, pavements & crossings*: mitred asphalt ribbons with a normalised PBR asphalt map multiplied by per-class tarmac tones, cobbled lanes in old-town cities, raised sidewalk strips clipped with `polygon-clipping` against flat-ended neighbouring road corridors (clean curb returns at junctions instead of stair-step holes), concrete curb faces, PBR paving slabs, lane dividers, double-yellow or dashed centres, kerb edge lines, zebra crossings and stop bars generated from the real road graph.
  - *Water & boundary belt*: merged real water polygons and waterway ribbons with vertex-colour tint and scrolling procedural normals, the visible 260 m-wide boundary river ring, quay promenade, organic green-belt park with winding paths and clustered trees, distant outer land and a hazy procedural skyline across the river.
  - *Trees, lamps & street life*: space-colonised trees (linden, plane, locust, birch and two palms) with Cycles-rendered leaf sprays, two levels of detail, wind and backlit leaves, snow-frosted foliage in winter; up to 2,600 instanced 6-sided street lamps in classic lantern, modern or cobra styles with HDR heads and ground pools; instanced residents walking the pavements (animated limbs, varied coats/hair/skin, proximity respawns).
- **Renderer (`render.ts`)** — Three.js WebGL 2, ACES Filmic tone mapping, HalfFloat HDR pipeline, 4× MSAA (high), **GTAO ambient occlusion**, selective UnrealBloom, a custom filmic colour-grade pass (subtle S-curve, split toning, vignette, film grain, edge chromatic aberration), tighter 3072 px PCF directional shadows following the car, PMREM sky environment for wet-road/glass/car-paint reflections, a layered shader sky dome (deep zenith, sun/Mie scattering, cumulus vs heavy overcast cloud decks, moon/stars, lightning), practical point lights at the nearest street lamps, GPU-wrapped rain/snow, additive beacon pillar, slimmer translucent coral route ribbon with scrolling chevrons, dynamic skid quads, smoke/sparks, and a 2D overlay canvas for DOM-speed landmark pins, off-screen target arrows, popups, delivery bursts, speed streaks and confetti.
- **Vehicles (`carModel.ts`)** — the hero car is built from lofted superellipse body shells and a wrapped tinted greenhouse, with A/B/C pillars, contrast roof skin, panel shut lines, mirrors, LED head/tail units, detailed alloys, working steering pivots and a spot light. Ambient and parked traffic use four lofted variants (hatchback, saloon, SUV, van/taxi), refreshed per frame with moving slots and dynamically culled parked slots near the player. The same hero builder drives the home-page paint turntable.
- **Minimap** — rotatable circular 2D minimap drawn from the same data: parks/water, roads, route, landmarks, car arrow and a north marker.
- **Performance & quality** — `high` uses 1.75× DPR, 4× MSAA, 3072 shadows, GTAO, bloom and grade; `medium` (default on touch) 1.25× DPR, 2× MSAA, 1024 shadows and lighter GTAO; `low` drops post-processing and shadows and renders directly. A synchronous warm-up frame renders under the loading card so shader/pipeline compilation doesn't freeze the countdown. Unless a quality tier is forced in the URL, the renderer watches frame times and steps down automatically.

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
npm run fetch:cities -- --only=new-york --cached   # reprocess the last download without querying Overpass again
node scripts/fetch-cities.mjs --only paris # one city
node scripts/validate-data.mjs             # validate schema, spawn, graph connectivity, reachability
```

**Detailed cities.** The importer also reads OpenStreetMap's 3D building data: `building:part` volumes, real heights without a cap, roof shapes and directions, colours, materials and courtyards. It adds mapped road surfaces, lane counts, crossings, traffic signals, street lamps, hydrants and business names too. Where parts describe a building, they replace its plain block, and the outline stays as the collision footprint. `scripts/osm-detail.mjs` parses the tags. **Only New York has been re-imported so far**; the other nine snapshots and live-searched cities use the earlier footprint-and-height data, and gain the detail when they are refetched (live search needs the same parsing added to `customCity.ts`).

`fetch-cities.mjs` queries Overpass with `out geom`, stitches multipolygon outer rings, clips oversized relations (rivers, huge parks) to a square around the city centre, simplifies buildings/areas to sub-metre tolerances, thins tree points, attaches curated landmark metadata by matching OSM names/aliases, picks a wide building-free spawn on the largest connected component, and records reachability. The 3D renderer consumes those compact snapshots unchanged. `patch-spawns.mjs` is the extracted spawn-selection utility that was used to refine the shipped snapshots; the same logic is integrated in the fetcher.

Landmark resolution is name-driven: `src/data/cities.json` lists aliases and local-script names for every landmark, and the build reports any name that OSM doesn't contain. Landmark positions in the snapshots are OSM centres, not hand-placed game coordinates.

---

## Rebuilding the visual assets

`public/assets` holds about 6 MB of generated materials and tree meshes. To regenerate them (Python with NumPy, SciPy and Pillow, plus Blender 5.1):

```sh
python tools/assets/surfaces.py
blender -b --factory-startup -P tools/assets/foliage_blender.py -- <tmp-dir>
python tools/assets/trees.py <tmp-dir>
python tools/assets/florida_trees.py
```

No third-party textures or models are used. If an asset fails to load, the game falls back to its procedural version.

---

## QA and verification

The latest realism passes, with before/after captures and Chrome and Firefox results, are in [`docs/realism-audit-5.md`](docs/realism-audit-5.md).

Exercised in headless Chrome (real RTX 4060 GPU via ANGLE/D3D11) with Playwright against both the dev server and the production build:

- **50-landmark realism audit (December 2026):** all 50 hand-modelled landmarks were compared one-by-one against Google Maps Street View / photo-sphere references — see [`docs/realism-audit.md`](docs/realism-audit.md) with ten paired contact sheets, 50 reference images, 50 in-engine shots, per-landmark gaps and measurements. Production smoke test: **10/10 cities** load with 5 resolved landmarks (3 postcard + 2 bonus), 2 bonus icons, zero console errors. Final benchmark on the RTX 4060 at 1440×900 `high` while accelerating: **159–165 fps**, p95 frame **6.9–7.6 ms**, 267–289 frame draw calls, 3.5–5.9 M triangles including all post passes. A real-keyboard run (W/A/S/D only) pulled away to 131 km/h in 6.4 s and delivered the Times Square postcard in **135 s / 1.525 km / 0 resets / 2,000 style**, advancing the HUD to Grand Central Terminal. Hero-car batching cut the car from 153 to 23 meshes and a controlled before/after check went from 510 → 240 draw calls and 5.50 M → 4.23 M frame triangles.
- **Full keyboard-driven autopilot playthrough** using real key events (steering decided from the live route lookahead; `R` only if wedged) delivered all three postcards and triggered the finish certificate in **Reykjavík** (live overcast night): **01:46**, 1.63 km, **0 resets**, **5,750 style points** (flow state, ×2 multiplier), 55 km/h average, 63 km/h top speed, and confirmed the stamped passport / next-stop flow. Additional **Sydney** sessions verified the harbour causeway and animated water shader, the 2.94 km Opera House approach with ambient traffic, first-postcard delivery, and the near-miss chain; a short teleport-assisted pass verified every other city's load/render pipeline.
- **Style & drift checks:** handbrake drift produced skid quads, smoke plumes, body roll, style ticks and a ×2 flow chain; near misses incremented the chain and triggered the whoosh.
- **End-to-end UI flow:** pause/resume, camera pill and `C` cycling (Chase → Hood → Street → Drone → Chase), drag orbit, wheel zoom, 7-control pause grid, finish stats (Time, Distance, Top speed, Drifting, Style), Drive again, Back to atlas, Next stop and a second city starting cleanly on the same WebGL canvas after the first was destroyed.
- **Weather & lighting variants** rendered and inspected across day/night: clear, partly, overcast, fog, drizzle, rain, snow and thunderstorm, including wet surfaces, snow caps, lit windows, lamp pools and lightning-safe beacon shader (no NaNs in bloom).
- **Responsive/touch checks** at 1440×900, 390×844 portrait touch and 844×390 landscape touch: no horizontal overflow, touch pads + compact speedo clear of the mission card/HUD, touch throttle actually drives the car, camera/pause controls work by tap, and the landscape top bar no longer collides with the weather chip.
- **Wall & boundary regression checks (headless Chrome, RTX 4060):** building hull sampled 1.02 m outside a real facade reports no hit, 0.88 m reports a hit, and 1.42 m reports no hit (the old single-circle hull would have blocked there); routes for all ten cities contain **0 sampled points inside a building**; driving at the Paris spawn reaches 84 km/h on-road; driving outward across the quay triggers the splash reset and "Into the water!" toast once. Parked-car hull nudge, street lamps (cap 2,600 per city after the optimisation pass), and 96 animated pedestrians were also verified.
- **Performance & tiers:** high/medium/low production builds were exercised end-to-end (drive, pause, restart with full disposal) with zero console errors. On the RTX 4060 test machine `high` typically holds **~60–165 fps** across cities in a 1440–1600 px window, depending on city and traffic density; automatic quality stepping and explicit `?quality=low/medium/high` tiers cover weaker GPUs.
- **All ten cities load and render on the production build:** each snapshot was launched in turn, sampled for non-blank/multi-colour WebGL output, checked for its three postcard targets and for zero console errors or lost contexts. `npm run validate:data` still validates every snapshot schema, spawn, connectivity and landmark reachability; no snapshot format changes were needed.

---

## Known limitations & honest notes

- **Landmarks are hand-authored procedural models, not photogrammetry.** The 50 curated snapshot landmarks (30 postcard stops + 20 bonus icons) are recognisable, correctly proportioned low-poly interpretations with real signage, colours and massing — compared landmark-by-landmark against Google Maps Street View in [`docs/realism-audit.md`](docs/realism-audit.md). Surrounding city blocks and live-fetched cities still use procedural facades, and landmark interiors are not modelled. Google Maps imagery is used only as offline reference in the audit document and is never shipped with the game.
- **Traffic and pedestrians are ambient, not simulated agents.** Moving cars follow the real road graph, keep correct side by country, yield and collide with the player, stop at red lights and honk when you block them, but they don't indicate, change lanes or overtake. Parked cars are solid static obstacles; pedestrians walk pavements with simple animation but don't path-find around obstacles, wait at crossings or collide with the car (they respawn near you when you drive away).
- **The boundary is a designed park belt + river, not real terrain.** Real OSM data ends around 1.3–1.8 km from each city centre; from there a procedural green belt, winding paths, quay, visible river ring and hazy skyline extend the world so streets never open onto an empty plane or invisible wall. Live-fetched cities use the same treatment with a generic architecture palette.
- **Everything is synthesised, not photogrammetry or scanned assets.** Buildings, vehicles, people and signs are generated in code; ground materials, foliage and trees are baked offline by the scripts in `tools/assets`; the look is a detailed stylised-realistic city rather than scanned reality.
- **One-way streets are respected by the route, not enforced on you.** Directions and traffic follow one-way streets; you can still drive the wrong way. Where the edge of the map cuts a one-way loop, WorldDrive reopens the shortest severed stretch as a two-way street so every stop can be reached legally, which means a few streets (Esplanade Drive in Singapore, for example) differ from reality. `npm run validate:data` fails if any postcard leg would need wrong-way driving.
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
- **Runtime libraries:** `three` (MIT) incl. `EffectComposer`, `GTAOPass`, `UnrealBloomPass`, `OutputPass`, `ShaderPass`, `RoundedBoxGeometry`, `RoomEnvironment`, `BufferGeometryUtils`; `polygon-clipping` (MIT) for sidewalk/kerb boolean clipping; `d3-geo`; `topojson-client`; `world-atlas`.
- **Game code:** MIT — see [LICENSE](LICENSE).

WorldDrive is an independent hobby project and is not affiliated with or endorsed by OpenStreetMap, Open-Meteo or Nominatim. Please be considerate of community-run APIs if you fork or deploy it publicly: respect their usage policies, keep live-search traffic modest, and keep attribution visible.
