# Windows-Version und Lobby-Update

**Deutsch** · [English](Versionen.en.md) · [Clawtillery](../README.md)

## Beim ersten Umstieg

Alle Spieler entpacken einmal die vollständige Windows-ZIP. Eine ältere lokale `Clawtillery.json` gehört neben die neue `ClawtilleryUE.exe`. Die Datei enthält die eigenen Teams, das Aussehen und die persönlichen Einstellungen. Beim Aktualisieren mit `Tools/Update-Aktuell.ps1` wird sie automatisch übernommen.

## Update außerhalb einer Partie

**Ohne Konto** kannst du dir die unveränderte Datei `Clawtillery-Win64.zip` vom Gastgeber geben lassen. Öffne aus deinem bisherigen Spielordner **Clawtillery-Update.exe** und wähle die ZIP aus. Für diese Prüfung brauchst du keine Internetverbindung. Eine alte Version ohne separates Programm bekommt den Updater zuerst mit einem regulären Lobby-Update oder über die vollständige Windows-ZIP.

**Über GitHub** sucht der Updater auf Wunsch im öffentlichen Projekt demarc7/clawtillery nach einer neueren Testversion. Du brauchst weder ein GitHub-Konto noch zusätzliche Software. Falls der Dienst gerade keine Anfragen annimmt, kannst du die [Release-Seite](https://github.com/demarc7/clawtillery/releases) im Browser öffnen und das Windows-Paket danach lokal auswählen.

Eine neuere Version wird zuerst in einem separaten Ordner vorbereitet. Schließe vor der Installation alle laufenden Spiele aus diesem Ordner. Bestätige erst dann den Wechsel. Die bisherige Ausgabe bleibt mit ihrem Profil neben der neuen erhalten. Bei einem Fehler den angezeigten Hinweis lesen und die bisherige Ausgabe behalten.

## Spielabend

Der Gastgeber startet die neueste Ausgabe und öffnet wie gewohnt den Raum. Nur eingeladene Gäste können während der Lobby eine aktuellere Ausgabe vom Gastgeber laden. Beide Seiten brauchen dazu bereits die Updatefunktion. Der Gast wählt **Version laden**, wartet auf die Prüfung und bestätigt **Installieren und schließen**. Für beide Aktionen funktionieren Maus und U. Der Gast tritt nach dem Neustart mit derselben Einladung wieder bei. Der Gastgeber bleibt im Raum. Bei identischer Version erfolgt der normale Beitritt.

Ist der Gast neuer als der Host, muss zuerst der Host aktualisieren. Über eine bestehende Partie gibt es keinen Versionswechsel. Der Gast belegt während des Updates keinen Spielplatz.

## Lokale Dateien

- Der Gast benötigt Schreibrechte im übergeordneten Ordner und Platz für eine vollständige weitere Kopie plus 160 MiB Reserve. Andere Instanzen aus diesem Ordner vor der Installation schließen.
- Die alte Version mit ihrem Profil bleibt als `Clawtillery-Vorher-…` neben dem Spielordner. Eigene Zusatzdateien außerhalb der zentralen Konfigurationsdatei bleiben in der Sicherung. Das Spiel löscht sie nie. Läuft die neue Version, kann der Ordner weg, er belegt fast 1 GB.
- Die Anzeige zählt die fehlenden Daten vor der Übertragungskompression. Unveränderte Blöcke werden lokal kopiert. Bei Verbindungsabbruch kann der Gast über die Einladung neu beginnen.
- Das Update überträgt kein persönliches Profil. Für die Partie sendet die Lobby weiterhin die ausgewählten Teamdaten. Ein abgebrochener Download ändert die aktuelle Installation nicht.
- Der Helfer kopiert die lokale Konfiguration erst nach dem Schließen des Spiels. Wenn Windows den Ordnerwechsel blockiert, weitere Spielinstanzen schließen und den ursprünglichen Pfad prüfen. Wird der PC genau zwischen den beiden Umbenennungen ausgeschaltet, kann das alte Spiel noch im Sicherungsordner gestartet werden.

## Veröffentlichung

Bei jeder Windows-Veröffentlichung einschließlich Vorabversionen die Hinweise auf GitHub auf Deutsch und Englisch verfassen. Denselben Versionsstand oben im [deutschen](../CHANGELOG.md) und [englischen Changelog](../CHANGELOG.en.md) eintragen. Beide README-Dateien auf den neuen Download verweisen lassen. Unter dem Veröffentlichungsdatum den vollständigen Tag mit der GitHub-Release-Seite verlinken und die Änderungen für Spieler seit der vorigen Ausgabe zusammenfassen. Den Eintrag zusammen mit `updates/windows.json` in den Hauptzweig übernehmen. Entwürfe und lokale Änderungen bleiben bis zur Veröffentlichung außen vor.

`Tools/Package-Windows.ps1 -StageOnly` erstellt eine neue Version im Zeitstempelordner. Der Paketlauf führt Tests aus und signiert anschließend das Inventar der fertigen sauberen Dateien mit dem lokalen Windows-Schlüssel des Buildkontos. Erst danach wird die ZIP erstellt und kontrolliert. Für Spieler ist keine Signiersoftware erforderlich. Ein Spielhost kann fertige Pakete weitergeben, aber keine abweichenden Dateien nachsignieren.

Der private Build-Schlüssel ist nicht exportierbar. Nur der öffentliche Prüfschlüssel liegt in `runtime/Release.cjs`. Bei einem Verlust des Schlüsselprofils ist eine neue, manuell verteilte vertrauenswürdige Basis erforderlich. Ein Schlüsselwechsel darf nicht stillschweigend über den Spielhost erfolgen.

Die Signatur schützt das Spiel-Inventar für das Lobby-Update. Sie ist keine Windows-Authenticode-Signatur der EXE. Beim ersten Bezug die ZIP aus einer vertrauenswürdigen Quelle verwenden. Keine selbst angepassten Pakete als offizielles Update weitergeben.

### GitHub für Spieler ohne Konto

Im Spiel **F2 → Updates** oder **F2 → U** verwenden. Das Fenster öffnet sich ohne Netzabfrage. Erst der Klick auf **Nach Updates suchen** liest die öffentliche Liste. Vor dem Installieren das Spiel normal schließen. Die Prüfung und der Wechsel laufen über die lokal mitgelieferten Komponenten.

Für die Veröffentlichung das vollständige geprüfte Paket als Asset mit dem exakten Namen `Clawtillery-Win64.zip` unter dem Tag `v<Projektversion>-<Build>` ablegen. Ein Beispiel für das Format ist `v0.1.0-20261227-091649`. Vorabversionen zählen mit, Entwürfe bleiben ausgenommen. Nur die beiden festen Adressen des Projekts werden für die Liste verwendet. Bei einer nicht erreichbaren API dient `updates/windows.json` im Hauptzweig als Ersatz. Der Download bezieht sich stets auf dasselbe Repository und das geprüfte Tag.

Nach dem Hochladen für den Ersatzweg mit der von GitHub gemeldeten SHA-256-Prüfsumme im Projektordner `runtime\node\node.exe Tools\UpdateIndex.cjs Dist\<Build> sha256:<Prüfsumme>` ausführen und die erzeugte Datei `updates/windows.json` in den Hauptzweig übernehmen. Das Werkzeug prüft die lokale Buildkennung und den ZIP-Hash. Es lädt selbst keine Dateien hoch. Vor einer öffentlichen Ausgabe die ZIP auf Nutzerpfade und persönliche Dateien prüfen und aus einem neutral benannten Buildordner bauen.

## Wartung

- `Tools/Release72.test.cjs` prüft mit eigenen kurzlebigen Testschlüsseln den Austausch, fehlerhafte Signaturen, Abbruch, Übertragungsfehler, zusätzliche Dateien und den Rückweg bei einem gescheiterten Wechsel.
- `Clawtillery.Lobby.Update` prüft den nativen Dialog und die beiden separaten Einwilligungen.
- `Tools/Test-Grafik.ps1 -Spielordner 'D:\Spiele\Clawtillery'` misst auf dem jeweiligen Rechner standardmäßig drei Durchgänge je Karte mit vier Teams auf Low. Die Messdaten gehen in einen eigenen lokalen Ordner. Es werden keine Profile benötigt.
