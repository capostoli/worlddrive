# WorldDrive Realism Audit — 50 Landmarks vs Google Maps Street View

**Date:** 21 December 2026  
**Scope:** all ten snapshot cities (5 hand-modelled landmarks each = 50), real browser playtests, and measured rendering/runtime improvements.

> **What this is:** a landmark-by-landmark comparison of WorldDrive before and after this realism pass against 50 Google Maps Street View / panorama references, plus the engineering changes that came out of it. Reference imagery is used **only** in this audit and is never loaded or shipped by the game.

---

## 1. Executive summary

**Before this pass:** the game had excellent real OSM streets, traffic, weather and driving, but its “landmarks” were generic extruded blocks. Playtesting showed an empty intersection at Times Square, a plain box for Grand Central, a single flat-topped slab for the Empire State Building, and no recognisable model at all for wheels, bridges, fountains, statues, parks or cathedrals. Generic facades also had aliasing artefacts at distance and noisy shopfronts, and the hero car was 153 separate meshes.

**After this pass:**

| Area | Result |
| --- | --- |
| Hand-modelled landmarks | **50 / 50** across all 10 cities — 30 postcard stops + 20 bonus drive-by icons — built from real dimensions, checked visually against 50 Street View / photo-sphere references |
| Landmark rendering | merged into **5 vertex-coloured material buckets + canvas sign atlas pages** per city (6 draw calls, 7 in New York where the 79 Times Square signs need a second atlas page; 10.8k–23.5k triangles per city after the follow-up polish pass) |
| Street-level realism | **95–128 signalised intersections and 233–260 merged signal-pole assemblies per city** (plus flagged props): working-looking traffic signals with lit lenses and pedestrian boxes, enamel street-name blades using real OSM street names, plus city-specific props (NYC subway entrances and steam vents, Paris Morris columns and café terraces, London phone boxes and pillar boxes, Tokyo vending machines and neon blades, Roman nasoni fountains, Singapore bus shelters, etc.) |
| Facade & material pass | earlier anti-aliasing LOD for windows/masonry, muted brick/stone contrast, cleaner storefront fascias, fewer awnings, city-specific shop-sign palettes, New York palette rebalanced away from uniform orange brick |
| Atmospheric pass | thinner blue-tinted daytime haze, richer zenith/mid sky, clearer sun/shade contrast, crisp night/rain/snow untouched |
| Optimisation | hero car **153 → 23 meshes**; identical before/after test draw calls **510 → 240**, geometries **139 → 74**, frame triangles **5.50 M → 4.23 M**; tree leaf cards **104 → 46** per tree; street lamps **10-sided → 6-sided**, fewer and wider-spaced (cap 3,400 → 2,600); post-processing now counted honestly in debug frame stats |
| Production health | `typecheck`, `validate:data` (10/10 snapshots) and `vite build` pass; production smoke test **10/10 cities** load with 5 landmarks, 2 bonus icons, zero console errors |
| Performance (RTX 4060, 1440×900, `high`, driving) | **159.4–165.2 fps** across all ten cities, p95 frame time **6.9–7.6 ms**, 267–289 draw calls per frame including post-processing, 0 errors |
| Real keyboard playtest | manual pull-away to **131 km/h** in 6.4 s on West 55th Street; real-key autopilot then drove **1.525 km in 135 s with 0 resets**, delivered the Times Square postcard (+2,000 style), and the HUD advanced to Grand Central Terminal — see `docs/compare/gameplay/` |
| Google Maps references | **50 / 50** captured cleanly: **41 official Street View** + **9 Google photo spheres**, 0 failures; all images > 58 KB and reviewed on contact sheets |

---

## 2. Method

1. **Played the game first.** Loaded every snapshot in Chrome/WebGL 2 at 1440×900, drove with real keyboard events (`W`, `A`, `D`, `S`, `R`) and a route-following autopilot, and inspected the baseline at each landmark. Early baseline findings included:
   - Times Square: an empty generic intersection with two dark slabs on the skyline and no billboards or red steps.
   - Grand Central Terminal: one large rectangular box with repeated windows; no great arches, clock, sculpture or terminal hall.
   - Empire State Building: one 142×114 m, 180 m-high flat-topped block; no setbacks, Art Deco piers, mast or entrance canopy.
   - London Eye: only its OSM base block; no wheel, pods or A-frame.
   - Colosseum, Pantheon, Trevi, Louvre pyramid, Opera House sails, Harbour Bridge arch, Marina Bay Sands SkyPark, Merlion and similar structures: visual no-shows (parks, water or generic buildings only).
   - Facades: distant towers dissolved into moiré-like window noise; shopfronts used noisy random “lettering” blocks and every bay had a striped awning; New York was a wall of saturated orange brick.
   - Hero car: 153 separate meshes under `worlddrive-car`; full scene 221 meshes, 510 draw calls and ~5.5 M triangles per frame including passes.
2. **Resolved 50 Google Maps references.** For each landmark’s real coordinates the audit captured either the nearest official Street View panorama or (where no usable street-level panorama exists) the closest Google photo sphere, facing the landmark, as a clean 900×600 image with no Maps UI. Times Square uses the canonical panorama from the user-supplied Google Maps link.
   - Source mix: **41 official Street View**, **9 Google photo spheres** (London Eye, Imperial Palace, Ginza Wako, Sun Voyager, Pantheon, Trevi Fountain, Roman Forum, Merlion, Gardens by the Bay).
   - Honest reference caveats: the Sainte-Chapelle reference shows the Palais de Justice frontage that hides the chapel spire; the Ginza Wako sphere crops the clock-tower top; Grand Central’s official view frames the lower south facade only; Imperial Palace’s reference shows mostly moat, pines and walls; Trevi’s clean reference is a night sphere; the Roman Forum sphere shows the Imperial Fora esplanade. These are recorded in `docs/compare/streetview-notes.json` and called out in the tables below.
3. **Fixed the world while iterating.** Every landmark was rebuilt as a hand-authored procedural model in `src/game/landmarks/models_a.ts` / `models_b.ts`, wired through a merged-batch kit (`kit.ts`) and registry (`registry.ts`). Generic OSM footprints inside each landmark’s clear zone are hidden, while collision remains with the real OSM footprint.
4. **Re-captured all 50 landmarks in-engine** with the debug photo-mode camera at 1440×900, clear daylight (`?quality=high`, D3D11 hardware rendering), and paired each shot with its Street View reference on the ten contact sheets below.
5. **Re-played and re-measured** on the final production build: 10-city smoke test, 10-city benchmark, full build, data validation, and a real-keyboard drive to a postcard delivery.

