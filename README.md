# a-minor

Practice in short sections, slow down difficult bars and play the whole piece again. Start with a generated exercise or bring your own MIDI files. Compare pitch and timing, revisit your best take and use the trainer to plan the next session.

## Run locally

For the public practice tools, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory frontend` and open [localhost](http://127.0.0.1:8000/).

For the trainer, put your MIDI files in `local/midi/`. Use type 0 or 1 files with metrical timing. By default, the first non-drum channel is the practice part for keyboard or guitar. Alongside `song.mid`, add `song Piano.pdf` and `song Rock Guitar.pdf` (or `song Guitar.pdf`) for separate parts, `song.pdf` for a shared score for sheet music or `song.json` for a custom mapping such as `{"grade": 2, "channels": {"keys": 1, "guitar": 2}}`.

Start with rootless Podman and an optional read-only Gigajam library.

```sh
AM_STATE="$HOME/.local/share/a-minor-dev" AM_LIBRARY="$HOME/Music/Gigajam" ./deploy/run-local
podman exec a-minor-dev python backend/manage.py allow_email name@example.org
```

[Sign in locally](http://localhost:8080/training/) using the code in the state directory's `outbox/`. After adding music, run `podman exec a-minor-dev python backend/manage.py scan_music`. Keep libraries, recordings and state outside Git.

## Local coaching

Run `podman exec a-minor python backend/manage.py coach name@example.org` for a private JSON report. Append `--instrument keys --sections 2 --focus timing` to preview a change. Add `--apply` to save it. Use `--instrument guitar --reset --apply` to restore defaults without clearing progress. See `coach --help` for piece priorities and notes. No external service is involved.

## Development

Use Node.js 20.19 or later. Browser features use shared components and music engines in `frontend/`. Django manages accounts, the library and progress in `backend/`.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
npm ci
npm test
python backend/manage.py test trainer
npm run test:browser
npm run test:trainer
```

Set `CHROMIUM_PATH` if Chromium is outside `/usr/bin/chromium`.

[SoundFont](frontend/assets/soundfont/README.md) · [Audio engine](frontend/assets/vendor/README.md) · [PDF and fonts](frontend/assets/vendor/pdfmake/README.md) · [Bravura](frontend/assets/glyphs/OFL.txt)
