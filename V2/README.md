# Dreambound V2

[Play Dreambound V2](https://dreambound.z13.web.core.windows.net/v2/) · [Play the original](https://dreambound.z13.web.core.windows.net/)

The two games keep separate saves and settings. V2 starts fresh. Use **Game → Save** to keep your progress. The first visit downloads about 116 MB. Wait for **Offline ready** before disconnecting.

Five islands stand above a sea of clouds. You wake in a cabin under glass. Beyond it, a network of lifts connects a power station, an observatory and places you have good reason to visit twice.

![Late light through the trees outside the glass dome, captured in Dreambound](docs/dome-trail.png)

This edition keeps Kyle Sebestyen’s first-person puzzle adventure, including the original layouts, clues, systems, save format and ending. It adds a new renderer, scanned surfaces and vegetation, spatial sound effects, touch and controller support, and an installable offline build. The screenshot above is from the game.

[Download the 33-second preview](https://raw.githubusercontent.com/seabass223/Dreambound/v2-preview-1798857130791/V2/docs/Dreambound-V2-preview.mp4) (720p MP4, 9.63 MB). The camera tour uses fixed steps and the game's stereo sound. See the [live playthroughs](docs/validation.md#continuous-play) for interactive frame rates.

## Play

Use a current browser with WebGL 2 and hardware acceleration. Headphones help with directional clues. Choose **Begin dream** or **Continue**. The centre dot brightens over something you can use.

On some browsers **Preparing materials** can take a minute or longer. The game does this work on the title screen to keep lifts and the first look through the telescope moving smoothly.

| Action | Mouse and keyboard | Touch | Standard controller |
| --- | --- | --- | --- |
| Look | Move mouse | Drag the view | Right stick |
| Move | W A S D or arrows | Left stick | Left stick |
| Run | Hold Shift | Push to the rim | Hold either bumper |
| Use | Click, E or Space | Diamond | A or right trigger |
| Turn a wheel | Hold Use and move the mouse | Hold the diamond and drag the view | Hold Use and turn the right stick |
| Menu | M | Pause button | Menu |
| Navigate | Click | Tap | D-pad, A to choose and B to go back |

Walk forward into ladders. To descend, look down at the top and move forward. On desktop, Esc releases the mouse and clicking the view takes it back. F7 saves a screenshot.

At the terminal, type on a physical keyboard or use the on-screen keys. On a controller, X deletes and Y submits. In the read-only workbook on touchscreens, tap a cell or use the arrows. PgUp and PgDn jump to the first and last rows. Close returns to the prompt.

**Saving is manual.** Choose **Game → Save** in the menu. Continue uses the save for this browser and site. Keep using the same address and launch icon. A different host or browser can have a separate save.

### Phones and tablets

Use **Full Screen** on the title screen. Where the browser limits it, the button opens device-specific instructions. On iPhone, use Safari’s Share menu to add the game to the Home Screen. Enable **Open as Web App** if offered.

For travel, open the installed icon online and wait for **Offline ready**. Close the app, turn on airplane mode and test a cold launch from the same icon. The OS can clear stored data. Updates show the amount to download and can be deferred.

### Graphics and frame time

The game chooses a starting resolution and adjusts it during play. Outdoor foliage has multiple levels of detail. Distant island silhouettes stay in view and magnification restores detail. Closed lifts prepare the next landing. On touch devices, the default is FXAA with a smaller shadow map. On desktop, TAA steadies foliage and thin edges. **Graphics** also offers MSAA, exposure, fog and shadow controls.

![The sequoia and waterfall above the cloud sea, captured in Dreambound](docs/falls.png)

*Seen from across the clouds, the trees use simplified crowns. This view in build 1798857130791 took 80 draw calls including shadows and postprocessing.*

Under **Debug**, enable **Show profiler** to see the frame rate, 95th percentile frame time, draw calls, triangles and resolution. GPU time is available where the browser supports it. The profiler is off by default.

The downloadable edition also includes a separate **Device check**. Serve the folder containing `Play.txt` and open `Device/`. It runs a moving camera through six locations with the adaptive renderer and can save a local JSON report. Sound, player collision and saving are disabled for this test. See [Hardware profiling](MODERNIZATION.md#hardware-profiling).

## Run locally

Start at the root of the Dreambound repository. Use Node.js 24 and npm. Models, artwork and audio are included. Blender and external asset services are unnecessary for the game build.

```sh
cd V2
npm ci
npm run dev
```

Open [localhost on port 5173](http://localhost:5173/). The development server is for editing. To make a portable installation with optional updates and offline support, run

```sh
npm run release
npm run verify:release
npm run preview:release
```

Open [localhost on port 4173](http://localhost:4173/). For hosting, serve the complete `dist-release/` directory on HTTPS. Keep the directory structure, including the service worker and manifest. A local `file://` URL cannot run the module loader. The first lossless build takes longer because it fills the local packing cache.

To package your tested build, run `node tools/deploy/download.mjs ../Dreambound-play.zip`. Choose a fresh output name. The archive includes the game, device test, instructions and credits. The script checks every archived file against its input.

For the shared Dreambound site, follow [Azure deployment](MODERNIZATION.md#azure-deployment). Its launcher handles both `/v2` and `/v2/`. The portable build above can be served from any directory.

`npm run build` also produces an ordinary Vite build in `dist/`. Use a separate origin for that build to avoid a previously installed service worker. The [original published game](https://dreambound.z13.web.core.windows.net/) is the earlier desktop edition.

## Development

- [Current V2 playthrough, frame times and remaining device checks](docs/validation.md)
- [How the mountain trail and creek fit the original terrain](MODERNIZATION.md#trail-and-creek)
- [Renderer, performance measurements, packaging and test instructions](MODERNIZATION.md)
- [Artwork, sound and licences](ART.md)
- [Technical reference and puzzle solutions](Agent-README.md) contains spoilers

## Credits

Kyle Sebestyen designed the world and puzzles. The original edition credits GPT5.6 for concept art and Opus 5.5 with Blender MCP for programming, modelling, textures, sound and cutscenes. This edition extends that project with Three.js, the Web Audio API, new artwork, Poly Haven assets and original OpenAI Sound effects.
