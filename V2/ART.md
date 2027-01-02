# Dreambound art and audio

Kyle Sebestyen designed the world and puzzles. The original project credits GPT5.6 for concept art and Opus 5.5 with Blender MCP for programming, modelling, textures, sound and cutscenes. The gameplay, architecture, paintings, island layouts and authored models in that project are the basis of this edition. See the full original credits in the game.

## New sound effects and artwork

The five atmospheric sound effects in `public/sound/` are original generated effects made with OpenAI Sound for Dreambound. They are stored as lossless FLAC. The stereo layers for the canopy, caverns and storm crossfade under the spatial synthesis engine. The lift mechanism and rock collapse are triggered cues. No music or external audio streams are needed.

The same OpenAI Sound workflow supplied nine further effects for the footstep bank in `public/sound/steps.flac`. Eight sets of four contacts cover grass, soil, gravel, stone, floorboards, ladder rungs, metal and shallow water. The cave uses a lower-pitched stone contact with the room reverb. The mix adds a plate rattle to the metal tread and occasional synthesized creaks to floorboards. The game contains the edited 48 kHz bank.

Two further OpenAI Sound recordings supply cave drops and the wing beats of birds taking off. The edited banks contain eight water impacts and five flights. The drop sound follows the visible point of impact. The birds use the game's original synthesized calls. Their beaks follow the scheduled notes and their wing timing follows the recorded take.

Two small water entries in `public/sound/dive.flac` were cut from another OpenAI Sound recording. Each impact is placed at the landing point of the jumping frog. Its throat follows the individual notes in the game’s procedural frog calls.

The two throws in `public/sound/breaker.flac` come from an original OpenAI Sound effect. Each handle has a positional spring return and a heavier clack as power comes on. The panel resonance, relay and electrical buzz run in Web Audio.

OpenAI image generation supplied the title illustration and icon source, the herbarium print and the isolated foliage used for the needles, leaf sprays, flowering grass and fern masks. These are local assets. The title art is an illustration. The landscape in gameplay is rendered from the Three.js world. The meadow, wind displacement, tree silhouettes, cliffs, weather and water all run in the game.

At arm’s length, the spruce uses a separate two-panel atlas. `tools/release/spruce.mjs` builds the needles, twigs and bark procedurally and packs them into `public/pbr/spruce.webp`. The low and middle distance trees keep the original needle masks.

Four rows of bent, fescue, orchard grass and rye share the grass texture in `public/pbr/thatch.webp`. Each blade is drawn from a curve with a tapered edge, a folded midrib and a seeded chance of a flowering stem. Run `node tools/release/thatch.mjs --check` to compare the file to the source. Use `THATCH=/tmp/thatch.webp` to generate a fresh copy.

The observatory’s lunar survey comes from the same generated lunar height data that supplies the night sky. The atlas in `public/pbr/survey.webp` includes the survey and the keyboard legends. The engraved instrument panel uses `public/pbr/console.webp`. Their sources are in `tools/release/survey.mjs` and `tools/release/etching.mjs`. The telescope readout is rendered from its live pointing angles.

The river samples a volume of tree coverage along the stream. The profiles are built from the same bank heights, canopy positions, rotations and silhouettes as the forest. The material shades them in the current light and combines them with the reflection of the redwood, cliff and changing waterfall.

The sky uses another seamless 512 × 512 field with ice crystals, cloud banks and dust. Two layers drift independently on a curved projection. The rock ledges, dome joints and glass are procedural. At startup the glass shader receives a cylindrical silhouette built from the actual forest. The cabin and observatory light probes include the sky. The player sees the same time of day reflected in the glass as in the sky overhead.

The moving cloud sea uses a seamless 512 × 512 lossless WebP generated in the project. Its linear channels encode height in red and horizontal slopes in green and blue. Two moving samples drive the relief and lighting. Island positions, sun direction and weather control the shadows and colour.

The original lift interior used a fourth channel for specular response. The remaster separates the RGB paint and the single-channel shine map so image decoders preserve paint in matte areas. The two files together recover every channel of the painted source.

The cabin and the observatory use the rooms in the game as reflection sources. A six-layer RGB9_E5 atlas stores the cabin at night, before dawn, early in the day, at noon, in late sunlight and at sunset. The sun and the clock control the blend. The mirror has its own camera. The lift's brass indicator, the enamel entrance lamps and the redwood's shelf fungi are generated meshes.

## Surface scans

