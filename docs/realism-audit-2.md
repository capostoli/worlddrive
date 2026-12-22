# WorldDrive Realism Pass 2 — played, measured and compared with Google Maps Street View

**Date:** 22 December 2026
**Scope:** the whole game (renderer, city generator, traffic, vehicles, street furniture, audio), played with real keyboard input in Chrome, and compared frame-for-frame with the 50 Google Maps references captured for the first audit.

> **What this is:** a record of the second realism pass — what changed, what it measures, and an honest account of where the game still differs from Street View. Reference imagery is used only in this audit and is never loaded or shipped by the game.

---

## 1. Summary

The first pass added 50 hand-modelled landmarks. This pass rebuilt the city around them.

| Area | Before this pass | After this pass |
| --- | --- | --- |
| Lighting | Blue-tinted ambient, ACES, plain exponential fog | Sky-driven image-based lighting (the game's own sky, clouds included), AgX tone mapping, sun-side haze glow, light shafts, depth-buffer ambient occlusion |
| Facades | Flat walls with painted windows | Parallax window reveals, interior-mapped rooms behind every window and shopfront, real shop names from a per-city sign atlas, canyon reflections on glass |
| Facade geometry | One extruded prism per building | Parapets, sign fascias, 3-D awnings, stone balconies with railings, New York / London fire escapes, roof plant, water tanks, solar arrays |
| Roads | Uniform asphalt, a centre line | Tonal patches, sealed cracks, repair patches, wheel-path polish, oil bands, gutters, puddles when wet, parking-lane lines; city-specific pavements (scored concrete, stone slabs, pavers, setts) |
| Street life | 14 cars, no kerbside parking on ordinary streets | 34 vehicles in 8 body styles (hatch, saloon, SUV, van, taxi, bus, box truck, pickup) that obey one-way streets, steer through junctions on arcs, queue at working traffic signals and avoid parked cars; 0.9k–8.4k parked cars per city; 0.5k–3.0k street trees |
| Vehicles | Toy-like lofted shells | New parametric generator: hero car 48k triangles with interior, glass, lamps, arches; eight traffic body styles |
| Night | Lamp decals, flat lit windows | Baked street-lamp light map lighting roads, pavements and facades; lit rooms with ceiling fittings; backlit shop signs |
| Audio | Basic engine tone | Rewritten procedural engine with gearbox, tyres, wind, collisions, rain/thunder, city ambience, pass-bys and horns |

**Measured on the final tree:** `typecheck`, `validate:data` (10/10) and `vite build` pass (JS 1,561 kB, gzip 491 kB). All ten cities load with 5 landmarks and zero console errors. On an RTX 4060 at 1440×900 on `high` with vsync disabled: New York 148 fps (6.7 ms average), Paris 200 fps, Tokyo 214 fps, 158–183 draw calls and 3.0–6.8 M triangles per frame.

---

## 2. Method

1. **Played first.** A headless Chrome session drove the real game with real key events (`W`, `A`, `S`, `D`) through a route-following autopilot, logging speed, distance, resets and console errors, and capturing gameplay frames.
2. **Compared with Street View.** For each of the 50 reference panoramas (`docs/compare/streetview-metadata.json`), the in-game camera was placed at the same coordinates, heading and pitch (900×600, matching field of view) and the frame captured (`docs/compare/game2/`). Where the real panorama point falls inside game geometry, the camera steps straight back along the view axis until it is in the open; the sheet captions say when and by how much.
3. **Reviewed the pairs.** All 50 were captured and paired on ten contact sheets (`docs/compare/sheets2/`). New York, Paris, Tokyo and Rio were reviewed in detail; the findings are in §4.

Reproduce the comparison: `node compare.mjs && node sheets.mjs` from the QA folder used for this pass (Chrome DevTools driver + Vite dev server).

---

## 3. Verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run validate:data` | Pass — all 10 snapshots valid |
| `npm run build` | Pass — 1,560.99 kB JS (491.03 kB gzip) |
| 10-city smoke test | 10/10 load, 5 landmarks each, 0 console errors |
| Real-keyboard playtest, Sydney (75 s) | 241 m driven, top 66 km/h, 0 resets, 0 console errors |
| Real-keyboard playtest, New York (75 s) | 0 resets, 0 console errors; the key-only autopilot queues behind traffic at signals and cannot overtake, so it covers little ground in Midtown |
| Traffic health, New York (45 s, player parked) | 0 gridlocked vehicles (5 before the narrow-street and oncoming-lane fixes) |

### Per-city load (from the smoke test)

| City | Load | Parked cars | Street trees | Signals | Draw calls | Triangles / frame |
| --- | --- | --- | --- | --- | --- | --- |
| New York | 14.4 s | 8,391 | 3,024 | 98 | 167 | 6.35 M |
| Paris | 5.4 s | 5,319 | 2,935 | 108 | 160 | 5.88 M |
| London | 5.8 s | 2,865 | 2,004 | 106 | 175 | 5.45 M |
| Tokyo | 6.8 s | 4,868 | 2,062 | 102 | 159 | 4.23 M |
| Sydney | 4.5 s | 1,272 | 756 | 95 | 157 | 2.98 M |
| Rio de Janeiro | 4.6 s | 2,041 | 1,315 | 100 | 154 | 3.26 M |
| Reykjavík | 5.0 s | 889 | 528 | 128 | 175 | 3.20 M |
| Cape Town | 6.0 s | 3,507 | 2,096 | 103 | 183 | 4.65 M |
| Rome | 5.1 s | 2,722 | 941 | 108 | 166 | 4.30 M |
| Singapore | 10.4 s | 2,561 | 2,835 | 101 | 161 | 3.73 M |

---

## 4. Street View comparison — what the pairs show

Sheets: `docs/compare/sheets2/<city>.jpg` (reference left, game right).

### What now holds up

- **Street-level texture.** Shop names in the local language, awnings, fire escapes, balconies, parked cars on both kerbs, moving traffic with real proportions, street trees, signals with street-name blades, bins, hydrants, bus stops. Ordinary streets read as places rather than as extruded blocks.
- **Light and materials.** Shaded facades are neutral rather than blue, sunlit surfaces are warm, glass reflects the sky and the far side of the street, and asphalt and pavements have believable wear.

### Where it still falls short (honest)

| City | Reference | WorldDrive |
| --- | --- | --- |
| New York | Times Square: LED billboards wrapping whole facades, crowds, bumper-to-bumper traffic | A handful of billboard panels on dark slabs, an empty plaza, no crowd |
| New York | Empire State, Chrysler, Wako-style towers: dense window grids, modelled entrances | Landmark models are plain stone shafts with sparse windows — now plainer than the procedural buildings around them |
| New York | Grand Central, NYPL: carved Beaux-Arts facades, people on the steps | Correct massing and arches, no carving, no people |
| Paris | Notre-Dame from Rue Massillon | The real viewpoint lies inside the game's footprint; the camera had to move back 56 m and then faces a Haussmann street, not the cathedral |
| Paris | Louvre from the Carrousel | The glass pyramid fills the frame — it sits where the reference has open paving |
| Paris | Musée d'Orsay | A blank stone wall at the reference point (camera moved 4 m) |
| Tokyo | Ichigokan, Kabukiza, Ginza Wako | Close views show flat walls and simple massing; Wako's curved corner and shopfront are absent |
| Tokyo | Imperial Palace moat | Bridge and turrets present; the moat is a flat blue plane, banks are bare |
| Rio | Arpoador, Copacabana, Ipanema | Empty sand, no ocean, no umbrellas, kiosks or crowds; the promenade mosaic is not visible from the reference point |

**The pattern is clear:** the generic city (streets, traffic, shops, light) improved the most; the 50 hand-modelled landmarks and the waterfronts improved the least. Seven of the 50 reference points could not be used as-is because game geometry occupies them.

---

## 5. Remaining gaps, in priority order

1. **Landmarks.** They need the same treatment the generic buildings received: real window grids, ground-floor shopfronts, modelled entrances, facade relief. The stone-block texturing added in this pass is a stopgap.
2. **People.** Pedestrians exist but are sparse and simple; Street View scenes are full of them. Crowds at landmarks and crossings are missing.
3. **Waterfronts.** No ocean, surf or beach life; water is a flat reflective plane without shoreline, waves or reflections of the scene.
4. **Reflections.** Glass, paint and wet roads reflect the sky only — not the buildings, cars or lamps around them (no screen-space or planar reflections).
5. **Billboard districts.** Times Square and similar need facade-wrapping LED walls with animated content.
6. **Motion blur and lens effects** are not implemented.
7. **Autopilot playtest limits.** The key-only autopilot follows the centreline or a single lane and stops behind traffic; it is a smoke test, not a driver.

---

## 6. Files

```
docs/compare/game2/          50 in-engine frames at the Street View viewpoints (+ index.json)
docs/compare/sheets2/        10 paired contact sheets (reference | WorldDrive)
docs/compare/gameplay2/      real-keyboard playtest frames and 10-city gameplay captures
src/game/vehicleGen.ts       parametric vehicle generator (hero + 8 traffic body styles)
src/game/shopSigns.ts        per-city shop-sign atlas
src/game/traffic.ts          one-way-aware traffic with junction arcs and signal obedience
src/game/world.ts            kerbside parking, one-way-aware routing
src/game/city3d.ts           facades, roads, pavements, trees, parapets, awnings, fire escapes, lamp map
src/game/render.ts           sky IBL, atmosphere pass (AO, haze glow, light shafts), tone mapping
src/game/streetFurniture.ts  cycling signals, street blades, city props
src/game/audio.ts            procedural audio engine
```
