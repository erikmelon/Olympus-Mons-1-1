# Olympus Mons 1:1

A first-person view of Olympus Mons at true scale: 1 scene unit = 1 metre, eye height 1.7 m, no vertical exaggeration unless you ask for it. Vite, React, TypeScript, Three.js (WebGL2).

```
npm install
npm run dev      # development server
npm run build    # type-check and bundle to dist/
npm test         # numeric checks of the terrain, physics and DEM reader
```

Drag to look, scroll to zoom, WASD to move, double-click for mouse look. `1` `2` `3` switch between walk, rover and fly, `E` / `Q` climb and descend in fly mode, `H` hides the HUD.

## Screenshots

![Astronaut and rover on the caldera rim in low sun, with the rim's shadow reaching across the caldera floor](docs/screenshots/caldera-low-sun.jpg)

| | |
| --- | --- |
| ![Basal scarp rising behind the astronaut and rover](docs/screenshots/approach.jpg)<br>Amazonis Planitia, 18 km from the basal scarp, 16:12 | ![Tilted horizon on the shield's flank](docs/screenshots/flank.jpg)<br>Mid-flank, 10 km above datum, 09:36 |
| ![Summit caldera seen from its rim](docs/screenshots/caldera-rim.jpg)<br>Olympus Paterae rim, 20.7 km above datum, 14:36 | ![Caldera with frost in the shaded hollows](docs/screenshots/caldera-frost.jpg)<br>Morning frost in the caldera, 07:36 |
| ![Whole caldera complex from the air against a dark sky](docs/screenshots/caldera-aerial.jpg)<br>The caldera in fly mode, 9 km above the ground | ![Blue glow around the setting sun](docs/screenshots/sunset.jpg)<br>Blue sunset on the plain, 17:45 |

![The caldera rim with the telemetry, viewpoint and control panels](docs/screenshots/hud.jpg)

Times are local solar time. All views use the MOLA heightmap at true vertical scale. The astronaut is 1.8 m tall and the rover 3 m long.

## Using real MOLA topography

This folder already has the NASA heightmap installed in `public/`. Remove `mola_olympus.png` and `mola_olympus.json` to go back to the analytic model of the mountain. To rebuild the heightmap:

1. Download the 128 px/degree MEGDR tile `megt44n180hb.img` (130 MB) from the PDS Geosciences Node:
   <https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg128/>
2. Convert it:
   ```
   npm run dem -- path/to/megt44n180hb.img
   ```
   This writes `public/mola_olympus.png` (16-bit, 214-238 E, 10-28 N) and `public/mola_olympus.json`.
3. Reload. The HUD footer shows the file name. The three viewpoints find the tallest north-western scarp section and the caldera rim in the new data by themselves.

To supply your own file, use a north-up, equirectangular, **16-bit grayscale** PNG named `public/mola_olympus.png`. An 8-bit PNG is rejected. Describe it in `public/mola_olympus.json`:

```json
{ "west": 214, "east": 238, "south": 10, "north": 28, "scale": 1, "offset": -32768 }
```

Bounds are the outer pixel edges in degrees (east longitude, planetocentric latitude). Elevation in metres is `sample * scale + offset`. The values above are the defaults. With GDAL:

```
gdal_translate -ot UInt16 -scale -32768 32767 0 65535 -projwin 214 28 238 10 input.tif public/mola_olympus.png
```

A GeoTIFF at `public/mola_olympus.tif` also works. Its values are read as metres and its bounds from the geotransform, if that is in degrees; the JSON file overrides both.

With the MEGDR tile the viewpoints are at -1,683 m (556 Pa), 10,023 m (188 Pa) and 20,727 m (70 Pa). The highest MOLA sample is 21,249 m, on the rim of Pangboche crater, about 60 km south of the caldera.

MOLA samples are about 460 m apart, so detail between that and human scale is procedural in either mode.

## How it works

| Part | Where |
| --- | --- |
| Double-precision planet coordinates, floating origin | `src/planet/` |
| Analytic edifice, DEM reader, viewpoint finder | `src/terrain/olympus.ts`, `dem.ts`, `viewpoints.ts` |
| Macro terrain: 8 nested 1024² height textures, 16 m to 2 km per texel, filled by workers | `src/terrain/MacroClipmap.ts` |
| Micro terrain: 64 m to 6 cm fBm, identical on CPU and GPU | `src/terrain/micro.ts`, `src/shaders/terrainField.glsl.ts` |
| Quadtree LOD mesh with curvature drop `d² / 2R` | `src/terrain/TerrainMesh.ts`, `src/shaders/terrain.glsl.ts` |
| Dust, CO₂ and haze scattering; sky and aerial perspective share it | `src/atmosphere/`, `src/shaders/atmosphere.glsl.ts` |
| Terrain shadows with 0.35° solar penumbrae | `src/atmosphere/SunVisibility.ts` |
| Walking, rocks, reference rig, frame loop | `src/scene/` |
| HUD | `src/components/` |

## Modelling choices worth knowing

- **Pressure** is `600 Pa · exp(-(z - z_base) / 10.8 km)`, anchored at the north-west plain (-2.5 km). Anchoring 600 Pa at the datum would put the summit at 84 Pa, outside the 30-72 Pa range. The real datum is closer to 610 Pa.
- **Slope** (analytic model). A 300 km radius and a 21.3 km summit do not allow a 5° average. The flank averages 3.7° from scarp crest to summit plateau and reaches 5.5° halfway up.
- **Draw distance** is 600 km, not 150 km. From the summit the datum horizon is 380 km away, so a 150 km far plane would cut off visible ground.
- **Dust load** is a clear season (vertical optical depth 0.33). Dust storms would hide the scarp entirely.
- The analytic model is a likeness, not a survey. Its overall dimensions follow the published figures; individual ridges, gullies and flows are invented. Karzok and Pangboche craters are placed where MOLA shows them relative to the caldera.

## Speed

On an integrated AMD Radeon at 1024 × 768 and medium detail a frame takes about 22 ms (45 fps). If frames stay above 30 ms the app lowers the render resolution, down to half, and keeps the cut only if it clearly helps.

## Rendering checks

In development, run `await verify()` in the browser console. It compares the GPU surface with the CPU ground height, counts pixels that change when the terrain draw order is reversed (z-fighting), and counts pixels that change when the floating origin is re-anchored (jitter).

## License and data credit

The code is under the [MIT license](LICENSE).

Topography: NASA / MGS / MOLA Science Team, MEGDR 128 px/degree (MGS-M-MOLA-5-MEGDR-L3-V1.0), via the [PDS Geosciences Node](https://pds-geosciences.wustl.edu/missions/mgs/mola.html). `public/mola_olympus.png` is cropped from it and converted to 16-bit PNG. The data is not covered by this repository's license. NASA does not endorse this project.
