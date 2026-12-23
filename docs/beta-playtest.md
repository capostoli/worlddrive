# WorldDrive beta playtest: New York and Rome

22 December 2026 · production build · 30 minutes per city · 17.1 km (New York), 14.9 km (Rome)

**Verdict: a beautiful city renderer with a weak game inside it. Not ready to ship.** The navigation sends players head-on into traffic, the scoring rewards sitting in the resulting jam, and the landmarks you drive to are barely shown.

## Update: the four P0s are fixed

Same scripted driver, plus a 4-minute traffic soak per city run on the old and new code.

| | Before | After |
| --- | --- | --- |
| Mission legs routed the wrong way | 10 of 30 | 0 of 30 |
| Traffic samples with overlapping cars, by city | 48–96% | 0–8% |
| Ambient cars driving the wrong way | in every city | none |
| New York, cautious run | 8:49, 6 resets, 19,200 "street legend" | 4:32, 1 reset, 4,650 |
| New York, fast run | 4:45, 3 resets, 18,300 | 2:39, 1 reset, 7,731 |
| Rome, all three postcards | never finished | 7:31, 4 resets, 2,812 |

The rank bars were raised after the New York runs ("street legend" now needs 12,000). PAYDAY 2 was closed for the "after" drives, which may account for some of the lap-time gains. With the GPU free the game held about 165 fps on high quality, so treat item 12 as unproven on real low-end hardware.

Side effects to know about: a few streets were reopened to two-way traffic so stops can be reached legally, and some legs are longer as a result of obeying one-way streets (Rome to the Pantheon is now 3.4 km, was 2.6 km). Occasional queues of 30–50 seconds still happen. `R` now picks the side of a divided road that leads onward.

## Update: ten more fixed

Done alongside the Customize panel:

- **5** Turn prompts stay up until the car is through the junction.
- **6** "Turn around when you can" appears when the route starts behind the car.
- **9** The simulation takes several short steps on slow frames, so the mission clock keeps real time down to 4 fps.
- **10** A key prompt stays on screen until driving, handbrake, camera and horn have each been used once.
- **15, 16** The HUD cards no longer collide at 1280 px; landmark labels and score popups no longer print over each other.
- **17** The hood camera is fixed to the car.
- **19** A first drive that would start at night is lit at golden hour instead.
- **21** Volume, keys, graphics quality and units are all in the menus.
- **22** README corrected.

Still open: 7, 8, 11, 12, 13, 14, 18 and 20. Also seen, before and after this work: in Paris, a car waiting behind stopped traffic near Rue Coquillière can end up in a standoff with oncoming cars that never clears.

## Update: the rest fixed (23 December 2026)

- **7. Landmark payoff.** The clock stops, the camera finds the best clear view of the landmark and the picture goes on the finish card.
- **8. After the first run.** Gold, silver and bronze times, errands to real businesses, and 15 seconds off for each bonus landmark found.
- **11. Camera blockers.** The chase camera rises over buses and vans, and leaves in front of the car turn see-through.
- **13. Street furniture.** Trees are solid; lamp posts snap above about 16 km/h.
- **14. Crashes.** Every recovery costs 5 seconds, so `R` is no longer free.

- **12. Low quality.** Trees beyond 65 m are drawn with a quarter of the leaf cards: 3.4M triangles became 2.1M in New York, 3.0M became 1.7M in Fort Myers.
- **18. Night crowds.** Shops shut and most people go home between ten at night and six in the morning, local time.
- **20. Rome's opening shot** has a clear view now.
- **Paris standoff.** Cars waiting for each other in a ring now give one of them the right of way. In a fast-forward test of 12 street corners per city, cars that stood still for a minute (some at a long red light) fell from 30 to 2 in Rome and from 2 to 0 in Paris.

