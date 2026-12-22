# WorldDrive realism audit 5

Three passes on top of [audit 4](realism-audit-4.md). In every pair below, the left image is commit `88a8268` and the right image is this work, captured in Chrome from the same spawn or camera at 1440 × 900 (reduced here). Traffic, walkers and the clock vary.

## What was actually wrong

The largest gain came from a bug. The road material sampled the street-lamp light map without binding it, so the sampler fell back to texture unit 0, clashed with the shadow sampler, and the driver rejected **every road draw** with `GL_INVALID_OPERATION`. Players were driving on the bare ground plane, or on lawn where a park polygon ran under a street. Chrome reports this as a console *warning*, and the earlier test scripts only counted errors. In 15 seconds of driving, the old production build logged 257 warnings. The new one logs none.

Other defects found by looking closely:

- Cobbled streets never received texture coordinates, so each one sampled a single texel.
- Leaf cards flipped their shading normal on back faces, which lit half of each crown from the wrong side.
- Ambient occlusion rebuilt positions from texel corners at half resolution and drew dark horizontal bands on flat ground.
- Kerb slivers crossed the carriageway at joints between road segments, and wedges of bare ground opened where segments met at an angle.
- Notre-Dame's two side portals were modelled behind the tower fronts and could not be seen.
- Stone joints narrower than a pixel reached the bump pass and speckled pale facades with black dots.

## Pass 1: light and ground

Asphalt, cobbles, three pavements, concrete and turf are now authored materials with real aggregate, joints and wear. Daylight has a stronger sun-to-sky ratio, less vignette and more contrast. After dark, surfaces keep close to their daytime reflectance, so lamps and headlights do the lighting.

![New York](compare/pass5/nyc-chase.jpg)
![Cape Town](compare/pass5/cape-chase.jpg)
![Tokyo](compare/pass5/tokyo-chase.jpg)
![New York at night in rain](compare/pass5/nyc-night.jpg)
![Tokyo at night](compare/pass5/tokyo-night.jpg)

## Pass 2: vegetation and facades

Trees grow by space colonisation and carry leaf sprays rendered in Blender Cycles: linden, plane, locust, birch and two palms, each with a near and a far version. Leaves move in the wind and glow when backlit. Glass mirrors a procedural street opposite, and each pane is tilted slightly. Walls carry pitting, soot and run-off below the sills.

![Paris street trees](compare/pass5/paris-tree.jpg)
![Rio](compare/pass5/rio-chase.jpg)
![New York at eye level](compare/pass5/nyc-eye.jpg)
![Paris](compare/pass5/paris-chase.jpg)

## Pass 3: people, vehicles and landmarks

Pedestrians are lofted figures with faces, hair, hands, shoes and creased clothing in place of boxes and capsules. The hero car's rear glass no longer shows blocky reflections, and traffic wheel arches are no longer see-through. Notre-Dame has three portals, a colonnade and buttresses on one flush front. The Opera House shells are smooth tile. Invented name billboards were removed from 17 landmarks. Plazas are paved and beach sand has ripples.

![Rome](compare/pass5/rome-chase.jpg)
![Sydney](compare/pass5/sydney-chase.jpg)

| Notre-Dame | Sydney Opera House |
|---|---|
| ![Notre-Dame](compare/pass5/notre-dame.jpg) | ![Opera House](compare/pass5/opera-house.jpg) |

More pairs: [London](compare/pass5/london-chase.jpg) · [Reykjavik](compare/pass5/reykjavik-chase.jpg) · [Singapore](compare/pass5/singapore-chase.jpg) · [New York road surface](compare/pass5/nyc-car.jpg)

## Browser tests

Real key events drove the production build in New York for 60 seconds per browser.

| Browser | Top speed | Resets | GL errors | Console errors and warnings |
|---|---:|---:|---:|---:|
| Chrome 159 | 62 km/h | 0 | 0 | 0 |
| Firefox 162.0.2 | 63 km/h | 0 | 0 | 0 |

[Chrome drive](compare/pass5/chrome-drive.jpg) · [Firefox drive](compare/pass5/firefox-drive.jpg)

All ten cities loaded in Chrome. Snow, fog, thunder and rain, the hood and drone cameras, and the high, medium and low tiers also ran without errors. With the new asset files blocked, the game fell back to its procedural materials and trees. Firefox was also checked in Paris and Rio.

The test autopilot stopped behind traffic within about 75 m in both 60-second drives. Completing all three deliveries was not tested.

## Performance

| New York, high | Previous | Now |
|---|---:|---:|
| Triangles per frame | 4.30 M | 5.42 M |
| Draw calls | 171 | 181 |
| Click to countdown, cold shader cache | 22.5 to 25.3 s | 13.1 to 13.6 s |
| Click to driving, cold shader cache | 27.0 to 29.6 s | 22.6 to 23.2 s |

**Frame rate was not compared reliably.** Another game was using most of the GPU during the later runs. Before that, single 15-second drives with screenshots gave 60.3 FPS for the old build and 64.7 FPS for an intermediate version of this work in Chrome, and 57.5 FPS in Firefox. Load times come from two alternating runs per build and were also taken on a busy machine. Shaders now compile in parallel where the browser supports it. Firefox does not expose that extension and compiles as before.

The download grows by about 6 MB, loaded once and cached.

## Remaining gaps

- Buildings are still extruded footprints with shaded detail, so silhouettes and window depth look flat from very close.
- Faces and hands are simple at arm's length.
- Smaller landmarks received no new modelling.
- The skyline beyond the river remains generic.
- Trees switch detail at 85 m without a cross-fade.
