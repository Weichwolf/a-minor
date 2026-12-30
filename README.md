# a-minor

[Praxis](https://a-minor.ch/) erzeugt Stücke für Gitarre, Keyboard, Bass und Schlagzeug. Bookmarks, Geräteeinstellungen und Bestläufe der freien Praxis bleiben im Browser. Der [Trainer](https://a-minor.ch/training/) speichert Lernstand und Bestläufe pro Konto in SQLite. Rohaudio bleibt im Browser.

## Lokal starten

Für die öffentliche App genügt `python3 -m http.server 8000 --bind 127.0.0.1`. Unter [localhost](http://127.0.0.1:8000/) funktionieren Mikrofon und Web MIDI in unterstützten Browsern.

Für den Trainer mit rootless Podman eine eigene lokale Bibliothek und ein separates Datenverzeichnis verwenden.

```sh
AM_LIBRARY="$HOME/Music/Gigajam" AM_STATE="$HOME/.local/share/a-minor-dev" ./deploy/run-local
podman exec a-minor-dev python manage.py allow_email name@example.org
```

Der [lokale Login](http://localhost:8080/training/) schreibt Codes nach `$AM_STATE/outbox`. Zusätzliche MIDI-Dateien kommen nach `local/midi/` oder `$AM_EXTRA`. Nach Änderungen `podman exec a-minor-dev python manage.py scan_music` ausführen. Für Backups die Datenbank `practice.sqlite3` und den Django-Schlüssel `secret` im Datenverzeichnis sichern.

## Tests

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
npm ci
npm test
python manage.py test trainer
npm run test:browser
node tests/trainer-browser.cjs
```

Die Browsertests verwenden Chromium unter `/usr/bin/chromium` oder `$CHROMIUM_PATH`. Der Trainer-Test arbeitet mit einer temporären Datenbank und simulierten Eingängen.

## Quellen und Lizenzen

[SoundFont](assets/soundfont/README.md) · [Audio-Engine](assets/vendor/README.md) · [PDF und Schriften](assets/vendor/pdfmake/README.md) · [Bravura](assets/glyphs/OFL.txt)