- **Splash loops.** A car that went into the water came back half on the kerb and often went straight in again. It now returns to its lane, and bridges have solid parapets. In a fast-forward Paris run, resets fell from 320 to 3.
- **Boxed-in traffic.** Cars used to wait for ever behind a player who stopped in the way. They now edge round.
- **Invented traffic lights.** Lee County places with few mapped signals had lights made up for them. Only real ones are drawn now, so Sanibel and Matlacha have none. Divided roads there also signal both carriageways; cars on one side used to ignore the lights.
- **Turn lanes and shoulders.** Lee County roads were only as wide as the map said. The aerial survey now measures the real tarmac, so turn lanes, paved shoulders and left-turn bays are drawn and can be driven on, and poles and lamps stand clear of them.
- **Suburban streets.** Some Lee County houses had shopfronts, parapets or a speckled door, and garages were placed at random. Driveways are now read from the aerial photograph and garages stand behind them, shallow roofs are measured, and houses have entry porches. Native sabal palms, slash pines and screened pool cages were added.
- **Coconut Point and Gulf Coast Town Center.** Their main streets were drawn as apartment blocks and blank boxes. They are now rows of stucco shopfronts with arches, awnings and tile cornices: terracotta and mustard at Coconut Point, cream at Gulf Coast. Bell Tower is white.
- **Brick streets.** The survey marks streets that the aerial photographs show in red brick, such as Gulf Coast Main Street and Patio De Leon.
- **Side streets.** Lee County driveways have mailboxes at the kerb, and streetlights hang on the timber power poles as they do there. Power poles are solid.
- **Lane markings.** Lee County lanes use Florida's 10 ft dash and 30 ft gap, with the black contrast dash on highways. Palms no longer stand in the middle of footpaths.
- **Kerbs and stop lines.** Kerbs had a black, streaky face in every city; they are pale concrete now. In Lee County a driveway no longer paints a stop line across the main road.
- **Bins on the highway.** Lee County's highways no longer have litter bins, benches or bollards beside (or on) the lanes, and narrow divided roads such as Coconut Road have their yellow and white edge lines.
- **Downtown Fort Myers.** First Street and its neighbours have shopfronts on both sides, brick from wall to wall, white benches, potted palms and café tables, following Street View.
- **Parked cars on highways.** The Edison Bridge had a row of parked cars in its right lane, which stopped deliveries. Lee County's main roads have none now. Edge lines no longer cross the lanes where divided roads merge.
- **Downtown Bonita.** Old 41 has one lane each way with a brick median, and a brick roundabout. Roundabouts are one-way everywhere in Lee County now. Sidewalks are pale poured concrete.
- **Flooded car parks (fixed).** Dark tarmac and shade near Lee County's canals were read as water, so a car could sink in a
  Cape Coral car park. The shoreline step now also checks height and laser returns, and picks up canals and ponds the map lacks (43 in Estero alone).
- **Half of every crossing was missing (fixed).** Crossings that share a point with a signal were imported as signals only.
  They are back in eight cities. In Lee County lane lines now end at the crossing, with a stop line behind it, turn arrows
  behind that and yellow tactile pads at the kerbs. Traffic waits behind the line.
- **Routes through back streets (fixed for Lee County).** Navigation keeps to the main road instead of cutting through a
  mobile-home park, and landmarks can name their real entrance (Koreshan, Burroughs Home).
- **Medians.** Divided roads in Lee County have raised kerbs with rounded noses, and beds of mulch, shrubs, grass or concrete
  as the photographs and laser survey show them (`scripts/lee/medians.py`).
- **Kerbs do something.** Wheels climb pavements and medians one axle at a time; the body tilts, thumps and loses a little speed.
  Before, the car sank into them.
- **Estero Boulevard.** Has its grey-paver turn lane down the middle, between yellow lines.
- **Stutter.** Textures are sent to the graphics card while a city loads. Before, two arriving together could hold one frame for 40 ms mid-drive.
- **Stops on bridges.** Deliveries no longer end on a raised deck, where the next leg began with a turn between railings.
- **Alico Road route.** The cinema stop was pinned to I-75, which sent players six kilometres round and turned the interstate two-way. Stops can no longer be on a motorway, and mall access roads count as streets.
- **Walled-off lanes.** 175 Lee County houses were mapped partly in the street and blocked a lane. They are set back now.
- **Lamps and trees in the road.** 3 to 6 per cent of street lamps stood on a crossing road, in every city. None do now.
- **Speed limits.** Lee County signs show the posted limits where the map has them, and traffic drives to them.
- **False rivers.** London had a river through Westminster and Notre-Dame stood in water, because of two faults in the map converter. Both are fixed, and road tunnels are no longer drawn at street level.

Still open: the street fronts in 18 still repeat within a city.

Everything below is the original report.

## How it was tested

- A scripted driver used real key presses; I reviewed sampled screenshots and the event log. It is clumsier than a human, so treat stuck counts and lap times as indicative. Items marked **[proven]** were also confirmed in code or by a direct test.
- PAYDAY 2 was sharing the GPU, so frame rates are not a fair benchmark. The game dropped itself to "low" quality.
- To keep game time equal to real time at low fps, the test harness sub-stepped the simulation in memory. No game source was changed.
- **Not tested:** sound, touch, gamepad, daylight, rain or snow, live city search, the other eight cities (except their routes).

## P0: fix before anyone else plays

1. **Missions route you the wrong way up one-way streets. [proven]** 69% of New York's first leg (1,073 of 1,549 m) runs against traffic. It affects 10 of 30 mission legs in 7 of 10 cities; one 2.5 km leg in Rio is wrong-way throughout. If no legal route exists, `engine.ts:813` drops one-way rules for the *whole* route. In Rome the legal leg took 3 min, the wrong-way leg nearly 7.
   **Fix:** penalise wrong-way edges heavily instead of ignoring direction; move spawns and drop-offs that have no legal route; fail `validate:data` on any wrong-way leg.
2. **Traffic jams solid and cars merge into each other. [proven]** Cars were stationary for up to 84 s. Some pair of traffic cars had centres under 2 m apart in 63% of New York samples and 91% of Rome samples. The following gap is a fixed 5.6 m between centres (`traffic.ts:475`), whatever the vehicle length, so buses swallow cars.
   **Fix:** use real vehicle lengths, reserve junctions, and re-route or despawn off-screen cars stuck for more than about 10 s.
