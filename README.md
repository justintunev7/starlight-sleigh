# Starlight Sleigh

A 3D Christmas Eve flight in the browser. Fly Santa's sleigh over a snowy village under the northern lights, drop presents down chimneys, and grant every wish before sunrise.

**Play:** https://justintunev7.github.io/starlight-sleigh/

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrow keys | Steer, climb, dive |
| Space / click | Drop a present |
| Shift / right-click | Reindeer boost (uses magic) |
| C | Switch camera |
| P | Pause |

## Build

```sh
npm install
npm run build   # writes dist/index.html, one self-contained file
npm test        # frame-rate governor tests
```

`dist/index.html` runs straight from disk, with no server. Music in `assets/music/title.mp3` and `assets/music/game.mp3` is embedded at build time when present.

Built with [three.js](https://threejs.org/) and esbuild. All geometry, textures and shaders are procedural.
