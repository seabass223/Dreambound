# Dreambound V2 · build 1798857130791

These local tests ran on Windows across 1–2 January 2027. The tested build uses [9d565d8](https://github.com/seabass223/Dreambound/commit/9d565d8a1c4a024f85cefe219e4f335f88d40d6c) plus the changes under `V2/`. The repository root still contains the original game. You can [run V2 locally](../README.md#run-locally) or download the [compressed preview](https://github.com/seabass223/Dreambound/blob/v2-preview-1798857130791/V2/docs/Dreambound-V2-preview.mp4) from its separate branch.

**What changed in play.** All 13 fully rendered automated journeys reached the closing line. Seven used live timing, four used fixed steps, and two checked touchscreen and controller input at fixed steps. In the first live Chrome walks, pauses over 100 ms during play dropped from 42 to two on both desktop and touch emulation. There were zero in either repeat. First zoom dropped from more than 2.6 s to 31 ms in the telescope test. The mountain trail and creek gained fitted steps, worn gravel and wet stones without extra draw calls in seven matched views.

**Costs and open checks.** The shorter route used 24 MB more tracked graphics memory on desktop and 21 MB more on touch. Firefox reached the title in 73–74 s on this PC. Direct jumps between islands can still take seconds. The three hardware browser paths passed the cave comparisons, while a [software-only difference of one pixel](#visual-and-loading-checks) still fails the strict test. Real phones, physical controllers and independent play need separate checks.

## Release identity

| Item | Verified result |
| --- | --- |
| Raw Vite build | 187,417,534 bytes |
| Packed site | 116,048,628 bytes |
| Offline inventory | 190 files, 116,025,137 bytes |
| Media | 18 models with 1,114,689 vertices, 145 images with 168,839,384 pixels, 24 compressed archives |
| Game and Device check ZIP | 198 files, 116,025,798 bytes |
| ZIP SHA-256 | `e11b1f507927df1503af903fb891a0ada06f7fc5304a3396f487926b9ed942ef` |

The Windows builder normalises path separators before matching the packing rules. The verifier checks each public asset against the inventory and rejects backslashes in URLs. The staging test reopens the release, verifies every byte and media type, checks the build ID and detects a deliberately damaged copy.

The **original** in the gallery is the published game source at [63a1a59](https://github.com/seabass223/Dreambound/tree/63a1a59a7484d1f1f4488389a328ddc15c9a7e14). The **baseline** for performance is V2 build `1798774820427` from the pulled revision with the Windows packaging fix. The **earlier V2** in the separate trail and creek study is build `1798853902727`, immediately before those changes. The games ran on separate loopback origins. Each benchmark opened a fresh Playwright browser process except for the second Device run, which reused its first session. A cold launch can benefit from operating system and driver caches.


## Playthrough and persistence

The first four automated walks followed the full route and rendered selected frames. The separate late-save test placed the player near each interaction and used **Game → Save** at the Rocks landing. Continue restored the terminal command state, blast, telescope and released rocks. Each test checked the credits against real time.

| Browser and layout | Start and connectivity | Outcome |
| --- | --- | --- |
| Chrome 159 desktop | Fresh game | 41 checkpoints, sound and closing line |
| Chrome 159 touch emulation | Installed, closed the tab and reopened offline | 41 checkpoints, sound and closing line |
| WebKit 27.2 touch emulation | Fresh game | 41 checkpoints and closing line with the silent fallback |
| Firefox 162.0.1 desktop | Installed, stopped the HTTP server and reopened | 41 checkpoints, sound and closing line |
| Chrome 159 touch emulation | Manual late save and offline reload | 57 checkpoints, restored progress and closing line |

The walks included the generator, powered lifts, observatory, telescope alignment, night sky, terminal and workbook, boulders, staircase and pedestal. The test requires zero 3D draws during 120 more steps of the credits and no audio permission prompt. Sound-enabled runs require a suspended audio context at the end. The silent test checks that both Web Audio constructors are absent.

The offline touch walk recorded 220 texture evictions. It reduced 56 of 122 model maps, bringing the combined pixel count from 153,192,384 to 89,330,688. The tracked peak allocation was 422,380,467 bytes. Firefox's offline installation served 191 distinct paths and 117,422,716 bytes including repeated responses. The test checked the whole inventory with the HTTP server shut down.

**Save compatibility and updates.** A temporary profile created a late save in the original desktop game. The touch edition received just the 916-character save and finished the game with the terminal, detonation, telescope and rocks restored. A separate same-origin update began with a new save on build `1798774820427`. It fetched four changed files totalling 1,661,162 bytes. The earlier game stayed selected until restart. With the HTTP server stopped, the new release offered Continue and returned the exact original save string.

**Recovery.** Both non-development launches passed. Chrome and WebKit exercised safe areas, hit targets, rotation, pause, resume, controller disconnect and touch handoff. Across Chrome desktop and touch, Firefox desktop and WebKit touch the game restored the player and scene after forced WebGL context loss. Chrome also restored foliage range and TAA after a graphics profile change. Chrome and Firefox checked active sound after tab return, graphics recovery and rapid interruptions, plus silence after the ending. All three browsers covered interrupted installs, deferred updates, repair of damaged content, a stalled worker and the fallback without Web Locks on small offline fixtures.

**Controls.** The accelerated offline touch walk in Chrome delivered 8,421 browser input packets, including 100 combined actions and 56 typing actions. There were no keyboard events, untrusted contacts or fingers left down. The simulated controller walk polled the gamepad 32,086 times, issued five terminal commands and reached the closing line without keyboard input. A separate desktop simulation made 64,638 updates at a fixed 60 Hz with rendering suppressed.

**Fully rendered input tests.** With a new offline start, Chrome delivered 8,173 touchscreen packets across 86,804 recorded intervals, including 100 combined actions and 56 typing actions. The run passed all 41 checkpoints without keyboard input or untrusted or stuck contacts. The driver sent gestures and waited for delivery between steps. In all 1,173 intervals longer than 100 ms, that wait and other driver work took at least 80 ms. The preceding game step took at most 5.4 ms. These timings include input automation and are kept separate from the live tests.

A fresh desktop session polled a simulated standard controller 95,923 times at a simulated 60 Hz. It submitted 95,721 game frames at a 960 × 540 viewport, used five terminal commands and reached the closing line without keyboard input. The test exercises the game's polling, stick response, button handling and focus navigation. Pairing and physical stick feel still need a real controller.

Separate lift tests exercised all twelve directions at 20 Hz on touch and 60 Hz on desktop. They checked that staging happened with the doors closed, players arrived at the correct stops and the scene returned to normal on exit.

**Survey workbook.** In Chrome and WebKit the touch panel showed eight whole data rows at 740 × 380, seven at 568 × 320, eighteen at 360 × 760 and fourteen at 320 × 568. The four arrow keys each measured at least 44 × 44 CSS pixels. Tapping a cell, paging to D19, changing orientation, switching to keyboard input and closing the sheet kept the selection and the terminal prompt usable. In Chrome a horizontal drag scrolled the columns without changing the selection. The tests used the real terminal shell in isolation, alongside the in-game workbook check in each walk.

## Source checks

All 58 checks in `npm test` passed on Node 24.13.1. The default terrain passed 2,385 route cases and 334 geometry checks. Seven pre-existing measurements on the cliffs exceed the nominal limits. These meet the project's requirement to match or improve on the original. The default geometry variant compares 5,603 values exactly and 3,840 within tolerance, and omits route trace equality. With terrain flags off, all 9,443 values matched exactly, all 42 strict checks passed and the route traces matched. The original reference files were left intact.

All 14 terrain configurations passed. Two independent builds produced identical anchor files (217,543 bytes) and route files (1,048,725 bytes). All 66 audio checks passed. The control budget test counted 61,094 automation events and 824 nodes over 3,600 frames.

Chrome and Firefox exercised walking, running, alternating feet and the breaker at 44.1 and 48 kHz, including their procedural fallbacks. Both checked FLAC decoding, stereo levels, loop joins and triggered effects. Chrome, Firefox and WebKit passed the separate shaft-lighting and profiler fixtures.

## Trail and creek study

[Procedural Worlds](https://github.com/proyecto26/procedural-island-skills/blob/main/skills/procedural-worlds/references/rendering.md) suggests fitting rocks to the slope and sharing material cues where surfaces meet. The [ground cover guide](https://github.com/seabass223/GameDevSkills/blob/main/skills/procedural-ground-cover/SKILL.md) focuses on trail margins at walking height. We applied those ideas to [Dreambound’s existing terrain](../MODERNIZATION.md#trail-and-creek). The [island engine](https://github.com/proyecto26/procedural-island-skills/blob/main/skills/procedural-worlds/references/integration.md) uses a different Three.js renderer. These changes reuse the game's installed Three.js version, materials and original route data.

**Steps.** The detailed trail has 133 sleepers. The inside corners of 52 narrow around a bend. The test projects each board footprint onto the edge normals and checks the joins against the actual rotated timbers. The smallest clearance is 3.72 cm, all 1,330 seam vertices sit inside a board and no gravel triangle folds backwards. The grass check covers 1,789 verge clumps. Across all islands a separate root test found no visible gaps in 207,585 samples. The new geometry cache grew by 27 bytes. Its 45 shadow entries and 14 of the 15 distant views stayed byte-identical.

**Stones.** In the rendered game, the test transformed every vertex back to the world and compared it with the terrain. All 326 bank stones intersect the bank and project above it. Of those, 53 lie below the local water level, 124 cross it and 149 sit above it. Three larger stream stones had hung above the bed by up to 2.6 cm. Extending the undersides kept all 16 exposed tops in place. All 238 stones in the stream now meet the bed and their stored water levels agree with the creek contact query within 1 mm. The other 605 field stones have no creek water line. Both graphics profiles gave the same results.

**Cost.** The two V2 builds used identical camera paths in separate fresh Chrome sessions, at a fixed time of day. Each had three runs per layout in the order A, B, B, A, A, B. Each path warmed for 72 frames, then drew eight batches of 32 frames as quickly as possible. One pixel read at the end of each batch included graphics completion in the timing. This covers 21,504 measured frames. Desktop used TAA at 1920 × 1080. Emulated touch used FXAA at 1280 × 720 on the same RTX 3060.

| Path | Desktop ms, before → after | Touch ms, before → after | Draws, desktop / touch | Desktop triangles, before → after |
| --- | ---: | ---: | ---: | ---: |
| Climbing | 2.332 → 2.421 | 1.354 → 1.382 | 80.57 / 73.91 | 171424 → 170259 |
| Looking down at steps | 3.183 → 3.154 | 1.572 → 1.545 | 82.19 / 75.54 | 194130 → 193470 |
| Descent | 3.518 → 3.222 | 2.221 → 2.032 | 115.89 / 109.36 | 322436 → 321532 |
| Mine trail | 3.416 → 3.362 | 1.679 → 1.633 | 89.11 / 85.42 | 160872 → 160314 |
| Valley | 3.391 → 3.426 | 1.762 → 1.751 | 96.82 / 91.57 | 252207 → 258699 |
| Bank | 3.337 → 3.355 | 1.860 → 1.847 | 137.19 / 132.43 | 304282 → 313421 |
| Rapids | 3.207 → 3.240 | 1.542 → 1.538 | 70.98 / 66.88 | 124502 → 130173 |
| **Mean** | 3.198 → 3.169 | 1.713 → 1.675 | 96.11 / 90.73 | 218551 → 221124 |

The draw counts held steady in every view. The small changes in mean time fall within the spread of repeated passes. The most demanding creek view submitted 9,139 more triangles on desktop. Its mean cost rose by 0.018 ms. These are warmed throughput figures. The continuous walks include first visits and browser scheduling.

**Visual comparison.** Open the gallery's `index.html` for 18 original-to-V2 pairs, or `islands/index.html` for the eight views isolating these changes. Both sets use unchanged 1440 × 810 canvas images, matched cameras, field of view, time of day and sample counts. The original runs without antialiasing and V2 defaults to TAA. Both builds in the second set use TAA. The controls worked at 1280 × 800, 390 × 844, 740 × 380 and 320 × 568 without network access. Separate checks covered rain, night, touch, Firefox and WebKit.

The 33-second fixed-step reel contains 792 game frames at 1920 × 1080 and 24 fps, with the game’s 48 kHz stereo audio. Decoding confirmed the duration, frame count and absence of sustained black or frozen frames. The encoded soundtrack measured −20.8 LUFS integrated with a −2.2 dB peak. A [720p download](https://raw.githubusercontent.com/seabass223/Dreambound/v2-preview-1798857130791/V2/docs/Dreambound-V2-preview.mp4) keeps all 792 frames and the original AAC track in 9,631,050 bytes. A public download matched the local file byte for byte. Use the live results for interactive frame rate.

## Frame timing

Chrome 159.0.8154.113 ran headless on Windows 11 with an NVIDIA GeForce RTX 3060, driver 610.88, using ANGLE and D3D11. The desktop game rendered at 1920 × 1080. The emulated phone used a 740 × 380 viewport at device scale factor two and rendered at 1184 × 608. Both Chrome layouts held these sizes and full foliage range throughout their complete live journeys. Firefox and WebKit used the adaptive quality settings more often. The three browsers ran one at a time. All unattended Windows tests disabled pointer lock. The game still supports mouse capture.

An interval measures the time between browser animation callbacks. It includes scheduling delays and time beyond the 50 ms simulation cap. FPS divides the total number of intervals by their combined duration. Physical display timing can differ. See [Hardware profiling](../MODERNIZATION.md#hardware-profiling) and the [recorded summaries](measurements.json) to reproduce these comparisons.

### Continuous play

Every run in this table reached the closing line and passed 41 checks. The driver steered at about 20 decisions per second. It used the game's collision and interaction systems, rode the lifts and waited for night. No start used a saved position. The previous touch workbook used arrow keys and Q. The new one also received direct cell taps and paging input. The game clock, adaptive renderer and sound ran throughout, except that WebKit had no Web Audio API.

**Ready** measures navigation to the title action. The driver then allowed five seconds to read the controls. **FPS**, **p95**, **worst** and **over 100 ms** include every interval from Begin through the last 3D frame. **Play** removes just the first four opening intervals and the stationary wait for night. These are whole intervals, including game work, input, navigation planning and browser overhead. The credits use the DOM and are checked separately.

| Run | Ready, s | Intervals | fps | p95, ms | Worst, ms | Over 100 ms | Play peak, ms | Play over 100 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome desktop earlier | 9.849 | 81,872 | 55.52 | 18.80 | 5,872.80 | 43 | 5,872.80 | 42 |
| Chrome desktop 1 | 9.296 | 80,892 | 56.38 | 19.00 | 173.70 | 4 | 173.70 | 2 |
| Chrome desktop 2 | 9.233 | 83,440 | 56.85 | 18.30 | 88.40 | 0 | 34.90 | 0 |
| Chrome touch earlier | 10.577 | 81,849 | 54.86 | 19.70 | 6,462.10 | 46 | 6,462.10 | 42 |
| Chrome touch 1 | 11.142 | 81,761 | 56.76 | 18.30 | 132.00 | 3 | 132.00 | 2 |
| Chrome touch 2 | 10.060 | 82,476 | 56.79 | 18.20 | 115.20 | 1 | 51.60 | 0 |
| Firefox desktop earlier | 27.458 | 52,717 | 35.48 | 31.96 | 5,735.18 | 82 | 5,735.18 | 81 |
| Firefox desktop 1 | 72.939 | 59,216 | 40.27 | 31.92 | 79.84 | 0 | 79.56 | 0 |
| Firefox desktop 2 | 73.662 | 58,973 | 40.39 | 31.92 | 95.66 | 0 | 63.58 | 0 |
| WebKit touch earlier | 13.181 | 59,158 | 39.53 | 30.00 | 6,868.00 | 58 | 6,868.00 | 57 |
| WebKit touch 1 | 11.737 | 59,289 | 40.42 | 30.00 | 112.00 | 9 | 112.00 | 9 |

**Chrome.** In the earlier build, the longest delays on both layouts occurred during the first descent. In the two new desktop runs that section peaked at 32.8 and 33.4 ms. On touch the peaks were 112.0 and 32.7 ms. The terminal commands and blast peaked at 3,123.0 ms on desktop and 3,683.1 ms on touch in the earlier walks. The same sequence stayed at or below 35.5 ms in all four new walks.

Two long intervals on the first desktop run fell between starting and finishing the first and fourth boulder pushes. The profiler logged 5.7 and 4.1 ms of game CPU time and no WebGL allocations within three frames. On touch, one pause fell on the first descent and one before revealing the yellow plate. Neither repeat had an interval over 100 ms during play. The causes of the isolated delays remain unresolved.

**Firefox and WebKit.** Firefox on this PC lacks `KHR_parallel_shader_compile`. Finishing the programs at the title screen costs time up front. During a separate recovery test the WebGL context was lost 48% of the way through material preparation. The pass restarted, completed with 260 programs and let the player enter the game. In the first live walk the preview encoder ran for 27 seconds during the wait for night. The second ran without the encoder. The two walks averaged 40.27 and 40.39 fps and neither recorded any interval above 100 ms. Both cost about 46 s more at the title than the baseline.

WebKit recorded nine delays over 100 ms during play, eight on lift segments and one in the terminal and blast sequence. The worst was 112 ms. The silent test used a Windows build of WebKit. Only Chrome and Firefox exercised the game with sound.

Both browsers reduced quality for much of the route. The minimum drawing buffers were 1267 × 712 in Firefox and 592 × 304 in WebKit.

**Browser timing reference.** In six separate one-minute tests Chrome cleared a WebGL 2 canvas with a changing colour, with no game loaded. The test used the same viewport, buffer size and browser settings after a two-second warmup. Desktop gave 56.67, 56.73 and 56.73 callbacks per second, and touch gave 56.73, 56.77 and 56.83. The medians were 17.2 ms and the p95 was 18.1 ms in every run. The worst interval was 33.0 ms. These rates help explain why the game averages below 60 in this environment. A single pass on each of the other browsers recorded 40.17 fps in Firefox and 62.50 fps in WebKit.

<details>
<summary>Controlled steps and Chrome timings with and without the wait for night</summary>

Chrome advanced one 1/60 s simulation step on each animation callback for the four fixed runs. The graphics budget stayed fixed. Both modes rendered every step.

| Run | Intervals | Elapsed, s | fps | p95, ms | p99, ms | Worst, ms | Over 20.8 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop live 1 | 80,892 | 1,434.730 | 56.38 | 19.0 | 25.4 | 173.7 | 1,753 |
| Desktop fixed 1 | 88,412 | 1,552.915 | 56.93 | 18.3 | 19.9 | 118.8 | 605 |
| Desktop live 2 | 83,440 | 1,467.811 | 56.85 | 18.3 | 21.6 | 88.4 | 904 |
| Desktop fixed 2 | 85,847 | 1,514.586 | 56.68 | 18.3 | 24.4 | 105.4 | 1,418 |
| Touch live 1 | 81,761 | 1,440.461 | 56.76 | 18.3 | 22.2 | 132.0 | 990 |
| Touch fixed 1 | 87,500 | 1,544.815 | 56.64 | 18.3 | 21.9 | 1,674.2 | 1,011 |
| Touch live 2 | 82,476 | 1,452.415 | 56.79 | 18.2 | 22.8 | 115.2 | 1,054 |
| Touch fixed 2 | 86,903 | 1,534.116 | 56.65 | 18.3 | 23.0 | 1,671.1 | 1,178 |

**Fixed steps.** The four controlled walks recorded only six intervals longer than 100 ms. All six were at the survey terminal while the driver sent browser commands between steps. The desktop waits for input were 102.1 and 104.7 ms. On touch the driver took 1.47–1.66 s to finish tapping a command. The preceding game steps took 0.5–1.5 ms. Those gaps remain in the totals. In live mode the game renders during typing. All four sets of five boulder pushes stayed below 34 ms. The game chooses different landing positions for the rocks, so the final approach and the number of steps vary.

Removing just the stationary wait at the observatory leaves the following readings. The JSON also contains the wait itself and the breakdown by surface, tunnel and lift.

| Run | Intervals | Elapsed, s | fps | p95, ms | p99, ms | Worst, ms | Over 20.8 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop live 1 | 59,039 | 1,047.058 | 56.39 | 18.9 | 25.3 | 173.7 | 1,254 |
| Desktop fixed 1 | 65,462 | 1,150.389 | 56.90 | 18.3 | 19.9 | 118.8 | 453 |
| Desktop live 2 | 61,442 | 1,080.666 | 56.86 | 18.3 | 20.9 | 88.4 | 616 |
| Desktop fixed 2 | 62,897 | 1,109.906 | 56.67 | 18.3 | 24.1 | 105.4 | 1,001 |
| Touch live 1 | 59,743 | 1,053.767 | 56.69 | 18.3 | 23.1 | 132.0 | 779 |
| Touch fixed 1 | 64,550 | 1,140.380 | 56.60 | 18.2 | 21.3 | 1,674.2 | 686 |
| Touch live 2 | 60,484 | 1,065.420 | 56.77 | 18.2 | 22.8 | 115.2 | 767 |
| Touch fixed 2 | 63,953 | 1,130.190 | 56.59 | 18.3 | 22.6 | 1,671.1 | 837 |

</details>

### Repeated routes

The shorter profiler route fixes the time of day, powers the lifts and jumps to six camera pans, an 11.5 m walk and the twelve lift directions. It uses sound, the live adaptive renderer and the on-screen profiler. Movement includes the walk, the pans, the door animations and travel in the closed car. It excludes camera jumps and boarding. The first comparison alternates builds and input layouts across three runs each. The median columns give the middle value of the three runs. The last column totals the long intervals across them.

| Movement | Median fps | Median p95, ms | Median p99, ms | Worst in each run, ms | Total over 100 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop earlier | 54.90 | 18.6 | 25.7 | 754.4 / 755.7 / 747.9 | 50 |
| Desktop current | 56.61 | 18.6 | 26.4 | 52.2 / 34.9 / 36.5 | 0 |
| Touch earlier | 55.28 | 18.6 | 28.6 | 557.5 / 554.7 / 573.0 | 30 |
| Touch current | 56.50 | 18.6 | 27.3 | 52.2 / 33.3 / 52.9 | 0 |

The largest change was in long pauses. Earlier desktop runs paused for about three quarters of a second during each first descent. The earlier touch runs paused for over half a second at the creek. Across all six new motion tests the worst interval was 52.9 ms. Shorter delays changed less. The share of motion intervals over 20.8 ms went from 2.41% to 2.40% on desktop and from 2.62% to 2.34% on touch.

### Matched route breakdown

A separate pair of tests for each layout gives the phases below. The complete route includes the setup jumps and boarding. Draws, triangles and GPU times describe this build. GPU times average rolling timer-query readings.

**Desktop** covered 12,087 intervals over 213.47 seconds. The worst interval while moving fell from 761.1 to 34.5 ms. The renderer finished with 421 geometries, 226 textures and 277 programs, compared with 418, 224 and 230 earlier.

| Section | Earlier fps | Current fps | p95, ms | Worst, ms | Over 20.8 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Complete route | 53.74 | 56.62 | 18.8 → 18.7 | 1,822.1 → 75.0 | 377 → 240 |
| Movement and lifts | 54.59 | 56.71 | 18.8 → 18.6 | 761.1 → 34.5 | 319 → 178 |
| Pans and trail walk | 53.88 | 56.48 | 18.7 → 18.9 | 561.4 → 33.4 | 63 → 47 |
| Closed-car rides | 53.81 | 56.85 | 18.7 → 18.4 | 761.1 → 34.5 | 167 → 67 |
| Doors opening and closing | 56.45 | 56.63 | 18.9 → 18.8 | 33.4 → 33.0 | 89 → 64 |
| Boarding setups | 54.25 | 56.22 | 18.8 → 19.0 | 916.1 → 33.3 | 44 → 44 |
| Six camera jumps | 35.83 | 55.84 | 19.3 → 19.4 | 1,822.1 → 75.0 | 14 → 18 |

| Pan or walk | Earlier worst, ms | Current worst, ms | Mean draws | Mean triangles | GPU time, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cabin mirror | 330.0 | 26.7 | 143 | 237,680 | 9.99 |
| Dense trees | 417.3 | 33.3 | 171 | 337,022 | 10.05 |
| Trail walk | 32.8 | 20.2 | 162 | 318,662 | 10.32 |
| Generator | 30.7 | 23.1 | 27 | 41,074 | 5.04 |
| Observatory summit | 32.0 | 33.4 | 132 | 359,524 | 9.65 |
| Tower | 32.1 | 32.8 | 79 | 241,635 | 8.49 |
| Creek | 561.4 | 32.8 | 123 | 298,911 | 9.30 |

**Touch emulation** covered 12,016 intervals over 213.42 seconds. The longest delay during movement fell from 556.6 to 34.9 ms. The renderer ended with 421 geometries, 152 textures and 276 programs, compared with 418, 152 and 228 earlier. The first camera jump to the mirror still took 105.3 ms and the p95 in motion rose from 18.7 to 18.8 ms.

| Section | Earlier fps | Current fps | p95, ms | Worst, ms | Over 20.8 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Complete route | 54.35 | 56.30 | 18.7 → 18.8 | 1,829.2 → 105.3 | 342 → 441 |
| Movement and lifts | 55.30 | 56.34 | 18.7 → 18.8 | 556.6 → 34.9 | 298 → 367 |
| Pans and trail walk | 54.32 | 56.19 | 18.2 → 19.7 | 556.6 → 33.3 | 38 → 90 |
| Closed-car rides | 54.98 | 56.36 | 18.9 → 18.8 | 399.3 → 34.9 | 168 → 165 |
| Doors opening and closing | 56.48 | 56.40 | 18.6 → 18.8 | 33.1 → 32.7 | 92 → 112 |
| Boarding setups | 54.55 | 56.47 | 18.6 → 18.8 | 909.5 → 32.0 | 34 → 46 |
| Six camera jumps | 35.53 | 55.13 | 18.2 → 21.6 | 1,829.2 → 105.3 | 10 → 28 |

| Pan or walk | Earlier worst, ms | Current worst, ms | Mean draws | Mean triangles | GPU time, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cabin mirror | 343.1 | 32.8 | 137 | 229,380 | 9.20 |
| Dense trees | 396.1 | 32.2 | 164 | 322,964 | 8.71 |
| Trail walk | 28.9 | 32.4 | 156 | 308,722 | 9.47 |
| Generator | 27.7 | 33.3 | 28 | 42,098 | 4.71 |
| Observatory summit | 27.3 | 33.0 | 127 | 350,690 | 8.90 |
| Tower | 25.3 | 28.0 | 74 | 240,429 | 7.23 |
| Creek | 556.6 | 32.8 | 120 | 251,387 | 8.49 |

### Daytime telescope

The test rode up to the observatory, entered the eyepiece through the aligned hatch and swept across the other islands. It captured reference images after timing. The earlier sweeps linked 15 new programs on desktop and 16 on touch. These sweeps linked zero on either layout. Texture allocation events fell from 21 to 9 on desktop and from 40 to 24 on touch.

| Phase | Earlier worst, ms | Current worst, ms | p95, ms | Mean draws | Mean triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop · First magnified view | 2,645.0 | 30.8 | 18.2 | 134 | 353,295 |
| Desktop · Dome | 33.1 | 32.2 | 18.1 | 118 | 329,274 |
| Desktop · Tower | 664.3 | 35.3 | 19.4 | 106 | 331,805 |
| Desktop · Return to tor | 32.3 | 30.4 | 18.9 | 102 | 296,006 |
| Desktop · Shore | 32.8 | 32.8 | 19.7 | 131 | 324,150 |
| Desktop · Exit | 32.9 | 27.0 | 18.6 | 110 | 249,157 |
| Touch · First magnified view | 2,990.6 | 31.0 | 24.0 | 138 | 335,316 |
| Touch · Dome | 32.8 | 31.3 | 18.2 | 113 | 318,403 |
| Touch · Tower | 658.1 | 32.9 | 19.0 | 99 | 311,415 |
| Touch · Return to tor | 34.0 | 32.5 | 18.9 | 97 | 279,351 |
| Touch · Shore | 30.4 | 30.3 | 19.1 | 128 | 302,548 |
| Touch · Exit | 29.6 | 29.4 | 18.9 | 104 | 246,059 |

The tower hardware uses a 1024 × 1024 colour atlas through the telescope on touch. The full 2048 × 2048 atlas returns after exit. The signal lights have separate materials. In development trials, preloading all three full maps during travel cut the tower sweep from 51.7–52.9 ms to 23.2–30.6 ms and occupied another 27.3 MiB before looking at the tower. The smaller colour map costs 5.3 MiB including mip levels and saved 16 MiB at the peak of that sweep. It uses the same download.

### Begin and Continue

Each row starts a fresh browser. Ready measures navigation to the title action. The other new-game times start at the button press. First view is the first frame less than 97% black. The wake-up lasts about eleven seconds. The Continue checks load known version 1 saves, verify the coordinates, look over both shoulders and walk with collision enabled. They also check the original save string.

| New game | Ready, s | First view, s | Able to walk, s | Worst interval after press, ms | Worst from first view, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop earlier | 9.692 | 0.863 | 12.263 | 384.5 | 32.7 |
| Desktop current | 9.184 | 0.609 | 12.012 | 162.0 | 29.7 |
| Touch earlier | 10.131 | 1.390 | 12.791 | 844.7 | 30.4 |
| Touch current | 9.963 | 0.679 | 12.078 | 144.0 | 32.6 |

| Continue view | Earlier ready, s | Current ready, s | Earlier worst in control, ms | Current worst in control, ms | Over 20.8 ms in control |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop river | 9.128 | 9.288 | 2,535.1 | 32.7 | 15 → 25 |
| Desktop forest | 9.305 | 9.675 | 2,287.7 | 33.3 | 20 → 25 |
| Desktop summit | 9.449 | 9.273 | 1,578.8 | 34.9 | 22 → 13 |
| Touch river | 9.528 | 9.930 | 2,273.5 | 36.8 | 11 → 22 |
| Touch forest | 9.587 | 9.920 | 2,227.0 | 32.5 | 18 → 13 |
| Touch summit | 9.726 | 9.873 | 1,511.9 | 52.3 | 15 → 16 |

The title action appeared 0.51 s sooner on desktop and 0.17 s sooner on touch. Both reached the first view sooner. The extra work behind the title changed time to Continue by −0.18 to +0.40 s. Across the six restores, the worst interval under player control fell from 1.51–2.54 s to 32.5–52.3 ms. The count over 20.8 ms rose in four of the six views.

An optional `?dev&warm` launch prepares every development view. One such Chrome run took 37.31 s to reach the title and prepared 367 programs. It still had a 295.4 ms interval after Begin. The standard launch uses the smaller set of views above.

### Six-scene Device check

The portable Device page uses adaptive rendering and temporal AA, with audio and player collision disabled. It allows at least 1.6 s for the view to settle, then measures 6.4 s in motion. The direct jump to the summit bypasses the lift and still paused for 5.31 s on desktop and 5.27 s on touch in a cold session. The settling columns keep those delays. Warm is a second launch in the same browser session.

#### Desktop

| Run | Ready, s | Motion fps | p95, ms | Worst motion, ms | Over 20.8 ms | Worst settling interval, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Earlier cold | 9.926 | 55.76 | 18.2 | 360.2 | 66 | 5,898.1 |
| Current cold | 9.222 | 56.03 | 18.2 | 33.3 | 92 | 5,309.0 |
| Earlier warm | 6.212 | 56.70 | 18.1 | 33.4 | 53 | 573.7 |
| Current warm | 5.955 | 56.54 | 18.1 | 33.7 | 62 | 468.7 |

| Camera | Cold worst, ms | Warm worst, ms | Cold settling peak, ms | Warm settling peak, ms | Mean draws, cold |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cabin | 32.9 | 33.2 | 36.2 | 36.2 | 149 |
| Dome trail | 32.9 | 33.7 | 20.8 | 32.2 | 163 |
| Machinery | 32.8 | 33.0 | 1,847.0 | 126.5 | 29 |
| Summit | 33.3 | 33.0 | 5,309.0 | 468.7 | 142 |
| River | 33.1 | 33.0 | 1,775.4 | 150.8 | 116 |
| Falls | 32.6 | 32.9 | 1,217.4 | 54.2 | 77 |

#### Touch emulation

| Run | Ready, s | Motion fps | p95, ms | Worst motion, ms | Over 20.8 ms | Worst settling interval, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Earlier cold | 9.834 | 55.44 | 18.1 | 377.1 | 62 | 5,451.6 |
| Current cold | 9.973 | 56.47 | 18.1 | 33.9 | 67 | 5,269.9 |
| Earlier warm | 6.623 | 56.66 | 18.1 | 32.8 | 59 | 561.9 |
| Current warm | 6.685 | 56.36 | 18.1 | 32.9 | 70 | 466.1 |

| Camera | Cold worst, ms | Warm worst, ms | Cold settling peak, ms | Warm settling peak, ms | Mean draws, cold |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cabin | 31.9 | 32.3 | 36.2 | 26.1 | 141 |
| Dome trail | 32.7 | 32.7 | 31.2 | 21.0 | 157 |
| Machinery | 32.8 | 32.8 | 1,926.2 | 237.8 | 30 |
| Summit | 32.8 | 32.1 | 5,269.9 | 466.1 | 137 |
| River | 33.9 | 32.9 | 2,307.6 | 162.7 | 119 |
| Falls | 32.0 | 30.0 | 1,206.3 | 58.6 | 75 |

### Other browsers on the shorter route

The Firefox and WebKit comparisons followed the same profiler route in new sessions. The first two zooms listed below come from separate telescope passes. The values are the longest intervals at each target.

| Test profile | Ready, s | Motion fps | p95, ms | Motion peak, ms | Over 100 ms | First zoom, ms | Tower zoom, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Firefox earlier | 25.673 | 36.72 | 31.94 | 730.04 | 84 | 2,488.44 | 363.24 |
| Firefox current | 70.235 | 40.21 | 31.92 | 63.20 | 0 | 48.04 | 79.58 |
| WebKit earlier | 11.173 | 38.03 | 32.00 | 543.00 | 30 | 2,761.00 | 645.00 |
| WebKit current | 11.681 | 38.51 | 32.00 | 118.00 | 6 | 47.00 | 53.00 |

Firefox removed all 84 motion intervals over 100 ms in this test. WebKit retained six, down from 30. WebKit's p99 in motion increased from 48 to 51 ms. The WebKit telescope pass also recorded a 134 ms interval on the first descent before the observatory.

### Graphics memory

The game trades memory for smoother first views. A separate pass of each real-time route tracked WebGL allocations. The table uses decimal MB and includes texture storage with mip levels, buffers and renderbuffers. Driver overhead, compression, the browser backbuffer and CPU copies are outside the estimate.

| Chrome | Earlier peak, MB | Current peak, MB | Earlier return, MB | Current return, MB |
| --- | ---: | ---: | ---: | ---: |
| Desktop | 886.23 | 909.91 | 886.23 | 909.91 |
| Touch | 385.16 | 406.09 | 345.23 | 348.57 |

Peak allocation rose by 23.68 MB on desktop and 20.93 MB on touch. The touch peak occurred at the camera jump to the tower in both builds. The extra storage still in use on return was 3.34 MB on touch. In each full live Chrome journey the touch configuration evicted 235 local textures. Desktop retained its local maps.

**Repeated visits.** A separate test ran five circuits of twelve lift trips in one tab at 60 simulation steps per second. It placed the player in the cars and supplied power and survey coordinates so the terminal feed could be prepared. It sampled boarding, travel, arrival and the open door at 640 × 360. Tracked allocations on return to the cabin were identical down to the byte for the last four circuits in each browser. Real phones can impose different memory limits.

| Layout | Return 1, MB | Returns 2–5, MB | Peak, MB | Evictions | Final geometries, textures, programs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome desktop | 848.79 | 893.84 | 893.84 | 0 | 416, 225, 278 |
| Chrome touch | 325.21 | 343.08 | 426.50 | 876 | 416, 151, 277 |
| WebKit touch | 325.21 | 343.08 | 426.50 | 886 | 416, 151, 277 |

## Visual and loading checks

**Generator and tunnels.** The geometry test sampled 883 eye positions and 799,520 first-surface hits with zero visibility faults. The isolated WebGL test compared the same view with passage culling off and on. It read the original opaque depth attachment before the postprocessing chain reused it. It also repeated each colour and depth render with the camera and scene held still.

| Renderer | 14 spot checks at 480 × 270 | 49 bay and doorway views at 1264 × 711 | 88 tunnel views at 1264 × 711 |
| --- | --- | --- | --- |
| Chrome 159.0.8154.113, D3D11 | Exact | Exact | Exact |
| Firefox 162.0.1 | Exact | Exact | Exact |
| WebKit 27.2 | Exact | Exact | Exact |
| Chrome 159.0.8154.113, forced SwiftShader | One pixel differed | — | — |
| Chromium headless shell 161.0.8219.4, SwiftShader | One pixel differed | — | — |

The 49-view set includes all 16 breaker combinations. All 64 pilot light samples followed their circuits in each browser. The 88 tunnel views together submitted 1,234,278 triangles with culling against 5,889,442 without it, a 79% reduction. Each repeated colour and depth render was identical, including on the software path.

**Known strict comparison failure.** Both software runs failed at `spoke3_1in`. A second Chromium run with the depth diagnostic disabled reproduced the same single-channel difference of 2/255. At pixel (0, 131), measured from the lower left, the culled depth was 1.31005 m. The independent ray hit rock triangle 30640 at 1.31003 m. The full draw reported the near plane, 0.08 m. Bisecting its index ranges reproduced that write with rock triangle 16555 alone. Its vertices are 23.08–23.42 m away and one crosses the left clip edge. That depth cannot be a visible surface from this triangle. The same software view matched at 960 × 540. The evidence points to a software rasterization error in the reference draw. The visibility algorithm and comparison thresholds are unchanged.

**Cave light.** Pendant type is independent of its fading intensity. Ambient mist continues when no fixture contributes light. The shaft fixture checks the fade, complete darkness, foreground edges and near-plane clipping. Across eight 1080p views, enabling the cave light calculation added 0.01–0.24 ms to the median GPU time for that pass on this adapter. The full-resolution treatment was retained.

**Preparing materials.** Each instrumented start made 47 average-colour requests for 23 textures. Two runs measured 100.7–104.9 ms on desktop and 130.5–130.6 ms with touch emulation. Building four atlas samplers cost 80.0–87.5 ms on desktop and 29.3–29.5 ms on touch. All four served vertices that survived the geometry reduction. Deferring those reads until first use would still require all four.

**Texture uploads.** In Chrome, Firefox and WebKit, all four channels matched after WebGL upload on the 17 desktop and 10 touch maps prepared in advance. These comparisons used the packed files. The touch fixture also exercised cancelled and rejected decodes, incorrect dimensions, late completion, a stalled promise and an exception during upload. Two further sampling passes compared compact texture formats at full size and under minification, with zero changes across 56,073,325 desktop samples and 23,501,933 on touch in each browser.

**Cabin and outdoor detail.** The original bed fixture placed the eye at mattress height in both releases. Using the wake sequence's lying and seated eye offsets, all seven cabin views passed in Chrome, Firefox and WebKit. The brightness and image difference limits are unchanged. All 21 comparisons matched exactly. Each browser saved 570,889 triangle submissions over the seven views. In all three desktop browsers, culling reduced submissions over twelve views from 4,619,740 to 3,079,940 triangles. A second test covered sixteen vegetation views in those browsers and Chrome touch emulation. In each case the scene buffer and final screen matched exactly after settling. The fixture waits for three identical renders per setting and compares the first stable pair. It fails if either side cannot settle. With time and wind held still, all seven kinds of grass and fern deformed underfoot on both Chrome paths. They returned to the same colour and depth when the player moved away. Walking above the plants had no effect. Both texture budgets, shadow reuse, AA switching, day and night in the observatory and the creek ripples passed their checks.

**Bunker.** The test compared room culling off and on across 759 camera pairs. Daylight, night, mobile, Firefox, WebKit and 1080p were covered, including 336 oblique angles. No RGB pixel changed. Facing the doorway, trying the outside lock and opening the door from inside all retained the exterior. Looking away from the sealed door avoided much of the outside geometry. Over the eight 1080p relay headings this removed 268 of 1,002 draw calls and 1,399,423 triangle submissions. The backing behind the lightmapped concrete rendered once per relay view and stayed hidden outside the locked door.

**Tower through the eyepiece.** Four fixed angles checked how the smaller colour atlas affected the magnified view. The test reset temporal history and drew ten frames per setting. All five affected meshes used the 1024 atlas on touch and returned to the full 2048 atlas on exit. Repeating the same setting gave identical pixels in all four runs. With the smaller map, no more than 143 pixels out of 719,872 changed in a view in Chrome or WebKit. Compared with the full map, the largest difference was 16/255. Two pixels near the grips differed by over 8/255. Desktop Chrome and Firefox kept the full map throughout.

**Firefox shader warnings.** At a standard launch, nine of 275 inspected programs logged compiler warnings. The exhaustive developer launch recorded eleven of 367, and the earlier V2 build recorded eleven of 375 under the same conditions. Every warning on this build had an exact match in the earlier build, including the vertex and fragment source hashes and the warning text. The messages cover floating-point precision, possible uninitialised values, NaN tests and gradients in FXAA. All the affected programs linked. The three tests saw no context loss or WebGL error.

**Pines.** Four headings at two sun positions give 32 crown renders across four levels. Each comparison scales two neighbouring coverage masks to the same size. An overlap of 100% would mean identical silhouettes. The closer geometry and collision remain unchanged. The midrange and distant sprays retain more of the lower crown and use the same triangle budgets.

| Transition | Comparison size | Earlier overlap | Current overlap |
| --- | ---: | ---: | ---: |
| 2,826 → 408 triangles | 224 px | 69.55% | 70.61% |
| 408 → 126 triangles | 112 px | 68.50% | 68.71% |
| 126 → 8 triangles | 74 px | 62.16% | 62.32% |

## Limits of this run

The measurements apply to this PC and browser. Touch emulation exercises the mobile renderer and inputs on the same hardware. Real iOS and Android devices, sustained heat, OS memory pressure, mouse capture, physical controller pairing and an independent human playthrough still need separate checks. A fixed-step camera reel cannot establish interactive frame rate.