Reproduce the comparison images:

```text
docs/compare/streetview/<city>__<id>.jpg   50 Google Maps reference images
docs/compare/streetview-metadata.json      source type, pano coordinates, heading, distance, URL
docs/compare/streetview-notes.json         real-world observations per landmark
docs/compare/streetview-notes.md           readable version of the notes
docs/compare/streetview-sheets/            reference-only contact sheets
docs/compare/game/<city>__<id>.jpg         50 WorldDrive in-engine shots
docs/compare/sheets/<city>.jpg             10 paired Street View vs WorldDrive sheets
docs/compare/gameplay/                     real driving / postcard-delivery screenshots
```

---

## 3. What changed

### 3.1 Fifty hand-modelled landmarks

- New `src/game/landmarks/` layer:
  - `kit.ts` — merged vertex-coloured geometry builder in five buckets (`matte`, `gloss`, `metal`, `glass`, `emissive`) + `sign()`/`roundelSign()` with a lazy canvas atlas (64 signs per 2048² page), shared primitives (`box`, `cyl`, `cone`, `sphere`, `smoothSphere`, `pyramid`, `hipRoof`, `gable`, `extrude`, `tube`, `archWall`, `plane`, `windows`) and helpers. Every city’s landmarks therefore add only **six draw calls** (seven in New York, whose 79 sign quads fill a second atlas page) and 10.8k–21.8k triangles.
  - `registry.ts` — metadata for all 50 landmarks: snapshot ids for the 30 postcard stops, WGS84 coordinates for the 20 bonus landmarks, orientation defaults, and clear-zone ellipses for replacing generic footprints. Also resolves Merlion from its mis-anchored OSM park polygon to the real promenade statue position.
  - `models_a.ts` / `models_b.ts` — 25 hand-authored models each. Triangle counts are 900–6,812 per landmark (under the 6,000 guideline except Supertree Grove’s 6,812-tri open-lattice rework).
  - `index.ts` — resolves anchors, suppresses the generic footprints hidden under a model (including a point-in-polygon fallback for a mis-mapped 494×732 m “Grand Central Terminal” OSM relation), and batches everything per city.
- Each snapshot city now has **five** modelled landmarks: the three unchanged postcard stops plus two bonus landmarks surfaced in-game with **subtle discovery pins**, **hollow minimap diamonds** and a home card note (“5 hand-modelled landmarks in this city · 2 bonus icons to spot en route”). Postcard routing, delivery, passport stamps and scoring are unchanged.
- Clear-zone tuning from visual review: a stray 57×31 m generic block was removed from the middle of Trafalgar Square; all buildings ringing Trevi’s small piazza were cleared so the fountain faces an open square; Notre-Dame gained a stone island quay + lawn strips and a clear bank; Chinatown’s OSM shophouse rows were cleared under the new lane and its lane facades were flipped to face the lane; Marina Bay Sands’ ellipse now covers the mis-tagged 180 m tower that clipped the right-hand tower; Gardens by the Bay’s clear zone was widened to `[118, 96]` so the misplaced generic towers inside the Supertree grove are actually hidden (previously only a 40 m circle was cleared); and St Mary’s Cathedral’s clear zone was widened to `[56, 62]` so the block overlapping its rear apse is removed.

### 3.2 Street furniture and city personality

`src/game/streetFurniture.ts` (new, deterministic, ~35–100 ms build) adds **4–6 draw calls** and 57k–67k triangles per city:

- **Traffic signals at real intersections.** Because clipped OSM roads rarely share graph nodes (NYC had only 8 degree-≥3 nodes), intersections are found geometrically from segment crossings. Up to ~260 poles per city are placed at 95–128 intersections, each with a tapered pole, mast arm, hanging 3-lens head with visor/backplate, lit red or green lens, dark unlit lenses, pedestrian signal box with walk/hand icon, and two perpendicular street-name blades. Phases are deterministic set-dressing (traffic AI does not obey them yet).
- **Street-name blades from real OSM names** on a 2048² runtime canvas atlas (8×32 cells, auto-shrink and safe abbreviation), styled per city: NYC green/white, London black/white, Paris blue/green, Rome marble, Tokyo blue, Sydney white/navy, Cape Town/Rio blue, Reykjavik white/navy, Singapore green.
- **City-specific pavement props:**
  - New York — 4 subway entrances with glowing globe lamps, 8 orange/white steam stacks with steam cones, 6 USPS boxes, 8 hydrants, 10 litter baskets, 2 newsstand kiosks.
  - Paris — 5 Morris advertising columns, 6 café terraces with parasols/tables/chairs, 4 Wallace fountains, 12 bollards, 4 pharmacie signs with glowing green crosses.
  - London — 5 K6 red phone boxes, 5 pillar post boxes, 5 bus-stop flags, 8 traffic cones.
  - Tokyo — 14 lit vending machines, 10 vertical backlit neon blades (ラーメン, カフェ, 居酒屋, 寿司, 焼肉, 薬, 本, 酒, 定食, 喫茶), 10 cones, 4 bicycle racks.
  - Sydney — 5 glass bus shelters, 8 parking signs, 8 eucalyptus planters, 8 bins.
  - Rio — 14 colourful bollards, 6 mosaic benches, 6 palm planters, 4 juice kiosks, 8 bins.
  - Reykjavík — 12 coloured bollards, 6 geothermal vent pipes with steam, 4 pylsa/hot-dog carts, 6 benches.
  - Cape Town — 14 Bo-Kaap bollards, 6 benches, 5 vendor stalls with parasols, 3 Table Mountain trail signs, 8 bins.
  - Rome — 12 travertine bollards, 5 nasoni drinking fountains with trickle, 5 café terraces, 3 edicola kiosks.
  - Singapore — 4 bus shelters, 10 tropical planters, 8 bins, 10 rainbow bollards.
- Props sit 0.3–1.2 m behind kerbs, avoid buildings/carriageways/water/trees/other furniture, and have no collision volumes.

### 3.3 Facade, palette and atmosphere pass

