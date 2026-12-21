# WorldDrive — Street View reference notes (50 landmarks)

Ground-truth Google Maps panorama references for all 50 curated landmarks (10 cities x 5). Images live in `docs/compare/streetview/<city>__<id>.jpg` (900x600 JPEG, no Google UI), rendered contact sheets in `docs/compare/streetview-sheets/sheet-1..5.jpg`, machine-readable metadata in `docs/compare/streetview-metadata.json` and the combined notes (with file/source/heading fields) in `docs/compare/streetview-notes.json`.

**Source mix:** 41 official-street-view, 9 photo-sphere. Official Street View = streetviewpixels-pa `2e0` panos; photo spheres = `lh3.googleusercontent.com` `2e10` 360 photos (used where no clean street-level view exists: bridge/rock/plaza/garden/interior-of-site views).

> Baseline note: `MODELS_A` / `MODELS_B` in `src/game/landmarks/` are currently empty, so every landmark falls back to generic extruded OSM blocks / procedural buildings. Each `worldDriveCurrentGap` line states what a bespoke model would have to add, based on the reference image reviewed.

| # | City | ID | Name | Source | Pano coords | Heading / pitch | File |
|---|---|---|---|---|---|---|---|
| 1 | New York | `times-square` | Times Square | official-street-view | n/a, n/a | 205.92° / 5.9° up | `streetview/new-york__times-square.jpg` |
| 2 | New York | `grand-central` | Grand Central Terminal | official-street-view | 40.7522461, -73.9774175 | 15.1° / 10° up | `streetview/new-york__grand-central.jpg` |
| 3 | New York | `empire-state` | Empire State Building | official-street-view | 40.7480941, -73.9848045 | 298.3° / 42° up | `streetview/new-york__empire-state.jpg` |
| 4 | New York | `chrysler-building` | Chrysler Building | official-street-view | 40.7514636, -73.9760299 | 75° / 45° up | `streetview/new-york__chrysler-building.jpg` |
| 5 | New York | `nypl` | New York Public Library | official-street-view | 40.7528103, -73.9813576 | 301.4° / 6° up | `streetview/new-york__nypl.jpg` |
| 6 | Paris | `notre-dame` | Notre-Dame Cathedral | official-street-view | 48.8531395, 2.350573 | 246.4° / 15° up | `streetview/paris__notre-dame.jpg` |
| 7 | Paris | `louvre` | The Louvre | official-street-view | 48.8614622, 2.3345489 | 87.9° / 8° up | `streetview/paris__louvre.jpg` |
| 8 | Paris | `orsay` | Musée d'Orsay | official-street-view | 48.8600756, 2.3276491 | 258° / 8° up | `streetview/paris__orsay.jpg` |
| 9 | Paris | `sainte-chapelle` | Sainte-Chapelle | official-street-view | 48.8550514, 2.3456748 | 307.4° / 15° up | `streetview/paris__sainte-chapelle.jpg` |
| 10 | Paris | `centre-pompidou` | Centre Pompidou | official-street-view | 48.8603615, 2.3530554 | 287.9° / 12° up | `streetview/paris__centre-pompidou.jpg` |
| 11 | London | `big-ben` | Big Ben | official-street-view | 51.5008918, -0.1230111 | 259.1° / 12° up | `streetview/london__big-ben.jpg` |
| 12 | London | `london-eye` | London Eye | photo-sphere | 51.5008725, -0.1225991 | 36.4° / 8° up | `streetview/london__london-eye.jpg` |
| 13 | London | `buckingham` | Buckingham Palace | official-street-view | 51.5009849, -0.140547 | 263.5° / 6° up | `streetview/london__buckingham.jpg` |
| 14 | London | `westminster-abbey` | Westminster Abbey | official-street-view | 51.5000859, -0.1278335 | 158.1° / 12° up | `streetview/london__westminster-abbey.jpg` |
| 15 | London | `trafalgar-square` | Trafalgar Square | official-street-view | 51.5076218, -0.1275816 | 330° / 8° up | `streetview/london__trafalgar-square.jpg` |
| 16 | Tokyo | `tokyo-station` | Tokyo Station | official-street-view | 35.6815244, 139.7646749 | 107.9° / 12° up | `streetview/tokyo__tokyo-station.jpg` |
| 17 | Tokyo | `ichigokan` | Mitsubishi Ichigokan Museum | official-street-view | 35.6783612, 139.7635331 | 289.8° / 10° up | `streetview/tokyo__ichigokan.jpg` |
| 18 | Tokyo | `kabukiza` | Kabukiza Theatre | official-street-view | 35.6690191, 139.7679595 | 15° / 22° up | `streetview/tokyo__kabukiza.jpg` |
| 19 | Tokyo | `imperial-palace` | Imperial Palace Nijubashi Bridge | photo-sphere | 35.6802109, 139.7536084 | 45° / 0° up | `streetview/tokyo__imperial-palace.jpg` |
| 20 | Tokyo | `ginza-wako` | Ginza Wako | photo-sphere | 35.671735, 139.7650442 | 170° / 28° up | `streetview/tokyo__ginza-wako.jpg` |
| 21 | Sydney | `opera-house` | Sydney Opera House | official-street-view | -33.8589171, 151.213621 | 20° / 20° up | `streetview/sydney__opera-house.jpg` |
| 22 | Sydney | `harbour-bridge` | Sydney Harbour Bridge | official-street-view | -33.8549323, 151.2100712 | 346.4° / 25° up | `streetview/sydney__harbour-bridge.jpg` |
| 23 | Sydney | `sydney-tower` | Sydney Tower Eye | official-street-view | -33.8698497, 151.2113323 | 251.9° / 30° up | `streetview/sydney__sydney-tower.jpg` |
| 24 | Sydney | `qvb` | Queen Victoria Building | official-street-view | -33.8707868, 151.2068137 | 190.5° / 10° up | `streetview/sydney__qvb.jpg` |
| 25 | Sydney | `st-marys-cathedral` | St Mary's Cathedral | official-street-view | -33.8704138, 151.2131618 | 168.6° / 20° up | `streetview/sydney__st-marys-cathedral.jpg` |
| 26 | Rio de Janeiro | `copacabana-palace` | Copacabana Palace | official-street-view | -22.9676857, -43.1783511 | 347.3° / 22° up | `streetview/rio__copacabana-palace.jpg` |
| 27 | Rio de Janeiro | `forte-copacabana` | Forte de Copacabana | official-street-view | -22.986468, -43.1869275 | 85° / 8° up | `streetview/rio__forte-copacabana.jpg` |
| 28 | Rio de Janeiro | `arpoador` | Arpoador | official-street-view | -22.9886207, -43.1923571 | 190° / 6° up | `streetview/rio__arpoador.jpg` |
| 29 | Rio de Janeiro | `copacabana-beach` | Copacabana Beach Promenade | official-street-view | -22.9752178, -43.1871908 | 132.4° / 2° up | `streetview/rio__copacabana-beach.jpg` |
| 30 | Rio de Janeiro | `ipanema-beach` | Ipanema Beach | official-street-view | -22.9877058, -43.1994961 | 265° / 3° up | `streetview/rio__ipanema-beach.jpg` |
| 31 | Reykjavík | `harpa` | Harpa Concert Hall | official-street-view | 64.1495167, -21.9317047 | 330.1° / 15° up | `streetview/reykjavik__harpa.jpg` |
| 32 | Reykjavík | `sun-voyager` | Sun Voyager | photo-sphere | 64.1474549, -21.9226011 | 44.3° / 4° up | `streetview/reykjavik__sun-voyager.jpg` |
| 33 | Reykjavík | `hallgrimskirkja` | Hallgrímskirkja | official-street-view | 64.1420625, -21.928333 | 111.9° / 25° up | `streetview/reykjavik__hallgrimskirkja.jpg` |
| 34 | Reykjavík | `tjornin` | Tjörnin & City Hall | official-street-view | 64.1429717, -21.9419838 | 354.3° / 4° up | `streetview/reykjavik__tjornin.jpg` |
| 35 | Reykjavík | `althing` | Alþingi | official-street-view | 64.1468431, -21.9395943 | 251.3° / 8° up | `streetview/reykjavik__althing.jpg` |
| 36 | Cape Town | `bo-kaap` | Bo-Kaap | official-street-view | -33.9204834, 18.4139051 | 139.1° / 6° up | `streetview/cape-town__bo-kaap.jpg` |
| 37 | Cape Town | `castle-good-hope` | Castle of Good Hope | official-street-view | -33.9247334, 18.4281502 | 201.6° / 12° up | `streetview/cape-town__castle-good-hope.jpg` |
| 38 | Cape Town | `companys-garden` | Company's Garden | official-street-view | -33.9273199, 18.4171521 | 294.6° / 0° up | `streetview/cape-town__companys-garden.jpg` |
| 39 | Cape Town | `cape-town-city-hall` | Cape Town City Hall | official-street-view | -33.9247572, 18.4236661 | 179.9° / 12° up | `streetview/cape-town__cape-town-city-hall.jpg` |
| 40 | Cape Town | `st-georges-cathedral` | St George's Cathedral | official-street-view | -33.9246342, 18.4195903 | 211.3° / 15° up | `streetview/cape-town__st-georges-cathedral.jpg` |
| 41 | Rome | `colosseum` | Colosseum | official-street-view | 41.8892726, 12.4918601 | 21.2° / 15° up | `streetview/rome__colosseum.jpg` |
| 42 | Rome | `pantheon` | Pantheon | photo-sphere | 41.8994755, 12.4768775 | 205° / 10° up | `streetview/rome__pantheon.jpg` |
| 43 | Rome | `trevi` | Trevi Fountain | photo-sphere | 41.9009786, 12.4832805 | 0° / 0° up | `streetview/rome__trevi.jpg` |
| 44 | Rome | `roman-forum` | Roman Forum | photo-sphere | 41.892986, 12.4873965 | 200.3° / 15° up | `streetview/rome__roman-forum.jpg` |
| 45 | Rome | `vittoriano` | Vittoriano | official-street-view | 41.8955276, 12.4822143 | 143° / 18° up | `streetview/rome__vittoriano.jpg` |
| 46 | Singapore | `chinatown` | Chinatown | official-street-view | 1.2816956, 103.8450236 | 217.7° / 4° up | `streetview/singapore__chinatown.jpg` |
| 47 | Singapore | `merlion` | Merlion Park | photo-sphere | 1.2865769, 103.854626 | 350° / 6° up | `streetview/singapore__merlion.jpg` |
| 48 | Singapore | `gardens-bay` | Gardens by the Bay | photo-sphere | 1.2815337, 103.8634583 | 45.5° / 35° up | `streetview/singapore__gardens-bay.jpg` |
| 49 | Singapore | `marina-bay-sands` | Marina Bay Sands | official-street-view | 1.2849489, 103.8608045 | 183.7° / 30° up | `streetview/singapore__marina-bay-sands.jpg` |
| 50 | Singapore | `singapore-flyer` | Singapore Flyer | official-street-view | 1.2895304, 103.8624257 | 99.7° / 20° up | `streetview/singapore__singapore-flyer.jpg` |

