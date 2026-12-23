# Demolition Drive

A driving and demolition game that runs in the browser. Twenty-two buildings, each made of real pieces, and all of them come down: drive through them, blow them up, or call in an air strike. Built with three.js and Jolt Physics.

![A slide in the evening sun](docs/slide.jpg)

| | |
| --- | --- |
| ![A thunderstorm at night](docs/storm.jpg) | ![An air strike by day](docs/collapse.jpg) |
| ![A building coming down at night](docs/night.jpg) | ![The marina and the skyline across the water](docs/harbour.jpg) |

This is a fork of [rbrown101010/demolition-drive](https://github.com/rbrown101010/demolition-drive), the original game. The cars and the player are the original models. This version adds:

- scanned materials at real scale: stained and broken walls, patched and oily asphalt, different paving from block to block
- a computed sky with drifting clouds, five times of day and five kinds of weather
- rain that falls at a real speed, stays out of buildings and lights up under lamps
- night light: every street lamp, headlights that walls and parked cars stop, long reflections on wet asphalt
- a chase camera on springs that lets the car slide, squat and lean inside the frame
- walls that break into irregular lumps, storeys that crush the ones below, dust and black smoke that boil and catch the light
- cafés, shop signs, power lines, fire escapes, driving traffic and a hundred people who run from the blasts
- a stone quay you can drive on, a marina and a skyline across the water
- rocket, vortex, quake, meteors and the Big one, a jet pack and a car that hops
- a photo mode and four picture quality settings

## Play it in the browser

[sitebuilderhf.github.io/demolition-drive](https://sitebuilderhf.github.io/demolition-drive/). The first visit downloads about 65 MB. Best on a computer with a real graphics card, in a current desktop browser.

## Play it locally

```sh
npm install
npm run dev      # http://127.0.0.1:5188
npm run build    # production build in dist/
```

`SINGLE=1 npm run build` packs the whole game into one HTML file in `dist-single/`.

## Controls

| Key | Does |
| --- | --- |
| W A S D | Drive, or walk |
| Shift | Nitro, or sprint |
| Space | Handbrake, or jump. On foot, press again in the air and hold for the jet pack |
| Click | Fire at whatever you click, from the car or on foot |
| X | Fire straight ahead from the car |
| 1 to 8, wheel | Grenade, bunker buster, cluster, charges, rocket, vortex, quake, Big one |
| G | Set off the charges |
| B, K | Air strike, meteors |
| J, Z | Make the car hop, horn |
| E | Get out, get back in |
| N, V | Next car, next paint |
| F | Slow motion |
| C, Q | Change camera, look back. Drag to look around |
| R, T | Fresh car, rebuild the city |
| U, Y | Time of day, weather |
| O | Photo mode |
| P, M, H | Pause, sound, hide the display |

## How it is put together

- `src/sim`: physics in a worker at a fixed 60 steps a second: car, structures, explosions, the player on foot
- `src/render`: everything you see
- `src/shared`: the city layout and tables both sides read
- `tools`: scripts that turned the source models into the game's assets
- `test`: physics checks and scripted play in headless Chrome

Model and material credits are in [CREDITS.md](CREDITS.md).
