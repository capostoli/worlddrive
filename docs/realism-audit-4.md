# WorldDrive realism audit 4

[Open the comparison viewer](compare/pass4.html) locally and drag the divider. The first nine pairs cover street scenes and details. The other 53 compare the [previous pass](realism-audit-3.md) with the same 50 panorama views and three supplementary angles. The [previous](compare/game2/index.json) and [new](compare/game4/index.json) pose records match. The original images remain intact.

## From the driver's seat

| Scene | Before | After | What to look for |
|---|---|---|---|
| Paris | [Street](compare/details4/before-paris.jpg) | [Street](compare/details4/after-paris.jpg) | Crossing stripes, translucent guidance, display counters in the left shop windows |
| New York | [Street](compare/details4/before-new-york.jpg) | [Street](compare/details4/after-new-york.jpg) | Tyre contact on the parked van and the road surface beneath the chevrons |
| New York | [Crossing](compare/details4/before-crossing.jpg) | [Crossing](compare/details4/after-crossing.jpg) | Arm and leg articulation, shorter strides and passing space |
| New York | [Kiosk](compare/details4/before-new-york0.jpg) | [Kiosk](compare/details4/after-new-york0.jpg) | Newsstand publications and counter |
| Sydney | [Shelter](compare/details4/before-sydney0.jpg) | [Shelter](compare/details4/after-sydney0.jpg) | Glazed panels, bench and transit sign |
| New York | [Atlas](compare/details4/before-atlas.png) | [Atlas](compare/details4/after-atlas.png) | Five lettering styles and trade symbols |
| Rio | [Beach](compare/details4/before-rio2.jpg) | [Beach](compare/details4/after-rio2.jpg) | Segmented parasols, reclining seats and figures |
| Rio | [Surf](compare/details4/before-rio3.jpg) | [Surf](compare/details4/after-rio3.jpg) | Breaking crests and patches of foam |
| Sydney | [Harbour](compare/details4/before-sydney1.jpg) | [Harbour](compare/details4/after-sydney1.jpg) | Surface ripples and highlights |

Street captures use the same spawn at 1440 × 900. The detail pairs were captured during the individual changes. Traffic, walkers, HUD time and wave phase vary. The crossing pair uses the same camera during two separate simulations. The fine details of the pedestrians remain stylised.

The route now fades across its width and uses one mesh in place of two. Paint and wear share the remaining road width after parking strips. One-way roads use white dividers, and stop bars only cover approaches. Crossing placement uses the width of the intersecting road. The graph still misses some crossings, including the one in the crowd test. Sun shafts now start each frame from the configured light colour and fade on nearby surfaces. No changes were made to routing or traffic AI.

## Pedestrian stress test

In New York, focus 8 m beside a signalised crossing, distribute 96 walkers nearby and advance 1,800 steps of 50 ms. Check the signals at the instant each crossing starts. Count each pair under 0.5 m once per step. These counts measure sustained crowding and can include repeated observations of the same people.

| Metric | Previous | Current matched run |
|---|---:|---:|
| Crossing starts | 52 | 33 |
| Invalid starts | 0 | 0 |
| Close pairs per step summed over waiting and crossing pedestrians | 34,528 | 0 |
| Close pairs involving a pavement walker, summed over steps | 16,672 | 157 |
| Landmark strollers displaced by more than 1 m | 0 of 17 | 19 of 19 |
| Crowd meshes | 10 | 10 |
| Crowd triangles | 159,274 | 185,234 |

All 33 crossings completed. A second run recorded 29 completions and 197 close pair observations involving a walker. Spacing reduces throughput in this concentrated test. Queued followers still count as walkers. The test does not establish collision-free behaviour throughout the city.

## Performance and verification

All ten cities loaded with zero console errors. High-quality 900 × 600 startup snapshots ranged from 144 to 175 calls and 1.84 to 4.27 million triangles. In the [Paris keyboard drive](compare/details4/drive.jpg), 35 seconds of W/A/S/D input reached 59 km/h and ended 311.5 m from spawn with zero resets, errors or deliveries. Full delivery completion remains untested.

| New York at 1440 × 900, high | FPS | Mean ms | p95 ms | Calls | Triangles |
|---|---:|---:|---:|---:|---:|
| Previous build 283c2e7 | 146.7 | 6.82 | 20.0 | 156 | 4,644,079 |
| Fourth pass 29762f9 | 143.6 | 6.96 | 21.7 | 154 | 4,647,187 |

Chrome headless on the RTX 4060 used ANGLE D3D11 with vsync and frame limiting disabled. Hold W for three seconds, then sample 240 animation timestamps with the key still down. The new sample was 3.1 FPS slower. Both missed the original 148 FPS floor. Traffic varied, with end speeds of 28 and 2 km/h respectively. These are single runs with different scenes, so the difference cannot be attributed to a specific change.

| Rio in rain at night, 1120 × 700 | Calls | Triangles |
|---|---:|---:|
| High | 167 | 2,438,087 |
| Medium | 164 | 2,254,586 |
| Low | 106 | 1,175,156 |

The table uses the second sample after a one-second wait. All tiers reported zero errors. The five high-quality Rio waterfront meshes increased from 83,404 to 228,872 triangles. The beach view sampled 91 calls in both builds. Street furniture in New York stayed at eight draws and increased from 194,568 to 194,736 triangles. Sydney went from seven draws to eight for the glass, and from 117,162 to 117,502 triangles.

Typecheck, data validation and the production build passed. JavaScript grew from 1,647.92 to 1,660.19 kB and from 522.19 to 528.34 kB compressed. Vite still warns about the 1,600 kB chunk threshold.

## Reference sheets

[New York](compare/sheets4/new-york.jpg) · [Paris](compare/sheets4/paris.jpg) · [London](compare/sheets4/london.jpg) · [Tokyo](compare/sheets4/tokyo.jpg) · [Sydney](compare/sheets4/sydney.jpg) · [Rio](compare/sheets4/rio.jpg) · [Reykjavik](compare/sheets4/reykjavik.jpg) · [Cape Town](compare/sheets4/cape-town.jpg) · [Rome](compare/sheets4/rome.jpg) · [Singapore](compare/sheets4/singapore.jpg)

Ginza Wako still requires a 12 m retreat. Times Square retains its nearest-road fallback. The beach remains a procedural approximation, and the skyline beyond Sydney Harbour still lacks depth. No landmark footprints changed in this pass.
