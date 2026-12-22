# WorldDrive realism audit 3

**All ten cities loaded with zero console errors.** Of 50 comparison views, only Ginza Wako still needs a camera retreat, down from seven. [Before poses](compare/before3/index.json) and [current poses](compare/game2/index.json) record distances. New York still falls short of the original 148 FPS floor.

## Performance and play

Chrome headless, ANGLE D3D11, RTX 4060, 1440 × 900, fixed high quality, frame limiter and vsync disabled. Hold W for three seconds, then keep driving for 240 animation frame timestamps. Draw and triangle counts are single frame snapshots. Traffic, final position and background GPU load vary between runs.

| City | 0d36d17 FPS | Current FPS | Calls before → after | M triangles before → after |
|---|---:|---:|---:|---:|
| New York | 137.4 | 141.5 | 167 → 156 | 7.27 → 4.53 |
| Paris | 180.2 | 202.0 | 167 → 157 | 6.32 → 3.86 |
| Tokyo | 224.8 | 222.2 | 156 → 154 | 4.72 → 2.98 |

The original range was 148–214 FPS, 154–183 calls and 3.0–6.8 M triangles. All three driving samples stayed below the upper geometry and draw budgets. New York missed the FPS floor in both builds. Tokyo was 2.6 FPS slower than the local baseline. These single runs cannot establish a consistent speedup.

To isolate tree culling, pause after each drive and alternate between the cached visible set and the entire tree population in the order visible, all, all, visible. Allow 45 warm-up frames and measure 360 intervals per sample. Nearby shadow casters stay in the visible set. The table shows both FPS readings and the first triangle count per mode. New York drifted by six submitted instances between visible samples.

| City | All trees FPS | Visible FPS | M triangles all → visible | Calls in both modes |
|---|---:|---:|---:|---:|
| New York | 168.8 / 147.6 | 150.9 / 162.1 | 5.97 → 4.52 | 156 |
| Paris | 188.5 / 193.1 | 245.9 / 194.3 | 5.23 → 3.84 | 156 |
| Tokyo | 221.5 / 221.0 | 299.6 / 228.9 | 4.20 → 2.98 | 153 |

### Earlier test under heavy GPU load

| New York run | FPS | Mean ms | p95 ms | Calls | Triangles |
|---|---:|---:|---:|---:|---:|
| [Prior audit](realism-audit-2.md) | 148 | 6.7 | — | — | — |
| 0d36d17 rebuilt locally | 9.2 | 108.48 | 461.3 | 158 | 7,144,148 |
| Pass 3 with traffic culling | 7.5 | 133.84 | 879.6 | 165 | 5,957,501 |

With QA Chrome closed, NVIDIA reported 99% GPU load and 7,586 of 8,188 MiB in use. A Windows GPU counter attributed 95% to a separate local inference process. These early measurements predate tree culling and cannot isolate the rendering cost of this pass.

### Functional checks

* **Follow-up drives** — The final [Paris keyboard run](compare/details3/paris-drive.jpg) ended 311.9 m from spawn after 35 seconds and reached 61 km/h. New York ended 32.3 m from spawn after 45 seconds and reached 48 km/h before getting stuck in traffic. Both recorded zero resets, console errors and deliveries. These tests cover movement and braking. Delivery completion remains unverified.

* **Keyboard** — Chrome dispatched W/A/S/D events according to route and traffic. The [New York night run](compare/details3/drive.jpg) lasted 40 wall seconds, 8.84 game seconds, reached 41 km/h and ended 49.4 m from spawn with zero resets, zero deliveries and zero console errors. This was a short drive. The initial daytime test reached 66 km/h and also recorded zero resets.
* **Tiers** — Before tree culling, New York in rain at night, 1120 × 700, recorded high 155 calls / 5.68 M triangles, medium 154 / 4.93 M, low 118 / 2.76 M after a one-second wait. All three had zero console errors. The 900 × 600 capture run sampled 135–180 calls across ten starts. A separate Paris startup after the final duct changes reached 219, above the prior 183 ceiling.
* **Build** — typecheck, data validation for ten snapshots and production build passed. JS grew from the supplied 1,562 kB / 491 kB gzip to 1,647.92 kB / 522.19 kB gzip. Vite warns about the 1,600 kB chunk threshold.

