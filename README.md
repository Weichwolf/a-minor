# a-minor

Learn to read music and understand what you play. The public bilingual generator for **electric guitar, keyboard, bass and drums** works without an account. The private trainer uses Django and SQLite.

**[Open a-minor.ch](https://a-minor.ch)**

## Private training

Run `./deploy/run-local` with rootless Podman, approve your email address with `podman exec a-minor-dev python manage.py allow_email name@example.org`, then request a [six-digit login code](http://localhost:8080/training/). Local messages go to `~/.local/share/a-minor/outbox`. The German trainer uses your privately mounted Gigajam library and focused generator exercises. It tracks keyboard MIDI and guitar audio attempts separately. See [setup, course design, input calibration and MIDI import](docs/TRAINING.md).

## Public features

- **Practice:** reproducible pieces for Levels 0–5, with gradually expanding keys, scales and styles. Rock and Doom start at Level 0, Blues at 1, Gothic and Baroque at 2, Lounge at 3, and Progressive at 4. Each piece includes four written parts, contrasting sections, a short explanation of its harmony and intervals, and band or solo playback. The score follows playback through repeats and section loops. Master adjusts the entire mix, including the count-in, and remembers the level across pieces.
- **Theory:** a reading companion for desktop and mobile, with 34 chapters, five appendices and 250 original notation examples. No assignments or progress tracking.
- **Fretboard:** explore notes, scales and intervals in all-fourths guitar tuning, including minor/major pentatonic and blues scales.
- **MIDI:** internal audio or external devices, with saved routing and mixer settings.
- **Bookmarks:** save complete scores, add notes, and export JSON backups or CSV summaries. JSON import restores saved pieces.

Guitar uses P4 tuning (E2 A2 D3 G3 C4 F4), with power chords, riffs, melodies and single-note arpeggios. Keyboard parts fit 49 keys (C2–C6); bass uses standard E1 A1 D2 G2 tuning. Drum parts use General MIDI percussion.

Each style has five original motif families, with occasional melodic and arrangement variations that follow the level limits. Target playing durations for Levels 0–5 are about **0:45, 1:05, 1:30, 2:00, 2:35 and 3:15**, within roughly 10%. Tempo, metre and all written returns count toward duration; changing playback tempo updates the displayed time. Tempos, grooves and fills follow both style and level.

Download complete MIDI files or a **single-page PDF directly**, without a print dialog. Bookmarks and preferences stay in browser storage; export JSON before clearing site data or changing browsers.

## Run only the static generator locally

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://localhost:8000>. Web MIDI requires a compatible browser and HTTPS or localhost. Fonts, audio, SoundFont and PDF libraries are served locally.

## Development

```sh
npm ci
npm test
npm run test:browser
npm run test:practice-browser
```

Tests require Node.js, Python 3 and Chromium (`/usr/bin/chromium`, or set `CHROMIUM_PATH`). They cover generation, musical and instrument constraints, MIDI, persistence, bilingual layouts and PDF downloads.

Design and review notes: [key, scale and style progression](docs/PRACTICE_PROGRESSION.md), [pedagogy](docs/PRACTICE_DIDACTICS.md), [difficulty levels](docs/PRACTICE_LEVELS.md), [musical review](docs/MUSICAL_REVIEW.md). The generator uses original musical patterns; reference scores and recordings are not included.

Third-party credits and licenses: [SoundFont](assets/soundfont/README.md), [audio engine](assets/vendor/README.md), [PDF engine and fonts](assets/vendor/pdfmake/README.md).
