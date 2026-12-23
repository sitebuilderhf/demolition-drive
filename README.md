# Demolition Drive

A driving and demolition game that runs in the browser. Twenty-two buildings, each made of real pieces, and all of them come down: drive through them, blow them up, or call in an air strike. Built with three.js and Jolt Physics.

![The street and the city from above](docs/city.jpg)

This is a fork of [rbrown101010/demolition-drive](https://github.com/rbrown101010/demolition-drive), the original game. The cars and the player are the original models. This version adds:

- scanned materials on walls, roads, pavements and rubble
- a computed sky with drifting clouds, five times of day and five kinds of weather
- shop signs, street furniture, planting and people on the pavements
- a stone quay with a skyline across the water
- rocket, vortex, quake, meteors and the Big one, a jet pack and a car that hops
- a photo mode and picture quality settings

Work in progress: night, rain, destruction and the chase camera are being reworked.

## Play it in the browser

[sitebuilderhf.github.io/demolition-drive](https://sitebuilderhf.github.io/demolition-drive/). About 70 MB on the first visit; a desktop browser with a real graphics card is best.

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
| C | Camera |
| R, T | Fresh car, rebuild the city |
| U, Y | Time of day, weather |
| O | Photo mode |

## How it is put together

- `src/sim`: physics in a worker at a fixed 60 steps a second: car, structures, explosions, the player on foot
- `src/render`: everything you see
- `src/shared`: the city layout and tables both sides read
- `tools`: scripts that turned the source models into the game's assets
- `test`: physics checks and scripted play in headless Chrome

Model and material credits are in [CREDITS.md](CREDITS.md).