3. **Some traffic is forced to drive the wrong way. [proven]** On roads under 6.6 m, `allowed()` (`traffic.ts:210`) ignores the one-way tag. 5 of Rome's 34 cars were doing this at once.
   **Fix:** check `oneway` before the narrow-road rule.
4. **Style scoring rewards bad driving. [proven]** An 8:49 New York run with 6 resets scored 19,200, "street legend". A 4:45 run scored 18,300. Rome reached 56,350 without finishing. The top rank needs only 6,000. Across both hours: 498 near misses, 1 drift. A near miss needs only 15 km/h and 3.25–5.6 m between centres, which is ordinary passing.
   **Fix:** require real closing speed and body-to-body clearance, exclude stopped cars, penalise crashes and resets, and re-tune the ranks.

## P1: major

5. **Turn prompts vanish at the turn. [proven]** Inside the last 10 m, "Turn left onto 7th Avenue" becomes "Continue on West 57th Street" (`engine.ts:1003`). Logged 10 times. **Fix:** hold the prompt until the junction is cleared.
6. **No U-turn guidance.** After the Colosseum the route starts behind you, but the HUD says "Turn left onto Via Panisperna in 1.0 km". **Fix:** add a "Turn around" instruction, or plan from the car's heading.
7. **Landmarks have no payoff. [proven]** Delivery fires within 19 m of a road point, at any speed, with no stop and no camera move. The Colosseum toast appeared over a view of queued cars; the Pantheon was in none of the arrival frames. **Fix:** frame the landmark for 2–3 s and make the postcard an actual photo.
8. **There is no game after the first run.** No timer pressure, targets, medals, unlocks, delivery variety or failure. Bonus landmarks give nothing when reached. **Fix:** par times with bronze/silver/gold, randomised deliveries, and rewards for discoveries.
9. **Slow PCs get slow motion and better times. [proven]** Frames are capped at 34 ms (`engine.ts:253`). At about 11 fps, 8.0 real seconds counted as 3.0 on the mission clock. **Fix:** fixed-timestep simulation with catch-up.
10. **Typical laptops never show the controls. [proven]** Key hints are hidden at 1280 px wide and below; "How it works" is hidden at 840 px high and below. Only the pause menu lists the keys. **Fix:** a first-drive prompt that stays until each key is used.
11. **The chase camera ignores vehicles and trees. [proven]** It avoids buildings only. In jams, a bus or van hides your car. **Fix:** fade or avoid blockers.
12. **"Low" quality is not low. [proven]** It still draws about 3–3.5 million triangles. Going from 1418×802 to 640×360 gave only 18 → 26 fps, so geometry looks like the limit. **Fix:** cut distant geometry, parked cars and props on low.

## P2: polish and credibility

13. **Street furniture is a ghost. [proven]** 58 of 60 street lamps could be driven straight through. Trees and food carts have no collision code either, while parked cars stop you dead. **Fix:** solid trees, breakaway props.
14. **Crashes have no consequence.** No damage, no time penalty, and `R` is free. New York used 17 recoveries, Rome 22.
15. **HUD collision at 1280 px.** The weather chip covers the mission progress bars. The card also takes the top centre of the view, where the road and landmarks are.
16. **Labels overlap.** "Grand Central Terminal" and "Empire State Building" print over each other, as do "NEAR MISS" and "FLOW LOST".
17. **The hood camera slides backwards with speed. [proven]** From 0.50 m ahead of centre at rest to 0.63 m behind it at 120 km/h, at 60 fps. **Fix:** lock its position to the car.
18. **Streets feel copy-pasted.** Both cities are walls of similar lit shopfronts. At 00:33 Rome has daytime crowds and open shops.
19. **Evening players always get a dark city.** Live time makes the first impression murky and hides the landmarks. **Fix:** default the first drive to daylight or golden hour.
20. **Rome's opening shot is blocked** by a huge traffic light filling the left of the frame.
21. **Settings are thin. [proven]** Sound is on/off only; no volume, key remapping, graphics quality or units option in the menus.
22. **The README is out of date. [proven]** It says up to 14 cars (it is 34), that traffic ignores lights (it obeys them), and that routing is undirected (it is not, until the fallback).

## What works

- The atlas, passport and finish card look finished and distinctive.
- Real street names, signage and night lighting give a strong first minute.
- No JavaScript exceptions were captured, and memory stayed flat over four restarts.

## Fix order

1, 3 and 2 first: they are one connected failure and probably cause much of the frustration. Then 4 and 5, which look like small changes. Then 7 and 8, which decide whether anyone plays twice.

## Evidence

| | |
| --- | --- |
| ![Bus jam hiding the player](beta-playtest/nyc-bus-jam.jpg) Bus jam on the first New York leg | ![Street legend finish card](beta-playtest/nyc-street-legend.jpg) 6 resets, "street legend" |
| ![Colosseum delivery](beta-playtest/rome-colosseum-delivery.jpg) The Colosseum "payoff" | ![Wrong-way route in Rome](beta-playtest/rome-wrong-way.jpg) The Rome route, facing oncoming traffic |
