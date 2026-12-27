# Windows-Version und Lobby-Update

## Beim ersten Umstieg

Alle Spieler entpacken einmal die vollständige Windows-ZIP. Eine ältere lokale `Clawtillery.json` gehört neben die neue `ClawtilleryUE.exe`. Die Datei enthält die eigenen Teams, das Aussehen und die persönlichen Einstellungen. Beim Aktualisieren mit `Tools/Update-Aktuell.ps1` wird sie automatisch übernommen.

## Spielabend

Der Gastgeber startet die neueste Ausgabe und öffnet wie gewohnt den Raum. Nur eingeladene Gäste können während der Lobby eine aktuellere Ausgabe vom Gastgeber laden. Beide Seiten brauchen dazu bereits die Updatefunktion. Der Gast wählt **Version laden**, wartet auf die Prüfung und bestätigt **Installieren und schließen**. Für beide Aktionen funktionieren Maus und U. Der Gast tritt nach dem Neustart mit derselben Einladung wieder bei. Der Gastgeber bleibt im Raum. Bei identischer Version erfolgt der normale Beitritt.

Ist der Gast neuer als der Host, muss zuerst der Host aktualisieren. Über eine bestehende Partie gibt es keinen Versionswechsel. Der Gast belegt während des Updates keinen Spielplatz.

## Lokale Dateien

- Der Gast benötigt Schreibrechte im übergeordneten Ordner und Platz für eine vollständige weitere Kopie plus 160 MiB Reserve. Andere Instanzen aus diesem Ordner vor der Installation schließen.
- Die alte Version mit ihrem Profil bleibt als `Clawtillery-Vorher-…` neben dem Spielordner. Eigene Zusatzdateien außerhalb der zentralen Konfigurationsdatei bleiben in der Sicherung.
- Die Anzeige zählt die fehlenden Daten vor der Übertragungskompression. Unveränderte Blöcke werden lokal kopiert. Bei Verbindungsabbruch kann der Gast über die Einladung neu beginnen.
- Das Update überträgt kein persönliches Profil. Für die Partie sendet die Lobby weiterhin die ausgewählten Teamdaten. Ein abgebrochener Download ändert die aktuelle Installation nicht.
- Der Helfer kopiert die lokale Konfiguration erst nach dem Schließen des Spiels. Wenn Windows den Ordnerwechsel blockiert, weitere Spielinstanzen schließen und den ursprünglichen Pfad prüfen. Wird der PC genau zwischen den beiden Umbenennungen ausgeschaltet, kann das alte Spiel noch im Sicherungsordner gestartet werden.

## Veröffentlichung

`Tools/Package-Windows.ps1 -StageOnly` erstellt eine neue Version im Zeitstempelordner. Der Paketlauf führt Tests aus und signiert anschließend das Inventar der fertigen sauberen Dateien mit dem lokalen Windows-Schlüssel des Buildkontos. Erst danach wird die ZIP erstellt und kontrolliert. Für Spieler ist keine Signiersoftware erforderlich. Ein Spielhost kann fertige Pakete weitergeben, aber keine abweichenden Dateien nachsignieren.

Der private Build-Schlüssel ist nicht exportierbar. Nur der öffentliche Prüfschlüssel liegt in `runtime/Release.cjs`. Bei einem Verlust des Schlüsselprofils ist eine neue, manuell verteilte vertrauenswürdige Basis erforderlich. Ein Schlüsselwechsel darf nicht stillschweigend über den Spielhost erfolgen.

Die Signatur schützt das Spiel-Inventar für das Lobby-Update. Sie ist keine Windows-Authenticode-Signatur der EXE. Beim ersten Bezug die ZIP aus einer vertrauenswürdigen Quelle verwenden. Keine selbst angepassten Pakete als offizielles Update weitergeben.

## Wartung

- `Tools/Release72.test.cjs` prüft mit eigenen kurzlebigen Testschlüsseln den Austausch, fehlerhafte Signaturen, Abbruch, Übertragungsfehler, zusätzliche Dateien und den Rückweg bei einem gescheiterten Wechsel.
- `Clawtillery.Lobby.Update` prüft den nativen Dialog und die beiden separaten Einwilligungen.
- `Tools/Test-Grafik.ps1 -Spielordner 'D:\Spiele\Clawtillery'` misst auf dem jeweiligen Rechner standardmäßig drei Durchgänge je Karte mit vier Teams auf Low. Die Messdaten gehen in einen eigenen lokalen Ordner. Es werden keine Profile benötigt.
