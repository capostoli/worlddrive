# Blender models of real places

Buildings modelled in Blender take the place of the generated ones. First place: Bonita Springs (34135).

    public/data/blender/kit.glb                       shared materials and plants, loaded once
    public/data/blender/<place>/index.json            what stands where (written by scripts/blender/publish.mjs)
    public/data/blender/<place>/<site>.glb            one hand-modelled frontage
    public/data/blender/<place>/town/<col>_<row>.glb  every other building of a 240 m tile
    scripts/blender/kit.py                            shared Python: materials, parts, export
    scripts/blender/town.py                           builds the town tiles from the map, lidar and aerial data
    scripts/blender/sites/<site>/build.py, site.json  one hand-modelled frontage
    scripts/blender/street.py                         builds a whole street from sites/<site>/street.json; use this for new streets

Blender 5.3, headless: `"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup --python <file>`. Its Python has numpy, not Pillow.
Everything is made here. No downloads, no asset libraries, and no pixel of Street View or social media pictures in a texture: those are for looking only and are never committed.

## Coordinates
Game metres: gx east, gz SOUTH-positive, height up. Blender: X = gx - at.x, Y = -(gz - at.z), Z up. Ground is Z 0, about 0.2 m above the road surface.
Export glTF with +Y up, so the game only has to place the file at `at`.

## Kit contract
- A material named `kit:<name>` carries its textures only in kit.glb. In sites and town tiles it is exported WITHOUT images; the game swaps in the kit's
  material of the same name. Per-face colour comes from the colour attribute `Color` (linear, multiplies the texture). UVs are in tiles of the kit texture.
- `kit:light` is the exception: it has no texture and is made in `blenderSite.ts`. Use it for lamps and the panels under fuel canopies; it glows after dark.
- Names, with texture tile in metres: stucco 2, siding 2 (lap boards, 0.2 m exposure, boards run along u), battens 2, brick 2, block 2, metalroof 4 (streaks run along v = down the
  slope), shingle 3, tileroof 2 (barrel tile rows), flatroof 6, wood 1 (grain along u), concrete 4, asphalt 6, pavers 2, brickpave 2, grass 5, mulch 2,
  glass (house window: dark, faint curtains and sky; UV 0..1 per window), shopglass (2048x512 street reflection; windows take slices), garage (sectional door, UV 0..1),
  door (panel door, UV 0..1), screen (pool cage mesh, alpha MASK), lattice (MASK), canvas 1, metal, paint, letters, trunk 0.8, bark 1, leaf, frond (both MASK or solid geometry), spray (atlas of leafy twigs, MASK; lit the same from both sides).
- Plants and street things are prototypes in kit.glb: a node `proto:<name>`, origin at the ground, one mesh per material. A site places one with an EMPTY named
  `inst:<name>` (+ .001 ...) with location, rotation about Z and scale. The game draws them instanced.
  Names: royal_palm (11 m), sabal_palm (7 m), queen_palm (8 m), coconut_palm (8 m), oak (9 m), shade_tree (6 m, multi-stem street tree), ficus (10 m), shrub (1 m), hedge (1 x 1 x 1 m block), croton (0.8 m), grass_clump (0.7 m), banana (3 m),
  bougainvillea (1.4 m), hydrant, bench, trashcan, wheelstop (1.8 m), powerpole (10 m), picket (2 m white picket panel), rail (2 m timber rail panel), acunit, bicycle, flagpole (8 m, US flag).
- `kit.py` offers: begin(seed); lin(hex); box / quad / prism / cylinder / tube builders taking (material, colour); wall(p0, p1, z0, z1, material, colour, openings=[...]) that cuts real
  holes and fills them with reveals, sill, frame, muntins and glass; roofs gable/hip/shed/flat with fascia, soffit, ribs and gutters; awning; sign_text(text, font file, height, depth, colour);
  decal atlas (numpy painted) helper; inst(name, x, y, angle, scale); bake_ao(); export(path); preview cameras.

## Budgets
kit.glb <= 7 MB. Site: <= 3.5 MB, <= 120,000 own triangles, <= 16 materials, at most two own textures up to 2048 px (WebP). Whole street: <= 4.5 MB, <= 120,000 own triangles, <= 18 materials. House in a town tile: 250-900 triangles.
Merge by material. Export WebP images (quality 80) and EXT_meshopt_compression. No alpha BLEND. No baked sun; ambient shade in the colour attribute is welcome.

## site.json
`{ "id": "...", "at": [gx, 0.2, gz], "boxes": [[gx0, gz0, gx1, gz1], ...] }`. Inside the boxes the game removes everything it generated (buildings whose centre is inside, trees, signs, lamps,
driveways), so the site must supply ground there: boxes end at the back edge of the road kerb and never cover a carriageway. The car still collides with the map's footprints: keep walls on them.

## Whole streets
`blender -b --factory-startup --python scripts/blender/street.py -- <site> [--preview all|names]`, then `node scripts/blender/publish.mjs <place>`. The town tiles still hold the generic
version of the same buildings, so rebuild the tiles the street touches with town.py or both show at once. `sites/old41-center/street.json` is the example.
- Positions are absolute game metres. `areas` are the boxes; the builder cuts the carriageways out and lays kerb and a grass strip along them, open at junctions.
- `buildings` keys are map indices. `floors` gives the storey line heights, `wall` and `c` may be lists with one entry per storey, `parts` splits one building into sections with their own
  outline and look. `facades` keys are n/e/s/w or an edge number; rows run bottom up, bays left to right seen from outside.
- `ground` kind `strip` with `mat` and `width` follows a line (planted medians). `lines` are hedges, plant rows, fences; `points` place kit prototypes.
- A divided road needs a real gap between its two one-way pieces in `public/data/cities/<place>.json`. On Old 41 those pieces (gz 192-373) were moved and narrowed by hand: regenerating the
  place loses that, and the median planting would then stand in the lanes.
