# Street survey of Lee County, one zip code at a time

One file per place, `public/data/lee/<place id>.json`, corrects what the map and the lidar cannot know: which shops are really there, their signs and logos, wall colours, roadside pylons, fuel canopies. The game folds it in when the place loads (`src/data/streetSurvey.ts`, `src/game/surveySigns.ts`; type `StreetSurvey` in `src/types.ts`).

```jsonc
{
  "zip": "33907", "checked": "2026-12-23",
  "gone": ["Mimi's Cafe"],                      // on the map, not on the street
  "shops": [                                    // `at` = just outside the wall the sign hangs on, in front of the sign
    { "n": "Target", "at": [26.54290, -81.86862] },            // name found in src/data/brands.json: look comes from there
    { "n": "Joe's Bait", "at": [26.5431, -81.8701], "was": "Old Name",
      "look": { "text": "JOE'S\nBAIT", "fg": "#ffffff", "bg": "#1c4f8a", "font": "slab" }, "h": 1.2, "w": 6, "y": 4.5 }
  ],
  "pylons": [ { "at": [26.5478, -81.8712], "a": 0, "names": ["Target", "Ross"], "w": 3, "h": 4, "lift": 2.5, "c": "#d9d4c8" } ],
  "canopies": [ { "at": [26.5501, -81.8720], "a": 90, "w": 24, "d": 9, "h": 5, "c": "#ffffff", "stripe": "#DD1D21", "brand": "Shell" } ],
  "buildings": [ { "at": [26.5427, -81.8681], "c": "D9C3A5", "rc": "BDB8AE", "h": 8, "mt": 4, "use": "retail" } ],
  "brands": { "Joe's": { "text": "Joe's", "fg": "#fff", "bg": "#123", "icon": [["#ffffff", "M12 2 L22 22 H2 Z"]] } }
}
```

- Positions are `[latitude, longitude]`; `a` is the compass direction one face looks (0 north, 90 east). Colours of buildings are RRGGBB without `#`, signs with it.
- `look`: `text` (`\n` = new line, `""` = logo only), `fg`, `bg` (leave out for letters fixed straight to the wall), `edge`, `outline`, `round`, `layout` (`row`/`stack`), `icon` (SVG paths in a 24 box, drawn in order), `font`: sans light black condensed impact serif italic script slab round. `brand` borrows another entry's look.
- `mt`: 0 stone, 1 brick, 2 glass, 3 concrete, 4 plaster, 5 panel. `use`: home civic hotel office retail.
- `awn` on a building: `flat` (long flat canopy over the pavement), `cloth` (awnings over the windows; the default on a surveyed building is no awnings) or `none`. Shops lower than 8.2 m are drawn with one storey; `lv` says otherwise (`1` = one storey at any height). Surveyed `c` and `mt` also repaint old-town shopfronts.
- `brick`: `[["First Street", 26.6447, -81.8690, 60]]` paves the stretches of that street whose middle lies within the reach in metres.
- `trim` on a building: colour of the band above the shop windows and of its awnings.
- `drop`: `[[lat, lon]]` removes a mapped building that is gone, or that is really an open fuel canopy (then add it under `canopies`).
- Fuel canopies accept a single `stripe` or a nonempty `stripes` array that takes precedence. List equal bands from top to bottom. For 7-Eleven use `"stripes": ["#F58220", "#008E5A", "#E2231A"]` (orange, green, red).
- Store building `portal` selects the entrance. Use `square` (default), `gable` for a pitched pediment, `arch` for a rounded opening or `frame` for steel and glass.
- Building `front` overrides the shop windows. Use `glass` for full-width glazing or `cottage` for ordinary windows and a street door. One-storey flat shops under 180 m2 and small pitched shops default to `cottage`.
- On a flat-roofed one-storey shop, `"mansard": "A83A2D"` adds a sloping metal skirt above the sign band. Use RRGGBB without `#`. The central deck stays flat.
- Pylon `posts` makes a carved panel between two slim posts. Use `true` for the `post` colour (default brown) or supply a colour such as `"#315949"`.
- Pylons and canopy posts that would stand in a road are left out with a warning.
- Real logos: `simple-icons` (in node_modules, CC0 files) has many as 24-box paths. Otherwise draw a plain, recognisable shape.

Street View is only for looking: write down facts (name, colours, position, height). Never save or commit its pictures.

Play-test: `node scripts/play.mjs <place id> --at lat,lon,heading[,eye height] --drive 40` writes pictures and `report.json` to `output/play/<place id>/`.