## What changed on the road

* **People** — New York high had 96 pavement walkers, 63 standing visitors and 17 strollers. Medium and low had 50 and 30 landmark visitors. A 90-second simulation at spawn recorded no crossings. The two identified crossing routes were about 207 m away. Refocusing the walker simulation at that junction for 1,800 steps of 50 ms produced 46 crossing starts. All 46 had red on the crossed street and green on the parallel street. Peak counts were 26 waiting and 31 crossing. This concentrated test also exposes crowd bunching.
* **Traffic** — In the high tier rain test the renderer submitted seven headlight pool instances. The sum of absolute wheel angles changed from 111.50 to 104.36 radians across two samples. Parked slots use zero phase. Pools are additive road decals and can overlap other surfaces. The [night drive](compare/details3/drive.jpg) shows the rear lamp treatment. The driving test did not inspect every grille or body variant.
* **Reflections** — Compare the paused rainy scene [disabled](compare/details3/reflections-off.jpg) and [enabled](compare/details3/reflections-on.jpg), especially the van at lower left. High quality traces up to 12 depth samples in the atmosphere pass for tagged glass, paint and wet asphalt. Use `?quality=high&ssr=0` to disable. Rays miss off-screen objects and hidden surfaces, with environment lighting retained on misses. Transparent hero glazing is excluded from the opaque depth trace. Camera blur uses the opaque player mask and the flare uses sun visibility. The [moving frame](compare/details3/drive.jpg) is a visual check only. Transparent edges can still smear.
* **Audio** — Monitored a six-second 48 kHz mono capture from the Web Audio output with city ambience, light rain, a pass at 4 m and 18 m/s, then a car horn at 10 m. The passing engine swells and recedes before the two-tone horn. Half-second RMS windows measured −43.7 dBFS at 1 s, −25.1 at 2.5 s and −29.5 at 4 s. Peak absolute sample was 7,879 of 32,767. This isolated check leaves stereo panning and the full engine mix during driving unverified.
* **Water** — [Ipanema shoreline](compare/details3/shore.jpg) shows the foam band, walkers and parasols. Rio high submitted one ocean mesh, one merged props mesh, 392 umbrellas, 459 stationary beach visitors and 81 walkers. The coast follows a radial approximation of repaired sand polygons. The western skyline still extends beyond the mapped beach. The water remains a shallow mesh with animated shading.

## Camera review

Each primary shot uses the supplied heading and pitch at 900 × 600, 67.7° vertical FOV, clear daylight. The eye is 1.7 m above the local ground. A vertical triangle test on building and landmark geometry checks overhead cover above 1.9 m. The camera retreats along the view axis in 4 m increments only for covered points. This approximation can classify an overhang as interior or miss a sculpture. Times Square has no panorama coordinates in the [metadata](compare/streetview-metadata.json) and uses the nearest reachable road node. Three supplementary images retain separate labels.

| View | Retreat before → after | Assessment |
|---|---:|---|
| Grand Central | 28 → 0 m | Model placement. Rotating and shifting the station puts the camera against the stone base. The ironwork remains sparse. |
| Notre-Dame | 56 → 0 m | Model and surrounding extrusions. The adjusted orientation and clearance expose the cathedral side. Gothic carving and railings remain sparse. |
| Orsay | 4 → 0 m | Model. The quay now has arched glazing, doors, piers and iron canopies. [Alternate heading](compare/game2/paris__orsay--extra.jpg) |
| Imperial Palace | 24 → 0 m | Camera test and bank geometry. The bridge deck is low enough to stand on. The planted rampart is visible but still angular. |
| Ginza Wako | 24 → 12 m | Model and mapped point. The repositioned corner still contains the mapped eye. The primary image grazes the wall. [Street view of curved entrance](compare/game2/tokyo__ginza-wako--extra.jpg) |
| Forte de Copacabana | 8 → 0 m | Model. The realigned museum and open forecourt clear the approach. |
| Trevi | 52 → 0 m | Camera. The mapped point is in the fountain and still gives a poor close-up. The [piazza view](compare/game2/rome__trevi--extra.jpg) shows the basin. |
| Queen Victoria Building | 0 → 0 m | The stricter roof test initially required a 12 m retreat. Aligning the arcade to the mapped footprint moved the entrance clear of the eye. |

