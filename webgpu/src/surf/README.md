# Surf with Jane (WebGPU module)

`createSurf(ctx)` in `index.js`, on the shell contract (`{ ready, scene, start(payload), update(f), stop(), dispose() }`).
Test page: `webgpu/src/surf/play.html` (its own stand-in shell, `play.js`).

- Paddle: pull a hand or controller back through the water in front of you, one then the other. Measured in your own
  body frame (where your head faced at the start), so it works seated or standing, facing any way (`input.js`).
- Stand up: push both hands down when the wave has you (or stand up for real, or squeeze both triggers).
- Ride: hands up and down roll the board, forward and back turn it. A hard turn needs you to lean into it.
- Falls: over the falls, the lip, the white water, the reef heads, losing balance. You go under among fish, sea grass
  and a dolphin, then come up for the next wave. No money: the score is the longest ride, best kept per level.
- Levels: Mellow, Classic, Big (`sea.js` LEVELS). Pick with the floating buttons (poke them), 1 2 3, or `?level=`.

Files: `sea.js` breaking wave (profile table, peel) and the stand-in ocean, `sky.js` baked sky, `world.js` sea floor,
reef heads, island, palms, fish, sea grass, dolphins, `board.js` Crispy J board, `hud.js` callouts and buttons,
`audio.js` synthesized sound, `effects.js` spray and bubbles.

Test options: `?debug` (window.__surf), `?autopilot=1.2`, `?step=0.05` (fixed clock), `?level=`, `?first=` and
`?lead=` (first wave timing), `?nofade`, `?nocard`, `?cam=x,y,z,yaw,pitch`, `?pitch=`, `?lookyaw=`, `?gpu=webgl`.