- **`city3d.ts` facade shader:** a second, stronger distance-LOD collapses detailed window frames/mullions/sills into a simply-antialiased soft window grid once a bay drops below a few pixels; per-pane tint jitter, blinds, blinds’ effect on glass colour and shop-display noise fade with the same LOD factor. This removed the “labyrinth glyph” look on distant towers. Brick/ashlar joints were softened, bright mortar/grout reduced, `uBump` trimmed 1.35 → 1.15, and per-road pavement height staggering stops corner z-fighting.
- **Storefronts:** random pixel-letter blocks were replaced by one line of chunky word-like lettering on a muted fascia; the sign palette now comes per city from `arch.shopSigns` via new uniforms (`uShopA–D`); only ~44% of shop bays carry an awning instead of all of them; grilles are rarer; stripe/two-tone colours are less saturated.
- **New York palette:** muted brick set, more stone/ribbon/glass, rebalanced `lowMix`/`tallMix`, slightly calmer shop signs.
- **Theme:** clear-day fog density cut from 0.00112 → 0.00072 with a bluer fog colour, richer blue zenith/mid sky, sun intensity 3.15 → 3.40, hemi 0.86 → 0.82, exposure 1.0 → 1.02; partly-cloudy haze trimmed similarly. Night/rain/snow/fog/thunder themes remain coherent and unchanged.
- **Debug/photo-mode tools** (only active with `?debug=1`): `setFreeCamera`, `clearFreeCamera`, `frameStats`, `landmarks`, `landmarkRegistry`. These drove the 50-shot audit and are useful for future visual regressions.

### 3.4 Optimisation

- **Hero car (`carModel.ts`):** static chassis parts are merged by material into 9 meshes (+ plate); each wheel merges from ~13 meshes to 3, with one shared wheel geometry reused across all four wheels. Result: **153 → 23 meshes** under `worlddrive-car`; `BuiltCar` API and all runtime material references are unchanged.
- **Trees (`city3d.ts`):** leaf crown cards reduced from **104 to 46** per tree with larger cards for the same apparent volume; trunk count and look unchanged.
- **Street lamps:** 10-sided shafts became **6-sided** (open-ended where hidden), decorative collar/torus replaced by a simple bracket, spacing widened 29 → 35 m on major roads and the cap reduced 3,400 → **2,600**.
- **Renderer instrumentation:** `renderer.info.autoReset = false` with an explicit reset per frame so post-processing passes are counted honestly; free-camera guards stop route ribbons and beacons leaking into photos.
- **Controlled before/after check (same headless setup, before the new furniture/landmark buckets):** hero car 153 → 23 meshes; renderer geometries 139 → 74; draw calls 510 → 240; frame triangles 5.50 M → 4.23 M. Adding the 50 landmarks and the merged street-furniture layer brings the final full-feature frame to **267–289 draw calls** and **3.51–5.89 M triangles** across the ten cities, still running at 159–165 fps on the RTX 4060 (see §6).

---

## 4. The 50-landmark comparison

Legend: **SV** = official Google Street View; **PS** = Google photo sphere. Every “WorldDrive after” image was captured in-engine from the final build. Paired contact sheets are embedded under each city (click the image for the full-resolution file under `docs/compare/sheets/`).

### 4.1 New York — [paired sheet](compare/sheets/new-york.jpg)

![New York — Street View vs WorldDrive](compare/sheets/new-york.jpg)

| # | Landmark (reference) | What the Street View / panorama shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 01 | Times Square (SV, supplied pano) | Canyon of tall walls wrapped in saturated LED billboards, One Times Square slab stacked with vertical signs, yellow cabs, crowds | Billboard monoliths with 14 reusable screen designs, One Times Square stack + New Year ball, red TKTS steps, Broadway marquee, “TIMES SQUARE” gateway, emissive nodes | Reads as a billboard district; screens sit on separate dark towers instead of wrapping whole facades, and the bowtie/plaza geometry is approximate |
| 02 | Grand Central Terminal (SV, lower facade) | Beaux-Arts limestone, rusticated base, three great arched windows with dark metal mullions, carved stone, bronze eagle/statues, clock above | 95 m-wide terminal: three colossal arch windows with fan glazing, paired pilasters, cornice/attic/balustrade, clock, plaque, winged Mercury group, four flags, copper roof, lamped forecourt | Plaque/clock/arches read clearly; sculpture is stylized and the official reference frames only the lower facade, so the roofline was compared from general knowledge |
| 03 | Empire State Building (SV, looking up from 5th Ave) | Limestone Art Deco shaft with vertical piers, stepped setbacks, mooring mast/antenna to ~443 m, bronze entrance portals, “EMPIRE STATE” canopy | Five-step tower over a 125×60 m podium, ~443 m total, dense window grids, metal spandrels/corner fins, 34th St portals + Fifth Ave marquee, mast and antenna | Strong silhouette; window panes read a little too bright/uniform by day and bronze reliefs/canopy lettering are simplified |
| 04 | Chrysler Building (SV) | Grey-white brick shaft, dark spandrel bands, seven-tier stainless sunburst crown, eagle gargoyles, needle spire to 319 m | Stepped shaft with vertical window strips, seven sunburst steel arches, corner eagle accents, needle, ground-floor sign | Crown is the recognisable showpiece; shaft is brighter than reality and eagle gargoyles are only hinted |
| 05 | New York Public Library (SV) | White marble Beaux-Arts facade, three arched portals behind Corinthian columns, attic frieze, two marble lions on plinths, crowds | Marble main facade with three arched bronze portals, paired columns, attic plaque, balustrade, green roof/dome, two monumental reclining marble lions (layered manes, heads with muzzles/ears/eyes, forelegs, paws, tails) on stepped inscribed plinths, lamps and steps | Lions now read clearly as Patience and Fortitude from the audit camera; faces and manes are faceted marble approximations and there are no crowds or carved frieze relief |

### 4.2 Paris — [paired sheet](compare/sheets/paris.jpg)

