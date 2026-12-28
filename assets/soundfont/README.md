# FluidR3 GM · a-minor selection

Author: Frank Wen and the contributors listed in [LICENSE.txt](LICENSE.txt).
License: MIT. The included Debian copyright file documents the original permission and contributor credits.

Source: [Debian fluid-soundfont-gm 3.1-5.3](https://deb.debian.org/debian/pool/main/f/fluid-soundfont/fluid-soundfont-gm_3.1-5.3_all.deb), file `usr/share/sounds/sf2/FluidR3_GM.sf2`. [manifest.json](manifest.json) records the SHA-256 of that original SF2 and of the distributed selection. `sourceSha256` hashes the SF2, not the Debian archive.

## Browser playback

The browser loads **FluidR3-practice.sf3** once on first playback (3,178,306 bytes). Practice, previews and archived scores share four complete presets. The browser maps older program changes to the corresponding instrument. MIDI downloads and external MIDI output retain their original programs.

| Instrument | Zero-based GM program |
|---|---|
| Yamaha Grand Piano | 0 |
| Clean Guitar | 27 |
| Fingered Bass | 33 |
| Standard drums | 0 on the drum channel |

The SF3 uses lossy Ogg Vorbis compression at quality 5. It keeps the sample rates, stereo pairs, key and velocity zones, loop points, envelopes, modulators, drum exclusive groups and calibrated preset attenuation. The build uses SpessaSynth Core 4.3.22 and the `oggenc` command from vorbis-tools (tested with 1.4.3 and libVorbis 1.3.7).

Rebuild the web bank from the repository root with vorbis-tools installed.

```sh
npm ci
node scripts/build-practice-soundfont.mjs
```

## Calibration source

`FluidR3-a-minor.sf2` (34,336,802 bytes) is the uncompressed build input and offline calibration reference. It contains melodic programs 0, 4, 25–30 and 33 plus drum sets 0 and 16. The browser never requests it. The manifest describes this source bank.

To regenerate both files from the original FluidR3 GM bank, run the following commands after installing the dependencies.

```sh
node scripts/build-soundfont.mjs /path/to/FluidR3_GM.sf2
node scripts/build-practice-soundfont.mjs
```

SpessaSynth evaluates the SoundFont envelopes, filters, sample loops, velocity response, pitch bends and drum exclusive groups. A gain stage and compressor limit the mixed preview. Normal endings retain release tails; transport stop fades the complete bus in 30 ms. Repeated playback follows the written form, including rests. Practice mute and gain remain independent of MIDI program/controller changes.

This general-purpose bank replaces the separate Salamander piano library. No claim of equal piano realism is made. Guitar preview renders the written voices and bends; a GM patch cannot reproduce every pick, string, hammer-on or pull-off articulation. Dry PCM tests isolate sample envelopes and hi-hat choking from the reverb tail; browser tests cover the actual worklet, transport and output bus.

## Balance calibration

[Measurement report and spectra](../../docs/audio/SOUNDFONT_BALANCE.md). `balance.json` records the net preset corrections in dB. Clean guitar: −5; muted/overdrive/distortion guitar: −8; electric piano: −6. Acoustic piano and bass retain their levels. Standard drums: +6; power drums: 0.

The build adds positive preset attenuation without changing note velocity, sample data, filtering or envelopes. SpessaSynth 4.3.22 scales the stored SF2 attenuation by 0.4; 25 stored centibels therefore produce 1 dB of attenuation. Every local preset zone inherits its previous effective attenuation before the offset is added. The independent drum bus adds +6 dB (`10^(6/20)`); the power-kit preset compensates this with −6 dB. The runtime mix slider multiplies this calibration, so 100% denotes the calibrated default and 0% remains silent. Program/controller changes do not reset the calibration. External MIDI files and MIDI Out remain unchanged because the correction is specific to this SoundFont.

The browser can reuse the cached SF3 and balance configuration across page loads. Original PCM level fixtures and rendered calibration tests detect changes to the attenuation response when the engine or bank is updated.
