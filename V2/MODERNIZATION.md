# Dreambound · renderer and release notes

The V2 folder extends [Kyle Sebestyen’s Dreambound](https://github.com/seabass223/Dreambound/tree/63a1a59a7484d1f1f4488389a328ddc15c9a7e14). The islands, lifts, puzzles, clues, time cycle and ending remain in the same world. See [Play](README.md#play) for controls and [Art and sound](ART.md) for asset credits. The original technical reference contains puzzle spoilers.

## How the scene scales

The underground renderer builds 218 cross sections from the original rock mesh. A camera looking down a tunnel can discard geometry behind a blind bend. The gate tests run only for the main camera. The generator uses the original switch and meter pivots, with new castings, handles, lenses and circuit-driven lighting. The pendant keeps its broad beam as it fades. Ambient mist remains when the last visible light goes out. Run `node tools/qa/passage.mjs` and `node tools/qa/switchgearFit.mjs` for visibility and clearance checks.

- **Each island has a silhouette.** The camera selects terrain and prop detail by distance and field of view. Through the telescope, distant instruments and foliage recover detail. Opaque geometry uses simplified, vertex-coloured stand-ins. Moving parts and text have their own visibility rules.
- **Foliage changes in stages.** Close pines carry tapered wood and curved sprays. As the side shoots disappear, the middle tier keeps more lower branches and folds each spray around its midrib. The next tier rolls a subset of those branches around the same axes. The three tiers keep 105, 76 and 52 sprays respectively. At long range, two views baked from the actual trees give each tree its silhouette. The mesh follows the outline of the foliage to avoid shading large transparent corners. Complementary coverage handles transitions. The sequoia estimates the thickness of the crown between each spray and the sun and shares its smaller crown with the shadow pass.
- **Walls and instruments share materials.** Within 60 metres, large opaque merged meshes can send a shorter index list to the camera. The renderer groups 96 neighbouring triangles at a time, tests their bounds and selects the shorter list only if at least 30% can be removed. A stationary view reuses its selection. Animated vertices remain eligible to draw. Mirror, shadow and primary views have separate visibility rules.
- **Only visible terrain needs cloud relief.** The renderer tests groups of cloud triangles and banks of basalt columns against a conservative region inside each closed island. The open caps keep their full view. Camera tests inside the cabin also reject decorative plants hidden behind walls, independently of which plants cast shadows.
- **The bunker door controls the view outside.** With the door shut, the renderer can omit distant buildings and plants when the doorway is completely outside the frame. A margin around the opening preserves daylight through the clearance. Turning towards it, rattling the lock or opening the door brings the exterior back. The door and lever use the existing metal maps and one draw. The concrete steps pick up cool light from the doorway and warm light from the room below.
- **A sealed lift buys time for the next landing.** It keeps the car, its controls and lights, queues nearby shader and texture preparation and, on touch devices, releases previous local GPU maps. The world simulation, collision, decoded source data and saves stay live. The player can ride away again without a network request. This reduces graphics residency while keeping the initial download self-contained.
- **The scene reacts to frame time.** At startup a phone or tablet uses at most 1.05 million pixels and 1.6× device pixel ratio. Desktop ceilings are 2.6 million and 2×. A sustained excess of frames over 20.8 ms reduces resolution and the gathering distance for small plants. The controller measures display intervals separately from the 50 ms limit on physics steps. One long frame has limited influence. Repeated intervals over 50 ms trigger a faster cut after one second of accumulated samples. Each interval contributes up to 125 ms. A stable run restores detail gradually.
- **Sun and storm share one shadow map.** The renderer makes the refresh decision after the weather has moved the light. Under sustained load it reuses the existing depth map for longer. A clock jump, a metre of travel, a cut, a lightning strike and the first frame after the flash can all force an immediate refresh. At 60 updates per second the walking test recorded 20 map renders per second at 1024² and 30 at 2048² or 4096². In the reduced mode this fell to 12 and 15 respectively. The map keeps the resolution selected in Graphics.
- **The dresser mirror draws a narrow view.** The virtual eye sits across the glass from the player. The four sides of its viewing volume pass through the edges of the mirror with a 1% margin. A 256 × 256 texture can therefore show the reflection in greater detail than a 384 × 256 texture covering the entire camera view. Turning in place can reuse the image. Other polished surfaces in the house share a room probe. The observatory uses its own high dynamic range room capture, filtered in advance for metals of different roughness. The hearth and the underground hub share one light slot, keeping six active point light slots throughout the game.
- **Lighting uses the rendered depth.** Ambient occlusion, shafts through branches and window frames, bloom and temporal edge reconstruction work before the final display transform. FXAA is the touch default. Desktop defaults to TAA. A reduced budget switches the temporal pass to FXAA and suspends some depth effects and the dresser’s reflection. The CRT and high-angle telescope skip the outside world when it is entirely hidden.
- **Materials respond to weather.** The land blends scanned surfaces with the original paths, particle scatter and shore masks. Rock joints, wet paving, cave surfaces near powered lamps, mist and falling water have separate shading. The stream blends over the creek bed. Local reflections, foam, absorption and moving caustics change with the water depth, current, light and state of the source. It saves a second scene render for refraction. The camera, illumination and particle systems all run in the game.
- **Sound follows location.** A canopy, cavern and storm bed crossfade under the original Web Audio mix. Triggered effects follow the lift, rock collapse, breaker handles, dripping water, birds taking off and frogs entering the water. A separate bank holds 32 footstep variations with surface, stride and left or right foot selection. The listener moves between wind, shelter, lift isolation and cave reverb. The procedural mix continues on browsers without FLAC. If a gamepad cannot unlock audio, a tap can enable it later.

![Light through the dome and the kitchen doorway, captured in the game](docs/cabin.png)

*Sunset reaches the bedroom through the kitchen and the dome. The wall print, reflection and doorway are in the game.*

### Trail and creek

![Oak steps narrowing on the inside of a hairpin above the clouds](docs/hairpin.png)

*The mountain path at eye level in build 1798857130791. The inside corners of the sleepers narrow so they clear the next step. The timber and the gravel each take one draw.*

The trail follows the original surveyed heights, width, step spacing and collision ramp. At each step the renderer measures the clearance to the next and previous sleeper at both ends. It tapers 52 of the 133 sleepers and joins the gravel inside each board. A worn strip follows the tread, the last tufts of grass narrow beside the edging, and the foot of each board picks up soil colour. The pins, bevels and end grain fade with their size on screen. The distant geometry cache uses the same fitted surface.

At the creek, the bank normal controls each small stone’s tilt and depth. A taller underside lets the larger stones reach the bed while preserving their exposed tops. The shader uses the creek level, mineral pattern and rain to change the colour and roughness. The same terrain texture that holds grass contact shadows also grounds the stones. Short flecks of foam follow the current past them.

These changes apply ideas from [Procedural Worlds](https://github.com/proyecto26/procedural-island-skills/blob/main/skills/procedural-worlds/references/rendering.md) and [Procedural Ground Cover](https://github.com/seabass223/GameDevSkills/blob/main/skills/procedural-ground-cover/SKILL.md) to the existing meshes and maps. V2 keeps its WebGL renderer, authored paths and fixed seeds. See [Art and sound](ART.md#surface-scans) for the source textures and [hardware profiling](#hardware-profiling) for the repeatable test.

### Preparing the next view

The title covers one small draw of the waking or restored view. Three.js links nearby instance materials, the wake-up blur and the lift's combined antialiasing pass while the room prepares. The screen passes use the same vertex attributes and output targets as their first real frames. A different layout can trigger another shader compilation.

**Continue** restores movement after 0.6 seconds. Loading a save therefore prepares the active levels of detail behind the player as well. The engine uploads their textures in batches and submits the geometry inside the same small drawing area. It restores the camera culling flags before play. Once the title starts to fade, the Begin button stops animating its hover shadow to avoid repainting the title over the first frames.

When the driver supports parallel compilation, idle frames request nearby shaders and both sides of prop fades. At each landing the engine prioritises geometry facing the doors. It checks program readiness before a draw can block the moving car.

Without `KHR_parallel_shader_compile`, the first uniform lookup can block the game until the driver finishes a whole queue of shaders. The title now shows **Preparing materials** as it links the scene, including depth materials and both sides of fades. It reads each new program's uniforms immediately and yields between batches. A context reset during this stage restarts the pass. This costs extra startup time on these browsers. Detailed geometry and large textures can still wait for the appropriate lift.

Some shots can change the view much faster than the player walks. On the way to the observatory, the engine prepares the magnified sightline to the rocks. The bunker approach covers the terminal camera and the debris and sparks that only appear when the charges fire. The last lift queues the rain, lightning and meadow shaders before the descent. These requests leave the camera and the puzzle state alone.

On touch, the observatory also gets a 1024 × 1024 copy of the tower colour atlas for the telescope. It comes from the same download as the full 2048 × 2048 labels. Looking away from the eyepiece restores the full map, and leaving the mountain releases the smaller GPU allocation. The signal lamps keep their own materials. A browser without bitmap resizing can use the full map throughout.

On desktop, the loader decodes seventeen large textures ahead of time where `ImageBitmap` is available. On touch, the loader keeps compressed responses for ten full-size maps, including the generator lightmaps, lift interior and observatory papers. During startup and lift rides it decodes one temporary bitmap at a time. The upload restores the original image for later rides and graphics recovery. If the decoder fails, changes the image dimensions or takes over 16 frames or 250 ms, the queue can use the original directly. Canceling a ride releases the temporary bitmap, even if it finishes decoding later.

## Release inventory

The release is a self-hosted static site. Serve the complete `dist-release/` directory over HTTPS or localhost. Do not apply a server-side gzip header to the binary packs. The game reads and verifies those containers itself.

Run `npm run release` from `V2/` for the exact raw, packed and offline sizes of the current build. The offline payload is roughly 116 MB. The builder writes each required path and size into `dist-release/release.json`. Browser storage, working space during an update, HTTP headers and any platform-specific overhead are additional. The separate device test and instructions sit outside the game directory. The original development assets remain in the source.

The first installation can use more bandwidth than the inventory size. The server-side counters include all completed responses and count duplicate requests. In a fresh WebKit touch profile on an earlier build the local HTTP server recorded 108,342,201 response bytes across 169 distinct paths. Response headers, retries and transport overhead depend on the browser and hosting service.

The builder checks a byte-exact round trip for each gzip input. It writes the game and two workers as independent IMW1 packs. There are also 18 model archives, two light probes and the distant geometry index. It also checks lossless mesh attributes, winding, node relationships, transforms and animation samples. The End mechanism uses direct gzip to preserve signed zero in its source. The model atlases use lossless WebP at their original URLs when smaller. Run `npm run verify:release` to compare every decoded image and model against its source.

Three existing model JPEGs stayed byte-identical. Already compressed PBR maps, fonts, FLAC, icons and illustrations stay as media files. CSS, the launcher, fallback decoder, manifest, notices and service worker are served directly. The downloadable archive includes the separate device test, instructions and credits. The game makes no requests to third-party art or audio services.

The service worker pins an open page to one release. An update is staged and verified before selection. Selecting Later keeps the current version. At launch use **Offline ready** to check installation. Before travel, launch the installed icon online, wait for readiness, close it and cold-launch the same icon in airplane mode. A browser, profile, site origin or Home Screen container can have a separate save. The operating system may evict the cached files. Use **Game → Save** to record progress.

In Firefox, starting the renderer under heavy CPU load could interrupt requests from the installer even after the game had downloaded those files. The installer now checks the shared staging cache directly. If a fetch fails it looks again for verified bytes, then tries one independent request for anything missing or invalid. Tests cover a completed write, an interruption on each side of the write, stale data and a permanent failure. If no verified copy is available, the install stays unselected. The player can continue online and choose **Retry**.

On a first visit, the engine and offline installer share the large downloads. Model loading waits for the worker to take control and identify its temporary cache. If the installer stops making progress for five seconds after the main pack is decoded, the game can start online. A local selection allows an installed game to start without waiting for registration or a network check.

Where the browser supports Web Locks, closing the tab during a first download leaves a resumable copy. The next visit checks its files before sharing them with the renderer. Valid files reduce the remaining download and count towards saved bytes. Damaged files are replaced. The same process handles **Retry** after a connection failure. Browsers without Web Locks can still install a complete copy in a separate cache.

An earlier update test changed seven files totalling 1,677,063 bytes. They are the HTML launcher, game pack, texture worker, two distant-tree images, footstep bank and observatory probe. The other 161 game files could be reused in that test. The update inventory is a separate request. Future patch sizes depend on which files change.

To update only the inline installer in a tested release, edit `tools/release/launch.js` and run `node tools/release/launcher.mjs ../next-release` with a fresh output path. This checks the existing `dist-release/`, preserves the tested game pack and its build stamp and writes a new release number, HTML and inventory in the new directory. Verify the new directory separately before switching. Use the full build for changes to the game, HTML template, service worker or assets.

### Azure deployment

[Dreambound V2](https://dreambound.z13.web.core.windows.net/v2/) shares the original game's host. The V2 uploader requires `DEPLOY_PREFIX=v2` for this site's `$web` container. Keep the deployment credential in the environment or in the ignored `V2/tools/deploy/.env`. Run these commands from `V2/` with a Playwright browser available for the isolation test.

```sh
npm run release -- --v2-site
npm run verify:release
node tools/qa/sideBySide.mjs
npm run deploy -- --release --no-build --dry-run
```

Check that the preview targets `$web/v2/` before running `npm run deploy -- --release --no-build`. The uploader sends assets first, then the launcher, then the update inventory. Leave pruning off. A root-level deployment with `--prune` from the original project can remove the entire V2 folder.

Azure returns the directory index at both `/v2` and `/v2/`. The site build sets the base before preloading and redirects the short URL to `/v2/`, keeping the query and fragment. The worker's scope, manifest start URL and cache names use this directory. Local storage is shared across a host, so the game prefixes its keys with `v2:` in this directory. Other installation paths keep their existing keys. The save format is unchanged.

For other hosts or a local preview at the root, build with `npm run release` and run `npm run verify:release`. The portable launcher uses relative URLs. For either build, `npm run deploy -- --release --no-build --stage` stages a byte-for-byte copy in `dist-deploy/` without a key. The uploader verifies sizes, hashes, launcher version, worker references and the complete file list. It serves the packs without an HTTP content encoding and uses the actual media type for WebP atlases.

On 2 January 2027 the public release `1798909019552` matched all 191 files by size and stored checksum. The original homepage retained its SHA-256 hash and all 131 objects outside `v2/` retained their ETags. The launcher update from the first hosted build reused 189 files and preserved a V2 save across an offline restart.

## What was measured

See the [V2 playthrough and GPU report](docs/validation.md) for the current packed build, desktop measurements and remaining device checks.

### Earlier software-rendered builds

The tables and playthrough accounts below describe the earlier builds. The [current measurements](docs/validation.md) use a hardware-backed desktop browser and identify the exact portable release.

The earlier test host had four CPU cores available to the processes, 16 GiB of memory and a software WebGL 2 adapter. Chromium reported ANGLE with SwiftShader. These measurements describe workload, correctness and behaviour under pressure on that host.

### Startup and frame time

These fresh visits to the packed release used localhost and the regular title screen. No other test browser was drawing. **Begin dream** is the point at which the player can enter the world.

| Browser in the test host | Buffer | Launch screen | Begin dream | Offline ready |
| --- | ---: | ---: | ---: | ---: |
| Chromium desktop | 1152 × 648 | 546 ms | 128,756 ms | 128,799 ms |
| WebKit touch emulation | 740 × 380 | 92 ms | 82,454 ms | 83,289 ms |

With GPU hardware unavailable, the six-scene [device check](#hardware-profiling) ran slowly. The following readings come from separate, isolated runs of the packed game, using real animation callbacks and adaptive resolution. Both started at 704 × 396. The test replaces player input with a moving camera and disables audio. WebKit on Linux ran with software GL forced. Its generic adapter string did not trip the detector.

| Software renderer | Intervals | Elapsed during measurements | FPS | Median | 95th percentile | Smallest buffer |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium, SwiftShader | 20 | 90.730 s | 0.22 | 3,433 ms | 8,516 ms | 563 × 316 |
| WebKit, software GL | 98 | 40.970 s | 2.39 | 279 ms | 1,310 ms | 464 × 261 |

The CPU-only environment could not run this game at a playable interactive rate. Most individual scenes had fewer than 20 intervals. Treat the percentiles with care. These are measurements of this environment. They cannot predict phone or desktop GPU speed. The raw exports are in [Chromium readings](docs/frames-chromium.json) and [WebKit readings](docs/frames-webkit.json).

### Scene workload

For comparison across builds, the following counts come from the renderer. They include shadow work and postprocessing. A single frame after a camera change can cost more than steady play. Foliage, cloud cover, camera heading and whether the sun map needs refreshing also change the result.

| Captured desktop view | Draw calls | Triangles |
| --- | ---: | ---: |
| Waking in the cabin | 249 | 668,979 |
| Observatory | 133 | 505,838 |
| Star field in the eyepiece | 11 | 2,217 |
| Seated at the terminal | 29 | 94,971 |
| Riverbank | 123 | 410,283 |
| Looking across at the falls | 78 | 289,481 |

At the forest trail camera, keeping the resolution, shadow refresh and antialiasing fixed while reducing the vegetation range took geometry from 489,559 to 407,948 triangles. Restoring the range brought it back to 489,559. All three samples used 192 draws. That 16.7% reduction measures triangles only.

The first four samples come from the continuous desktop test at 1120 × 630. The two outdoor samples are independent 960 × 540 camera cuts with the same time-of-day parameter. They count geometry submissions, including repeated draws of geometry. They do not capture fragment shading cost or time waiting for a GPU.

### Memory during travel

The disconnected Chromium run used a 740 × 380 CSS pixel touch viewport at 2× screen density. Of the 111 model maps, 48 used a smaller top mip. The model image count fell from 138,905,536 to 82,220,032 pixels, a reduction of 40.81%. The source art and downloaded packs are unchanged. Across the journey, the game released local GPU textures 152 times. The same texture can be released more than once when the player revisits an island.

The highest sum of WebGL storage requests was 335,922,452 bytes (320.4 MiB) during the sampled walk with ride preparation enabled. The counter in `tools/qa/resources.js` tracks textures, mip levels, buffers and renderbuffers. The backbuffer, driver overhead and device-specific memory compression are outside this estimate. The route renders checkpoints, so uncaptured play can allocate more.

On Linux, 101 samples of the test browser's process tree during the disconnected launch and walk reached 2.19 GiB of proportional set size. The desktop run reached 2.39 GiB across 111 samples. These are the highest observations, sampled every few seconds. This includes the browser, decoded art, code, heaps and software renderer. Shared pages count in proportion to the processes using them. These measurements overlap with the WebGL estimate. They cannot be added together or used to predict the memory needs of a specific phone.

### Geometry and visibility checks

- Across 55 selected meshes, the shadow geometry totals 146,677 triangles compared with 688,333 for the visible versions. The memory and draw savings at a specific location depend on visibility.
- The mirror test checks the real Three.js reflection matrix and the clipping plane with 12,288 rays from 512 positions, including oblique views. The target has 65,536 pixels, down from 98,304.
- The sequoia test checks the crown in 64 directions. Its shadow shares the smaller 7,686-triangle mesh. The close crown uses 30,744 triangles.
- The cabin tests sample 37,440 lines of sight and 48 headings. Culling plants outside the window openings reduced instanced submissions from 5,151,574 to 3,886,802 across the headings. An earlier paired WebKit check over six rendered views removed 288,802 triangles in total, with identical pixels.
- The root test found ground contact for all 299 trees over 7,176 footprint corners. One tree needed a shorter root. The near pine mesh omits 19.3% of a rectangular spray's area. Distant pine silhouettes omit 40.7–40.8% and distant broadleaf silhouettes omit 59.6%. The mask test checks the retained opaque pixels in both views. These percentages describe mesh coverage, independent of the GPU's early depth rejection.
- For 39 opaque meshes the clipping test examined 7,414 groups. It rejected 3,779,296 submitted triangles across the camera sweep and retained 517,120 moving triangles. The test also checks that later raycasts, shadow ranges and successive views use the correct indices.
- The observatory console adds 3,502 triangles to the existing materials. Gear trim moves with the controls. The two handwheels can only be used from the operating side of the case. Tests check assisted and precise selection as well as daylight and night views. The RGB9_E5 light probe occupies 344,064 bytes in memory and 156,595 in the packed release.
- The cloud tests cover 128 views. The column visibility checks cast 165,872 sample rays. The frame controller tests include 14 sustained-load, transient-spike and high-refresh cases.

### Comparison with the original game

![The observatory against the distant dome, waterfall and power tower](docs/observatory.png)

*The summit, captured from packed build 1798857130791 at 1440 × 810. The seventh frame used 163 draws. The camera submitted 441,103 triangles, shadows 99,985 and postprocessing 13.*

I built the original at `63a1a59` separately and recorded its default world and walking cases with its own harness. The renderer branch retained 9,414 values exactly across the two default world records. Eleven changed. Five identify the updated cliff fragment shaders, four cover the two bevelled paving meshes at the End, and two describe the new LOD entry for the mine blueprint. All 77 recorded feature connections were present.

The original had 51 failing cases in its default 2,385-route suite and 62 with wall effects disabled. Those failures involved the camera getting too close to rock or the player landing on a cliff after walking off. The controller now checks capsule and eye clearance against the rock surface and rejects false ground contacts below the rim. Doorways, independent platforms, ladders and the authored stairway keep their own collisions.

Both configurations passed 2,385 of 2,385 cases. In each configuration, 2,239 cliff-edge traces changed. Every case outside the cliff group is unchanged. The default comparison also passed 328 feature gates. The [regression notes](tools/regress/README.md#gate-per-stage) cover the deliberate geometry changes, the two named cave-mouth shader checks and the deterministic baseline.

### What the playthrough does

Chromium desktop, Chromium touch with the network disabled, Playwright WebKit touch and Firefox desktop each passed 41 checkpoints. The full-route test starts at **Begin dream**. It supplies movement, look and interaction inputs to the player, walks the paths, uses the ladders and lifts, works the puzzles, enters terminal commands and crosses the final area. It uses the game's time setting to reach the appropriate hour. It never places the player at a destination or loads a completed save.

Both desktop runs used keyboard events in the terminal. Both touch runs used browser taps on the on-screen keys, including Shift, arrows and the command to close a spreadsheet. All four checked that the sound was active at the final interaction, waited through the entire credits roll and saw the closing line. Each checked a further 120 simulation steps with no new 3D renders, suspended sound and no audio prompt.

The driver advances the simulation in fixed steps, renders selected frames and uses the game's live movement and interaction code. The route is automated and knows the puzzle solutions. Separate tests check the real launch path, browser events and graphics. The faster save-and-continue test can reposition the player between interactions and has a different purpose.

An additional WebKit touch run covered 21,693 input intervals. It held the controls through three game updates per interval for 65,079 steps at a simulated 60 Hz. All 41 checkpoints passed, including the ledges, ladders, wheels and falling staircase. This run suppressed rendering. The step count tests timing and collision, independently of how quickly a device can draw a frame.

A separate continuous route in Chromium went from the title to **Thanks for playing** on a simulated standard controller. The driver supplied axes and buttons through `navigator.getGamepads()` and stepped the main loop at 20 simulated Hz with rendering suppressed. The game polled the controller 33,286 times in this run. All 40 gameplay checkpoints passed, including the narrow ledges, ladders, small switches, telescope wheels and final crossing. The driver waited 6,411 ticks for night using the normal clock. It operated the on-screen keyboard with the D-pad for five terminal tasks. No saved progress, keyboard events from the driver, player placement or time setting changes were needed.

In a separate Chromium touch test the browser went offline after installation. It started a fresh game, saved through the menu after the detonation, closed the page and launched again while disconnected. **Continue** restored the terminal, telescope and released rocks. All 57 checks passed through the closing line. This save test uses the assisted route described above.

For compatibility, the unmodified original build at `63a1a59` wrote a late-game save through its own menu. The remaster loaded that JSON in a fresh Chromium touch profile. The terminal, blast, bunker, lounge, lifts, tower panels, generator switches, power, rocks and observatory all matched the saved values exactly. The assisted route continued from that save through the storm and closing line.

### Devices and limitations

Chromium and Playwright WebKit exercised touch layouts, simulated safe insets, short landscape, rotation, help, controller focus and disconnect recovery. The fixture expands a 402 × 812 viewport to 402 × 874 with 62 px above and 34 px below. It uses the actual UI, input and lifecycle modules over a test canvas. The Chromium event tests also cover double-taps, simultaneous touches, pinch and cancellation. The wake lock, fullscreen and standard controller interfaces are simulated in these checks.

The WebKit engine on Linux does not reproduce the system chrome, installed container or thermal behaviour of an iPhone. There was no physical phone, tablet, controller, native Safari Home Screen launch or hardware GPU in this test environment. Confirm rotation, touch alignment, cold offline launch, memory under repeated travel and sustained frame time on each target device before distribution.

### Sound and credits

The browser checks decode all ten FLAC files, measure the three loop boundaries and render the lift and collapse effects through their actual gain paths. For footsteps the tests render 192 contacts per sample rate at 44.1 and 48 kHz. They exercise eight surfaces, alternating feet, walking and running speeds, variable pitch, floorboard creaks and the synthesized fallback. Chromium, WebKit and Firefox passed. The 65 synthesis and routing checks also passed. Stereo levels and seams are measured digitally. Loudspeaker response and Bluetooth latency depend on the listening device.

Firefox used a local virtual 48 kHz stereo output. With no output device its audio clock stayed stopped. A sink configured with a two-second buffer also took about two seconds to resume, exceeding the rapid-return check's 600 ms observation window. On a 50 ms buffer the same test passed for one and five immediate tab returns and three graphics interruptions, with one sound graph, an advancing clock and no prompt left onscreen.

The mixer avoids sending unchanged listener positions and gain targets. Over 3,600 simulated frames at 60 Hz, scheduled parameter changes fell from 155,658 to 61,098 with 782 nodes in both runs. The project's reference renderer produced identical output across 1,152,000 samples in a separate comparison. In real Chromium and WebKit offline audio contexts at 44.1 and 48 kHz, replacing repeated targets with eight changes over 720 frames kept relative RMS error below 0.04%. These are counts and waveform measurements. They do not establish a specific CPU time saving.

One test found that WebKit could finish suspending audio after a quick return to the tab. The game now rechecks whether it is visible and the graphics context is available when suspension finishes. With real Web Audio contexts and simulated page and graphics events, both engines recovered from an immediate return, five consecutive returns, simultaneous interruptions and a tap following an external pause. Each test started the sound graph once. Once the final fade finishes, the game suspends the mix on purpose and leaves the credits to the browser compositor. Returning to the tab or tapping the closing line keeps the ending silent.


## Reproduce the checks

Run these commands from the `V2/` folder.

On Windows, the shared headless test launcher disables pointer lock inside its temporary browser contexts. This keeps automated clicks from recentering the desktop cursor. Verify mouse capture separately in interactive play. The shipped game retains the normal mouse controls.

Use Node.js 24, a fresh checkout and a recent Chromium. The tests use Playwright. They pick up `/usr/bin/chromium` or a Playwright install. Set `CHROMIUM` for a different executable. For Playwright WebKit or Firefox, use `BROWSER=webkit` or `BROWSER=firefox` with an optional `WEBKIT` or `FIREFOX` path. Install the chosen browser and its system dependencies first. Firefox needs a desktop viewport, WebGL 2 and an audio output. If WebGL is unavailable in headless mode, use `HEADED=1` on a display that supports it. The examples use a POSIX shell.

```sh
npm ci
npx playwright install chromium
npm test
npm run test:routes
node tools/regress/run.mjs --compare --variant 0
node tools/regress/run.mjs --stages --jobs 2
node tools/regress/run.mjs --determinism
node tools/audio/check.mjs
node tools/qa/audioBudget.mjs
REPEATS=32 node tools/qa/lamps.mjs
node tools/qa/levels.mjs
npm run release
npm run verify:release
node tools/qa/packed.mjs
node tools/qa/offline.mjs
node tools/qa/playback.mjs
npm run preview:release
```

The offline fixture serves the real loader, recovery screen, decoder and service worker with small test payloads at a subpath. It can corrupt files, force the fallback decoder, check cooldown boundaries, simulate interrupted upgrades, defer a restart and exercise save and open-tab continuity. The full-game disconnected tests below use the real packed files.

With two complete releases on disk, run `node tools/qa/upgrade.mjs /path/to/previous/dist-release dist-release` to check an update on a temporary local server. Use different versions in ascending order. The script compares actual asset requests with the manifest difference and closes the server before the final restart.

Leave the preview server running. In a second terminal, run the browser checks one at a time. For a very slow software renderer, set `BOOT_TIMEOUT` to a larger number of milliseconds. Output defaults to `tools/qa/out/`.

```sh
export GAME_URL=http://127.0.0.1:4173/
OFFLINE=1 node tools/qa/startup.mjs
MOBILE=0 WALK=1 FRAMES=bedroom,generator,observatory,telescope,terminal,bridge,storm,pedestal node tools/qa/run.mjs
MOBILE=1 WALK=1 OFFLINE=1 MEMORY=1 FRAMES=bedroom,generator,tower,terminal,sheet,bridge,storm,pedestal node tools/qa/run.mjs
MOBILE=1 WALK=1 OFFLINE_DIR=dist-release node tools/qa/run.mjs
MOBILE=1 WALK=1 CONTACTS=1 node tools/qa/run.mjs
MOBILE=1 WALK=1 CONTACTS=1 PACED=1 OFFLINE=1 OUT=tools/qa/out/contact-walk node tools/qa/run.mjs
BROWSER=webkit MOBILE=1 WALK=1 FRAMES=bedroom,terminal,storm node tools/qa/run.mjs
BROWSER=webkit MOBILE=1 WALK=1 SIM_HZ=60 node tools/qa/run.mjs
BROWSER=firefox MOBILE=0 WALK=1 OFFLINE_DIR=dist-release node tools/qa/run.mjs
MOBILE=0 WALK=1 SIM_HZ=120 node tools/qa/run.mjs
MOBILE=0 WALK=1 PACED=live OUT=tools/qa/out/walk-desktop node tools/qa/run.mjs
MOBILE=1 WALK=1 PACED=live OUT=tools/qa/out/walk-touch node tools/qa/run.mjs
MOBILE=0 WALK=1 PACED=1 OUT=tools/qa/out/fixed-desktop node tools/qa/run.mjs
MOBILE=1 WALK=1 PACED=1 OUT=tools/qa/out/fixed-touch node tools/qa/run.mjs
MOBILE=0 EXPECTED_ATLAS=2048 OUT=tools/qa/out/eyepiece node tools/qa/eyepiece.mjs
MOBILE=1 EXPECTED_ATLAS=1024 OUT=tools/qa/out/eyepiece-touch node tools/qa/eyepiece.mjs
node tools/qa/workbook.mjs
BROWSER=webkit node tools/qa/workbook.mjs
node tools/qa/controller.mjs
PACED=1 node tools/qa/controller.mjs
OFFLINE=1 RESUME=1 node tools/qa/run.mjs
node tools/qa/antialias.mjs
MOBILE=1 OUT=tools/qa/out/shadows-mobile node tools/qa/shadowFrames.mjs
MOBILE=0 OUT=tools/qa/out/shadows-desktop node tools/qa/shadowFrames.mjs
node tools/qa/phone.mjs
node tools/qa/restore.mjs
node tools/qa/windowFrames.mjs
node tools/qa/bunkerViews.mjs
MOBILE=1 OUT=tools/qa/out/bunker-touch node tools/qa/bunkerViews.mjs
NIGHT=1 OUT=tools/qa/out/bunker-night node tools/qa/bunkerViews.mjs
ANGLES=1 WIDTH=1920 HEIGHT=1080 OUT=tools/qa/out/bunker-hd node tools/qa/bunkerViews.mjs
ANGLES=1 WIDTH=1365 HEIGHT=768 OUT=tools/qa/out/bunker-wide node tools/qa/bunkerViews.mjs
ANGLES=1 MOBILE=1 WIDTH=740 HEIGHT=1184 OUT=tools/qa/out/bunker-portrait node tools/qa/bunkerViews.mjs
ANGLES=1 NIGHT=1 WIDTH=1600 HEIGHT=900 OUT=tools/qa/out/bunker-dusk node tools/qa/bunkerViews.mjs
BROWSER=webkit OUT=tools/qa/out/bunker-webkit node tools/qa/bunkerViews.mjs
BROWSER=firefox OUT=tools/qa/out/bunker-firefox node tools/qa/bunkerViews.mjs
node tools/qa/blockFrames.mjs
PLANTS=1 OUT=tools/qa/out/plant-frames node tools/qa/blockFrames.mjs
node tools/qa/observatory.mjs
MOBILE=1 node tools/qa/transit.mjs
MOBILE=0 HZ=60 OUT=tools/qa/out/transit-desktop node tools/qa/transit.mjs
MOBILE=1 HZ=60 CYCLES=5 OUT=tools/qa/out/transit-repeat node tools/qa/transit.mjs
WIDTH=960 HEIGHT=540 REPEAT=4 LIGHT=1 SHOTS=ravine,source,gorge,reeds node tools/qa/views.mjs
```

`OFFLINE_DIR` starts a local HTTP server and checks that the first visit requested every path in the release. It closes all connections, stops the server, sets the browser offline and opens a new page. The page must report a verified offline inventory and an active worker. Only the expected failed check for a newer inventory is allowed while playing. Use `INSTALL_TRACE=1` for request and progress logs. `CONTACTS` uses Chromium's touch event protocol and requires the mobile viewport.

When a Playwright build omits both Web Audio constructors, prefix a `WALK=1` command with `NO_WEB_AUDIO=1` to check the silent fallback. This mode fails if Web Audio is present. Keep the normal sound assertions on audio-capable builds.

The live route and telescope test accept the same explicit silent mode. Their exports record Web Audio and parallel shader compilation support. Use `BROWSER=firefox` with the desktop route, or `BROWSER=webkit MOBILE=1` with the touch route, to compare browser behaviour.

On a browser without parallel shader compilation, use `BROWSER=firefox DURING_LOAD=1 node tools/qa/restore.mjs` to test a real context loss after the material counter starts moving. It also tests the cabin and trail after startup. The ordinary `restore.mjs` checks those two places on either kind of driver.

Run each paced walk by itself. Both wait five seconds at the title, render the whole journey, wait for night and check the closing line. Each writes `paced.json` with the release ID, frame intervals, checkpoint ranges, texture uploads and positions of slow frames. The timing covers the 3D portion through the cut to credits.

- `PACED=live` uses the game clock, adaptive graphics and browser animation callbacks. The script steers at about 20 decisions per second. The game continues rendering through terminal input. The test measures the full frame interval even when the simulation caps its step at 50 ms.
- `PACED=1` advances one 1/60 s step per animation callback. This keeps the drawing size fixed and records CPU time for each step. Commands and a slow renderer can stretch elapsed time beyond simulated time.

For a live comparison against the older V2 workbook, serve that build alone on a different local origin. Set `EARLIER_V2=1` and `EXPECTED_RELEASE` to the value in its `release.json`. The driver checks the server ID, uses arrows and Q in the workbook and keeps the same route. The earlier game’s timing log can omit its own build ID, so retain the console log alongside `paced.json`. Leave `EARLIER_V2` unset for current releases to exercise direct cell selection and the pinned headings.

The separate `eyepiece.mjs` test sets up two lift rides and places the player at the telescope in daylight. It measures the first magnified view, moves the gears to survey the other islands and exits. It saves the images after measurement. The shorter `workbook.mjs` test runs the shell and touch interface alone to check selection, rotation and keyboard handoff. The touch expedition uses the real in-game terminal.

The bunker test compares every pixel with room culling off and on. It covers eight headings each from the relay, car, foot of the stairs, steps and landing. It also tries the lock from outside, operates the lever from inside, then repeats the five viewpoints with the door open. `ANGLES=1` adds 84 views at oblique angles to catch light leaking through the floor, ceiling and door frames. Set `CHECK_LINING=1` to require exactly one draw of the backing in the room and none outside the locked door.

For a longer memory check, `CYCLES=5` takes all twelve lift trips five times without resetting the game. The test supplies power and the observatory coordinates so the landing queue prepares the camera relay. It renders boarding, travel, arrival and the open door on every trip. Inspect the byte and resource counts in `rides.json` at the same stop on successive circuits. The first circuit also saves pictures.

The module-level fixtures use the development server. Start `npm run dev` and use another terminal.

```sh
export GAME_URL=http://127.0.0.1:5173/
node tools/qa/mobile.mjs
node tools/qa/field.mjs
node tools/qa/footsteps.mjs
node tools/qa/breaker.mjs
node tools/qa/profiler.mjs
node tools/qa/maps.mjs
PACKED_DIR=dist-release node tools/qa/maps.mjs
SPECIES=pine SKY=.478,.19 SIZE=448 OVERLAP=1 node tools/qa/crowns.mjs
node tools/qa/shafts.mjs
node tools/qa/brushFrames.mjs
MOBILE=1 node tools/qa/brushFrames.mjs
COMPARE=1 COVERAGE=1 WIDTH=480 HEIGHT=270 SPOKES=11 SHOTS=spoke3_1in node tools/qa/switchgear.mjs
COMPARE=1 COVERAGE=1 WIDTH=1264 HEIGHT=711 MASKS=1 OUT=tools/qa/out/circuits node tools/qa/switchgear.mjs
COMPARE=1 COVERAGE=1 WIDTH=1264 HEIGHT=711 SPOKES=11 OUT=tools/qa/out/tunnels node tools/qa/switchgear.mjs
```

`PACKED_DIR` tests the desktop and touch decoders with the release bytes. It compares all four channels of each selected map after WebGL upload. The touch test also exercises late completion, cancellation, rejection, timeout, incorrect dimensions and an exception during upload.

`node tools/qa/blockFrames.mjs` and its `PLANTS=1` variant check both the scene before postprocessing and the final screen. An unchanged WebKit view still varied on the thirteenth draw. After each camera cut the test holds simulation time fixed and alternates both algorithms for 24 settling draws. It then requires three consecutive identical renders for each algorithm independently, within twelve draws per algorithm. The two stable results must match exactly on the first comparison. The log records how many renders each reference took after settling.

`brushFrames.mjs` checks the real grass and fern shaders with fixed wind. It reads the opaque depth before postprocessing and checks every pixel. Stepping through the plants must change depth. The plants must return to the original depth after the player leaves, and walking 2.3 m above the same spot must leave the image undisturbed. The test establishes the resting, recovered and elevated views independently, using six consecutive identical colour frames within 64 draws per view. Any change of depth while holding a pose fails immediately. The extra triangle used to read depth is excluded from the scene counts.

`OVERLAP` in the separate crown test compares each pair of adjacent detail levels after scaling both alpha masks to the same size. It divides the sum of their per-pixel minima by the sum of their maxima. The three comparison sizes are 224, 112 and 74 pixels for a 448-pixel input.

`COVERAGE` compares the opaque depth attachment with passage culling on and off. It repeats both colour and depth renders and checks the first differing depth sample against a ray through the original geometry. When the full scene writes a nearer value, the test bisects its indexed draws to identify a triangle that can write that value on its own. Repeated frames and depth must match exactly. The report includes browser version, dimensions and a flag for known software renderers.

### Original saves and paired screenshots

For these checks, serve the original desktop game on a second local port. Use a separate checkout of [`63a1a59`](https://github.com/seabass223/Dreambound/tree/63a1a59a7484d1f1f4488389a328ddc15c9a7e14), run `npm ci` and `npm run build`, then serve its `dist/` on port 4180. Run the commands below in the remaster checkout with the packed preview still on 4173.

```sh
export ORIGINAL_URL=http://127.0.0.1:4180/
export GAME_URL=http://127.0.0.1:4173/
node tools/qa/legacy.mjs
export WIDTH=1440 HEIGHT=810 FIXED_TIME=1 REPEAT=6
export SHOTS=bed,trail,garden,hub,machinery,tower,sleepers,hairpin,descent,mountain,study,reeds,shallows,river,redwood,gorge,hatch,stairwell
OUT=tools/qa/out/current node tools/qa/views.mjs
GAME_URL="$ORIGINAL_URL" OUT=tools/qa/out/original node tools/qa/views.mjs
node tools/qa/gallery.mjs tools/qa/out/original tools/qa/out/current tools/qa/out/gallery
node tools/qa/checkGallery.mjs tools/qa/out/gallery
unset WIDTH HEIGHT FIXED_TIME REPEAT SHOTS
```

The save test uses a temporary browser profile and copies just `dreambound.save.v1` between the two local origins. A regular browser isolates saves by origin. Keep a production upgrade on the same origin for continuity.

The gallery works directly from its `index.html` after extraction. Each pair uses the same camera, field of view, size, sky time and number of frames. Each edition uses its own desktop graphics defaults. The seventh frame is copied from the canvas to a lossless PNG. The gallery also includes the camera settings and a CSV with the first and seventh frame counts. Its files stay outside the game download.

For a second comparison, serve the V2 build from before the trail and creek changes on another port. Set `EARLIER_URL` to its game folder. Use `GALLERY_SET=editions` on the original gallery generation command above to include a link to the second gallery. The two V2 captures must use the same antialiasing mode and different release IDs.

```sh
export WIDTH=1440 HEIGHT=810 FIXED_TIME=1 PHASE=.43 REPEAT=8
export SHOTS=sleepers,hairpin,descent,mineTrail,shallows,bankStone,whitewater,creekBend
GAME_URL="$EARLIER_URL" OUT=tools/qa/out/earlier node tools/qa/views.mjs
OUT=tools/qa/out/later node tools/qa/views.mjs
GALLERY_SET=islands node tools/qa/gallery.mjs tools/qa/out/earlier tools/qa/out/later tools/qa/out/gallery/islands "$SHOTS"
node tools/qa/checkGallery.mjs tools/qa/out/gallery/islands
unset WIDTH HEIGHT FIXED_TIME PHASE REPEAT SHOTS
```

If a managed browser blocks local HTML files, serve the extracted gallery on localhost. For automated checks in that environment, prefix the last Node command with `GALLERY_FIXTURE=1`. This serves the exact gallery bytes to Playwright from memory and rejects requests outside its file list.

### Hardware profiling

To isolate the new materials, compare the same seven short walks and pans on each V2 build. Run the following pair three times in fresh browsers, switching the order for the middle pair. Choose a different output directory for each run. Repeat with `MOBILE=1` for the touch profile. Use `LEGACY=1` only for a build from before the stone water levels were available.

```sh
GAME_URL="$EARLIER_URL" LEGACY=1 OUT=tools/qa/out/first-a node tools/qa/surfaces.mjs
OUT=tools/qa/out/first-b node tools/qa/surfaces.mjs
```

Each camera gets 72 warmup frames. The next 256 run in eight batches with one synchronous pixel read per batch. The resulting milliseconds per frame describe warmed throughput. Run `node tools/qa/surfaceSummary.mjs` with the paths to the `surfaces.json` files from both builds, starting with the earlier one. The script checks the cameras and settings before averaging. The paced journeys below measure live scheduling and first visits.

After timing, the test projects every bank and creek stone against the terrain, checks the water heights and counts the rocks breaking the surface. Run `node tools/qa/trailFit.mjs` to check the fitted steps, joints and grass along the mountain trail separately.

To check a phone, tablet or desktop without a developer console, use `node tools/deploy/download.mjs ../Dreambound-play.zip`. Extract the archive and serve the directory containing `Play.txt`. With Python 3 installed, run `python3 -m http.server 8241 --bind 127.0.0.1` there and open [Device check](http://127.0.0.1:8241/Device/). To test on another device, host both `Device/` and `Dreambound/` side by side on HTTPS.

The test uses the game's own animation loop, screen resolution and adaptive settings. Its six locations share their camera paths with the movie. The camera replaces player motion. Audio, saving and collision are off. Each scene gets at least 1.6 seconds to settle, then 6.4 seconds of motion. Intervals are measured between animation callbacks with a game frame. The FPS calculation divides total measured frames by total measured time. The 95th percentile is the nearest rank. Intervals include browser scheduling. Shaders can take longer on first use, so the report also records the slowest warmup interval separately. The test does not measure GPU completion or count physical screen presentations.

Keep the tab visible and orientation fixed. Repeat after the device warms up. **Save readings** exports local JSON with individual intervals, draw calls, triangles, buffer size, foliage range and the state of reduced graphics effects. The filename and report identify the build loaded in the game tab, including when a newer release is waiting for a restart. The report flags recognised software renderers without recording a graphics card name. An unrecognised or undisclosed renderer may still be software. Views with fewer than 20 samples get a warning about percentile accuracy.

To test the page itself, run `DEVICE_URL=http://127.0.0.1:8241/Device/ node tools/qa/checkDevice.mjs` against the extracted copy. This checks the arithmetic with a simulated clock. Prefix the command with `REAL=1` to exercise the packed game.

Run these checks separately with no other test browser drawing. The Device check saves `readings.json` and `warm.json` in the same browser session. The route in `live.mjs` starts a fresh game with sound and the profiler, powers the lines, walks on the trail, pans at six locations and rides all twelve directions. It jumps between starting positions, then lets the game drive each ride in real time. The export separates camera cuts, boarding, closing, riding and opening. GPU times average the rolling readings shown on the profiler.

```sh
DEVICE_URL=http://127.0.0.1:8241/Device/ WIDTH=1920 HEIGHT=1080 REAL=1 WARM=1 node tools/qa/checkDevice.mjs
DEVICE_URL=http://127.0.0.1:8241/Device/ MOBILE=1 REAL=1 WARM=1 OUT=tools/qa/out/touch-device node tools/qa/checkDevice.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ node tools/qa/live.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ MOBILE=1 OUT=tools/qa/out/touch-live node tools/qa/live.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ MOBILE=1 MEMORY=1 OUT=tools/qa/out/touch-memory node tools/qa/live.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ node tools/qa/wake.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ MOBILE=1 OUT=tools/qa/out/touch-wake node tools/qa/wake.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ node tools/qa/resumeViews.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ MOBILE=1 OUT=tools/qa/out/touch-continue node tools/qa/resumeViews.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ MOBILE=0 WALK=1 PACED=live OUT=tools/qa/out/walk-desktop node tools/qa/run.mjs
GAME_URL=http://127.0.0.1:8241/Dreambound/ MOBILE=1 WALK=1 PACED=live OUT=tools/qa/out/walk-touch node tools/qa/run.mjs
```

`MOBILE=1` uses Chromium's touch emulation at 740 × 380 CSS pixels with a device scale factor of two. It exercises the smaller texture budget on the host GPU. Use the Device page directly for phone measurements.

For a timing reference, run `node tools/qa/cadence.mjs` and `MOBILE=1 node tools/qa/cadence.mjs` separately. Each opens a fresh browser with the corresponding viewport and WebGL buffer. It changes the clear colour once per animation callback, waits two seconds, then records a minute of intervals without game code. Use these readings to interpret the browser's cadence. Keep the game measurements unadjusted.

`MEMORY=1` on `live.mjs` records the WebGL allocations at each phase boundary and the peak since launch. Measure timing separately with the tracker off. The byte counters cover texture storage including mipmaps, geometry buffers and renderbuffers. Driver overhead, the browser backbuffer and CPU copies are outside the estimate.

For repeatable release comparisons, set `EXPECTED_RELEASE` to the version in the portable game's `release.json` when running `run.mjs`, `live.mjs`, `transit.mjs`, `eyepiece.mjs` or `checkDevice.mjs`. The check uses the build loaded by the page, including after an offline restart. The optional `EXPECTED_ATLAS` check is the width of the tower colour map in the eyepiece. On a browser that lacks bitmap resizing, expect 2048 on both controls.

Run `node tools/qa/liveSummary.mjs tools/qa/out/live/profile.json tools/qa/out/touch-live/profile.json` to reproduce the route tables. The script validates every phase against its raw intervals and reports camera cuts and boarding separately from movement. You can also pass profiles from earlier runs on the same route.

The wake-up test clicks **Begin dream** with the intro enabled. It records time to the first frame below 97% black and the return of movement, then samples another 1.5 seconds. Each run saves frame intervals in `wake.json`.

`resumeViews.mjs` starts a fresh browser process for each of three small position fixtures, presses **Continue**, looks over both shoulders and walks forward. It records intervals through the fade and separately after movement unlocks. The `RESUME=1` journey checks the full manual save and reload.

The longer `PACED=live` walk leaves the game clock, graphics budget and audio running from Begin to the end. The driver steers with game inputs, waits through the day and night cycle and operates the terminal with browser events. Its `paced.json` includes frame intervals through the 3D ending, per-checkpoint summaries and slow frames with their locations. Browser input, route planning and other test overhead can contribute to the times. The closing credits use the DOM and are checked separately. Use `PACED=1` for a controlled workload with one fixed 1/60 s simulation step per animation callback. The fixed run holds the graphics budget steady. Neither mode skips 3D draws to catch up.

Run `node tools/qa/liveSummary.mjs tools/qa/out/walk-desktop/paced.json tools/qa/out/walk-touch/paced.json` to check the two complete journeys. The first row includes every frame. The play row excludes the first four intervals and the stationary wait for night. A separate table groups delays over 100 ms during play by the next checkpoint. This locates a delay between two milestones without assuming the next action caused it.

For real play, turn on **Debug → Show profiler**. Let the initial shader work settle. Compare the frame rate, p95 display interval, scene submissions, pixel scale, vegetation range and GPU time where available. The display interval includes hitches longer than the game’s simulation time step. Disjoint GPU measurements are discarded. Test the same path after repeated elevator rides and again after the device has warmed up.

For the original repeatable hardware benchmark, start a separate tab with `?dev&nosave&skip`. Run `await bench()` in the browser console for the 1920 × 1080 sweep. Use a fresh tab for `await hitchTour({ending:true})` to exercise night, the scope, lifts, terminal and ending. The tour contains spoilers. The benchmark forces GPU synchronisation and a fixed drawing size. Its timings and live display intervals measure different things. The optional `?dev&nosave&skip&warm` launch prepares the exhaustive set of views up front. A normal launch prioritises the waking or restored view.

### In-engine camera reel

Point `GAME_URL` back to the packed preview. FFmpeg and FFprobe are optional dependencies for this capture only. Use an empty output directory for each build. An interrupted capture can reuse frames from the same build and configuration.

```sh
export GAME_URL=http://127.0.0.1:4173/
FULL=1 FPS=24 WIDTH=1280 HEIGHT=720 OUT=tools/qa/out/reel node tools/qa/reel.mjs
node tools/qa/encode.mjs tools/qa/out/reel
```

The camera follows the six Device check paths and three closer views of the steps, descent and creek. Game time advances in fixed steps and the game mixes the sound into a 48 kHz stereo buffer. The encoder combines 792 frames, applies end fades and adjusts gain. The 33-second movie is rendered offline. Its 24 fps playback rate is independent of interactive performance. Use the build ID and “fixed-step” in the movie filename to keep it paired with the tested game.