The following source assets from [Poly Haven](https://polyhaven.com/license) are available under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Credit applies to the individual resources, independently of the game. Surface maps in `public/pbr/` use sRGB albedo with linear OpenGL normals and roughness. The forest floor contributes albedo only. The architectural scans use a two-channel layout described below.

| Source | Artist |
| --- | --- |
| [Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni |
| [Forest Floor](https://polyhaven.com/a/forest_floor) | eye-candy.xyz |
| [Forest Leaves 02](https://polyhaven.com/a/forest_leaves_02) | Rob Tuytel |
| [Pine Bark](https://polyhaven.com/a/pine_bark) | Dimitrios Savva |
| [Japanese Hackberry Bark](https://polyhaven.com/a/japanese_hackberry_bark) | Charlotte Baglioni |
| [Grey Plaster](https://polyhaven.com/a/grey_plaster) | Rob Tuytel |
| [Rock Face 03](https://polyhaven.com/a/rock_face_03) | Dario Barresi, photography · Rico Cilliers, processing |
| [Ganges River Pebbles](https://polyhaven.com/a/ganges_river_pebbles) | Amal Kumar |
| [Oak Wood Planks](https://polyhaven.com/a/oak_wood_planks) | Dimitrios Savva |
| [Oak Veneer 01](https://polyhaven.com/a/oak_veneer_01) | Jenelle van Heerden |
| [Brown Leather](https://polyhaven.com/a/brown_leather) | Rob Tuytel |
| [Stacked Stone Wall](https://polyhaven.com/a/stacked_stone_wall) | Dimitrios Savva |

The oak, leather and masonry in `public/pbr/joinery/` use the measured grain and relief from the scans. A linear map stores brightness relative to the model's vertex tint in red and roughness variation in green. The companion map encodes the two components of the tangent normal. Three.js reconstructs the third component. Ambient occlusion in the scan contributes to the brightness. The shader adds rings at the cut ends of the firewood. Distant models keep the wood stain without sampling either texture.

The soft furnishings, bindings, houseplants and log cuts derive from the original Blender cabin. Raised seams and book covers share the surrounding materials. The original leaf triangles keep their world positions. The new UVs follow the midrib and the shader uses that coordinate for veins and variegation. Very local shadows are baked into vertex colours for objects without charts in the cabin lightmap.

The mountain trail and creek reuse the oak, Ganges River Pebbles and Rock Face 03 scans. Placement and shading draw on [Procedural Worlds](https://github.com/proyecto26/procedural-island-skills/blob/main/skills/procedural-worlds/references/rendering.md), [Procedural Ground Cover](https://github.com/seabass223/GameDevSkills/blob/main/skills/procedural-ground-cover/SKILL.md) and [Realistic Scene Polish](https://github.com/seabass223/GameDevSkills/blob/main/skills/realistic-scene-polish/SKILL.md). Dreambound generates the tapered steps, worn tread, iron pins, grass clearance and wet stone surfaces from the existing paths, banks and water levels. The implementation is local to the game and uses no assets or engine code from the guides.

## Woodland meshes

These [Poly Haven CC0](https://polyhaven.com/license) assets were reduced with meshoptimizer and combined into `public/models/woodland.glb`. Material layers are in `public/pbr/woodland/`.

| Source | Artist |
| --- | --- |
| [Fern 02](https://polyhaven.com/a/fern_02) | Rob Tuytel, scanning · Rico Cilliers, modelling |
| [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01) | Kless Gyzen |
| [Tree Stump 01](https://polyhaven.com/a/tree_stump_01) | Rob Tuytel |
| [Shrub 03](https://polyhaven.com/a/shrub_03) | Rico Cilliers |
| [Periwinkle Plant](https://polyhaven.com/a/periwinkle_plant) | Amal Kumar |
| [Pine Roots](https://polyhaven.com/a/pine_roots) | Rob Tuytel |

## Type

[Cinzel](https://github.com/NDISCOVER/Cinzel) by the Cinzel Project Authors and [Manrope](https://github.com/googlefonts/manrope) by the Manrope Project Authors are bundled as WOFF2 under the SIL Open Font License 1.1. Both notices are included in [public/fonts](public/fonts/).

## Rebuilding optional assets

The checked-in assets are ready to use. No downloads from an art service or secret keys are required to run or build the game.

- `node tools/release/joinery.mjs /path/to/downloads /tmp/finished` builds the joinery textures. Download each of the four 1K Poly Haven sets above as JPEG. Name each file after the asset slug followed by `_Diffuse.jpg`, `_nor_gl.jpg`, `_AO.jpg` or `_Rough.jpg`. The game includes the eight finished WebP files.
- To rebuild the additional cabin detail, use the unmodified Blender export from `63a1a59` with its original vertex order. Run `node tools/release/upholstery.mjs /path/to/original/cabin.glb /tmp/cabin.glb`. Keep the source export separate. After copying the result into `public/models/`, run `node tools/qa/woodwork.mjs /path/to/original/cabin.glb` for the geometry and material checks. Re-bake the cabin reflections last.
- `node tools/release/bake-art.mjs` re-renders the two puzzle paintings and surface normals from the original functions and checks the decoded pixels.
- With `npm run dev` running, `node tools/release/bake-trees.mjs` renders the distant-tree atlas in Chromium with the project's own tree meshes and masks. The source studio is in `tools/release/treeStudio.js`.
- `node tools/release/woodland.mjs /path/to/collection` uses the six original 1K glTF downloads above. Each folder is named for the final component of the source URL. Keep the original .bin and textures alongside the glTF. See the input naming notes in that script.
- With the same server running, `BAKE_OUT=/tmp/observatory.bin node tools/release/bake-observatory.mjs` captures a cubemap in the assembled observatory. The script packs its filtered roughness levels into a linear RGB9_E5 texture. Choose a fresh name, copy the result to `public/models/observatory.bin`, then run `node tools/qa/optics.mjs`.
- With Vite running, `BAKE_OUT=cabin-light.bin node tools/release/bake-cabin.mjs` renders and packs all six cabin captures from the original rolling probe. Inspect the file and move it to `public/models/` after changes to the room.
- `node tools/release/strata.mjs` tests the high clouds and dust field. Add `--write` to bake the source again. The original generator is deterministic.
- `node tools/release/cloud-bank.mjs` regenerates the cloud field and compares its pixels with the bundled data. Add `--write` to replace the texture.
- `node tools/release/car-atlas.mjs` checks the reconstructed cabin atlas against the original pixel hash. After a new Blender lift bake, pass the path to the exported `elevator_int_rgba.png` to split the four channels.
- The optional footstep editor takes nine local 48 kHz WAV recordings. See [the sound workflow](tools/audio/README.md). The game includes the finished lossless bank. Source sessions are separate.