## Visual review

The Louvre now shows open paving before the pyramid and windows on the west pavilions. A ray through the stray shape above the roofline hit an overlapping generic building at 43.7 m. After widening the clearance, the first hit was 897.8 m away and the roofline is clear. Empire State and Chrysler show tighter window grids, though both bases still lack street detail. Times Square screens now follow actual facade edges. Animated artwork shares the sign atlas. Tower placement and crowd density still differ substantially from the reference.

The Pompidou view now faces blue return ducts and steel braces across an open service apron. The reference has denser pipework and darker glazing. Sydney's arcade has an awning and glazed entries, though the street is nearly empty. The Vittoriano now faces the piazza. Its steps and sculpture still lack the relief visible in the reference.

The shared facade shader affects models using the window helper. Several landmarks still need individual work. The Roman Forum is poorly framed and a tree partly hides the London Eye. Buckingham Palace, the Colosseum and the Sydney Opera House forecourt remain much emptier than their references. Several skylines and waterfront backgrounds are generic.

## All 50 comparisons

The before JPEGs match the 50 tracked images at 0d36d17 by Git blob hash. Each city heading opens its reference and game contact sheet. Before and after use the retreat distances recorded above.

### [New York](compare/sheets2/new-york.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Times Square | [Reference](compare/streetview/new-york__times-square.jpg) | [Before](compare/before3/new-york__times-square.jpg) | [After](compare/game2/new-york__times-square.jpg) |
| Grand Central Terminal | [Reference](compare/streetview/new-york__grand-central.jpg) | [Before](compare/before3/new-york__grand-central.jpg) | [After](compare/game2/new-york__grand-central.jpg) |
| Empire State Building | [Reference](compare/streetview/new-york__empire-state.jpg) | [Before](compare/before3/new-york__empire-state.jpg) | [After](compare/game2/new-york__empire-state.jpg) |
| Chrysler Building | [Reference](compare/streetview/new-york__chrysler-building.jpg) | [Before](compare/before3/new-york__chrysler-building.jpg) | [After](compare/game2/new-york__chrysler-building.jpg) |
| New York Public Library | [Reference](compare/streetview/new-york__nypl.jpg) | [Before](compare/before3/new-york__nypl.jpg) | [After](compare/game2/new-york__nypl.jpg) |

### [Paris](compare/sheets2/paris.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Notre-Dame Cathedral | [Reference](compare/streetview/paris__notre-dame.jpg) | [Before](compare/before3/paris__notre-dame.jpg) | [After](compare/game2/paris__notre-dame.jpg) |
| The Louvre | [Reference](compare/streetview/paris__louvre.jpg) | [Before](compare/before3/paris__louvre.jpg) | [After](compare/game2/paris__louvre.jpg) |
| Musée d'Orsay | [Reference](compare/streetview/paris__orsay.jpg) | [Before](compare/before3/paris__orsay.jpg) | [After](compare/game2/paris__orsay.jpg) |
| Sainte-Chapelle | [Reference](compare/streetview/paris__sainte-chapelle.jpg) | [Before](compare/before3/paris__sainte-chapelle.jpg) | [After](compare/game2/paris__sainte-chapelle.jpg) |
| Centre Pompidou | [Reference](compare/streetview/paris__centre-pompidou.jpg) | [Before](compare/before3/paris__centre-pompidou.jpg) | [After](compare/game2/paris__centre-pompidou.jpg) |

### [London](compare/sheets2/london.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Big Ben | [Reference](compare/streetview/london__big-ben.jpg) | [Before](compare/before3/london__big-ben.jpg) | [After](compare/game2/london__big-ben.jpg) |
| London Eye | [Reference](compare/streetview/london__london-eye.jpg) | [Before](compare/before3/london__london-eye.jpg) | [After](compare/game2/london__london-eye.jpg) |
| Buckingham Palace | [Reference](compare/streetview/london__buckingham.jpg) | [Before](compare/before3/london__buckingham.jpg) | [After](compare/game2/london__buckingham.jpg) |
| Westminster Abbey | [Reference](compare/streetview/london__westminster-abbey.jpg) | [Before](compare/before3/london__westminster-abbey.jpg) | [After](compare/game2/london__westminster-abbey.jpg) |
| Trafalgar Square | [Reference](compare/streetview/london__trafalgar-square.jpg) | [Before](compare/before3/london__trafalgar-square.jpg) | [After](compare/game2/london__trafalgar-square.jpg) |