![Paris — Street View vs WorldDrive](compare/sheets/paris.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 06 | Notre-Dame Cathedral (SV) | Pale limestone Gothic west front, twin towers, Gallery of Kings, deep portals, rose window, flying buttresses, lead roofs and slender spire | Twin crenellated towers with pinnacles, three portals, rose window, stained-glass clerestory, two tiers of flying buttresses, gabled nave, apse chapels, 96 m flèche; new stone island quay, lawns and parvis | Reads immediately; sculpture/portal carvings simplified, the island slab is an explicit fix for the coarse OSM river polygon |
| 07 | The Louvre (SV, Cour Napoléon) | Cream palace wings with slate roofs and dormers, Pavillon Sully dome, I. M. Pei glass pyramid on axis with two smaller pyramids and reflecting pools | U-shaped three-wing palace, pavilions, Sully dome, slate roofs, arched bays, central and twin smaller glass pyramids, water moats, triangular reflecting pools, fountain jets, signs | Pyramid/courtyard read clearly from the west; roofs are very massed, classical ornament is flat and the palace is simplified |
| 08 | Musée d'Orsay (SV) | Beaux-Arts railway station facade, giant arched window, two large round clocks, glass canopy, carved stonework and flags | Cream facade with great glazed arch, two large lit clocks on drum pavilions, arched bays, glass-roof hint behind, flags, signs | Strong match of massing/iconic clocks; stone ornament is restrained and the vaulted interior is not modelled |
| 09 | Sainte-Chapelle (SV; chapel hidden by Palais de Justice frontage) | Official view shows the grey Palais de Justice stone frontage, trees, bikes and pedestrians; the chapel’s spire is hidden behind the roofline | Rayonnant chapel with steep slate roof, 75 m flèche, rose window, tall jewel-coloured lancets, pinnacled buttresses, portal and island terrace | Model captures the chapel the Street View cannot show; missing context is the Palais de Justice courtyard |
| 10 | Centre Pompidou (SV) | Glass/steel cuboid with exposed blue air ducts, green water pipes, yellow electrics, red circulation tubes, diagonal escalator tube, white gerberettes, open plaza | White structural grid + glass volume, colour-coded tubes, diagonal glazed escalator, roof vents/antenna, Stravinsky-style fountain discs, plaza, “CENTRE POMPIDOU” sign | Strong colour/mechanical read; pipes are chunkier, interior and kinetic sculptures are simplified |

### 4.3 London — [paired sheet](compare/sheets/london.jpg)

![London — Street View vs WorldDrive](compare/sheets/london.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 11 | Big Ben / Elizabeth Tower (SV) | Golden-grey Gothic Revival tower beside the Palace of Westminster: clock stage with four white dials, louvred belfry, steep roof and pinnacles | 96 m tower with Gothic panelled shaft, four lit clock faces, belfry, corner pinnacles/turrets, steep slate spire and gold finial, low Palace wing | Very recognisable; stone is a little warmer/yellower than reality and tracery is simplified |
| 12 | London Eye (PS) | White steel observation wheel across the Thames, 32 glass capsules, slim A-frame and backstays, County Hall and Jubilee Gardens | 135 m wheel (centre ~70 m), 36-segment blue-LED rim, 32 spokes and pods, A-frame/backstays, boarding platform, terminal, sign | Wheel/pods read clearly; capsules are small metallic pods rather than oval glass capsules, and a nearby block crowds the left foreground |
| 13 | Buckingham Palace (SV) | Portland-stone east front with central columned portico and pediment, flag, long balustraded wings, gates, Queen Victoria Memorial with gold Victory, fountains | 105 m palace with Corinthian portico, pediment, flag, wings and balustrade, wrought-iron gates/railings, white memorial with gilded winged Victory, two fountains, lawn and lamps | Good massing and memorial; royal standard colours are approximate and gate/rail ironwork is simple |
| 14 | Westminster Abbey (SV) | Grey-cream Gothic church, tall windows with tracery, flying buttresses, twin west towers with pinnacles, north transept rose window, trees/lawn | Twin 69 m battlemented west towers with spires, rose windows, blue/red stained-glass lancets, buttresses, transepts, gabled nave, lamps, sign | Instantly readable; stone is lighter and the reference’s plane-tree/lawn framing is not reproduced |
| 15 | Trafalgar Square (SV) | Nelson’s Column on a square pedestal, four bronze lions, two circular fountains, black lamp standards, broad stone paving, National Gallery backdrop | 52 m granite Corinthian column with Nelson statue, four bronze lions, two lit/turquoise fountains, stone terrace, lamposts, bollards and sign; errant OSM building removed from square | Major improvement over the blocked square; lions are stylised and the National Gallery remains a generic block |

### 4.4 Tokyo — [paired sheet](compare/sheets/tokyo.jpg)

![Tokyo — Street View vs WorldDrive](compare/sheets/tokyo.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 16 | Tokyo Station (SV) | 300 m red-brick Marunouchi building, white stone bands, three storeys of windows, central and two end domes, stone plaza | 300 m red-brick front with white banding, three-storey arched window rhythm, central octagonal dome + two end domes, gabled bays, plaza | Strong match of colour, length and domes; dome and entry ornament is simplified |
| 17 | Mitsubishi Ichigokan Museum (SV) | 1894 red-brick two-storey museum, white stone bands, arched windows, low slate roof with dormers, black fence, trees | Symmetric red/white brick museum, arched windows, central gable and pediment, slate roof with dormers, chimneys, fence, lamps, sign | Clean, recognisable match; lacks dense street trees and visitors |
| 18 | Kabukiza Theatre (SV) | White plaster Kabuki theatre under layered grey tile roofs with curved eaves, red lanterns, ornate entrance gable; tall glass tower rises behind | Tiered white theatre with sweeping dark tiled roofs, karahafu-style gable, vermilion posts, emissive red lanterns, vertical 歌舞伎座 blade sign and beige/grey high-rise behind | Distinctive; roof curvature/ridge ornaments are approximated and the tower is simpler |
| 19 | Imperial Palace / Nijubashi (PS) | Dark moat, massive sloped stone walls, stone bridge, clipped pines, lawns, white corner turrets | Double-arch stone bridge with balustrade and lantern posts, sloped Edo walls, white tiled turrets, dobei wall, blocky pines, lawns and sign | Rich, readable moat scene; pines are stylised and the photo-sphere reference only shows the bridge small at far left |
| 20 | Ginza Wako (PS; tower top cropped) | Curved beige stone corner store, ground-floor display windows, clock tower with copper-green dome above the Ginza crossing | Beige stone corner block with rounded corner, display windows, pilasters, clock faces, copper-green dome and finial, illuminated shopfront and signs | Clock tower is now complete and lit; reference crops it, and neighbouring curtain-wall blocks sit tight around the site |

### 4.5 Sydney — [paired sheet](compare/sheets/sydney.jpg)

![Sydney — Street View vs WorldDrive](compare/sheets/sydney.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 21 | Sydney Opera House (SV) | Two clusters of white/cream precast sail shells with ribbed tile surfaces, dark glass foyers beneath, red-brown granite podium/concourse, Harbour Bridge behind | Rebuilt broad, double-sided interlocking white sail shells in two main groups, dark glazing and mullions under the sails, red-brown podium with broad steps, forecourt, sign | Reads unmistakably as the Opera House; shells are still more feather-like and fewer than the real 14-shell scheme, without crowds/boats |
| 22 | Sydney Harbour Bridge (SV) | Massive granite pylons, steel through-arch, lattice trusses and cross-bracing, hangers, road deck over the harbour | 490 m steel arch with twin tube ribs, cross-bracing, hangers, deck plate, lane markings, four sandstone pylons with stepped caps, flags, sign; rotated/shifted onto the real OSM road corridor | Strong silhouette; pylons are simplified, and deck sits at game road level (cars drive through) rather than 49 m above water |
| 23 | Sydney Tower Eye (SV) | Slender grey concrete shaft rising from CBD, golden-brown cylindrical turret with window bands, observation deck, spire, CBD skyline | 309 m tower: low podium, slender shaft with service bands, golden turret drum + glass bands, neck, gold cone and needle, Australian flag | Very recognisable skyline marker; turret is stylised and the base is partly hidden by surrounding buildings |
| 24 | Queen Victoria Building (SV) | 190 m Romanesque sandstone arcade along George Street: arched bays, columns, balustrades, copper-green central dome, smaller domes, clocks | 175 m sandstone arcade with 28 arched bays, pilasters, balustrades, central copper dome with clock, end domes, sign | Domes/arches read well; foreground roofs still intrude in the audit camera and the QVB’s hanging clock/royal arms are not modelled |
| 25 | St Mary’s Cathedral (SV) | Honey sandstone Gothic cathedral, twin spires with crosses, central gable and rose window, deep portals, flying buttresses, trees | Cruciform sandstone cathedral with twin 75 m spired towers, tracery, rose window, jewel-coloured lancets, flying buttresses, gabled portals, steps and sign; rear apse clear of neighbouring blocks after the clear zone was widened to 56×62 m | Strong match; sandstone is slightly more saturated, ornament is simplified, and the hidden rear block’s OSM collision footprint remains by design like other cleared landmark sites |

### 4.6 Rio de Janeiro — [paired sheet](compare/sheets/rio.jpg)

![Rio de Janeiro — Street View vs WorldDrive](compare/sheets/rio.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 26 | Copacabana Palace (SV) | White 1920s hotel with regular shuttered windows, iron balconies, central pediment, rooftop sign, ground arcade, palms and Avenida Atlântica | White 8-storey hotel with arcaded base, shuttered windows/balconies, central pediment, rooftop sign frame, entrance canopy, flags, palms, windows facing the sea | Clean white landmark; facade is flatter, rooftop pool/penthouse detail is light and it reads slightly shorter than the real building |
| 27 | Forte de Copacabana (SV) | Low whitewashed coastal fort, curved stone sea wall, white lighthouse, red-tile pitched roofs, cannons, palm trees, ocean frontage | Curved white rampart fort with cannons, lighthouse with blue band, white museum blocks with red-tile roofs, flagpoles, palms, access ramp and sign | Excellent fort read; railings/embrasures are simplified and the surrounding green boundary belt stands in for ocean |
| 28 | Arpoador (SV) | Granite headland with low green vegetation, wooden sunset viewpoint deck, ocean horizon, beachgoers | Timber viewing deck with railings, small kiosk, sign, surfboard rack, palms, layered faceted granite headland (stacked low-poly strata, partly buried shelves, leaning peaks and loose stones), restinga shrubs and coastal grass tufts | Faceted stratified rock outcrops replace the smooth egg boulders and read as a low-poly granite headland; planting is still stylised and there is no visible ocean or crowd |
| 29 | Copacabana Beach Promenade (SV) | Iconic black-and-white wave mosaic sidewalk, palms, thatched kiosks, red bins, beach umbrellas, sand and surf | 150 m wave-mosaic promenade with 3 kiosks, 6 palms, colourful umbrellas/tables, volleyball net, shower post, “COPACABANA” sign | Mosaic/kiosk language reads; strip sits somewhat isolated inside the broad sand field, with no surf line or avenue wall in the audit angle |
| 30 | Ipanema Beach (SV; reference is 565 m from old anchor) | Long crescent of pale sand with white surf, scattered umbrellas, white apartment wall along Avenida Vieira Souto, Two Brothers peaks | Promenade with diagonal ripple + concentric sun mosaic, 3 kiosks, 8 surfboards, 3 palms, umbrellas, shower post, “GAROTA DE IPANEMA” sign; moved to an open sand spot at (-1190, 530) with ~40 m building clearance | Recognisable beach/promenade vignette after relocation; lacks the surf line, mountain backdrop and dense apartment wall composition of the reference |

### 4.7 Reykjavík — [paired sheet](compare/sheets/reykjavik.jpg)

![Reykjavík — Street View vs WorldDrive](compare/sheets/reykjavik.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 31 | Harpa Concert Hall (SV) | Dark geometric basalt/steel volume with projecting corners, entire facade a honeycomb of green, blue, gold, red-tinted glass reflecting the sky, wide pale plaza | Stacked dark glass volumes with honeycombed emissive/gloss hexagon panels in amber, turquoise, emerald, cobalt, violet, magenta and white, entrance sign and apron | Signature colour honeycomb reads; block stacking replaces the real faceted crystal geometry and harbour reflections are missing |
| 32 | Sun Voyager / Sólfar (PS) | Skeletal stainless-steel dreamboat with rising pointed bow, ribs, oars and spine on a low granite plinth beside a wet promenade and bay | Steel tube hull rails, ~10 sweeping ribs/struts, horned crossbeams and raised bow on a low two-step plinth with small sign | Elegant and recognisable; bow is less soaring, no water/bay around it, and the promenade is generic grey paving |
| 33 | Hallgrímskirkja (SV) | White-grey concrete Expressionist church with stepped basalt-column wings cascading to a 74.5 m central tower, clock, Leif Erikson statue, broad plaza | Stepped concrete fins on both sides of the nave, central tower with clock faces, pointed crown/pinnacles, portal, statue, steps, plaque | One of the strongest matches in the set; concrete weathering and fine window detail are simplified |
| 34 | Tjörnin & City Hall (SV) | Calm lake with green banks, old lamp, bridge, low white City Hall across the water, ducks/swans, residential skyline | Lake-wide footbridge, fountain jet, swans, reeds, shoreline City Hall complex with sign and plaza, surrounding colourful low-rise city | Scene reads well from the drone camera; City Hall massing is approximate and the foreground bank is sparse |
| 35 | Alþingi (SV; photo sphere) | Dark grey basalt two-storey parliament with arched windows, pediment, low-pitched roof and small dome, Austurvöllur square with statue, lawn and bollards | Pale stone parliament with columned central portico, pediment, arched/rectangular windows, dark roof, green cupola, flags, statue, steps, signs | Accurate massing; stone is much paler than the real dark basalt and ornament is simplified |

### 4.8 Cape Town — [paired sheet](compare/sheets/cape-town.jpg)

![Cape Town — Street View vs WorldDrive](compare/sheets/cape-town.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 36 | Bo-Kaap (SV) | Steep cobbled street lined with vivid pink, lime, orange, yellow and purple single/double-storey houses, white window frames, stoops, minaret, Signal Hill backdrop | Row of eight-plus candy-coloured gabled houses on both sides of a lane with tile roofs, pitched dormers, shuttered rear windows, rear gable owl windows, corner quoins, two-step stoeps, lanterns, minaret with green dome, “BO-KAAP” sign and a detailed cobbled lane with drainage channel and kerb setts | Colour/minaret identity is clear; houses remain blockier than real Cape Dutch terraces, the audit camera is partly framed by a brick neighbour, and the richer lane/cobble detail mainly shows at street level |
| 37 | Castle of Good Hope (SV) | Low grey-brown stone fort walls, big palms, cannon, Table Mountain behind | Five-pointed star fort with sloped ochre walls, basalt base, gate with clock tower, white Cape Dutch buildings with red roofs, flag, cannons, moat apron | Excellent from the air; walls are cleaner/yellower than the weathered stone and the cleared surroundings read as empty lawn |
| 38 | Company’s Garden (SV) | Lush shaded garden with giant old trees, gravel paths, hydrangeas, palms, statues, dappled light | Green garden with fish pond, Victorian bandstand, glasshouse, sundial, rose beds, hydrangea beds, hedges, pergola and rose arbour, paths, lamps, statue and sign, plus an avenue of six giant broad-crowned old trees and seven medium avenue trees with shade beds over the pond, bandstand and walks | The tree avenue now gives real dark-green canopy cover and a shaded-garden read; canopies are faceted low-poly masses and the garden is still more open than the enclosed tree cathedral in the reference |
| 39 | Cape Town City Hall (SV) | Edwardian Baroque honey sandstone hall with rich carved portico, tall central clock tower, copper dome, palms and buses outside | Symmetric sandstone hall with central portico, pediment, clock tower with four faces and green dome, flags, steps, lamps, sign | Good landmark read; carving detail, palms and busy street context are lighter |
| 40 | St George’s Cathedral (SV) | Warm honey sandstone Gothic Revival cathedral with deep moulded arches, heavy buttresses, crenellated parapets, tall traceried lancets | Cruciform sandstone cathedral with central tower and tall slate spire, rose window, jewel-coloured lancets, buttresses, recessed portal, sign | Strong Gothic character; spire is more dominant than in the reference angle and ornament is simplified |

### 4.9 Rome — [paired sheet](compare/sheets/rome.jpg)

![Rome — Street View vs WorldDrive](compare/sheets/rome.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 41 | Colosseum (SV) | Elliptical travertine amphitheatre, three arcade tiers plus attic, broken south outer ring, pockmarked weathered stone, crowds | 188×156 m ellipse, four tiers with 52 arched bays, engaged pilasters/columns, attic windows, ruined open section, radial inner walls, arena floor, sign | Outstanding silhouette and tier rhythm; travertine is clean and uniform, with no pockmarks/patches and a less irregular ruin edge |
| 42 | Pantheon (PS) | Grey granite Corinthian portico with triangular pediment and inscription, brick rotunda, lead dome, obelisk/fountain and busy piazza | 34 m portico with 16 grey granite columns in two rows, pediment with “M·AGRIPPA…” frieze, massive brick rotunda, stepped grey dome, plinth and steps, plus a paved Piazza della Rotonda apron with circular travertine fountain, water jets, central obelisk with gilt cross and edge bollards | Very recognisable; the piazza fountain/obelisk are simplified, weathering is minimal and the fountain is visual-only with no collider |
| 43 | Trevi Fountain (PS, night) | Baroque palace facade with Corinthian pilasters, Oceanus under a shell with tritons and winged sea-horses, rock cascade, turquoise basin, crowds | Travertine triumphal facade with niches, columns, Oceanus/trident, flanking statues and horses on faceted stacked travertine rockwork, wide turquoise basin with glow and coins, cleared piazza | Composition/palette match strongly; human/animal sculpture is still abstract/blobby and the night floodlighting drama is not replicated |
| 44 | Roman Forum (PS; photo sphere shows Imperial Fora esplanade) | Ruined temples, columns, brick walls, umbrella pines, broad archaeological esplanade | Arch of Septimius Severus, Temple of Saturn columns, Temple of Antoninus and Faustina portico, Curia, Vestal ruins, column stumps, Via Sacra slabs, pines/cypress, sign | Individual ruins read; they sit among remaining generic blocks, so the site feels less archaeological than reality |
| 45 | Vittoriano (SV) | Gleaming white Botticino marble monument: giant stair, Altar of the Fatherland, 16-column portico, bronze equestrian Victor Emmanuel II, two propylaea topped by bronze quadrigas, curved colonnades, fountains | White marble massing with wide stairs, gilded Roma/eternal flame, 16-column portico, equestrian statue, flanking propylaea with bronze quadrigas, curved colonnades, fountains, flags, sign | Excellent showpiece from the final street-level camera; quadriga horses are abstract and a neighbouring block still clips the right edge |

### 4.10 Singapore — [paired sheet](compare/sheets/singapore.jpg)

![Singapore — Street View vs WorldDrive](compare/sheets/singapore.jpg)

| # | Landmark (reference) | What the reference shows | WorldDrive after | Match / remaining gap |
| --- | --- | --- | --- | --- |
| 46 | Chinatown (SV) | Pastel two-storey conserved shophouses with louvred shutters, covered five-foot-way arcades, Chinese signs and red lanterns, tiered temple roof, CBD towers behind | 16×2 shophouse lane with pastel facades, arcades and glowing shopfronts, shuttered upper windows, tiled gable roofs, named shop signs, red lantern strings, paifang gateway; Buddha Tooth Relic Temple at its real OSM footprint | Interior lane camera now shows the full shophouse frontage after facade orientation fix; signs/windows are stylised and there is no market crowd; the temple sits ~180 m off the lane shot |
| 47 | Merlion Park (PS, real statue location) | White concrete Merlion (lion head + fish-scaled body) spouting a continuous jet into the bay, stepped granite plaza, bollards, Esplanade domes and skyline | White Merlion with lion head, mane ridges, fins, paws, curved fish body, wave base and plinth, cub, railings, palms, sign, thin water arc; moved +38 m east / −90 m south to the real promenade | Location now matches the real statue rather than the Fullerton Road OSM anchor; statue is chubbier/cartoonish, the slim jet replaced an over-bright beam, and surrounding ground/water is coarse OSM data |
| 48 | Gardens by the Bay (PS) | Towering Supertrees with purple steel trunks, living-wall planting, huge flared steel canopies, elevated OCBC Skyway, lush tropical beds, glass conservatories | 14 Supertrees with open flared steel-lattice trunks (living-wall panels, branching struts, fuchsia bands, warm base rings) and open canopy frames of radial ribs, fuchsia fascia and hanging green planting panels with sky gaps, planted beds, shrubs, flower accents and banana clumps; curved skyway, Flower Dome, Cloud Forest, signage; misplaced generic towers cleared from the grove | Unmistakable Supertree grove with genuine open-frame canopies and far less clutter; the lattice is still low-poly struts rather than dense steel mesh, canopy planting is panels rather than full vertical gardens, and cleared OSM tower footprints retain collision by design |
| 49 | Marina Bay Sands (SV, Bayfront Ave) | Three blue-glass curved/leaning hotel towers with pale fins, boat-shaped cantilevered SkyPark, white podium with trees and sculptural canopy | Three ~200 m blue-glass towers as rounded-corner curved slabs with gentle waist, concave bay-facing face and outward lean, following white fins and corner columns, panes, sky-garden bands, 330 m SkyPark “boat” with 60 m cantilever, pool/garden strips, rooftop sign, low podium | Iconic silhouette reads instantly; towers are curved low-poly slabs rather than the exact faceted leaning profiles, and podium/canopy detail is simpler |
| 50 | Singapore Flyer (SV) | 165 m white observation wheel with 28 glass capsules, white A-frame/backstays, 3-storey terminal, hoarding and trees | 165 m wheel with 28 spokes and blue glass pods, white rim/A-frame/backstays, terminal building with lit glazing, flags, sign, MBS towers behind | Strong match of scale and setting; capsules are small blue spheres rather than large glass ovals and the terminal is simplified |

---

## 5. Cross-cutting findings from the comparison

1. **Silhouettes matter more than facade micro-detail.** The biggest jumps in “that’s the real place” came from correct massing and a few unmistakable cues: the Empire State’s stepped mast, the Chrysler sunburst, the Opera House sails, the Colosseum’s oval tiers, Hallgrímskirkja’s stepped fins, Big Ben’s dials, the MBS SkyPark boat, the Harbour Bridge arch.
2. **Grounding a landmark is half the job.** Several early model shots looked good in isolation but failed in context: the Empire State sat behind its podium, Grand Central was buried under a mis-mapped OSM polygon, Trafalgar Square had a building in the middle, Trevi was hidden behind its piazza, and Chinatown’s facades faced away from the lane. Fixing clear zones, island slabs, facade orientation and audit cameras made the difference between “a model exists” and “the place reads”.
3. **The reference is not always the whole truth.** Google Street View is street-level, often tightly framed or obstructed: it hides Sainte-Chapelle, crops Wako’s clock tower, shows only the base of Grand Central and barely shows Nijubashi bridge. Nine landmarks had no usable street-level official panorama, so the cleanest Google photo sphere was used. These limitations are documented per landmark instead of hidden.
4. **Two real coordinate problems were found and fixed.** The OSM Merlion Park anchor sits ~90 m north-west of the real statue; the model is now anchored to the real promenade statue. The original Ipanema Beach extra point fell inland among buildings; its model now sits on open sand at (-1190, 530) with 40 m clearance.
5. **Procedural cities need LOD hygiene.** The ugliest baseline visuals were not missing assets but aliasing: distant windows turned into maze-like noise and shop signs into pixel static. Collapsing detail into an anti-aliased window grid before it undersamples, and replacing noisy letter blocks with simple fascias, cleaned every street in every city at zero runtime asset cost.

---

## 6. Verification and measurements

All checks run on the final working tree (Chrome 131+ headless, hardware ANGLE/D3D11 on NVIDIA RTX 4060, 1440×900 for benchmarks).

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass, no errors |
| `npm run validate:data` | Pass — all 10 snapshots valid, 3 reachable postcard landmarks each |
| `npm run build` | Pass — 69 modules, JS 1,401.79 kB (gzip 427.11 kB), CSS 57.13 kB, build ~0.36 s |
| Production smoke test (`vite preview`, 10 cities) | **10/10 pass** — each city loads with 5 resolved landmarks (3 postcard + 2 bonus), correct HUD city/target, **0 console/page errors** |
| Landmark audit capture | 50/50 shots captured, 0 console/page errors, 5 landmarks per city |
| Street View references | 50/50 images (> 58 KB each), 41 official SV + 9 photo spheres, 0 failures; 50/50 notes and metadata records |
| Real-keyboard playtest (NYC, high quality) | Manual `W` drive: 0 → 131.2 km/h in 6.41 s, 144.5 m on West 55th Street, on-road, 0 resets. Then real-key autopilot (W/A/S/D only): Times Square postcard delivered at **135.0 s**, **1,524.8 m** driven, **0 resets**, **2,000 style**, HUD advanced to Grand Central Terminal (1.07 km next leg) |
| Hero car batching | 153 → **23 meshes**, 18,992 triangles unchanged, material references valid, paint preview works |
| Controlled before/after render stats | Draw calls **510 → 240**, geometries **139 → 74**, frame triangles **5.50 M → 4.23 M** |
| Final performance benchmark (RTX 4060, high, driving) | See table below: **159.4–165.2 fps**, p95 **6.9–7.6 ms**, 267–289 draw calls, 3.51–5.89 M triangles, 0 errors in all 10 cities |

### Per-city final benchmark (`?quality=high`, 1440×900, real GPU, 3 s sample while accelerating)

| City | Load to playable | FPS | p95 frame | Frame draw calls | Frame triangles (incl. passes) | Landmarks | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- |
| New York | 7.50 s | 159.4 | 7.0 ms | 267 | 4.46 M | 5 | 0 |
| Paris | 6.85 s | 165.1 | 6.9 ms | 275 | 5.89 M | 5 | 0 |
| London | 3.28 s | 160.4 | 7.5 ms | 286 | 4.96 M | 5 | 0 |
| Tokyo | 4.42 s | 165.0 | 7.0 ms | 272 | 4.57 M | 5 | 0 |
| Sydney | 2.66 s | 165.1 | 7.0 ms | 270 | 3.51 M | 5 | 0 |
| Rio de Janeiro | 2.49 s | 165.2 | 6.9 ms | 282 | 3.69 M | 5 | 0 |
| Reykjavík | 2.99 s | 165.1 | 7.2 ms | 289 | 3.69 M | 5 | 0 |
| Cape Town | 3.67 s | 160.4 | 7.6 ms | 288 | 4.51 M | 5 | 0 |
| Rome | 3.12 s | 165.0 | 7.3 ms | 286 | 5.26 M | 5 | 0 |
| Singapore | 3.10 s | 165.0 | 7.0 ms | 280 | 4.34 M | 5 | 0 |

*FPS is effectively capped by the 165 Hz test display; load times include the one-time weather request/fallback and city construction. Draw calls include shadow, GTAO, bloom, grade and output passes, so they are higher than the raw visible-object count.*

### Playtest evidence

| Driving on West 55th Street at 106 km/h | Lane-following on 6th Avenue with postcard pins and bonus objective |
| --- | --- |
| ![West 55th Street driving](compare/gameplay/new-york__driving-55th-st.jpg) | ![6th Avenue traffic](compare/gameplay/new-york__6th-avenue-traffic.jpg) |

![Times Square postcard delivered and target advanced to Grand Central Terminal](compare/gameplay/new-york__times-square-delivered.jpg)

---

## 7. Remaining gaps and recommended next steps

- **Stylised, not photogrammetric.** The 50 landmarks are recognisable hand-authored low-poly models with real scale, massing, palette, signage and signature details, not scanned meshes. Interiors, statues, reliefs, crowds and fine ornament are the main fidelity ceiling.
- **Follow-up polish pass (same day).** Nine models were reworked in `models_a.ts` / `models_b.ts` and the audit shots and paired sheets for New York, Rio, Cape Town, Sydney, Rome and Singapore were regenerated: NYPL’s lions are now monumental reclining marble lions (5,893 tris, was 5,057); Arpoador’s smooth boulders became layered faceted granite outcrops with restinga shrubs and grass tufts (4,153 tris, was 2,570); Company’s Garden gained six giant old avenue trees, seven medium trees, shade beds, hydrangea beds, extra rose beds/hedges and a rose arbour (5,570 tris, was 2,965); Bo-Kaap gained rear windows/shutters, rear owl windows, roof dormers, extra stoop steps, quoins and detailed cobbles (5,655 tris, was 4,761); St Mary’s clear zone was widened to `[56, 62]` to remove the rear-apse overlap; Gardens by the Bay’s Supertrees were rebuilt with open flared lattice trunks and open canopy frames carrying green planting panels and sky gaps, with underplanting, and the grove clear zone widened to `[118, 96]` so the generic towers inside the grove are hidden (6,812 tris, was 4,864); Marina Bay Sands’ stacked box tiers became rounded-corner curved leaning slabs with concave bay faces, following fins and sky-garden bands (4,160 tris, was 4,424); Pantheon gained its paved piazza, fountain and obelisk (2,411 tris, was 1,837); Trevi’s rock cascade became faceted travertine strata (2,678 tris, was 2,942). City landmark totals are now 10.8k–23.5k triangles.
- **What the polish pass deliberately did not change.** Traffic signals remain deterministic set-dressing: the lit lenses are merged into one vertex-coloured glow mesh, so phase cycling would require splitting that batch or a shader change, and ambient traffic still ignores signals. Pavement props still have no collision volumes. Collision still follows real OSM building footprints, so cleared/hidden landmark-zone footprints (including the removed St Mary’s rear block and the cleared Supertree-grove towers off the road network) keep their original colliders by design; no new colliders were invented that could wedge cars.
- **Remaining visual gaps.** NYPL lion faces/manes and Trafalgar/Trevi sculpture are still faceted or abstract; Arpoador has no visible ocean or crowd; Company’s Garden reads lusher but is still more open than the real enclosed canopy; Supertree canopies are open low-poly frames with planting panels rather than dense steel lattices and full vertical gardens; MBS towers approximate the curved leaning slabs with six swept levels; Bo-Kaap’s audit angle is still partly framed by a brick neighbour; Pantheon’s piazza and fountain are simplified; crowds, reliefs and interiors remain outside the low-poly scope.
- **Non-curated buildings remain procedural.** Outside the 50 landmark sites, blocks use the facade shader. Extra landmarks that lack an OSM footprint (e.g. Sun Voyager, Merlion, beach promenades, Trafalgar fountains, the Pantheon piazza fountain) are visual only and rely on existing street collision.
- **Coarse OSM polygons create local quirks.** Paris’s river polygon covers Île de la Cité (now masked by island quays under Notre-Dame and Sainte-Chapelle); Singapore’s Merlion/Fort Canning waterfront is blocky below the model; Rio’s beach/extras needed manual repositioning.
- **Reference gaps.** Google’s street-level coverage does not frame every landmark (notably Sainte-Chapelle and Ginza Wako’s tower top). Where useful, a future pass could add a second elevated or aerial reference per landmark to compare rooflines more fairly.
- **Runtime footgun fixed for future QA:** add `?debug=1` to expose the photo-mode camera, landmark registry and frame stats used by the automated audit; nothing is exposed without that flag.

---

## 8. File map for this audit

```text
docs/realism-audit.md                        this report
docs/compare/streetview/*.jpg                50 Google Maps references
docs/compare/streetview-metadata.json        reference metadata
docs/compare/streetview-notes.json/.md       real-world notes per landmark
docs/compare/streetview-sheets/*.jpg         Street View reference contact sheets
docs/compare/game/*.jpg                      50 in-engine landmark shots + 10 gameplay/start shots
docs/compare/sheets/<city>.jpg               paired Street View vs WorldDrive sheets (embedded above)
docs/compare/gameplay/*.jpg                  real keyboard driving & postcard delivery screenshots
src/game/landmarks/kit.ts                    merged landmark geometry kit + sign atlas
src/game/landmarks/registry.ts               50-landmark registry, clear zones, coordinates
src/game/landmarks/models_a.ts               25 models: New York, Paris, London, Reykjavik, Cape Town
src/game/landmarks/models_b.ts               25 models: Tokyo, Sydney, Rio, Rome, Singapore
src/game/landmarks/index.ts                  resolution, batching, build orchestration
src/game/streetFurniture.ts                  signals, street-name blades and city props
src/game/carModel.ts                         merged hero-car geometry
src/game/city3d.ts                           facade LOD, storefronts, landmark/furniture integration, tree/lamp optimisation
src/game/cityStyle.ts                        New York palette rebalance
src/game/render.ts                           day theme tuning, bonus pins, debug camera, frame stats, disposal
src/game/main.ts                             debug QA helpers, city-card note
index.html / README.md                       public copy and documentation updates
```

*Google Maps / Street View imagery in `docs/compare/` is © Google and is included only as research evidence for this comparison; it is not part of the game build or runtime.*
