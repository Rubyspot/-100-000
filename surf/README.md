# Surf with Jane

A WebXR surfing game in the look of the jetski race: a sunset reef break off
Crispy J's island, a peeling wave with a curling lip, and Jane. Open
`surf/` on the site (`/surf/`), tap **Enter VR** on a Quest, or use the
preview on a screen.

## How it plays

1. **Lineup.** You lie on your board facing the beach. Jane stands on her pink
   float to your right (her surf scan, board under her arm) and calls the waves.
   An arrow at your feet and the roar behind you say a wave is coming: look back
   and watch it stand up.
2. **Paddle.** When "PADDLE!" shows, pull your arms back past your hips, low and
   fast, one after the other (a crawl stroke). The meter shows how close you are
   to the wave's speed. Be moving when its face lifts you and you pop up on your
   own. Too slow and it rolls under you (the next one comes in a few seconds); sit
   too far inside and the whitewater gets you.
3. **Ride.** The wave breaks at its peak and peels right. Hold your arms out and
   tilt them like wings: right hand down leans right and carves down the face,
   left hand down climbs back up it. Leaning your head adds to it. Lower your
   hands (crouch) for speed and a steadier board. The bubble shows your balance:
   the board wobbles, more near the lip, and leaning past the pink ends throws you.
4. **Cash.** Time on the face pays, the $100 bills down the line pay $1,000 times
   your combo (up to x5), a snap off the top pays $4,000+, and the barrel (just
   ahead of the curl, under the lip) pays $9,000 a second. A ride that lasts to
   the inside gets 10% more. Three waves; the goal is $100,000.

Jane rides the shoulder ahead of you on her yellow board (her crouched jetski
scan, until there is a scan of her on a board).

Controllers work (grips like hands, either thumbstick leans). Keyboard in the
preview: ← → (or A D) one after the other to paddle, or hold W; hold ← → to
lean; ↓ to crouch; R starts again.

## Files

- `wave.js`: the waves and the sea. A wave's cross-section comes from a table of
  shapes (swell, steep face, pitching lip, barrel, collapse, whitewater bore)
  baked into a half-float texture; each column along the crest has its own stage,
  so the wave breaks at its peak and peels both ways at `PEEL` m/s. The vertex
  shader builds the mesh from the table; the same table on the CPU gives the
  boards the face they ride. The sea around the waves is a camera-following grid
  with the same small swell, and leaves a fading foam trail behind the
  whitewater. Thin water (the lip, the barrel's ceiling) and the upper face glow
  green when the sun is behind them.
- `game.js`: the game (states intro, lineup, paddle, popup, ride, kick, wipe,
  results), the surfing physics, Jane, spray off the crest and where the lip
  lands, fades.
- `controls.js`: paddling, leaning and crouching from tracked hands,
  controllers and keys.
- `board.js`, `scenery.js`, `bills.js`, `hud.js`, `audio.js`.
- Shared with the race: `../jetski/sky.js` (sky, sun, haze), the ripple texture
  from `../jetski/ocean.js`, the spray from `../jetski/effects.js`, fonts and
  colours from `../jetski/hud.js`, the hold-to-press button
  (`../jetski/back-button.js`), and the opening's `../hands.js` and
  `../quit-button.js`.

## Test switches

`?autostart`, `?autopilot` (paddles and rides by itself), `?chase` (preview from
behind), `?debug` (`window.surf`, `simulate(seconds)`), `?music=0`,
`?jane=simple`, `?fb=0.9`, `?quit=off`.
