# Editorial review of the nine family packs

[Deutsch](Redaktion77.md) · **English** · [Clawtillery](../README.en.md)

As of December 27, 2026. The review is based on the 1527 subtitles from `Redaktion-de.txt`, `Redaktion-en.txt` and `Redaktion-es.txt`, read in the respective language and, for dialogues, in the context of call and reply. The recordings were not listened to. Emphasis, pronunciation and the match between audio and text have therefore not been checked.

| Language | Packs (lines) |
| --- | --- |
| German | `defamily` (247), `decartoon` (180), `defairy` (82) |
| English | `enfamily` (247), `encartoon` (180), `entoon` (82) |
| Spanish | `esfamily` (247), `escartoon` (180), `estoon` (82) |

## Result

- **No language that is clearly unsuitable for minors.** No swear words, no clearly sexual lines, no drugs, no blood.
- **Exclusion recommended (A) for four recordings in three packs**, due to a secondary meaning or historical baggage.
- **Judgment call (B) for four recordings.**
- `defamily`, `defairy`, `enfamily`, `entoon` and `esfamily` can be used without exclusions.

## A · Exclusion recommended

| Pack | ID | Fragment | Reason |
| --- | --- | --- | --- |
| `decartoon` | `bar3p` | “Befehl ist Befehl!” | Excuse after friendly fire, tainted in German as a justification used by Nazi perpetrators. |
| `encartoon` | `bar3s` | “Self inflicted!” | After hitting oneself. In English, “self-inflicted” often refers to self-harm. |
| `estoon` | `bar0r1` | “En la colita.” | Reply to “¿Dónde duele?”. In children's language, “colita” can also mean penis (Spain) or bottom (parts of Latin America). |
| `estoon` | `bar0s1` | “¡Fue mi colita!” | The same secondary meaning. |

## B · Judgment call

| Pack | ID | Fragment | Assessment |
| --- | --- | --- | --- |
| `encartoon` | `bar3p` | “Orders are orders!” | As in A, with less baggage in English. |
| `escartoon` | `bar3p` | “¡Eran órdenes!” | As in A, with less baggage in Spanish. |
| `encartoon` | `v1_29` | “Catch this with your face!” | Not crude, but the roughest personal threat in the nine packs. German and Spanish are milder here. |
| `escartoon` | `v2_23` | “¡Patotas al rescate!” | Big paws are meant. In Argentina, Uruguay and Peru, “patota” means a gang of thugs. |

## Checked and harmless

- **Cartoon military and explosions.** Cardboard tanks, the front, ammunition, a rocket, a blown-up stove. No injury details, and the consequences stay silly (a missing button, a hole in the fur).
- **Scene 9** (shooting) and **scene 25** (“snipers”, otherwise “Schützen”, “tiradores”) refer to “Neffenschießen” and “Giebelschützen”. English just sounds slightly more military.
- **`m11b`, melons, all three languages.** Ambiguous on its own, meant literally in “Zwischen den Melonen”.
- **`m15a`** “Any last requests” is a pirate cliché that is immediately undercut by the eye patch.
- **`m7a`/`m7b`** contain a mild joke about body size in all three languages. A matter of taste.
- **`escartoon` `bar1d`, `bar1d1`.** In Spain, “petardo” can also mean a joint. Here it is clearly the firecracker, parallel to the German.
- **`escartoon` `bar2a`** “¡Cierra el bar!” is the only mention of a bar in the packs, with no alcohol.
- **Substitute curses** in `defairy`, `entoon` and `estoon` (`vcurse`, `vcurse2`) are suitable for children.
- **Last wishes** (`q`, `a`, `b`) present the farewell as a game, sleep or a treat.

## Language only

- `decartoon` `v3_1` has “schnurren einstellen” and must read “Schnurren”. This is purely a subtitle error. Fix it in the source of `Import-Cast.cjs`, otherwise `--check` fails.
- `escartoon` `bar0s1` has “¡Botón falso!”, which means a fake button, while “equivocado” is what is meant. Only with a new recording.
- `estoon` `bar0w1` has “¡Chapotón!”, which is uncommon. The usual word is “chapuzón”. Only with a new recording.
- Variants with identical text that can play one after the other are `decartoon` `bar1w`/`bar1w1`, `encartoon` `bar0w`/`bar0w1` and `enfamily` `bar0w`/`bar0w1`.

## Implementation in the game

With “Family-friendly voices only”, the selection for the four IDs in group A switches to the respective other recording. The subtitle follows the selected recording. Group B stays in the game. Without the additional filter, the packs remain unchanged. A listening check by native speakers is still pending.

## Technical notes on selection

1. **Filter in the selection, not in the files.** Suitable places are `variants` and `list` in `Cast.take`. Filtering in `loadVoices` or `Cast.clips` changes the fixed number 4799 in `CastBalance.test.cjs` and `CheckPack.cjs`, and shortened files also break `Import-Cast.cjs --check`.
2. **Replace dialogue lines (`bar…`) instead of removing them.** Call, reply and follow-up choose their variant using the same serial number. So count `variants` unchanged and only then replace a blocked choice with the first permitted variant of the same part. If `estoon` `bar0r1` is removed from `variants`, other replies no longer match the call either.
3. **The replacement makes sense.** `bar0r1` becomes “¡Veo estrellitas!” and fits “¿Dónde duele?” and “¡Una curita!”. `bar3p` becomes `bar3p1` in all languages (“Streng geheim!”). `bar3s` becomes `bar3s1`, and `estoon` `bar0s1` becomes `bar0s`.
4. **`v1_29` and `v2_23`** are in the mixed pool. In that case, `texts()` in `Cast77.test.cjs` needs the same exclusion list.
5. **Movie lines (`m…`) only as a whole scene**, because they also apply to the crude packs in the same language. Not currently necessary.
6. **The preview needs no change.** It plays only `v0`–`v3` with `_0` and `_1`, and `_30` and `v0_1` for roles. No ID from A or B is included.

## Family filter in `Cast.cjs`

Checked by reading, no change needed. Crude packs are replaced by the family pack in the same language. Fixed roles, mix, “only my language”, pub mode, movie scenes and harbor gag reach only approved packs. Audio and subtitles come from the same entry. `Cast77.test.cjs` now checks this line by line for all 36 packs and every role, with movie scenes checked only through the pack assignment.

One point is open. There is no test for turning on the filter in the middle of a match (`Host.cjs`, `request.familyOnly`). Turning it off takes effect only in the next match.