### [Tokyo](compare/sheets2/tokyo.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Tokyo Station | [Reference](compare/streetview/tokyo__tokyo-station.jpg) | [Before](compare/before3/tokyo__tokyo-station.jpg) | [After](compare/game2/tokyo__tokyo-station.jpg) |
| Mitsubishi Ichigokan Museum | [Reference](compare/streetview/tokyo__ichigokan.jpg) | [Before](compare/before3/tokyo__ichigokan.jpg) | [After](compare/game2/tokyo__ichigokan.jpg) |
| Kabukiza Theatre | [Reference](compare/streetview/tokyo__kabukiza.jpg) | [Before](compare/before3/tokyo__kabukiza.jpg) | [After](compare/game2/tokyo__kabukiza.jpg) |
| Imperial Palace Nijubashi Bridge | [Reference](compare/streetview/tokyo__imperial-palace.jpg) | [Before](compare/before3/tokyo__imperial-palace.jpg) | [After](compare/game2/tokyo__imperial-palace.jpg) |
| Ginza Wako | [Reference](compare/streetview/tokyo__ginza-wako.jpg) | [Before](compare/before3/tokyo__ginza-wako.jpg) | [After](compare/game2/tokyo__ginza-wako.jpg) |

### [Sydney](compare/sheets2/sydney.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Sydney Opera House | [Reference](compare/streetview/sydney__opera-house.jpg) | [Before](compare/before3/sydney__opera-house.jpg) | [After](compare/game2/sydney__opera-house.jpg) |
| Sydney Harbour Bridge | [Reference](compare/streetview/sydney__harbour-bridge.jpg) | [Before](compare/before3/sydney__harbour-bridge.jpg) | [After](compare/game2/sydney__harbour-bridge.jpg) |
| Sydney Tower Eye | [Reference](compare/streetview/sydney__sydney-tower.jpg) | [Before](compare/before3/sydney__sydney-tower.jpg) | [After](compare/game2/sydney__sydney-tower.jpg) |
| Queen Victoria Building | [Reference](compare/streetview/sydney__qvb.jpg) | [Before](compare/before3/sydney__qvb.jpg) | [After](compare/game2/sydney__qvb.jpg) |
| St Mary's Cathedral | [Reference](compare/streetview/sydney__st-marys-cathedral.jpg) | [Before](compare/before3/sydney__st-marys-cathedral.jpg) | [After](compare/game2/sydney__st-marys-cathedral.jpg) |

### [Rio](compare/sheets2/rio.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Copacabana Palace | [Reference](compare/streetview/rio__copacabana-palace.jpg) | [Before](compare/before3/rio__copacabana-palace.jpg) | [After](compare/game2/rio__copacabana-palace.jpg) |
| Forte de Copacabana | [Reference](compare/streetview/rio__forte-copacabana.jpg) | [Before](compare/before3/rio__forte-copacabana.jpg) | [After](compare/game2/rio__forte-copacabana.jpg) |
| Arpoador | [Reference](compare/streetview/rio__arpoador.jpg) | [Before](compare/before3/rio__arpoador.jpg) | [After](compare/game2/rio__arpoador.jpg) |
| Copacabana Beach Promenade | [Reference](compare/streetview/rio__copacabana-beach.jpg) | [Before](compare/before3/rio__copacabana-beach.jpg) | [After](compare/game2/rio__copacabana-beach.jpg) |
| Ipanema Beach | [Reference](compare/streetview/rio__ipanema-beach.jpg) | [Before](compare/before3/rio__ipanema-beach.jpg) | [After](compare/game2/rio__ipanema-beach.jpg) |

