# Dreambound V2 handoff

Continue the existing remaster in **`V2/` on `main`**. The original game lives at the repository root. Keep it intact. The last game commit at handoff was [844d89d](https://github.com/seabass223/Dreambound/commit/844d89de260bbde0377c74cba51da45b0b0242da). Check GitHub for later changes before editing. Start from the repository, since temporary previews, local captures and scratch files from the previous chat may be unavailable.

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

## Evidence and remaining gaps

| Build | What the previous chat verified |
| --- | --- |
| Committed game at 844d89d | Clean dependency installation, `npm test`, 2,385 passing route cases, release build and integrity verification. The offline inventory contained 190 files and 116,013,838 bytes. The release verifier checked 18 models and 145 images. |
| Final cave work | 799,520 first-surface hits across 883 camera positions passed the visibility check. All 64 pilot readings across 16 switch combinations passed. The new breaker mix passed Chromium, WebKit and Firefox at 44.1 and 48 kHz. |
| Earlier remaster builds | Automated journeys reached the ending on Chromium desktop, Chromium touch, WebKit touch and Firefox. Separate checks covered offline resume, controller input, context recovery and migration of an original save. Later changes included clouds, vegetation, cliffs, tunnel rendering, generator details and sound. Repeat the full journeys on the current commit. |

**Hardware performance is still unknown.** The cloud renderer used software graphics. Emulated phones, fixed-step footage and triangle counts cannot establish real-device FPS. Historical numbers in the documentation include earlier builds. The original published game was left in place.

## Remaining work in priority order

1. **Run the packed game through the ending again.** Use the commands below. Check manual play as well, especially clues, switch states, lift return journeys, telescope and terminal controls, the final descent and credits. Test a fresh start, late save, reload, offline cold launch and update from the previous release. Keep the save origin stable. Record the exact commit, browser and failing checkpoint for any regression.
2. **Measure sustained frame time on hardware.** Use [Hardware profiling](MODERNIZATION.md#hardware-profiling) on a desktop GPU and available iOS and Android devices. Save the six-scene Device check JSON cold and after warmup. In real play, use **Debug → Show profiler** through dense trees, the creek, cabin mirror, observatory, generator and repeated rides. Record p95 frame interval, worst hitch, resolution, foliage range, draw calls and GPU time where supported. Check thermal slowdown, memory pressure, background resume, rotation, safe areas, touch and controller handoff. If hardware is unavailable, leave that limitation explicit.
3. **Resolve the remaining Chromium comparison.** In the final 14-view spot check, one colour channel differed by 2 out of 255 in `spoke3_1in`. Repeat renders with culling unchanged also showed small variations in earlier tests. WebKit matched all 49 generator and doorway views. Reproduce with the development server below. Compare repeated identical frames and depth or flat-colour coverage before changing `src/render/passage.js` or loosening assertions. No missing visible surface was found in the ray tests.
4. **Polish and profile cave illumination.** In `src/render/lampMist.js`, the pendant’s shape currently depends on faded intensity. Keep fixture type stable as it fades. In `src/render/airLight.js`, check for a haze jump when the last visible lamp goes out. Profile the full-resolution fog calculation. If costly, test early rejection or reuse the half-resolution light-shaft target underground. Compare bright and dark corridors, foreground edges, all switch combinations and elevator transitions before retaining an optimization.
5. **Follow the measurements outdoors and at startup.** Profile `averageColor` and `atlasSampler` in `src/render/lod.js` on a cold launch. Average colours already use a WeakMap. Check whether deferring atlas readback until a surviving vertex needs AO saves time. Review wind, tree silhouettes, LOD transitions, cloud motion, water shimmer, rock seams and shadow stability while walking and through the scope. Compare the same cameras and settings before and after edits. Preserve distant clues and collision.
6. **Refresh release evidence after changes.** Rebuild and verify the portable package. Recheck upgrades, saves and the ending. Replace stale benchmark tables, screenshots and footage only with captures from the identified build. Label fixed-step video clearly. Keep source changes under `V2/` and keep generated release folders out of Git. Publishing over the original site is a separate decision.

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
COMPARE=1 SPOKES=11 WIDTH=480 HEIGHT=270 SHOTS=spoke3_0in,spoke0_0in,spoke1_0in,spoke2_0in,spoke3_1in,spoke0_1in,across,vault,halls,dark,shade,entrance,lit,wide node tools/qa/switchgear.mjs
BROWSER=webkit MASKS=1 COMPARE=1 WIDTH=1264 HEIGHT=711 node tools/qa/switchgear.mjs
```

See [Reproduce the checks](MODERNIZATION.md#reproduce-the-checks) for additional browser, save, update, audio and regression commands. Keep the original regression baselines until any difference is understood. The most useful next deliverable is a current-build playthrough report paired with hardware frame-time measurements and fixes for the largest observed problems.
