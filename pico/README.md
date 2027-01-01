# Crispy J: $100,000 for PICO

A native PICO OS 6 app of the experience on rubyspot.xyz, built with the PICO Spatial SDK (Kotlin)
for the PICO Space Program "Build with AI" contest (Android track, due Feb 1 2027). The website
stays the main build; this folder doesn't change it.

## What it does now

1. Opens straight into your room (Mixed stage, passthrough). A portal opens and "Seagulls Love Too"
   plays.
2. A $100 bill flutters down from the ceiling.
3. A seagull flies out of the portal, takes the bill and turns back through it.
4. The portal grows over you and the island room takes the place of your room. You glide 2.4 m in
   toward Jane, who turns from sing to surf to heart.
5. A play button comes up: tap it for the 180 music video on a half sphere around you. The small x
   under the picture closes it.
6. After the video a small pink surfboard floats beside the play button: tap it to **Surf with
   Jane**. You lie on your board at a sunset reef break; Jane calls the waves from her pink float.
   Pull your hands back through the water to paddle and catch the wave, then stand and tilt your
   arms like wings to lean and steer along the face. Face time, $100 bills (combo up to x5), snaps
   off the top and barrels pay. Three waves, goal $100,000. Yellow ring: again; pink ring: back to
   the island.

Jane and the room are real Gaussian splats (the SDK's `GaussianSplattingComponent`), the portal is
the SDK's own `PortalComponent`, and the video plays through `VideoPlayerComponent` in side by side
3D.

## Build

```bash
# once: the assets (needs Node; converts the site's .sog splats to upright .spz)
./tools/build-assets.sh
# Android SDK path in local.properties (sdk.dir=...), then
./gradlew assembleDebug        # app/build/outputs/apk/debug/app-debug.apk
```

No PICO Spatial Editor is needed: the app builds its scene in code and loads assets at runtime.

## Try it in the PICO emulator (no headset)

1. Install Android Studio, then the PICO Spatial plugin and the PICO Emulator, following PICO's
   [setup guide](https://developer.picoxr.com/document/spatial-sdk/set-up-development-environment/).
2. Start the emulator from Device Manager.
3. `adb install -r app-debug.apk`, then open "Crispy J: $100,000" from the app library.
4. Logs: `adb logcat -s CrispyJ`.

## The video

The website's lighter 8K copy (x265, 60 Mbit/s, 8000x4000 side by side, 2:34) lives on the
`video-8k` branch as an init segment plus 78 fragments in `full/light/`, each under GitHub's 100 MB
file limit. `SegmentedVideoServer` serves them to the player as one MP4 on `http://127.0.0.1`,
fetching the needed byte ranges from raw.githubusercontent.com on demand
(`res/raw/video_light_8k.json` lists the files and sizes). Its test,
`RUN_NETWORK_TESTS=1 ./gradlew testDebugUnitTest`, checks ranges across segment boundaries.

## Surf game

`surf/` is a port of the website's `/surf/` game: `Wave.kt` (the breaking wave's cross section
table and `surfaceOn` physics), `SurfVisuals.kt` (sky, sea and the wave as dynamic vertex coloured
meshes), `SurfInput.kt` (hand tracking: paddling, lean, crouch), `SurfGame.kt` (rules, scoring,
bills, Jane, fades) and `SurfHudPanel.kt` (Compose HUD). The player never moves: the sea is placed
around the head each frame. `SurfGameTest` plays a full session headless with the autopilot; set
`adb shell setprop debug.crispyj.autopilot 1` to let the autopilot ride on a device or emulator.

The sea turns to whichever way you faced when the game started, and pulls and leans are measured
along that direction. With no hands tracked for 4 s (controllers in hand, or the emulator), the
game paddles for you when a wave comes and leaning your head steers.

## Things to check on first run

- Splat orientation: Jane should stand upright facing you, the room should be upright.
- Gull heading (`Show.GULL_YAW_OFFSET`) and size.
- Video: picture upright, not mirrored, with the left and right eyes the right way round.
- Sky (`world/outside.jpg`): not mirrored.
- Surf: the wave's vertex colours show with the unlit material, hand tracking permission, the sea
  sits around your head (global tracking space equal to the Stage), HUD readable.

The launcher icon images and `drawables_3d.xml` come from PICO's Apache 2.0 Spatial SDK samples.