### [Reykjavik](compare/sheets2/reykjavik.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Harpa Concert Hall | [Reference](compare/streetview/reykjavik__harpa.jpg) | [Before](compare/before3/reykjavik__harpa.jpg) | [After](compare/game2/reykjavik__harpa.jpg) |
| Sun Voyager | [Reference](compare/streetview/reykjavik__sun-voyager.jpg) | [Before](compare/before3/reykjavik__sun-voyager.jpg) | [After](compare/game2/reykjavik__sun-voyager.jpg) |
| Hallgrímskirkja | [Reference](compare/streetview/reykjavik__hallgrimskirkja.jpg) | [Before](compare/before3/reykjavik__hallgrimskirkja.jpg) | [After](compare/game2/reykjavik__hallgrimskirkja.jpg) |
| Tjörnin & City Hall | [Reference](compare/streetview/reykjavik__tjornin.jpg) | [Before](compare/before3/reykjavik__tjornin.jpg) | [After](compare/game2/reykjavik__tjornin.jpg) |
| Alþingi | [Reference](compare/streetview/reykjavik__althing.jpg) | [Before](compare/before3/reykjavik__althing.jpg) | [After](compare/game2/reykjavik__althing.jpg) |

### [Cape Town](compare/sheets2/cape-town.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Bo-Kaap | [Reference](compare/streetview/cape-town__bo-kaap.jpg) | [Before](compare/before3/cape-town__bo-kaap.jpg) | [After](compare/game2/cape-town__bo-kaap.jpg) |
| Castle of Good Hope | [Reference](compare/streetview/cape-town__castle-good-hope.jpg) | [Before](compare/before3/cape-town__castle-good-hope.jpg) | [After](compare/game2/cape-town__castle-good-hope.jpg) |
| Company's Garden | [Reference](compare/streetview/cape-town__companys-garden.jpg) | [Before](compare/before3/cape-town__companys-garden.jpg) | [After](compare/game2/cape-town__companys-garden.jpg) |
| Cape Town City Hall | [Reference](compare/streetview/cape-town__cape-town-city-hall.jpg) | [Before](compare/before3/cape-town__cape-town-city-hall.jpg) | [After](compare/game2/cape-town__cape-town-city-hall.jpg) |
| St George's Cathedral | [Reference](compare/streetview/cape-town__st-georges-cathedral.jpg) | [Before](compare/before3/cape-town__st-georges-cathedral.jpg) | [After](compare/game2/cape-town__st-georges-cathedral.jpg) |

### [Rome](compare/sheets2/rome.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Colosseum | [Reference](compare/streetview/rome__colosseum.jpg) | [Before](compare/before3/rome__colosseum.jpg) | [After](compare/game2/rome__colosseum.jpg) |
| Pantheon | [Reference](compare/streetview/rome__pantheon.jpg) | [Before](compare/before3/rome__pantheon.jpg) | [After](compare/game2/rome__pantheon.jpg) |
| Trevi Fountain | [Reference](compare/streetview/rome__trevi.jpg) | [Before](compare/before3/rome__trevi.jpg) | [After](compare/game2/rome__trevi.jpg) |
| Roman Forum | [Reference](compare/streetview/rome__roman-forum.jpg) | [Before](compare/before3/rome__roman-forum.jpg) | [After](compare/game2/rome__roman-forum.jpg) |
| Vittoriano | [Reference](compare/streetview/rome__vittoriano.jpg) | [Before](compare/before3/rome__vittoriano.jpg) | [After](compare/game2/rome__vittoriano.jpg) |

### [Singapore](compare/sheets2/singapore.jpg)

| Landmark | Reference | Before | After |
|---|---|---|---|
| Chinatown | [Reference](compare/streetview/singapore__chinatown.jpg) | [Before](compare/before3/singapore__chinatown.jpg) | [After](compare/game2/singapore__chinatown.jpg) |
| Merlion Park | [Reference](compare/streetview/singapore__merlion.jpg) | [Before](compare/before3/singapore__merlion.jpg) | [After](compare/game2/singapore__merlion.jpg) |
| Gardens by the Bay | [Reference](compare/streetview/singapore__gardens-bay.jpg) | [Before](compare/before3/singapore__gardens-bay.jpg) | [After](compare/game2/singapore__gardens-bay.jpg) |
| Marina Bay Sands | [Reference](compare/streetview/singapore__marina-bay-sands.jpg) | [Before](compare/before3/singapore__marina-bay-sands.jpg) | [After](compare/game2/singapore__marina-bay-sands.jpg) |
| Singapore Flyer | [Reference](compare/streetview/singapore__singapore-flyer.jpg) | [Before](compare/before3/singapore__singapore-flyer.jpg) | [After](compare/game2/singapore__singapore-flyer.jpg) |
