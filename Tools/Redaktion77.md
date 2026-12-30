# Redaktion der neun Familienpakete

**Deutsch** · [English](Redaktion77.en.md) · [Clawtillery](../README.md)

Stand 27. Dezember 2026. Grundlage sind die 1527 Untertitel aus `Redaktion-de.txt`, `Redaktion-en.txt` und `Redaktion-es.txt`, gelesen in der jeweiligen Sprache und bei Dialogen im Zusammenhang von Ruf und Antwort. Die Aufnahmen wurden nicht angehört. Betonung, Aussprache und Übereinstimmung von Ton und Text sind damit nicht geprüft.

| Sprache | Pakete (Zeilen) |
| --- | --- |
| Deutsch | `defamily` (247), `decartoon` (180), `defairy` (82) |
| Englisch | `enfamily` (247), `encartoon` (180), `entoon` (82) |
| Spanisch | `esfamily` (247), `escartoon` (180), `estoon` (82) |

## Ergebnis

- **Eindeutig nicht jugendfreie Sprache: keine.** Keine Kraftausdrücke, keine eindeutig sexuellen Zeilen, keine Drogen, kein Blut.
- **Ausschluss empfohlen (A): vier Aufnahmen in drei Paketen**, wegen Nebenbedeutung oder historischer Belastung.
- **Ermessenssache (B): vier Aufnahmen.**
- `defamily`, `defairy`, `enfamily`, `entoon` und `esfamily` sind ohne Ausschluss verwendbar.

## A · Ausschluss empfohlen

| Paket | ID | Fragment | Grund |
| --- | --- | --- | --- |
| `decartoon` | `bar3p` | „Befehl ist Befehl!“ | Ausrede nach Eigenbeschuss, auf Deutsch als Rechtfertigung von NS-Tätern belastet. |
| `encartoon` | `bar3s` | „Self inflicted!“ | Nach Selbsttreffer. „Self-inflicted“ steht im Englischen oft für Selbstverletzung. |
| `estoon` | `bar0r1` | „En la colita.“ | Antwort auf „¿Dónde duele?“. „Colita“ meint kindersprachlich auch Penis (Spanien) oder Po (Teile Lateinamerikas). |
| `estoon` | `bar0s1` | „¡Fue mi colita!“ | Dieselbe Nebenbedeutung. |

## B · Ermessenssache

| Paket | ID | Fragment | Einordnung |
| --- | --- | --- | --- |
| `encartoon` | `bar3p` | „Orders are orders!“ | Wie A, auf Englisch schwächer belastet. |
| `escartoon` | `bar3p` | „¡Eran órdenes!“ | Wie A, auf Spanisch schwächer belastet. |
| `encartoon` | `v1_29` | „Catch this with your face!“ | Nicht derb, aber die gröbste persönliche Drohung der neun Pakete. Deutsch und Spanisch sind hier milder. |
| `escartoon` | `v2_23` | „¡Patotas al rescate!“ | Gemeint sind große Pfoten. In Argentinien, Uruguay und Peru heißt „patota“ Schlägerbande. |

## Geprüft und harmlos

- **Comic-Militär und Knallerei:** Panzer aus Karton, Front, Munition, Rakete, gesprengter Herd. Ohne Verletzungsdetails, Folgen bleiben albern (Knopf fehlt, Loch im Fell).
- **Szene 9** (Schießen) und **Szene 25** („snipers“, sonst „Schützen“, „tiradores“) beziehen sich auf „Neffenschießen“ und „Giebelschützen“. Englisch klingt nur etwas militärischer.
- **`m11b`, Melonen, alle drei Sprachen:** Für sich zweideutig, in „Zwischen den Melonen“ wörtlich gemeint.
- **`m15a`** „Any last requests“: Piratenklischee, wird sofort durch die Augenklappe gebrochen.
- **`m7a`/`m7b`:** Milder Witz über Körperfülle in allen drei Sprachen. Geschmacksfrage.
- **`escartoon` `bar1d`, `bar1d1`:** „petardo“ heißt in Spanien auch Joint. Hier klar der Knallfrosch, parallel zu Deutsch.
- **`escartoon` `bar2a`** „¡Cierra el bar!“: Einziges Lokal in den Paketen, kein Alkohol.
- **Ersatzflüche** in `defairy`, `entoon` und `estoon` (`vcurse`, `vcurse2`): kindgerecht.
- **Letzte Wünsche** (`q`, `a`, `b`): Abschied als Spiel, Schlaf oder Leckerei.