## New York (new-york)

### Times Square (`times-square`)

- **Reference:** `streetview/new-york__times-square.jpg` — official-street-view; pano @ n/a, n/a; yaw 205.92°, pitch 5.9° up; n/a m from landmark anchor.
- **Scene:** street-level (official Street View, canonical user-supplied pano)
- **Real features (from the reference):**
  - Canyon of 10-20 storey walls wrapped in giant LED billboards (McDonald's arches, Coca-Cola, Samsung, Broadway show art) in saturated reds, blues, yellows and pinks.
  - Tall slab tower at centre-left (One Times Square) stacked with vertical signs; the street canyon narrows north toward bright blue sky.
  - Dense traffic jam of yellow cabs, black SUVs and white vans filling the roadway; crowds on the sidewalks and red-paved pedestrian plazas.
  - Black steel traffic-signal poles, street signs, dense vertical sign blades and glare at street level.
- **Palette:** #e63946 billboard red · #1d9bf0 LED blue · #ffd23f taxi yellow · #111318 asphalt black · #f4f1de sky white
- **Surrounding:** Midtown Manhattan grid at 7th Ave and Broadway; wall-to-wall towers with retail at grade, no open space, and continuous neon/LED signage.
- **Current WorldDrive gap:** Rendered as generic extruded Manhattan blocks with procedural windows; missing the full-height LED billboard wall, vertical sign stacks, yellow-cab traffic jam and pedestrian plaza that make Times Square instantly recognisable.

### Grand Central Terminal (`grand-central`)

- **Reference:** `streetview/new-york__grand-central.jpg` — official-street-view; pano @ 40.7522461, -73.9774175; yaw 15.1°, pitch 10° up; 46.3 m from landmark anchor.
- **Scene:** street-level close-up (official Street View at the south facade base)
- **Real features (from the reference):**
  - Monumental Beaux-Arts south facade in pale limestone: great round-arched windows with dark metal grid mullions, colossal pilasters and carved stone spandrels.
  - Heavy rusticated stone base along 42nd St / Park Ave with a black iron fence and a bronze eagle statue on a tall pedestal (left).
  - Warm grey-beige stone with greenish window glass and deep cornice shadow above the street-level crop.
  - Interior Main Concourse (seen in the photo sphere resolved at this coordinate): cream marble floor, vaulted ceiling with zodiac mural, tall arched windows and departure boards.
- **Palette:** #cfc6b4 limestone · #8d8a7e stone shadow · #3e4a45 window glass · #2c2a26 iron fence
- **Surrounding:** Foot of Park Ave at 42nd St in Midtown; the upper facade and clock sculpture group sit above this street-level crop, surrounded by office towers and the Park Ave viaduct.
- **Current WorldDrive gap:** Falls back to a generic extruded landmark block; missing the triple-arch Beaux-Arts facade, eagle sculptures, cornice and clock group, and the Main Concourse interior altogether.
- **Reference caveat:** Street-level pano frames only the lower south facade (arched windows, stone base, eagle); the full upper facade needs a wider/longer-lens view.

### Empire State Building (`empire-state`)

- **Reference:** `streetview/new-york__empire-state.jpg` — official-street-view; pano @ 40.7480941, -73.9848045; yaw 298.3°, pitch 42° up; 81.7 m from landmark anchor.
- **Scene:** street-level looking up (official Street View on 5th Ave, pitch 42 deg up)
- **Real features (from the reference):**
  - Limestone Art Deco shaft with strong vertical piers, stepped setbacks and the mooring mast/antenna on top reaching ~443 m.
  - Lower floors: tight window grid, bronze fluted entrance portals and 'EMPIRE STATE' lettering on the metal canopy.
  - Five-storey base with larger storefront glazing and flagpoles; glass curtain-wall neighbours frame both sides.
  - Foreground Big Bus open-top tour bus (maroon/cream) with tourists, street trees and bright blue sky with scattered clouds.
- **Palette:** #c9c2b2 limestone · #8a9499 window grey-blue · #5d7fb0 sky blue · #7a2e2e bus maroon
- **Surrounding:** 5th Ave just south of 34th St at the edge of Koreatown/Herald Square; dense street wall of mid-rise retail and office buildings with buses and taxis.
- **Current WorldDrive gap:** Rendered as a plain extruded high-rise block with generic setbacks/crown; missing the limestone Art Deco piers, the stacked setbacks, the mooring mast and the 'EMPIRE STATE' entrance portals.

### Chrysler Building (`chrysler-building`)

- **Reference:** `streetview/new-york__chrysler-building.jpg` — official-street-view; pano @ 40.7514636, -73.9760299; yaw 75°, pitch 45° up; 59.8 m from landmark anchor.
- **Scene:** street-level looking up (official Street View on 42nd St east of Lexington, pitch 45 deg up)
- **Real features (from the reference):**
  - Grey-white brick shaft with dark glass corner windows and vertical window rows; Art Deco brick patterns catch the light.
  - Stepped Art Deco crown of stacked sunburst arches in stainless steel (Nirosta) with triangular windows, topped by a needle spire.
  - Base in limestone and dark granite with a corner entrance and a US flag on a pole; a modern glass tower rises at left.
  - Masonry office towers hem in the street canyon under a pale overcast-blue sky.
- **Palette:** #d8d6d0 brick white · #6c7680 steel grey · #8a7a6a limestone base · #a9b7c9 sky
- **Surrounding:** 42nd St just east of Lexington Ave and Grand Central; dense Midtown block of masonry and glass towers with taxis and pedestrians.
- **Current WorldDrive gap:** Currently only a generic stepped extrusion with a generic spire; missing the stainless-steel sunburst crown, triangular crown windows, patterned brick shaft and corner entrance.

### New York Public Library (`nypl`)

- **Reference:** `streetview/new-york__nypl.jpg` — official-street-view; pano @ 40.7528103, -73.9813576; yaw 301.4°, pitch 6° up; 83.1 m from landmark anchor.
- **Scene:** street-level (official Street View from 5th Ave at 41st St)
- **Real features (from the reference):**
  - Beaux-Arts marble facade: three great round arches flanked by paired Corinthian columns, attic frieze and sculpted pediment group over the centre bay.
  - Two famous marble lion statues on high plinths flanking the central staircase, with crowds milling around them.
  - Broad stone steps with people sitting and queuing, barriers, a vendor cart and a cyclist in the foreground street.
  - Pale cream marble, greenish weathered accents, green street signs, leafy trees at the edges and tall Midtown glass towers rising behind.
- **Palette:** #e6ddc9 marble cream · #a3977f stone shade · #c9a86a lion stone · #7fa6d8 sky blue
- **Surrounding:** East side of 5th Ave between 40th and 42nd St with Bryant Park behind; busy Midtown avenue with buses, cyclists and pedestrians.
- **Current WorldDrive gap:** Currently just a generic extruded block; missing the triple-arch Beaux-Arts front, the two reclining lion statues, the grand staircase and the low horizontal proportions.

## Paris (paris)

### Notre-Dame Cathedral (`notre-dame`)

- **Reference:** `streetview/paris__notre-dame.jpg` — official-street-view; pano @ 48.8531395, 2.350573; yaw 246.4°, pitch 15° up; 56.2 m from landmark anchor.
- **Scene:** street-level (official Street View along the south flank, sunny)
- **Real features (from the reference):**
  - Soaring Gothic south flank in pale limestone: tall lancet clerestory windows with stained glass, flying buttresses springing over the side aisles.
  - Row of slender stone pinnacles along the buttresses and roofline; weathered grey-white stone catching warm sunlight.
  - Wrought-iron fence with stone posts separating the cathedral from the street, black lantern-style street lamp in the foreground, paving and parked bicycles.
  - Green treetops at the edges and deep blue sky.
- **Palette:** #e3d6bd sunlit limestone · #9b8f7c shaded stone · #3b5a78 stained glass blue · #4a6b3a tree green
- **Surrounding:** Île de la Cité, Rue Massillon beside the parvis and the Seine; medieval island block of stone buildings and plane trees.
- **Current WorldDrive gap:** Currently a generic Gothic-ish extruded block; missing the flying buttresses, pinnacles, tall stained-glass clerestory, rose windows and twin west towers.

### The Louvre (`louvre`)

- **Reference:** `streetview/paris__louvre.jpg` — official-street-view; pano @ 48.8614622, 2.3345489; yaw 87.9°, pitch 8° up; 45.3 m from landmark anchor.
- **Scene:** street-level (official Street View from Place du Carrousel)
- **Real features (from the reference):**
  - Palace wings in warm cream stone with slate mansard roofs, dormers, chimneys, carved pediments and rows of tall French windows; domed Pavillon de l'Horloge on axis.
  - I. M. Pei's glass Pyramide (large central pyramid plus smaller ones) rising from the paved Cour Napoléon and reflecting the sky.
  - Vast pale paving of Place du Carrousel with two ornate black cast-iron lamp posts and tiny pedestrians/cyclist for scale.
  - Low golden sun and hazy white sky washing the stone in soft warm light.
- **Palette:** #e9dcc2 palace stone · #6e7b85 slate roof · #b9cdd9 glass pyramid · #5b5a58 lamp iron
- **Surrounding:** Right-bank Seine palace complex between Rue de Rivoli, the Tuileries and Quai François Mitterrand; open courtyard with low hedges and the Arc de Triomphe du Carrousel nearby.
- **Current WorldDrive gap:** Currently generic extruded blocks around the landmark; missing the U-shaped palace wings with mansard roofs, the glass pyramid, the carved pavilions and the open courtyard composition.

### Musée d'Orsay (`orsay`)

- **Reference:** `streetview/paris__orsay.jpg` — official-street-view; pano @ 48.8600756, 2.3276491; yaw 258°, pitch 8° up; 83.9 m from landmark anchor.
- **Scene:** street-level (official Street View from Quai Valéry Giscard d'Estaing)
- **Real features (from the reference):**
  - Long Beaux-Arts railway-station facade in pale limestone with giant arched windows, paired columns, carved wreaths and a glass-and-iron marquee canopy over the entrance.
  - Tall arched window bays filling the upper storey; sculpted frieze, cornice and statues along the skyline.
  - Temporary grey metal security barriers along the pavement, a white truck and cars on the quay road.
  - Blue sky with soft white clouds.
- **Palette:** #d9cfbe limestone · #8a97a3 glass · #6e7a86 iron/glass canopy · #7da3cf sky blue
- **Surrounding:** Left bank of the Seine on Quai Valéry Giscard d'Estaing; river and booksellers' boxes in front, the Tuileries and Louvre across the water.
- **Current WorldDrive gap:** Currently only a generic extruded block; missing the great railway-station arch windows, the glass entrance canopy, the long sculpted facade and the riverside quay setting.

### Sainte-Chapelle (`sainte-chapelle`)

- **Reference:** `streetview/paris__sainte-chapelle.jpg` — official-street-view; pano @ 48.8550514, 2.3456748; yaw 307.4°, pitch 15° up; 62.7 m from landmark anchor.
- **Scene:** street-level (official Street View on Boulevard du Palais; Palais de Justice exterior context)
- **Real features (from the reference):**
  - Street facade shown is the Palais de Justice: austere grey stone palais with rusticated ground-floor round-arched windows, tall rectangular windows above, iron grilles and slate dormers.
  - Plane trees, pavement benches, parked bikes and a red-and-blue police van at the kerb under an overcast white-grey sky.
  - Sainte-Chapelle itself is hidden inside this courtyard behind the wall: in reality a tiny 13th-century Gothic jewel box with a slender flèche (spire) and 15 huge stained-glass lancet windows rising above the Palais roofline.
  - Interior defining features: vaulted painted lower chapel and an upper chapel whose walls are almost entirely stained glass (1,113 scenes).
- **Palette:** #8f8b82 palais stone grey · #4c5a4e tree green · #55606b slate roof · #c8d0d6 overcast sky
- **Surrounding:** Île de la Cité, Boulevard du Palais between the Palais de Justice wings and the Seine; heavily secured courthouse block with police vans and plane trees.
- **Current WorldDrive gap:** Currently just a generic block; missing the flèche spire, the jewel-like Gothic proportions and especially the wall-of-stained-glass upper chapel and painted lower chapel.
- **Reference caveat:** Weak reference for the chapel itself: the street pano shows only the Palais de Justice wall; the Sainte-Chapelle spire is hidden behind the roofline/trees from this angle and no street pano found frames it.

### Centre Pompidou (`centre-pompidou`)

- **Reference:** `streetview/paris__centre-pompidou.jpg` — official-street-view; pano @ 48.8603615, 2.3530554; yaw 287.9°, pitch 12° up; 48.7 m from landmark anchor.
- **Scene:** street-level (official Street View from Rue Beaubourg)
- **Real features (from the reference):**
  - High-tech 'inside-out' east facade: white tubular steel exoskeleton, huge bright-blue ventilation ducts with round nozzles, green pipes and a glass-enclosed escalator tube climbing diagonally.
  - Five-storey glass-and-steel volume set back behind the pipework; open ground-floor plaza (Place Georges-Pompidou) with a lone pedestrian and stone paving.
  - Blue sky with white clouds reflected in the glass; Haussmann buildings at the edges.
- **Palette:** #f2f2ee white steel · #1f6fd0 Pompidou blue · #7fa7c9 glass · #2f9a72 pipe green
- **Surrounding:** Beaubourg quarter, Rue Beaubourg on the east side of the Centre; dense medieval/Haussmann streets with cafés, the Stravinsky Fountain and IRCAM nearby.
- **Current WorldDrive gap:** Currently a generic extruded block; missing the exposed colour-coded pipework, tubular trusses, exterior escalator tube and transparent glass volume.

## London (london)

### Big Ben (`big-ben`)

- **Reference:** `streetview/london__big-ben.jpg` — official-street-view; pano @ 51.5008918, -0.1230111; yaw 259.1°, pitch 12° up; 110.1 m from landmark anchor.
- **Scene:** street-level (official Street View on Westminster Bridge)
- **Real features (from the reference):**
  - Elizabeth Tower in golden-grey sandstone: tall square Gothic shaft with blind tracery, clock stage with four white opal-glass dials, belfry and steep spire with gilt details and finial.
  - Palace of Westminster range extending left with pinnacles, crocketed turrets and tall Gothic windows.
  - Westminster Bridge roadway with a yellow DHL van, black London cab, cars and pedestrians on the pavement; black lamp posts.
  - Overcast pale grey-white sky; dark-roofed County Hall / St Thomas' block in the right distance.
- **Palette:** #c9a96a Anston sandstone · #8c7a5a weathered stone · #d9d5c9 clock dial · #8f959c overcast sky
- **Surrounding:** Westminster Bridge over the Thames at the north end of the Palace of Westminster, with County Hall / Lambeth on the east bank and the river below.
- **Current WorldDrive gap:** Currently a generic clock-tower extrusion at best; missing the tall Gothic shaft with pinnacles, the four clock dials, belfry and spire, and its pairing with the long Palace of Westminster facade.

### London Eye (`london-eye`)

- **Reference:** `streetview/london__london-eye.jpg` — photo-sphere; pano @ 51.5008725, -0.1225991; yaw 36.4°, pitch 8° up; 341 m from landmark anchor.
- **Scene:** waterfront/photo sphere taken from pedestrian height on Westminster Bridge
- **Real features (from the reference):**
  - White steel observation wheel (135 m) with 32 glass passenger capsules around its rim, slim A-frame legs and tension spokes.
  - Wheel stands on the South Bank beside County Hall (pale classical stone building with dark roof) and Jubilee Gardens.
  - Thames in the foreground with river cruise boats and streaks of wake; white lamp posts on the bridge at right.
  - Blue sky with soft clouds and warm low sun on the horizon; Battersea Power Station chimneys faint at far left.
- **Palette:** #f0f2f4 wheel white · #9fb6cc sky blue · #7d8f8a Thames grey-green · #d6c3a5 County Hall stone
- **Surrounding:** South Bank of the Thames at the north end of Jubilee Gardens, between Westminster Bridge and Hungerford Bridge, with the river in front and County Hall behind.
- **Current WorldDrive gap:** Missing entirely or replaced by a generic roadside object; no wheel rim, capsules, A-frame legs, spokes or riverside placement exist.
- **Reference caveat:** Westminster Bridge official car coverage snapped to this bridge photo sphere; image is clean and postcard-like but labelled photo-sphere.

### Buckingham Palace (`buckingham`)

- **Reference:** `streetview/london__buckingham.jpg` — official-street-view; pano @ 51.5009849, -0.140547; yaw 263.5°, pitch 6° up; 147.1 m from landmark anchor.
- **Scene:** street-level (official Street View at Spur Road / Victoria Memorial)
- **Real features (from the reference):**
  - Neoclassical East Front in pale Bath/Portland stone: giant Corinthian pilasters, pediment over the central bay, balustrade and flag on the roof.
  - Black-and-gold wrought-iron railings and gates with stone piers and lamps; dense crowd of tourists pressed against the gates.
  - Victoria Memorial in white marble in the middle ground (monument with winged figure) and the rounded gravel forecourt.
  - Deep blue sky with bright white clouds; dark green trees framing the left.
- **Palette:** #e3d7bf palace stone · #2c2f33 iron railings · #f1ede4 memorial marble · #3c6fb4 sky blue
- **Surrounding:** The Mall / Spur Road roundabout in front of the palace, with Green Park and St James's Park flanking the Mall and the Victoria Memorial at the centre of the forecourt.
- **Current WorldDrive gap:** Currently a generic palace-sized extruded block; missing the East Front's giant pilasters and pediment, the black-and-gold railings and gates, the Victoria Memorial and the gravel forecourt.

### Westminster Abbey (`westminster-abbey`)

- **Reference:** `streetview/london__westminster-abbey.jpg` — official-street-view; pano @ 51.5000859, -0.1278335; yaw 158.1°, pitch 12° up; 82.3 m from landmark anchor.
- **Scene:** street-level (official Street View from Broad Sanctuary)
- **Real features (from the reference):**
  - North side of the Abbey in pale grey-cream stone: soaring Gothic windows with stone tracery, tall buttresses, pinnacles and a gabled north transept portal.
  - Large mature plane tree dominating the left foreground, black iron railings across a strip of bright green lawn; groups of tourists on the pavement.
  - Weathered stone with dark soot staining in the carving under a bright white-grey sky.
- **Palette:** #cfc8b8 abbey stone · #5e6b52 plane tree green · #6c9a4a lawn green · #3a3c3e iron railing
- **Surrounding:** Broad Sanctuary / Parliament Square at the west end of the Abbey, facing St Margaret's Church and the lawn; busy tourist precinct near the Houses of Parliament.
- **Current WorldDrive gap:** Currently a generic Gothic-ish extruded block; missing the twin western towers, the intricate traceried windows and buttresses, the north transept gable and the railing-and-lawn forecourt.

### Trafalgar Square (`trafalgar-square`)

- **Reference:** `streetview/london__trafalgar-square.jpg` — official-street-view; pano @ 51.5076218, -0.1275816; yaw 330°, pitch 8° up; 58.1 m from landmark anchor.
- **Scene:** street-level (official Street View from the south-east corner at Charing Cross)
- **Real features (from the reference):**
  - Nelson's Column: tall grey granite Corinthian column on a square pedestal with dark bronze relief panels, four bronze lions at the corners and Nelson's statue on the capital (upper shaft cropped).
  - Circular fountains with tiered basins and dark bronze lamp standards; wide pale granite paving with pedestrians crossing.
  - National Gallery across the north terrace: long classical Portland-stone facade with portico columns, central dome and flanking cupolas.
  - Black cast-iron bollards, lamp posts and blue sky with soft clouds.
- **Palette:** #c8c4bb granite paving · #6f7d86 column granite · #2f3336 bronze lions/lamps · #dfd6c2 National Gallery stone
- **Surrounding:** Trafalgar Square's south-east corner at Charing Cross, opening north to the National Gallery, with Whitehall and The Mall radiating from the south-west corner.
- **Current WorldDrive gap:** Currently a generic open square with no bespoke geometry; missing Nelson's Column, the four bronze lions, the tiered fountains, the National Gallery portico and the statues/plinths around the square.

## Tokyo (tokyo)

### Tokyo Station (`tokyo-station`)

- **Reference:** `streetview/tokyo__tokyo-station.jpg` — official-street-view; pano @ 35.6815244, 139.7646749; yaw 107.9°, pitch 12° up; 124.2 m from landmark anchor.
- **Scene:** street-level (official Street View from Gyoko-dori at the station plaza)
- **Real features (from the reference):**
  - Red-brick Marunouchi station building, three storeys, with white stone bands, white rusticated base and arched windows; the south dome has an octagonal slate roof and white finial.
  - Long low horizontal facade behind a wide paved plaza with grey stone paving pattern, small trees and pedestrians.
  - Modern glass skyscrapers of Marunouchi rising behind the historic station; a white coach/bus at right edge.
  - Bright blue sky with white clouds.
- **Palette:** #b5533c red brick · #e6ded0 white stone band · #5c6b78 slate dome · #7e9fc4 sky blue
- **Surrounding:** Marunouchi side of Tokyo Station facing the Imperial Palace across Gyoko-dori; glass-and-steel office towers, wide plaza and a bus/taxi loop.
- **Current WorldDrive gap:** Currently a generic extruded block; missing the red-brick-and-white-stone Marunouchi facade, the domed end pavilions, the arched windows and the contrast with the modern towers behind.

### Mitsubishi Ichigokan Museum (`ichigokan`)

- **Reference:** `streetview/tokyo__ichigokan.jpg` — official-street-view; pano @ 35.6783612, 139.7635331; yaw 289.8°, pitch 10° up; 35.7 m from landmark anchor.
- **Scene:** street-level (official Street View from Ome-dori)
- **Real features (from the reference):**
  - Two-storey Meiji-era red-brick building with white stone string courses, lintels and window surrounds; symmetrical bays with sash windows, dark shutters and three entrance doors with stone steps.
  - Low pitched roof with small dormers; black iron fence along the pavement with topiary shrubs, yellow flowers and street trees.
  - Warm brick red with cream-white stone trim, dark green foliage and a cyclist passing in front.
  - Bright blue sky filtered through green canopy.
- **Palette:** #a7523c brick red · #e8e0d0 stone cream · #3e5a3a foliage green · #2b2b2b iron fence
- **Surrounding:** Marunouchi district, Ome-dori / Babasaki-dori near the Imperial Palace outer moat; leafy street of low-rise heritage buildings and glass offices.
- **Current WorldDrive gap:** Currently a generic extruded block; missing the red-brick-and-white-stone Meiji facade, symmetric window/door bays, low roof and the iron fence with topiary garden.

### Kabukiza Theatre (`kabukiza`)

- **Reference:** `streetview/tokyo__kabukiza.jpg` — official-street-view; pano @ 35.6690191, 139.7679595; yaw 15°, pitch 22° up; 71.1 m from landmark anchor.
- **Scene:** street-level (official Street View on Harumi-dori at Kobiki-dori)
- **Real features (from the reference):**
  - Kabukiza Theatre: white/cream plastered walls under deep dark-grey Japanese tiled roofs with curved eaves, ridge tiles and ornate gable ornaments; red lantern-like accents at the entrance.
  - Directly behind the low theatre rises Kabukiza Tower, a tall slender beige-and-glass skyscraper; they read as one hybrid complex.
  - Leafy green trees partly screening the lower facade, a yellow taxi and cars on the asphalt street, grey sidewalk.
  - Bright blue sky with thin clouds.
- **Palette:** #e8e2d4 plaster white · #454a52 roof tile grey · #8a8f96 tower glass · #4e7a3d tree green
- **Surrounding:** Ginza 4-chome at Harumi-dori / Showa-dori; dense commercial blocks with shopfronts, taxis and the elevated expressway nearby.
- **Current WorldDrive gap:** Currently a generic extruded block; missing the traditional curved tiled Japanese roof, white plaster walls, entrance lanterns and the slender Kabukiza Tower rising directly behind.

### Imperial Palace Nijubashi Bridge (`imperial-palace`)

- **Reference:** `streetview/tokyo__imperial-palace.jpg` — photo-sphere; pano @ 35.6802109, 139.7536084; yaw 45°, pitch 0° up; 1.5 m from landmark anchor.
- **Scene:** waterfront/photo sphere at the Nijubashi moat edge (yaw 45)
- **Real features (from the reference):**
  - Wide dark-green moat with stone embankment walls of roughly cut blocks curving around the palace; stone arched bridge (Nijubashi) at far left crossing the water.
  - Dense, carefully pruned Japanese black pines and clipped shrubs covering the grassy terraced bank behind.
  - Overcast grey-white sky; still dark water reflecting the trees; stone-paved walkway edge at bottom left.
  - In reality the white two-tiered Nijubashi bridge with its ornate bronze lamp posts and the Fushimi-yagura keep is the classic view from the public sidewalk in front of the Seimon gate.
- **Palette:** #2f3b34 moat dark green · #6b6a5f stone wall · #2f4a2b pine green · #b9c0c4 overcast sky
- **Surrounding:** Inner moat at the Imperial Palace main gate (Nijubashi / Seimon), with Kokyo Gaien outer garden and Marunouchi towers beyond the moat.
- **Current WorldDrive gap:** Currently missing or a generic block; no moat water, stone embankment walls, arched bridge, pines or Fushimi-yagura keep are modelled.
- **Reference caveat:** Bridge appears small at the far left of the frame; moat, stone walls and pines dominate. No official SV pano resolved directly along the moat at the bridge.

### Ginza Wako (`ginza-wako`)

- **Reference:** `streetview/tokyo__ginza-wako.jpg` — photo-sphere; pano @ 35.671735, 139.7650442; yaw 170°, pitch 28° up; 3.4 m from landmark anchor.
- **Scene:** street-level photo sphere tilted up 28 deg at the Ginza 4-chome crossing
- **Real features (from the reference):**
  - Wako building's curved corner in pale grey-beige stone: ground-floor arched display windows with dark bronze frames and warm gold/red illuminated window display, mezzanine balcony with dark iron railings.
  - Upper storeys with regular vertical window bays, pilasters and cornices; the white/silver Hattori clock tower rises from the roof corner (top cropped in this view).
  - Wet granite paving with reflections, overcast rainy sky and neighbouring glass buildings with signboards at left and right.
  - Curved street corner with zebra crossings and traffic signals around the building.
- **Palette:** #bdb8ad Wako stone · #c79a3f window gold glow · #8b95a1 wet pavement · #b9c2cc overcast sky
- **Surrounding:** Ginza 4-chome intersection of Chuo-dori and Harumi-dori; luxury flagship stores, neon signboards, crowds and the elevated Tokyo Expressway a block away.
- **Current WorldDrive gap:** Currently a generic extruded corner block; missing the curved stone corner, arched display windows, Hattori clock tower and surrounding neon signboards and crossing.
- **Reference caveat:** Reference is a photo sphere (official SV panos at the crossing snapped to an underground mall corridor); clock-tower top is cropped above the frame.

## Sydney (sydney)

### Sydney Opera House (`opera-house`)

- **Reference:** `streetview/sydney__opera-house.jpg` — official-street-view; pano @ -33.8589171, 151.213621; yaw 20°, pitch 20° up; 245.3 m from landmark anchor.
- **Scene:** street-level (official Street View from Macquarie St / Conservatorium forecourt, looking north across the forecourt)
- **Real features (from the reference):**
  - Sydney Opera House: clusters of white/cream precast-concrete shell sails with ribbed tile-clad surfaces rising in two groups, dark glass walls tucked beneath.
  - Broad pale granite pedestrian concourse with bollards, railings and people walking; a sandstone heritage wall at far right.
  - Sydney Harbour Bridge steel arch silhouetted at left across the water, blue harbour glimpsed between.
  - Bright blue sky with wispy white clouds and strong sunlight.
- **Palette:** #f3efe4 shell white · #6d8fb5 harbour blue · #7a8794 bridge steel · #b8c7d8 sky pale blue
- **Surrounding:** Bennelong Point at the tip of Sydney Cove, with Circular Quay and The Rocks to the west, Farm Cove and Royal Botanic Garden to the east, and the Harbour Bridge behind.
- **Current WorldDrive gap:** Currently no shells at all; missing the interlocking white sail vaults, ribbed tile cladding, podium steps and the Bennelong Point waterfront setting.

### Sydney Harbour Bridge (`harbour-bridge`)

- **Reference:** `streetview/sydney__harbour-bridge.jpg` — official-street-view; pano @ -33.8549323, 151.2100712; yaw 346.4°, pitch 25° up; 233.5 m from landmark anchor.
- **Scene:** street-level looking up (official Street View on Hickson Rd at Dawes Point)
- **Real features (from the reference):**
  - Massive sandstone pylon at left, patterned with granite blocks, carved Art Deco relief panels and a small arched window.
  - Huge steel arch curving overhead from the pylon across to the north shore, with steel lattice trusses and cross-bracing; sun glinting through the join.
  - Palm tree in the right foreground, green lawn strip and low sandstone wall, blue harbour water at right.
  - Bright blue sky with sun star and lens flare.
- **Palette:** #c7a98a sandstone pylon · #5d646b arch steel · #3d6a94 harbour blue · #4f7b46 palm green
- **Surrounding:** Dawes Point / The Rocks at the southern foot of the bridge; Hickson Road beneath the approach, Campbell's Cove and Walsh Bay nearby.
- **Current WorldDrive gap:** Currently missing or a generic flat bridge; no twin sandstone pylons, no steel through-arch lattice, no approach spans and no harbour water beneath.

### Sydney Tower Eye (`sydney-tower`)

- **Reference:** `streetview/sydney__sydney-tower.jpg` — official-street-view; pano @ -33.8698497, 151.2113323; yaw 251.9°, pitch 30° up; 231.6 m from landmark anchor.
- **Scene:** street-level looking up (official Street View from St James Rd at Hyde Park)
- **Real features (from the reference):**
  - Sydney Tower Eye: slender concrete/steel shaft rising high above the skyline, topped by a golden-brown cylindrical turret (the Golden Bucket) with a ring of windows and a thin spire/antenna.
  - Framed by a dark green Moreton Bay fig tree at left and a heritage sandstone building at right, with modern glass office towers behind.
  - Warm sunlight on the leaves, clear blue sky with light cloud; street poles and cars at street level.
- **Palette:** #b79257 turret gold · #7d838a shaft grey · #3f5f3a fig green · #8fbfe8 sky blue
- **Surrounding:** Hyde Park / St James Rd at the eastern edge of the CBD, with Queens Square, St James' Church and office towers around; the tower rises above the Westfield Sydney podium on Market St.
- **Current WorldDrive gap:** Currently only a generic extruded high-rise/turret; missing the slim shaft, the distinctive golden cylindrical turret with its ring of windows and spire, and the way it floats above the CBD skyline.

### Queen Victoria Building (`qvb`)

- **Reference:** `streetview/sydney__qvb.jpg` — official-street-view; pano @ -33.8707868, 151.2068137; yaw 190.5°, pitch 10° up; 73.4 m from landmark anchor.
- **Scene:** street-level (official Street View on Market St facing the QVB corner)
- **Real features (from the reference):**
  - Romanesque Revival sandstone facade: banded rustication, rows of arched windows, pilasters with carved capitals and a large arched corner entrance with dark timber and glass doors.
  - Iconic dark bronze/copper-coloured rounded awning dome at the corner entrance, with globe lamps and decorative ironwork.
  - Crowds crossing the paved forecourt in front; a tram/light-rail vehicle on the wet street at left, modern CBD towers at right.
  - Warm honey sandstone, grey-blue overcast sky and red-brown paving.
- **Palette:** #c9a173 sandstone · #2f3a3a bronze dome · #5d6b7a glass towers · #cdbfae paving
- **Surrounding:** George St / Market St corner in the Sydney CBD, directly north of Town Hall and facing the QVB's long George St facade; light rail, buses and office towers.
- **Current WorldDrive gap:** Currently a generic extruded block; missing the Romanesque sandstone facade, arched windows, the corner bronze dome awning and the ground-level arcade/crowd.

### St Mary's Cathedral (`st-marys-cathedral`)

- **Reference:** `streetview/sydney__st-marys-cathedral.jpg` — official-street-view; pano @ -33.8704138, 151.2131618; yaw 168.6°, pitch 20° up; 94.1 m from landmark anchor.
- **Scene:** street-level (official Street View on Prince Albert Rd)
- **Real features (from the reference):**
  - Gothic Revival sandstone cathedral in warm honey/cream stone: twin spires (the southern one with delicate tracery), steep gables, rose window, tall pointed windows and pinnacles.
  - Elaborate portal with carved arches and steps facing College St/Hyde Park; bald cypress and plane trees (autumn brown/orange) framing the building at left.
  - Traffic lights on a white pole in the right foreground; cars and pedestrians on the street.
  - Bright blue sky with feathery clouds.
- **Palette:** #c8a06e sandstone honey · #e9d9c4 sunlit stone · #b46a3c autumn leaves · #7fb2e5 sky blue
- **Surrounding:** College St / Prince Albert Rd at the north-east corner of Hyde Park, facing the Archibald Fountain and the city; busy road with traffic lights.
- **Current WorldDrive gap:** Currently a generic Gothic-ish block; missing the twin decorated spires, the rose window and carved Gothic portal, the warm sandstone tone and the Hyde Park edge setting.

## Rio de Janeiro (rio)

### Copacabana Palace (`copacabana-palace`)

- **Reference:** `streetview/rio__copacabana-palace.jpg` — official-street-view; pano @ -22.9676857, -43.1783511; yaw 347.3°, pitch 22° up; 12.5 m from landmark anchor.
- **Scene:** street-level (official Street View on Avenida Atlântica)
- **Real features (from the reference):**
  - White neoclassical hotel block, 8-10 storeys: regular grid of small windows with green shutters/balconies, white stucco with grey horizontal banding and a rooftop 'COPACABANA PALACE' sign with central crest.
  - Street-level entrance canopy, low white garden wall, dense green trees and clipped shrubs along Avenida Atlântica.
  - Yellow beach kiosk umbrellas/tents on the right promenade, white vans and cars on the asphalt road, hint of the black-and-white wave mosaic sidewalk.
  - Bright blue sky with wispy white clouds.
- **Palette:** #f2f0ea hotel white · #8fa38f shutters/trees · #c9a34c kiosk yellow · #6ea6de sky blue
- **Surrounding:** Avenida Atlântica on Copacabana beachfront, facing the sand and ocean across the road; high-rise apartment blocks frame both sides.
- **Current WorldDrive gap:** Currently only a generic extruded block; missing the white neoclassical hotel facade with shutters and rooftop sign, the tree-lined avenue, promenade kiosks and beachfront setting.

### Forte de Copacabana (`forte-copacabana`)

- **Reference:** `streetview/rio__forte-copacabana.jpg` — official-street-view; pano @ -22.986468, -43.1869275; yaw 85°, pitch 8° up; 43.4 m from landmark anchor.
- **Scene:** waterfront/street-level (official Street View on the fort's seaside perimeter road)
- **Real features (from the reference):**
  - Wide grey concrete esplanade along the ocean with a low whitewashed stone seawall, white concrete kerbs and pink flowering shrubs.
  - Tall flagpole with the green-and-yellow Brazilian flag at centre; low white fort buildings with red terracotta tiled roofs at far left.
  - Open Atlantic ocean on the right with distant rocky islands/hills on the horizon; dark paved path with white painted lines.
  - Big pale-blue sky with soft white clouds and high sun.
- **Palette:** #8ca0b3 ocean blue-grey · #c2b9ac esplanade concrete · #c96b4e terracotta roof · #3c8d4f Brazil green
- **Surrounding:** Rocky tip where Copacabana beach meets the fort headland; ocean to the south/east, Copacabana beach and skyline to the north-east.
- **Current WorldDrive gap:** Currently missing or a generic block; no low star-fort walls, sentry box/lighthouse, seaside esplanade, flagpole or tiled-roof barracks exist.
- **Reference caveat:** Pano frames the fort's seaside esplanade, seawall and roofs at far left; the main fort gateway and star-fort plan are not shown.

### Arpoador (`arpoador`)

- **Reference:** `streetview/rio__arpoador.jpg` — official-street-view; pano @ -22.9886207, -43.1923571; yaw 190°, pitch 6° up; 69.8 m from landmark anchor.
- **Scene:** waterfront/street-level (official Street View on Av. Francisco Bhering facing the beach cove)
- **Real features (from the reference):**
  - Curving sandy cove of Praia do Arpoador packed with yellow, blue and white beach umbrellas, kiosk tents (blue 'Rio Verão' tent) and bathers.
  - Granite headland/rock with green vegetation at left; ocean to the horizon with the silhouette of Dois Irmãos / Pedra da Gávea faint on the skyline at right.
  - Zebra crossing and road markings in the asphalt foreground, concrete promenade, tall street-lamp pole and sea mist.
  - Pale grey-blue sky, soft overcast light and muted turquoise sea.
- **Palette:** #d8c768 umbrella yellow · #2f6fb0 tent blue · #7c9a8f sea green-grey · #c9c2b8 sand grey
- **Surrounding:** Arpoador cove between Copacabana (east) and Ipanema (west); rocky headland with a lookout plaza, palm trees and beach kiosks behind.
- **Current WorldDrive gap:** Currently missing or a generic block; no granite rock headland, no curving cove, no umbrellas/kiosks and no ocean or mountain backdrop.

### Copacabana Beach Promenade (`copacabana-beach`)

- **Reference:** `streetview/rio__copacabana-beach.jpg` — official-street-view; pano @ -22.9752178, -43.1871908; yaw 132.4°, pitch 2° up; 79.6 m from landmark anchor.
- **Scene:** street-level (official Street View on Avenida Atlântica promenade)
- **Real features (from the reference):**
  - Iconic Portuguese-wave mosaic sidewalk in black-and-white stone curving across the foreground, with a red-tiled kiosk building, blue planters and red trash bins.
  - Tall palm trees and beach kiosks with green/white awnings; wide pale sand beach and breaking waves beyond.
  - Traffic signal pole at left, cyclists and pedestrians (one cyclist in orange/blue), striped asphalt road markings.
  - Bright blue sky with sweeping white clouds and strong sunshine.
- **Palette:** #e8e4dc wave white · #2f2f33 wave black · #d7a24a kiosk roof · #5e9bd4 sky blue
- **Surrounding:** Avenida Atlântica along Copacabana beach, with sand and ocean on the seaward side and the dense wall of Copacabana apartment towers across the avenue.
- **Current WorldDrive gap:** Currently missing or a generic flat strip; missing the signature wave mosaic promenade, palm rows, kiosks, beach umbrellas and the Copacabana skyline behind.

### Ipanema Beach (`ipanema-beach`)

- **Reference:** `streetview/rio__ipanema-beach.jpg` — official-street-view; pano @ -22.9877058, -43.1994961; yaw 265°, pitch 3° up; 565.1 m from landmark anchor.
- **Scene:** waterfront/street-level (official Street View on the Ipanema beachfront, 565 m west of the game's landmark point)
- **Real features (from the reference):**
  - Long wide crescent of pale sand with white surf rolling in along the left edge; scattered beachgoers and umbrellas near the waterline.
  - Curving shoreline sweeping west toward Dois Irmãos (Two Brothers) twin peaks and Pedra da Gávea on the horizon.
  - Dense row of white/cream Ipanema apartment towers along Avenida Vieira Souto at right; low white wall and cycle path.
  - Pale blue-grey overcast sky, calm muted colours and soft waves.
- **Palette:** #d9d3c8 sand pale · #a9c2c9 surf pale blue · #6d7f7f Dois Irmãos silhouette · #e6e3dc apartment white
- **Surrounding:** Ipanema beachfront along Avenida Vieira Souto between Arpoador and Leblon; beach on the south side, apartment blocks and Rua Visconde de Pirajá inland to the north.
- **Current WorldDrive gap:** Currently missing or a generic flat beach; missing the sweeping crescent sand, surf line, Two Brothers mountain backdrop and the continuous white apartment wall along the avenue.
- **Reference caveat:** The game anchors Ipanema Beach at -22.9842, -43.1955, roughly 350 m inland near Rua Visconde de Pirajá; the reference pano is on the real shoreline (565 m from the game anchor).

## Reykjavík (reykjavik)

### Harpa Concert Hall (`harpa`)

- **Reference:** `streetview/reykjavik__harpa.jpg` — official-street-view; pano @ 64.1495167, -21.9317047; yaw 330.1°, pitch 15° up; 112.8 m from landmark anchor.
- **Scene:** street-level (official Street View on Kalkofnsvegur, south of Harpa)
- **Real features (from the reference):**
  - Harpa Concert Hall: crystalline block clad in geometric honeycomb glass panels tinted green-blue-teal, reflecting the sky; irregular stacked volumes with a projecting glass corner on the right.
  - Dark basalt-coloured ground floor and entrance, wide pale stone plaza with low bollards and lamp posts.
  - Foreground road with a red traffic light, grey pavement, cars and low harbour buildings at left.
  - Bright blue sky with streaky white clouds.
- **Palette:** #5f8c8e Harpa glass teal · #2e3a3c basalt dark · #a9c6de sky reflection blue · #b9b4a9 plaza stone
- **Surrounding:** Old Reykjavík harbour at Faxagarðar/Austurbakki, with the marina, low colourful harbour sheds and Mount Esja across the bay behind.
- **Current WorldDrive gap:** Currently a generic glass extrude; missing the faceted honeycomb glass skin, the quasi-crystalline geometry, the dark basalt base and the reflective green-teal palette.

### Sun Voyager (`sun-voyager`)

- **Reference:** `streetview/reykjavik__sun-voyager.jpg` — photo-sphere; pano @ 64.1474549, -21.9226011; yaw 44.3°, pitch 4° up; 23.6 m from landmark anchor.
- **Scene:** waterfront/photo sphere on the Sæbraut shore path
- **Real features (from the reference):**
  - Jón Gunnar Árnason's Sun Voyager (Sólfar): stainless-steel dreamboat sculpture built as an open framework of ribs, with a pointed prow, horned crossbars and an elongated spine, sitting on a low granite plinth.
  - Grey block-paved waterfront promenade and low stone benches; visitors with umbrellas and raincoats on wet pavers.
  - Calm grey bay at right, low hill silhouette across the water and a tall white building in the far-right distance.
  - Heavy overcast grey sky and soft diffuse light.
- **Palette:** #8b9094 steel grey · #6d6e6c wet basalt pavers · #a6b0b6 bay grey · #c4c7c9 overcast sky
- **Surrounding:** Sæbraut coastal path along the north shore of Reykjavík, facing Mount Esja across Faxaflói bay, with the sculpture as a lone landmark on the granite shore.
- **Current WorldDrive gap:** Currently missing or a generic object; missing the open steel rib-cage hull, pointed prow, weathered stainless finish and the bayfront promenade setting.
- **Reference caveat:** Official Street View panos on Sæbraut do not frame the sculpture (it sits off-road on the shore path); reference is a photo sphere.

### Hallgrímskirkja (`hallgrimskirkja`)

- **Reference:** `streetview/reykjavik__hallgrimskirkja.jpg` — official-street-view; pano @ 64.1420625, -21.928333; yaw 111.9°, pitch 25° up; 79.6 m from landmark anchor.
- **Scene:** street-level (official Street View on Eiríksgata, north-west of the church)
- **Real features (from the reference):**
  - Hallgrímskirkja: tall white/light-grey concrete church with stepped, basalt-column-inspired wings cascading from a central tower (73 m) and a pointed crown; clock faces on the tower.
  - Smooth pale concrete with strong vertical ribbing; the central tower rises sheer with a clock and stepped spire.
  - Green lawn bank and low stone wall in the foreground with a small stone arch sculpture; parked cars and street lamps along Eiríksgata at right.
  - Bright blue sky with wispy white clouds.
- **Palette:** #dcdcd6 concrete white · #a9b2b8 concrete shadow · #65a64a lawn green · #6fa8dc sky blue
- **Surrounding:** Skólavörðuholt hill at the top of Skólavörðustígur; the church faces Leif Erikson's statue and downtown Reykjavík, with low colourful houses and the sea beyond.
- **Current WorldDrive gap:** Currently a generic church block/extrusion; missing the stepped basalt-column wings, the tall tapering tower with clock and pointed crown, and the hilltop axial placement.

### Tjörnin & City Hall (`tjornin`)

- **Reference:** `streetview/reykjavik__tjornin.jpg` — official-street-view; pano @ 64.1429717, -21.9419838; yaw 354.3°, pitch 4° up; 173.2 m from landmark anchor.
- **Scene:** waterfront/street-level (official Street View on Skothúsvegur, south shore of Tjörnin)
- **Real features (from the reference):**
  - Tjörnin lake filling most of the frame: rippling pale-blue water bounded by a low green shoreline with yellow flowers in the foreground.
  - Ornate green cast-iron lamp post in the right foreground and part of a white wooden bridge railing/gate at far right.
  - Far shore with a band of low-rise buildings, trees and Reykjavík City Hall (low white/glass modernist building on the water); Hallgrímskirkja's tower faintly on the skyline.
  - Bright blue sky with streaky cirrus clouds.
- **Palette:** #7fb3d5 lake blue · #6f9c52 shore green · #8a9a7b lamp green · #d8d4c8 far-shore stone
- **Surrounding:** Tjörnin pond in central Reykjavík, bordered by City Hall on the north shore, Fríkirkjan church and Fríkirkjugarður park on the north-east, and Skothúsvegur / student residences on the south.
- **Current WorldDrive gap:** Currently missing or a generic flat water patch; no lake basin, no City Hall, no white bridge, no lamp posts or encircling park paths exist.
- **Reference caveat:** City Hall is small and distant on the far shore under an overcast-bright sky; lake, lamp post and shoreline dominate.

### Alþingi (`althing`)

- **Reference:** `streetview/reykjavik__althing.jpg` — official-street-view; pano @ 64.1468431, -21.9395943; yaw 251.3°, pitch 8° up; 29.4 m from landmark anchor.
- **Scene:** street-level (official Street View on Kirkjustræti / Austurvöllur)
- **Real features (from the reference):**
  - Alþingi (Parliament House): austere two-storey rectangular block of dark grey basalt ashlar with arched windows, hipped dark roof and a small rooftop turret/weathervane; a lower pale stone annex at left.
  - Row of stone bollards along the pavement edge, paved Austurvöllur square with a few pedestrians, low benches and a street lamp.
  - Neighbouring low colourful houses and a green-roofed building at the end of the street; bright blue sky with dramatic streaky cirrus.
  - Grey-brown basalt walls, white-framed windows and a green lawn strip.
- **Palette:** #7a756c basalt grey · #3f464c slate roof · #e7e3da window frame · #5b93cd sky blue
- **Surrounding:** Austurvöllur square in central Reykjavík, with cafés and low-rise colourful buildings around; City Hall and Tjörnin a block away.
- **Current WorldDrive gap:** Currently a generic extruded block; missing the dark basalt ashlar facade with arched windows, the low roof turret, bollard-lined square and Austurvöllur urban context.

## Cape Town (cape-town)

### Bo-Kaap (`bo-kaap`)

- **Reference:** `streetview/cape-town__bo-kaap.jpg` — official-street-view; pano @ -33.9204834, 18.4139051; yaw 139.1°, pitch 6° up; 137.4 m from landmark anchor.
- **Scene:** street-level (official Street View on Wale St at Pentz St)
- **Real features (from the reference):**
  - Cape Dutch / Georgian single- and double-storey terraced houses in saturated colours: lime green at left, deep purple with white window frames at right, orange, yellow, pink and turquoise further down.
  - Steep street climbing toward the mountain, parked cars on both sides, stoeps (raised stoops) with white boundary walls and decorative gates.
  - Table Mountain's grey-green slope closing the street vista under an overcast grey sky.
  - Fanlights, sash windows with shutters, satellite dishes, burglar bars and street lamps.
- **Palette:** #6aa84f lime green · #7b4a9a purple · #e69138 orange · #e9e4d8 white trim · #7d8a7a mountain grey
- **Surrounding:** Bo-Kaap on the slopes of Signal Hill/Table Mountain north-west of the CBD; narrow grid streets (Wale, Rose, Chiappini, Pentz) with mosques and cobbled lanes.
- **Current WorldDrive gap:** Currently a generic set of extruded blocks; missing the vividly painted terraced houses with stoeps, the steep cobbled street grid and Table Mountain as the backdrop.

### Castle of Good Hope (`castle-good-hope`)

- **Reference:** `streetview/cape-town__castle-good-hope.jpg` — official-street-view; pano @ -33.9247334, 18.4281502; yaw 201.6°, pitch 12° up; 133.7 m from landmark anchor.
- **Scene:** street-level (official Street View on Strand St, north-east of the castle)
- **Real features (from the reference):**
  - Castle of Good Hope: low, thick star-fort walls of grey-brown stone and brick with crenellated parapets and a long rampart behind a strip of green lawn.
  - Two tall palm trees at left-centre plus smaller trees, street lamp and a wire fence along the road in the foreground.
  - Table Mountain's flat-topped sandstone massif (with Devil's Peak at left) filling the background under a brilliant blue sky with wispy clouds.
  - Sunlit green lawn, warm stone and cool mountain grey-blue.
- **Palette:** #9c8f7a castle stone · #6d9c4e lawn green · #7d8a99 Table Mountain blue-grey · #5b9bd9 sky blue
- **Surrounding:** Strand St / Cape Town CBD eastern edge near the Foreshore; the castle sits between Strand St and Darling St with Table Mountain and the city bowl behind.
- **Current WorldDrive gap:** Currently missing or a generic block; missing the low star-fort bastions, stone ramparts, the green lawn moat strip, palm trees and the Table Mountain backdrop.

### Company's Garden (`companys-garden`)

- **Reference:** `streetview/cape-town__companys-garden.jpg` — official-street-view; pano @ -33.9273199, 18.4171521; yaw 294.6°, pitch 0° up; 3.8 m from landmark anchor.
- **Scene:** garden/park (official Street View walking path inside Company's Garden)
- **Real features (from the reference):**
  - Lush shaded garden: huge old tree with gnarled trunk and dense canopy at left, beds of broad-leafed hydrangeas/ferns and bright flowers, manicured green lawn at right with a pigeon.
  - Avenue of trees with gravel-and-paved paths winding through; historic statues and buildings (Slave Lodge, Iziko museums) along the edges.
  - Dappled sunlight, purple/dark foliage and pink blossoms; Table Mountain slope and bright blue sky with clouds visible through the canopy.
  - Dense subtropical planting in layered green tones.
- **Palette:** #3f6b3c deep leaf green · #7fae4e sunlit lawn · #b06a9a blossom pink · #9fc0de sky blue
- **Surrounding:** Company's Garden in central Cape Town, bounded by Queen Victoria, Wale and Adderley Streets, with the South African Library, Iziko museums and St George's Cathedral nearby.
- **Current WorldDrive gap:** Currently missing or plain generic trees on a grid; missing the lush layered botanical beds, giant shade trees, lawns and historic garden path layout.

### Cape Town City Hall (`cape-town-city-hall`)

- **Reference:** `streetview/cape-town__cape-town-city-hall.jpg` — official-street-view; pano @ -33.9247572, 18.4236661; yaw 179.9°, pitch 12° up; 69.2 m from landmark anchor.
- **Scene:** street-level (official Street View on Darling St, from near the Grand Parade)
- **Real features (from the reference):**
  - Edwardian/Italianate City Hall in warm honey sandstone: asymmetrical facade with a tall central clock tower (white clock faces, domed cupola and finial), carved pilasters, arched windows, balustrades and pediments.
  - Rows of palm trees in front of the building and further sandstone civic buildings at left; traffic light on a yellow pole.
  - Street with parked white cars, a black car and a white/green/orange 'Golden Arrow' city bus crossing the foreground.
  - Table Mountain slope faintly visible at far left behind the roofline; deep blue sky with small white clouds.
- **Palette:** #d0ab79 honey sandstone · #8f9aa3 slate roof · #e8e4da bus white · #2f7d58 bus green · #3f7fc4 sky blue
- **Surrounding:** Darling St at the edge of the Grand Parade (Cape Town's main public square), with the Castle of Good Hope a block east and the CBD grid behind.
- **Current WorldDrive gap:** Currently a generic extruded block; missing the ornate sandstone facade, the tall clock tower with cupola, the palm trees and the Grand Parade/Darling St context.
- **Reference caveat:** A city bus crosses the lower-right foreground, partly obscuring the ground floor; clock tower and upper facade are unobstructed.

### St George's Cathedral (`st-georges-cathedral`)

- **Reference:** `streetview/cape-town__st-georges-cathedral.jpg` — official-street-view; pano @ -33.9246342, 18.4195903; yaw 211.3°, pitch 15° up; 30.3 m from landmark anchor.
- **Scene:** street-level (official Street View on Wale St at the cathedral)
- **Real features (from the reference):**
  - St George's Cathedral in warm honey-gold Table Mountain sandstone: Gothic Revival west front with a deeply recessed, moulded arched portal, twin dark timber doors and a tall five-light lancet window with stone tracery above.
  - Heavy buttresses, a corbelled parapet and a small stair tower at far left; octagonal stone paving and steps up from the sidewalk.
  - Black iron railings and stone bollards along the pavement, a silver sedan parked at right and a pedestrian on the steps.
  - Bright clear blue sky; crisp sunlight picks out the rough sandstone blocks.
- **Palette:** #d1a76c sandstone gold · #8e6f4c shaded stone · #2f2e2b timber doors · #6da4e0 sky blue
- **Surrounding:** Wale St at the corner of Adderley St in the central CBD, near Greenmarket Square and the Company's Garden; busy heritage streetscape.
- **Current WorldDrive gap:** Currently a generic church block; missing the warm sandstone Gothic west front, recessed pointed portal, tall traceried lancet window, buttresses and steps.

## Rome (rome)

### Colosseum (`colosseum`)

- **Reference:** `streetview/rome__colosseum.jpg` — official-street-view; pano @ 41.8892726, 12.4918601; yaw 21.2°, pitch 15° up; 117.8 m from landmark anchor.
- **Scene:** street-level (official Street View on Via Celio Vibenna, south side)
- **Real features (from the reference):**
  - Colosseum's outer travertine arcade: three tiers of repeating round arches (Doric, Ionic, Corinthian) plus a solid attic storey with rectangular windows and pilasters; broken sloping silhouette at right where the outer wall terminates.
  - Warm beige/cream travertine with dark weathering, holes from ancient clamp removal and brick/concrete patches.
  - Massive white stone bollards, low green shrubs and olive trees in the foreground, tourists in bright clothes on the pavement.
  - Bright blue sky with delicate wispy cirrus.
- **Palette:** #cdb48f travertine beige · #8a6f55 weathered stone · #8fb98a shrub green · #6ea3db sky blue
- **Surrounding:** Piazza del Colosseo at the junction with Via dei Fori Imperiali and Via di San Gregorio, with the Arch of Constantine, Palatine Hill and umbrella pines nearby.
- **Current WorldDrive gap:** Currently a generic oval/rectangular block; missing the stacked arcade orders, the attic storey with windows, the broken outer-ring profile, travertine texture and piazza setting.

### Pantheon (`pantheon`)

- **Reference:** `streetview/rome__pantheon.jpg` — photo-sphere; pano @ 41.8994755, 12.4768775; yaw 205°, pitch 10° up; 94.5 m from landmark anchor.
- **Scene:** street-level/photo sphere from the north exit of Piazza della Rotonda, looking south-west
- **Real features (from the reference):**
  - Pantheon portico: massive grey granite columns with white marble Corinthian capitals supporting a triangular pediment with bronze lettering 'M·AGRIPPA·L·F·COS·TERTIVM·FECIT'.
  - White marble entablature and coffered portico ceiling visible between the columns; the brick-faced cylindrical rotunda sits behind.
  - Foreground: the marble Fontana del Pantheon with its tall pink-grey obelisk, sculpted figures and basin; crowds of tourists and ochre/cream Roman palazzi flanking the piazza.
  - Bright hazy white-blue sky with backlit sun glare at right.
- **Palette:** #b7b3aa granite grey · #d8d2c6 marble pediment · #c99a6b ochre palazzo · #8fa6bd hazy sky
- **Surrounding:** Piazza della Rotonda, a small oblong piazza ringed by cafés and ochre palazzi, with the fountain/obelisk directly opposite the portico in the centre of the square.
- **Current WorldDrive gap:** Currently a generic temple-ish block; missing the giant granite columns and pediment, the brick rotunda, the obelisk fountain opposite and the domed interior.
- **Reference caveat:** Photo sphere (official SV at piazza level resolves to interior-dome panos); image is slightly hazy and backlit but shows the full portico, pediment and obelisk fountain.

### Trevi Fountain (`trevi`)

- **Reference:** `streetview/rome__trevi.jpg` — photo-sphere; pano @ 41.9009786, 12.4832805; yaw 0°, pitch 0° up; 1.5 m from landmark anchor.
- **Scene:** night photo sphere standing at the fountain basin rim (yaw 0)
- **Real features (from the reference):**
  - Baroque fountain facade against Palazzo Poli: white travertine triumphal-arch composition with Corinthian pilasters, central niche holding Oceanus under a shell, flanking niches with Abundance and Health, and relief panels above.
  - Natural rockwork cascading into a large turquoise-lit basin; white marble sea-horses (hippocamps) and tritons guiding Oceanus's chariot, warm floodlighting against the dark night.
  - Visitors sitting along the curved travertine rim in the foreground, stone bollards and ochre palazzi at left.
  - Deep navy-black night sky, glowing turquoise water and warm golden-white stone.
- **Palette:** #f3ead8 floodlit travertine · #2fb6b0 turquoise water · #0d1322 night sky · #c7a36b warm ochre
- **Surrounding:** Tiny Piazza di Trevi hemmed in by tall palazzi; the fountain fills one side and narrow streets (Via delle Muratte, Via del Lavatore) funnel visitors in; no open space or trees.
- **Current WorldDrive gap:** Currently a generic block or empty plaza; missing the sculpted Baroque facade, rockwork, statues, turquoise basin and the tight enclosing piazza.
- **Reference caveat:** Night photo sphere: facade, sculptures and basin are clearly visible under floodlights, but the scene is dark (mean luminance 84) and crowded; daytime piazza panos available in the area face shops/church, not the fountain.

### Roman Forum (`roman-forum`)

- **Reference:** `streetview/rome__roman-forum.jpg` — photo-sphere; pano @ 41.892986, 12.4873965; yaw 200.3°, pitch 15° up; 159.4 m from landmark anchor.
- **Scene:** street-level/photo sphere from Via dei Fori Imperiali midway, overlooking the archaeological area
- **Real features (from the reference):**
  - Sunlit archaeological zone: low brick-and-stone ruins with rows of arches, broken columns, standing column stumps and reconstructed walls (Imperial Fora along Via dei Fori Imperiali).
  - Wide pale grey paved walkway/road in the foreground with strolling tourists.
  - Stone pines (umbrella pines) and cypress rising among the ruins; ochre and terracotta buildings at left; bright blue sky.
  - Muted brick browns, travertine greys and pine greens.
- **Palette:** #b58c6a ruin brick · #9a9184 paving grey · #43603e pine green · #7fa8d9 sky blue
- **Surrounding:** Via dei Fori Imperiali between Piazza Venezia and the Colosseum, with the Imperial Fora on one side, the Roman Forum and Palatine Hill on the other, and the Vittoriano closing the vista.
- **Current WorldDrive gap:** Currently empty or generic blocks; missing the layered ruins (arches, columns, brick walls), the pines and the street-overlook relationship along Via dei Fori Imperiali.
- **Reference caveat:** Photo sphere frames the Imperial Fora ruins and Via dei Fori Imperiali esplanade rather than the Forum proper (Forum valley lies behind/below the viewpoint).

### Vittoriano (`vittoriano`)

- **Reference:** `streetview/rome__vittoriano.jpg` — official-street-view; pano @ 41.8955276, 12.4822143; yaw 143°, pitch 18° up; 117.1 m from landmark anchor.
- **Scene:** street-level (official Street View from Piazza Venezia)
- **Real features (from the reference):**
  - Vittoriano (Altare della Patria): gleaming white Botticino marble neoclassical monument built as a giant tiered staircase with a 12-column portico (propylaea), mosaic friezes and two bronze quadrigae (four-horse chariots) crowning the ends.
  - Bronze equestrian statue of Victor Emmanuel II at the centre, flanked by flagpoles with Italian and EU flags; winged lions and marble trophy columns on the terraces.
  - Sunlit white steps with tiny visitors; white car in the foreground; Piazza Venezia asphalt and railings.
  - Strong backlight/sun flare and bright blue-white sky.
- **Palette:** #f1efe9 marble white · #7c8a6e bronze green patina · #c9d6e3 bright sky · #8f9193 asphalt grey
- **Surrounding:** Piazza Venezia at the southern end of Via del Corso, abutting the Capitoline Hill and the Roman Forum; the terrace offers a panoramic view over the Forum to the Colosseum.
- **Current WorldDrive gap:** Currently a generic white block at best; missing the giant colonnaded propylaea, tiered staircase, equestrian statue, quadrigae, flagpoles and bright white-marble contrast with the piazza.

## Singapore (singapore)

### Chinatown (`chinatown`)

- **Reference:** `streetview/singapore__chinatown.jpg` — official-street-view; pano @ 1.2816956, 103.8450236; yaw 217.7°, pitch 4° up; 242.7 m from landmark anchor.
- **Scene:** street-level (official Street View on South Bridge Road)
- **Real features (from the reference):**
  - Row of two-storey conserved Chinese shophouses: pastel facades (pink, cream, yellow, mint), louvred shuttered windows on the upper floor and continuous covered five-foot-way arcades at ground level with columns.
  - Chinese shop signs and red lanterns along the arcades (red signage on the pink corner shophouse), hanging plants and trees.
  - Wide asphalt road with white chevron/arrow markings and a green planter bin; at right, a Chinese-style building with tiered red-tiled roof, bracket sets and white walls.
  - Modern white/glass CBD office towers rising behind the low shophouses under a bright blue sky with soft clouds.
- **Palette:** #eba4b0 shophouse pink · #f2e3b3 shophouse cream · #b83a2e lantern/sign red · #8a929a CBD glass · #6f9fd8 sky blue
- **Surrounding:** South Bridge Road through the historic Chinatown district, a short walk south of Maxwell Food Centre and the Buddha Tooth Relic Temple; shophouses on both sides, CBD skyline behind.
- **Current WorldDrive gap:** Currently generic extruded blocks; missing the pastel shophouse rows with five-foot-way arcades, tiled roofs, Chinese signage/lanterns and the low-rise street corridor with CBD towers rising behind.

### Merlion Park (`merlion`)

- **Reference:** `streetview/singapore__merlion.jpg` — photo-sphere; pano @ 1.2865769, 103.854626; yaw 350°, pitch 6° up; 80.6 m from landmark anchor.
- **Scene:** waterfront/photo sphere standing on the stepped plaza just south of the Merlion
- **Real features (from the reference):**
  - Merlion statue: white/off-white concrete body with a lion's head and fish-scaled body, facing right toward Marina Bay and spouting a continuous jet of water from its mouth into the bay.
  - Stepped pale granite viewing plaza with round stone bollards, metal handrails and visitors sitting on the steps at left; green water of the bay at right.
  - Esplanade – Theatres on the Bay's spiky aluminium sunshade domes and the city skyline across the water behind the statue; low boardwalk, trees and lamp posts.
  - Overcast bright grey-white sky with textured clouds and calm grey-green water.
- **Palette:** #efeee8 Merlion white · #a8c0c4 bay grey-green · #7c8a8f esplanade dome grey · #b9bfc4 overcast sky
- **Surrounding:** Merlion Park promontory at the mouth of the Singapore River (1.28683 N, 103.85453 E), beside One Fullerton and across the bay from the Esplanade and Marina Bay Sands.
- **Current WorldDrive gap:** Currently missing or generic; missing the white lion-fish statue with its water jet, the stepped waterfront plaza and the Marina Bay/Esplanade backdrop.
- **Reference caveat:** The game anchors Merlion Park at 1.2860, 103.8542 — about 100 m south-west of the real statue at 1.28683, 103.85453; panos at the game coordinate show One Fullerton/Fullerton Rd and never the statue. Reference taken at the real statue location.

### Gardens by the Bay (`gardens-bay`)

- **Reference:** `streetview/singapore__gardens-bay.jpg` — photo-sphere; pano @ 1.2815337, 103.8634583; yaw 45.5°, pitch 35° up; 84.7 m from landmark anchor.
- **Scene:** garden/photo sphere inside Supertree Grove, looking up (pitch 35)
- **Real features (from the reference):**
  - Two giant Supertrees: purple-pink and green vertical living walls climbing a steel-trunk lattice, flaring at the top into huge funnel-shaped canopies of bare steel branches silhouetted against the sky.
  - Elevated OCBC Skyway bridge slung between the Supertrees at mid-height; palm fronds and trees at the base.
  - Magenta bougainvillea and tropical foliage filling the lower right; bright blue sky with soft white clouds.
  - Futuristic vertical-garden aesthetic in saturated purple, green, steel grey and sky blue.
- **Palette:** #8d4a9a supertree purple · #4f8a3f foliage green · #8f98a0 steel branches · #6aa7e0 sky blue · #d6458a bougainvillea magenta
- **Surrounding:** Supertree Grove inside Gardens by the Bay, surrounded by Dragonfly Lake, the Flower Dome and Cloud Forest conservatories, with Marina Bay Sands and the Singapore Flyer on the skyline.
- **Current WorldDrive gap:** Currently missing or plain generic park; missing the towering Supertree structures, their flared steel canopies and living walls, the skyway bridge and the cooled conservatory domes.
- **Reference caveat:** Supertree Grove is pedestrian-only; official SV on the service road shows a bus stop and no Supertrees, so a clean photo sphere was used.

### Marina Bay Sands (`marina-bay-sands`)

- **Reference:** `streetview/singapore__marina-bay-sands.jpg` — official-street-view; pano @ 1.2849489, 103.8608045; yaw 183.7°, pitch 30° up; 139.6 m from landmark anchor.
- **Scene:** street-level looking up (official Street View on Bayfront Avenue, north of the towers)
- **Real features (from the reference):**
  - Three blue-glass hotel towers (~55 storeys) with curved leaning profiles, pale concrete/silver fin edges and a cantilevered 'boat' SkyPark at the top (its white wedge underside protruding from the right tower).
  - White podium/car-park block at street level with 'SANDS' lettering and a sculptural white tree-like entrance canopy; lush rain trees and street lamps.
  - Road with green traffic light, an orange/white taxi and cars, blue directional signs and neighbouring hotel blocks at right.
  - Bright blue sky with puffy white clouds reflected in the glass.
- **Palette:** #6d93bd tower blue glass · #e9eef2 white fins/podium · #3c6e47 rain tree green · #5f9be0 sky blue
- **Surrounding:** Bayfront Avenue at Marina Bay, between the hotel podium and the waterfront; ArtScience Museum, the Helix Bridge and Gardens by the Bay across the water.
- **Current WorldDrive gap:** Currently a generic extruded tower trio at best; missing the three curved blue-glass slabs, the cantilevered SkyPark boat spanning all three roofs, the white podium and the waterfront Bayfront setting.

### Singapore Flyer (`singapore-flyer`)

- **Reference:** `streetview/singapore__singapore-flyer.jpg` — official-street-view; pano @ 1.2895304, 103.8624257; yaw 99.7°, pitch 20° up; 78.9 m from landmark anchor.
- **Scene:** street-level (official Street View on Raffles Avenue)
- **Real features (from the reference):**
  - Singapore Flyer: giant white observation wheel (165 m) with 28 glass capsules around the rim, tension spokes and massive white A-frame support legs rising from a three-storey terminal building.
  - Terminal podium: long low white/glass building with curved roof and purple-blue hoarding panels reading 'SINGAPORE FLYER' and 'TIME CAPSULE'.
  - White minivan, road, palm trees and clipped shrubs in the foreground; traffic lights and street lamps.
  - Vivid blue sky with soft white clouds and sunlit white steel.
- **Palette:** #f1f2f3 wheel white · #5b8fd4 sky blue · #6b5aa8 hoarding purple · #4c7a45 palm green
- **Surrounding:** Raffles Avenue at the Marina Centre waterfront, next to the Marina Bay F1 pit building and a short walk from the Helix Bridge and Gardens by the Bay; open bay and skyline around.
- **Current WorldDrive gap:** Currently missing or generic; missing the giant white wheel rim with glass capsules, A-frame legs, spokes and the curved terminal with signage.

