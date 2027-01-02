# Dreambound V2 handoff

Continue the existing remaster in **`V2/` on `main`**. The original game lives at the repository root. Keep it intact. Check GitHub for later changes before editing. Start from the repository, since temporary previews, local captures and scratch files from the previous chat may be unavailable.

## What the creator asked for

> I made this before you existed. But now you do.
> I want the same experience, but triple A quality. I don’t care if it has to be loaded in sections at the elevator rides.
>
> Rely on LoD. That’s why the islands are separated so far apart.
>
> Bring this into the modern Open AI Astra 6.3 age. This should look completely unbelievable. Use foliage skills.
>
> https://github.com/full-stack-skills/threejs-skills
>
> https://github.com/alton47/threejs-skills
>
> PBR. Creative shaders. High quality mesh. High quality sound effects
>
> Use my mobile game dev skill too.
>
> Framerate is king. Work until the whole thing is a triple A experience and can be played beginning to end.

Use both linked Three.js resources and the creator’s **mobile-game-development** skill when continuing development. Preserve the five islands, traversal, puzzle logic, clue visibility, timing, save compatibility and ending. Prioritize smooth motion when visual choices compete. The creator allowed loading during elevator rides. The current build downloads the game up front for offline play and prepares graphics for the next destination behind closed doors.

## What is already in V2

- Distance and field-of-view based LOD for islands, foliage and props. Telescope magnification brings back detail. The renderer adapts resolution, foliage range, reflections and other effects to frame time.
- PBR surfaces, procedural foliage and wind, cloud shadows, cliff relief, reflective water, waterfall spray, wildlife, cabin lighting and a working mirror. The observatory and generator have detailed moving instruments. Tunnel visibility follows bends in the rock.
- Spatial Web Audio, ten local FLAC assets including footsteps, weather, lifts, water, birds and breaker throws, and synthesized fallbacks.
- Touch and controller input, mobile fullscreen guidance, offline installation, optional updates, a profiler and a separate device benchmark. Saving is manual via **Game → Save**.

Read [README.md](README.md) for controls and setup, [MODERNIZATION.md](MODERNIZATION.md) for test procedures and historical measurements, and [ART.md](ART.md) for provenance. [Agent-README.md](Agent-README.md) contains spoilers and details of the original systems. Check current source when those notes differ.

## Published game

