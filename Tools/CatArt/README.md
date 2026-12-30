# Figuren für die Unreal-Version

**Deutsch** · [English](README.en.md) · [Clawtillery](../../README.md)

Die acht Kopfformen, die Gelenke und die Gesichtsmasken stammen aus `Sculpt66.py`. Die lokal erzeugte Blender-Datei `Ensemble.blend` enthält die geformten Köpfe und die Formschlüssel für die Mimik. Augen, Nase, Mund, Ohren, Accessoires und das Fell ergänzt die Engine beim Aufbau der Figur. Für die Spielfigur bleibt die X-Achse vorne und die Y-Achse oben.

## Köpfe neu berechnen

1. Im Ordner `Tools/CatArt` mit Blender 4.5 ausführen. `blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python Sculpt66.py`
2. Das Skript berechnet die Umgebungsverdeckung in Cycles auf der RTX 4090 mit OptiX, sonst auf der CPU. Es ersetzt `Ensemble.blend` und `sculpt.json`. Manuelle Änderungen an der Blender-Datei vorher separat sichern. Der automatische Export liest die Geometrie aus dem Skript.
3. Im Projektstamm `node Tools/Sync-Core.cjs` und anschließend `node Tools/Sync-Core.cjs --check` ausführen. Die Änderungen an Augen, Ohren und Mund liegen in `Portrait.patch.json`. Der Abgleich lässt das Browserprojekt unverändert. Er erwartet die passende Quellfassung im benachbarten Ordner `clawtillery`.
4. Die Zeichenschicht in `runtime/Acting.cjs` positioniert die Lider nur während der Bildausgabe. `node --test Tools/Acting.test.cjs Tools/Expression.test.cjs` prüft unter anderem die Rückkehr zur Ausgangspose.

## Material neu erzeugen

Die acht Ausgangsbilder aus ComfyUI auf Beast liegen in `plates`. Sie reichen für einen lokalen Neubau aus. Nur für fehlende Bilder werden `python Beast.py` und anschließend `python Beast66.py` für die drei Ergänzungen Ruff, Silk und Tabby aus diesem Ordner benötigt. Beide Skripte enthalten die verwendeten Prompts, das Modell und die Seeds.

`blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python Weave66.py` erzeugt `Pelt.png`. Rot enthält feine Fasern, Grün größere Fellbüschel, Blau die Irisstruktur. Die Datei nach `Tools/Surfaces/Pelt.png` kopieren. Der reguläre Windows-Build prüft den Hash, importiert Änderungen in Unreal und baut die Materialien neu.

Die Quelldateien in diesem Ordner werden beim Spielen nicht benötigt.

Für einen externen ComfyUI-Rechner kann die Umgebungsvariable `COMFYUI_URL` vor dem Aufruf gesetzt werden. Standard ist die lokale Instanz auf Port 8188. Der normale Build arbeitet mit den enthaltenen Ausgangsbildern.