## Nur sprachlich

- `decartoon` `v3_1`: „schnurren einstellen“ muss „Schnurren“ heißen. Reiner Untertitelfehler, in der Quelle von `Import-Cast.cjs` beheben, sonst scheitert `--check`.
- `escartoon` `bar0s1`: „¡Botón falso!“ heißt unechter Knopf, gemeint ist „equivocado“. Nur mit neuer Aufnahme.
- `estoon` `bar0w1`: „¡Chapotón!“ ist ungebräuchlich, üblich ist „chapuzón“. Nur mit neuer Aufnahme.
- Textgleiche Varianten, die nacheinander kommen können: `decartoon` `bar1w`/`bar1w1`, `encartoon` `bar0w`/`bar0w1`, `enfamily` `bar0w`/`bar0w1`.

## Umsetzung im Spiel

Mit „Nur familienfreundliche Stimmen“ weicht die Auswahl für die vier IDs aus Gruppe A auf die jeweils andere Aufnahme aus. Der Untertitel folgt der gewählten Aufnahme. Die Gruppe B bleibt im Spiel. Ohne den zusätzlichen Filter bleiben die Pakete unverändert. Eine Hörprüfung durch Muttersprachler steht aus.

## Technische Hinweise zur Auswahl

1. **In der Auswahl filtern, nicht in den Dateien.** Passende Stellen sind `variants` und `list` in `Cast.take`. Filtern in `loadVoices` oder `Cast.clips` ändert die feste Zahl 4799 in `CastBalance.test.cjs` und `CheckPack.cjs`, gekürzte Dateien brechen zusätzlich `Import-Cast.cjs --check`.
2. **Dialogzeilen (`bar…`) ersetzen statt streichen.** Ruf, Antwort und Nachsatz wählen ihre Variante über dieselbe Seriennummer. Also `variants` unverändert zählen und erst eine gesperrte Wahl durch die erste erlaubte Variante desselben Teils ersetzen. Wird `estoon` `bar0r1` aus `variants` gestrichen, passen auch andere Antworten nicht mehr zum Ruf.
3. **Der Ersatz ergibt Sinn:** `bar0r1` wird „¡Veo estrellitas!“ und passt zu „¿Dónde duele?“ und „¡Una curita!“. `bar3p` wird in allen Sprachen `bar3p1` („Streng geheim!“). `bar3s` wird `bar3s1`, `estoon` `bar0s1` wird `bar0s`.
4. **`v1_29` und `v2_23`** liegen im gemischten Vorrat. Dann braucht `texts()` in `Cast77.test.cjs` dieselbe Ausschlussliste.
5. **Filmzeilen (`m…`) nur als ganze Szene**, sie gelten auch für die derben Pakete derselben Sprache. Derzeit nicht nötig.
6. **Die Vorschau braucht keine Änderung.** Sie spielt nur `v0`–`v3` mit `_0` und `_1`, bei Rollen `_30` und `v0_1`. Keine ID aus A oder B ist dabei.

## Familienfilter in `Cast.cjs`

Durch Lesen geprüft, keine Änderung nötig. Derbe Pakete werden durch das Familienpaket derselben Sprache ersetzt. Feste Rollen, Mischung, „nur meine Sprache“, Kneipenmodus, Filmszenen und Hafengag erreichen nur freigegebene Pakete. Ton und Untertitel stammen aus demselben Eintrag. `Cast77.test.cjs` prüft das nun für alle 36 Pakete und jede Rolle Zeile für Zeile, Filmszenen nur über die Paketzuordnung.

Offen: Für das Einschalten des Filters mitten in der Partie (`Host.cjs`, `request.familyOnly`) gibt es keinen Test. Ausschalten wirkt erst in der nächsten Partie.