[Play V2](https://dreambound.z13.web.core.windows.net/v2/) at `/v2/`. Release `1798909019552` keeps the [original game](https://dreambound.z13.web.core.windows.net/) at the site root. The two games use separate save slots and preferences. The offline worker and caches belong to `/v2/`. Follow [Azure deployment](MODERNIZATION.md#azure-deployment) for updates. Running a root deployment with `--prune` could remove V2.

## Measured local build

The [playthrough and performance report](docs/validation.md) and [measurements](docs/measurements.json) cover local build `1798857130791` on top of [9d565d8](https://github.com/seabass223/Dreambound/commit/9d565d8a1c4a024f85cefe219e4f335f88d40d6c). Follow [Run locally](README.md#run-locally) to try V2. The [33-second fixed-step preview](https://github.com/seabass223/Dreambound/blob/v2-preview-1798857130791/V2/docs/Dreambound-V2-preview.mp4) lives on a separate branch. The original published game is still in place.

This pass used both linked Three.js resources. The named `mobile-game-development` skill was unavailable, so the touch work used the creator’s [fullscreen web games guide](https://github.com/seabass223/GameDevSkills/blob/main/skills/fullscreen-web-games/SKILL.md) and the game's input and layout tests.

The mountain trail has fitted timber steps, worn gravel and grass along the edges. Stones on the creek bank follow the slope and pick up a wet line at the water's surface. See [the trail and creek study](docs/validation.md#trail-and-creek-study) for the ideas taken from the creator's GameDevSkills collection and the before-and-after timings. Keep the existing island layout, game clock, routes, manual saves and ending. The current renderer still uses Three.js 0.186 and WebGL 2.

The title prepares the first turn after Continue, including geometry behind the player. Lift rides prepare the next landing, telescope, terminal camera and storm. The bunker has a new door finish and interior lighting with a backing to prevent light leaks. Cave pendants keep their shape as they fade, mist remains after the last lamp goes dark and distant pines retain more of the crown. The survey workbook supports touch selection, pinned headings and rotation.

All 13 fully rendered automated journeys reached the closing line. Seven used live timing, four used fixed steps, and two checked touchscreen and controller input at fixed steps.

In four live Chrome walks on an RTX 3060, desktop and touch emulation averaged 56.38–56.85 fps. During play, excluding the opening four intervals and the wait for night, both layouts went from 42 intervals over 100 ms on the baseline walk to two on the first run and zero on the repeat. The longest remaining pause during play in Chrome was 174 ms. On three shorter repeat routes per layout, long intervals during motion fell from 50 to zero on desktop and from 30 to zero on touch.

Allow for the costs of that preparation. The shorter route's estimated peak WebGL allocation rose by 24 MB on desktop and 21 MB on touch. Firefox on this PC lacks the parallel shader compilation extension and spends 73–74 seconds reaching the title. In Device check, jumping straight to the summit bypasses the lifts and can still take 5.3 seconds. Windows Playwright WebKit ran without Web Audio. Check mobile hardware separately.

## Remaining priorities

1. **Play on physical devices.** Repeat the [hardware checks](MODERNIZATION.md#hardware-profiling) on iOS and Android with a cold browser and again after sustained play. Include pressure on storage and memory, thermal slowdown, background resume, rotation, safe areas, touch and controller handoff. Save the Device JSON and note the exact build, hardware and browser.
2. **Check the complete route by hand.** Include clue readability, switch states, lift return journeys, telescope and terminal controls, the final descent and credits. Exercise a physical controller and mouse capture. Unattended Windows tests run without pointer lock. Check manual saving, a disconnected cold start and an update on the same origin. Record any failure and its checkpoint.
3. **Keep the cave comparison strict.** The hardware and software results differ. Use `COVERAGE=1` with `COMPARE=1` for repeated colour frames, packed depth and a ray through the differing pixel. The test can isolate the triangle that wrote a nearer depth in the full scene. Recheck the software renderer when the browser or graphics stack changes. Preserve the original regression baselines.
4. **Profile before further changes.** Compare the same cameras, detail settings, GPU and time of day, especially slow first-use frames and distant clues. After edits, repeat the route and packed journeys, verify the portable build and refresh evidence against its build ID. Label fixed-step footage. Keep changes under `V2/` and generated release folders out of Git. Publishing remains a separate decision.

## Start here

Use Node.js 24. From the repository root, run the following in a POSIX shell. Browser tests require Playwright browsers with WebGL 2 and their system dependencies. Firefox also needs working audio output.

```sh
cd V2
npm ci
npx playwright install chromium webkit firefox
npm test
npm run test:routes
npm run release
npm run verify:release
npm run preview:release
```

Leave the preview running. In a second terminal, start at the repository root and run each journey separately.

```sh
cd V2
export GAME_URL=http://127.0.0.1:4173/
MOBILE=0 WALK=1 node tools/qa/run.mjs
MOBILE=1 WALK=1 OFFLINE=1 MEMORY=1 node tools/qa/run.mjs
BROWSER=webkit MOBILE=1 WALK=1 node tools/qa/run.mjs
BROWSER=firefox MOBILE=0 WALK=1 OFFLINE_DIR=dist-release node tools/qa/run.mjs
```

For the isolated cave checks, start `npm run dev` from `V2/`. In another terminal inside `V2/`, use the address Vite prints, normally port 5173. These checks import source modules directly.

```sh
export GAME_URL=http://localhost:5173/
node tools/qa/passage.mjs
node tools/qa/switchgearFit.mjs
node tools/qa/breaker.mjs
COVERAGE=1 COMPARE=1 SPOKES=11 WIDTH=480 HEIGHT=270 SHOTS=spoke3_0in,spoke0_0in,spoke1_0in,spoke2_0in,spoke3_1in,spoke0_1in,across,vault,halls,dark,shade,entrance,lit,wide node tools/qa/switchgear.mjs
BROWSER=webkit MASKS=1 COVERAGE=1 COMPARE=1 WIDTH=1264 HEIGHT=711 node tools/qa/switchgear.mjs
```

See [Reproduce the checks](MODERNIZATION.md#reproduce-the-checks) for additional browser, save, update, audio and regression commands. On a WebKit build without a Web Audio API, use `NO_WEB_AUDIO=1` for a separate silent playthrough. The standard walk still requires working audio.
