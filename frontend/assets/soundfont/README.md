# FluidR3 GM

Frank Wen and contributors. See the [MIT license and credits](LICENSE.txt). The source is [Debian fluid-soundfont-gm 3.1-5.3](https://deb.debian.org/debian/pool/main/f/fluid-soundfont-gm/), file `usr/share/sounds/sf2/FluidR3_GM.sf2`. The [manifest](manifest.json) records the source and intermediate bank hashes.

The browser uses `FluidR3-practice.sf3` with piano, clean guitar, fingered bass and standard drums. The build applies [preset levels](balance.json) and encodes samples using Ogg Vorbis quality 5. The drum bus gain is applied during playback.

To rebuild from a local copy of the source bank, install vorbis-tools and run the following from the project root.

```sh
npm ci
node scripts/build-soundfont.mjs /path/to/FluidR3_GM.sf2
node scripts/build-practice-soundfont.mjs
```

The intermediate `FluidR3-a-minor.sf2` is ignored by Git.
