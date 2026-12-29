# Training mit a-minor

Der Generator bleibt unter `/` ohne Konto zugänglich. Unter `/training/` liegen die persönlichen Pläne, die Notenansicht und die Auswertung. GitHub Pages bleibt auf dem bisherigen Stand. Das private Training braucht den Anwendungsserver.

## Lokale Entwicklung

Mit rootless Podman im Repository ausführen. Der Standardpfad für Gigajam ist `/media/$USER/Data/Music/Gigajam`. Alternativ vor dem Start `AM_LIBRARY` und `AM_EXTRA` als absolute Verzeichnisse setzen. Für einen Start ohne Gigajam ein leeres Verzeichnis angeben.

```sh
./deploy/run-local
podman logs a-minor-dev
```

Nur freigegebene Adressen können sich einloggen. Die Freigabe erfolgt einmalig im Container. Bei einem vorhandenen Konto ohne Adresse zusätzlich `--username BISHERIGER_NAME` angeben, damit Trainingsverlauf und Fortschritt erhalten bleiben.

```sh
podman exec a-minor-dev python manage.py allow_email name@example.org
```

Unter [Login](http://localhost:8080/training/) die freigegebene E-Mail-Adresse eingeben. Der lokale Container schreibt Nachrichten in sein Testpostfach `/state/outbox`. Auf dem Host liegt es unter `~/.local/share/a-minor/outbox` oder `$AM_STATE/outbox`. Die neueste Datei im Texteditor öffnen und den sechsstelligen Code im anfordernden Browser-Tab eingeben. Führende Nullen gehören zum Code. Er gilt fünf Minuten und wird beim ersten Prüfversuch verbraucht, auch bei einer falschen Eingabe. Pro Adresse kann höchstens einmal pro Minute ein neuer Code verschickt werden. Ein neuer Code ersetzt den bisherigen. Die Dateien enthalten private Zugangscodes und können nach Gebrauch gelöscht werden. Es erfolgt kein externer Versand.

Die SQLite-Datenbank und der Django-Schlüssel liegen im Hostverzeichnis `~/.local/share/a-minor` oder unter `AM_STATE`. Bei einem Neubau bleiben beide erhalten. Für eine konsistente Offline-Sicherung den Container stoppen, das ganze Zustandsverzeichnis sichern und die Musikbibliothek separat aufbewahren. Das Image enthält keine persönlichen Trainingsdaten oder Gigajam-Dateien.

```sh
podman stop a-minor-dev
podman rm a-minor-dev
./deploy/run-local
```

## Lernweg

1. Keyboard oder Gitarre wählen. Beide haben eine eigene Historie. Der Einstieg erfolgt im Debut-Grad. Im Kurs lässt sich direkt ein anderes Stück oder eine andere Stufe wählen.
2. Zuerst anhören und den Puls mitzählen. Die Notenansicht verwendet denselben Notensatz wie der Praxisgenerator und folgt beim Spielen dem aktuellen Takt. Generatorübungen zeigen die komponierte Stimme. Bei MIDI-Dateien werden die Noten für die Anzeige rhythmisch gerastert und beim Keyboard ab dem mittleren C auf das obere System verteilt. Notenwerte und Handaufteilung können von der Originalausgabe abweichen. Wiedergabe und Bewertung verwenden die originalen Zeiten. Die alternative Spielspur zeigt die klingenden Tonhöhen. Für Gigajam öffnet „Noten als PDF“ die instrumentenspezifische Originalpartitur. Die Taktzahlen der Spielspur beziehen sich auf den ausgeschriebenen MIDI-Ablauf ohne vollständige Einzähltakte. Bei Wiederholungszeichen und Auftakten können die Drucknummern abweichen.
3. Mitspielen blendet die eigene Spur aus. Nach einem Takt Einzählen beginnt die Wertung. Die Grundaufgabe umfasst bis zu vier Takte bei 70 Prozent des Originaltempos. Taktgruppen ohne Einsätze entfallen. Ein bestandener Abschnitt führt zu mehr Tempo und ab 85 Prozent Tempo zur nächsten Gruppe.
4. Der Trainer wählt zuerst fällige Wiederholungen, danach angefangene und neue Stücke. Innerhalb eines Grades berücksichtigt er Notendichte, Anschlagdichte und Tonwechsel. Nach einem schwachen Versuch oder mehreren Stückaufgaben schiebt er eine neue Generatorfigur ein. Schwerpunkt und Stufe bestimmen den Seed und den tatsächlich gespielten Abschnitt. Der Link zur Partitur öffnet das komplette Generatorstück.
5. Nach den Passagen folgt das ganze Stück bei 80, 90 und 100 Prozent. Schwächen führen zur fehlerreichsten Taktgruppe zurück. Nach einem bestandenen Durchlauf im Originaltempo folgen Abrufversuche nach 1, 3, 7, 14 und dann jeweils 30 Tagen. Drei bestandene Durchläufe an verschiedenen fälligen Tagen ergeben den Status „Sicher“. Weitere Versuche am gleichen Tag werden protokolliert.
6. Sechs ausgewertete Durchgänge pro Tag und Instrument sind ein Richtwert. Pausen sind möglich. Ein abgebrochener Versuch oder fehlendes Eingangssignal erzeugt keinen Datenbankeintrag.

Diese Startwerte sind veränderbare didaktische Entscheidungen in `trainer/course.py`. Die Idee des verteilten Übens orientiert sich an [Forschung zur Konsolidierung musikalischer Fertigkeiten](https://doi.org/10.1177/0022429411424798). Die konkreten Intervalle und Schwellen sind für diese App gewählt und noch nicht mit Lernenden validiert.

## Eingänge und Bewertung

Für Keyboard in einem Web-MIDI-fähigen Browser unter „MIDI-Eingang & Latenz“ das Keyboard auswählen. Die Auswertung ordnet auch bei gleichzeitig gedrückten Akkordtönen jeden MIDI-Anschlag höchstens einem erwarteten Ton zu. Für Gitarre ein sauberes Eingangssignal und Kopfhörer verwenden. AudioWorklet erfasst das Signal, eine Anschlagserkennung und eine monophone Tonhöhenschätzung werten es lokal aus. Bei Akkorden zählt der Anschlag. Die Griffkontrolle erfolgt durch Selbsteinschätzung. Bei Unsicherheit bleibt die Passage offen. Verzerrung, Übersprechen, schnelle gebundene Figuren und Bendings können die Messung verfälschen.

Die Messung toleriert für die Zuordnung 240 ms und für pünktliche Einsätze 95 ms. Treffer und Timing haben gleiches Gewicht. Fehlende und zusätzliche Anschläge senken den Wert. Passagen brauchen mindestens 85 Punkte, ganze Stücke 90 und beide Teilwerte mindestens 80. Haltezeit, Dynamik und Pedal werden derzeit nicht bewertet.

### Latenz einmessen

Unter „MIDI-Eingang & Latenz“ oder „Audioeingang & Latenz“ den Eingang wählen und „Latenz einmessen“ starten. Kopfhörer verwenden. Vier Klicks abwarten, dann zwölfmal bei 80 BPM dieselbe Taste oder eine einzelne Saite anschlagen. Die Messung zählt nicht zum Tagesziel. Erst „Übernehmen“ setzt den Basiswert. Nach einem Wechsel von Kopfhörern oder Audioausgang erneut messen.

Der Versatz ist der Median der zeitlichen Abstände zum Klick. Ein positiver Wert bedeutet spät. Der Jitter ist die mediane absolute Abweichung von diesem Median. Mindestens neun passende Einsätze sind nötig. Bei starkem Tempodrift, mehr als drei zusätzlichen Anschlägen oder über 35 ms Jitter verwirft der Trainer die Messung. Auch gleichmäßiges Vorziehen oder Nachspielen beeinflusst den Basiswert. Für Rhythmustraining empfiehlt sich deshalb eine feste, überprüfte Basis.

Die optionale Nachregelung berücksichtigt bis zu 15 stabile Durchgänge mit je mindestens drei korrekten Einsätzen und 80 % Treffern. Akkordtöne zählen zusammen als ein Einsatz. Ab fünf konsistenten Durchgängen mit insgesamt mindestens 20 Einsätzen verschiebt sich die Nulllinie für künftige Versuche um maximal 5 ms pro Durchgang und insgesamt höchstens 20 ms gegenüber der Basis. Ausschalten stellt den Basiswert wieder her. Die Einstellungen und die letzten stabilen Messwerte liegen pro Konto, Instrument und Eingang im Browser. Eine neue Basis leert diese Messreihe.

Die Datenbank speichert Aufgabe, Datum, Punktzahl und Fehlerkennzahlen. Rohaudio und eingehende MIDI-Nachrichten bleiben im Browser. Die Auswertung dient dem Selbststudium. Die Bewertungen kommen vom Client. Alle eingerichteten Konten teilen dieselbe Lesebibliothek und haben getrennte Lernstände.

## MIDI-Bibliothek erweitern

Standardmäßig `.mid` oder `.midi` im Ordner `local/midi/` ergänzen. Format 0 und 1 mit metrischer Zeitbasis werden unterstützt. Ohne Zusatzdatei dient der erste Melodiekanal als Übestimme für beide Instrumente. Kanal 10 liefert bei Bedarf Drums. Neben `Etude.mid` können `Etude.pdf` und `Etude.json` liegen. Die Kanalnummern in der Zusatzdatei zählen ab eins.

```json
{"title":"Etüde","grade":2,"channels":{"keys":4,"guitar":7,"bass":6,"drums":10}}
```

```sh
podman exec a-minor-dev python manage.py scan_music
```

Änderungen der MIDI-Datei ergeben eine neue Stückidentität. Ein erneuter Import derselben Datei behält den Fortschritt. Nur Dateien einbinden, die für alle eingerichteten Nutzer freigegeben sind. Vor einem späteren Serverbetrieb die Nutzungsrechte der Bibliothek klären.

## Späterer Serverbetrieb

Ein rootless Podman-Container auf Hetzner und Caddy auf dem Host genügen für die erste private Installation. Caddy übernimmt [automatisches HTTPS](https://caddyserver.com/docs/automatic-https). Die Vorlage `deploy/Caddyfile` erwartet den Hostnamen in `AM_HOST`. Für den App-Container ebenfalls `AM_HOST` setzen, den lokalen Testversand weglassen und den App-Port nur auf 127.0.0.1 binden. Dann setzt Django sichere Cookies und erwartet HTTPS am Proxy. Für die Zustellung über SMTP mit STARTTLS die Variablen `AM_SMTP_HOST`, `AM_SMTP_PORT` (Standard 587), `AM_SMTP_USER`, `AM_SMTP_PASSWORD` und `AM_FROM_EMAIL` am Container konfigurieren. Zugangsdaten außerhalb des Repositorys verwalten. Mit gesetztem `AM_HOST` ist das lokale Testpostfach deaktiviert. Weitere Adressen mit `python manage.py allow_email` im Container freigeben. Vor der Freigabe [Djangos Deployment-Checkliste](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/) durchgehen, Sicherung und Wiederherstellung prüfen sowie die Webzugriffe begrenzen. Keine öffentliche Registrierung. Bei mehreren gleichzeitigen Schreibern PostgreSQL prüfen.

## Tests

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
npm ci
python manage.py test trainer
node --test tests/training-engine.test.cjs
node tests/trainer-browser.cjs
```

Der Browser-Test verwendet eine temporäre Datenbank, ein eigenes Testsignal und virtuelle Eingänge.
