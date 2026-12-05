# Vom Cantus Firmus zur beliebigen Melodie: Was der Kontrapunkt-Solver für Spezies-5-artige Vorgaben braucht

> **Kurzantwort:** Der aktuelle Solver würde mit einer Spezies-5-artigen Vorgabemelodie (Achtel, Punktierungen, Überbindungen, Binnenbewegung oder Pausen) **nicht** zurechtkommen — und zwar nicht bloß wegen der Eingabemaske, sondern weil das Prinzip **„1 Takt = 1 ganze Note = 1 Akkordton = 1 Harmonie“** als strukturelles Axiom quer durch Stage 1 (`skeleton.js`), Stage 2 (`solver.js`), Spezies 5 (`speciesFive.js`) und den Validator (`validator.js`) eingebacken ist.
>
> **Die gute Nachricht:** Das Fundament für freie Rhythmen existiert bereits in der Codebasis (`NoteSpan` mit `startStep`/`durationSteps`, `stepsPerQuarter = 2`, floride NCT-Klassifikation in `nct.js`, Achtel-Export in `musicxml.js` und `scoreRenderer.js`). Man muss den Solver also nicht neu erfinden — aber man muss **fünf gezielte Architektur-Entkopplungen** vornehmen und **acht reale Folgeprobleme** beherrschen.

---

## 1. Warum der aktuelle Solver scheitert: Das „Cantus-Axiom“

Im klassischen strengen Kontrapunkt (Artinfuser §§3, 12, 16) ist der Cantus Firmus eine Folge ganzer Noten (`number[]` — ein MIDI-Wert pro Takt). Auf genau dieser Annahme baut der gesamte Solver heute auf:

1. **Datenmodell an der Schnittstelle:** `solveCounterpoint({ cantusPitches, ... })` in [`app/src/solver/solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L82-L117) erwartet ein schlichtes Zahlenarray `cantusPitches`. Taktzahl ist `effectiveCf.length`, jeder Eintrag ist eine ganze Note.
2. **Triviale Harmoniezuordnung:** In [`app/src/solver/skeleton.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L54-L99) entscheidet ein einziger Test (`ch.pcsSet.has(mod12(cantusPitches[m]))`), ob ein Akkord zu Takt `m` passt. Bei einer floriden Melodie mit 4–6 verschiedenen Tönen im Takt bricht das sofort zusammen, weil **nicht jeder Ton der Vorgabe ein Akkordton ist** — und auf Takt-Eins sogar ein übergebundener Vorhalt oder eine Durchgangsdissonanz stehen kann.
3. **Hart verdrahtetes Viertelraster:** In `skeleton.js` (8 Stellen) und `solver.js` (33 Stellen) ist `STEPS_PER_MEASURE = 4` (Viertelraster: `m * 4`, `k = 0..4`, 4-Bit-Masken `onsetMask`/`ctMask`) fest einprogrammiert. Achtel-Offbeats (`1-und`, `2-und`, `3-und`, `4-und`) und punktierte Viertel (`1,5` Viertel) existieren für Stage 1 und Stage 2 schlicht nicht.
4. **Cantus wird überall wie Spezies 1 behandelt:** Über 15 Stellen in `skeleton.js` setzen `role === 'cantus'` mit `role === 'sp1'` gleich — also mit einer Stimme, die von Schlag 1 bis Schlag 4 denselben Ton hält (`fixedSlices[fId] = [b1, b1, b1, b1, nextB1]`).
5. **Validator verbietet jeden nicht-ganzen Cantus als RED:** In [`app/src/validator/validator.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/validator.js#L179-L187) wirft `role === 'cantus'` bei jeder Note mit `durationSteps !== barSteps` oder `startStep % barSteps !== 0` sofort `R17_RHYTHM` (RED, 10.000 Strafpunkte). Gleichzeitig behandelt [`app/src/validator/nct.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/nct.js#L120) nur `role === 'sp5'` als florid — Vorhalte oder Achtel-Durchgänge in einem floriden Cantus würden dort als `invalid_nct` fehlklassifiziert und alle vertikalen Regeln gegen die Begleitstimmen vergiften.

---

## 2. Was in der Codebasis bereits vorhanden ist

Bevor wir ändern, lohnt der Blick auf das, was erfreulicherweise **schon vorbereitet** ist:

| Modul | Bereits vorhanden | Noch fehlend für floride Vorgabe |
|---|---|---|
| [`theory/score.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/theory/score.js#L39-L126) | `NoteSpan` (`pitch`, `startStep`, `durationSteps`, `crossesBarline`), `atStep[]`, `stepsPerQuarter` (1 oder 2) | `fitCantusToVoiceRange` arbeitet nur auf `number[]`, nicht dauergestützt auf `NoteSpan[]` |
| [`validator/nct.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/nct.js#L111-L520) | Vollständige NCT-Klassifikation inkl. `classifyFloridSuspension` (§61–64), Achtel-Durchgänge, DNT (§68), Cambiata (§69), PDD (§70) | Wird derzeit nur für `role === 'sp5'` aktiviert, nicht für eine floride Vorgabestimme |
| [`validator/validator.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/validator.js#L108-L137) | Arbeitet bereits generisch mit `quarter = piece.stepsPerQuarter ?? 1` und `barSteps = 4 * quarter` | Sperrt `cantus` auf ganze Noten (`R17_RHYTHM`), verbietet Binnenpausen, trennt Vorgabe-Fehler nicht von Solver-Fehlern |
| [`io/musicxml.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/io/musicxml.js#L46-L63) & [`ui/scoreRenderer.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/ui/scoreRenderer.js#L23-L78) | `sliceVoiceIntoMeasures` + VexFlow-Rendering unterstützen `stepsPerQuarter = 2`, Ties über Taktstriche, punktierte Halbe und Achtel | `decomposeDuration` kennt noch **keine punktierten Viertel** (`1.5 * quarter` wird als überbundene `Viertel + Achtel` zerlegt) und keine Sechzehntel/Triolen |

Der eigentliche Umbau konzentriert sich daher auf **Datenrepräsentation, harmonische Voranalyse, Raster-Entkopplung in Stage 1/2/3 und Validator-Semantik**.

---

## 3. Was genau im Code geändert werden müsste

### 3.1 Eingabe-Struktur, Range-Fitting & Tonarterkennung (`score.js`, `key.js`, `parsers.js`)

#### A. Neues Eingabeformat statt `cantusPitches: number[]`
Die Schnittstelle von `solveCounterpoint` ([`solver.js:82`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L82)) und `solveSpeciesFive` ([`speciesFive.js:19`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/speciesFive.js#L19)) sollte neben dem alten `cantusPitches` (Abwärtskompatibilität!) ein strukturiertes Melodieobjekt akzeptieren:

```js
fixedMelody = {
  stepsPerQuarter: 2,          // 1 = Viertel, 2 = Achtel (später 4 = Sechzehntel, 12 = Triolen+Sechzehntel)
  measures: 8,
  notes: [                     // NoteSpan[] wie in buildVoiceTrack
    { pitch: 62, startStep: 0, durationSteps: 3 }, // punktierte Viertel
    { pitch: 64, startStep: 3, durationSteps: 1 }, // Achtel
    { pitch: 65, startStep: 4, durationSteps: 4 }, // Halbe
    ...
  ],
}
```

Ein klassischer Cantus Firmus ist dann nur noch ein Spezialfall (`durationSteps === 4 * stepsPerQuarter`, `startStep === m * 4 * stepsPerQuarter`).

#### B. Dauergestütztes Range-Fitting (`score.js`)
[`fitCantusToVoiceRange`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/theory/score.js#L133-L220) zählt derzeit `highCount / pitches.length` pro Note. Bei einer floriden Melodie verzerrt das die Gewichtung: Ein Takt mit vier hohen Achteln würde viermal so stark zählen wie eine ganze Note.
- **Änderung:** Eine Hilfsfunktion `fitMelodyToVoiceRange(notes, targetVoiceId, allowTranspose, voiceRoles)` berechnen lassen, die `highShare` / `lowShare` über `span.durationSteps / totalDuration` gewichtet und alle `span.pitch` um `bestShift` verschiebt.

#### C. Robuste Tonarterkennung (`key.js`)
[`detectKey`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/theory/key.js#L397-L474) macht drei Annahmen, die bei floriden Melodien brechen:
1. `pitches[0]`, `pitches[pitches.length - 2]` und `pitches[pitches.length - 1]` werden als Eröffnung, Penultima und Schlusston interpretiert. In einer floriden Melodie ist `notes.at(-2)` oft eine kurze Durchgangs-Achtel oder eine Vorhalts-Verzierung (`V → IV → III` oder `II → VII → I`), nicht die strukturelle Penultima-Stufe.
2. Jede Note zählt `+10` bzw. `-40` unabhängig von ihrer Länge — schnelle chromatische Durchgänge oder Verzierungsachtel wiegen genauso schwer wie eine punktierte Halbe auf Takt-Eins.
3. Ein Auftakt (z. B. Quinte auf Schlag 4 vor Takt 1) wird als `startPc` missinterpretiert.

- **Änderung:** `detectKeyFromMelody(notes, measures, stepsPerQuarter, forcedMode, forcedRoot)`:
  - Pitch-Class-Treffer nach `durationSteps` gewichten (und Töne auf `startStep % barSteps === 0` mit Faktor `1.5–2.0` bevorzugen).
  - `startPc` aus der ersten betonten Note in Takt 0 (oder Takt 1 bei Auftakt), `endPc` aus der längsten/letzten Note im Schlusstakt, `penultPc` aus dem letzten betonten/strukturellen Ton im vorletzten Takt ableiten.

---

### 3.2 Das neue Herzstück: Harmonische Kompatibilität einer floriden Vorgabemelodie (`skeleton.js`)

Dies ist die wichtigste inhaltliche Änderung im gesamten System. Heute bestimmt [`skeleton.js:52-100`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L52-L100) die zulässigen Akkorde für Takt `m` rein statisch über eine einzige Pitch-Class `cfPc`.

Bei einer floriden Melodie enthält Takt `m` eine Sequenz von Spans $S_m = [n_1, n_2, \dots, n_k]$ (inklusive eventueller Überbindung von Takt $m-1$ herein und nach Takt $m+1$ hinaus). **Ob ein Akkord $C$ zu Takt $m$ passt, hängt davon ab, ob sich alle Nicht-Akkordtöne in $S_m$ unter $(C_{\text{prev}}, C, C_{\text{next}})$ regelkonform erklären lassen!**

#### Konkretes Design: `evaluateMelodyAgainstChord(...)`
Statt des statischen `chordsPerMeasure`-Filters braucht Stage 1 eine kleine, memoized Bewertungsfunktion pro `(m, prevChordId, chordId, nextChordId)` (bzw. im Vorwärts-Beam pro `(m, prevChord, chord)` mit 1-Takt-Verifikation beim nächsten Takt):

1. **Einzelstimmen-NCT-Analyse auf dem Takt-Ausschnitt:**
   Wir nutzen direkt die (als reine Funktion extrahierte) Einzelstimmen-Logik aus [`nct.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/nct.js#L111-L520) — aber angewendet auf die Vorgabemelodie mit `florid = true` auf dem kleinen 3-Takt-Fenster `(m-1, m, m+1)`:
   - Ist ein Ton auf Takt-Eins ein **Akkordton** von `chord`? Optimal (`cost += 0`).
   - Ist ein Ton auf Takt-Eins **übergebunden** aus Takt `m-1`, war in `prevChord` Akkordton, ist in `chord` dissonant und löst sich schrittweise abwärts (oder Leitton aufwärts) auf einen Akkordton von `chord` auf? → **Legaler Vorhalt** (`type: 'suspension'`, `isB1Sus = true`, `resPitch = ...`)!
   - Ist ein Ton auf Takt-Eins ein ungebundener Nicht-Akkordton, aber schrittweise durchlaufend (abwärts oder Halbton aufwärts)? → **PDD** (§70, Yellow-Strafe `cost += 380`).
   - Sind die Töne auf den leichten Zählzeiten und Achtel-Offbeats durch **Durchgang, Wechselnote, DNT (§68) oder Cambiata (§69)** zwischen Akkordtönen von `chord` gedeckt? → Legal (`cost += 0..20`).
   - Bleibt ein Ton `invalid_nct` (z. B. Sprung in einen akkordfremden Ton oder langer unaufgelöster Nicht-Akkordton)? → **Akkord `chord` in `strict`/`expanded` ablehnen** (in `best_effort`: `cost += 10000` pro `invalid_nct`).
2. **Sonderfall Vorgabe im Bass (`cantusVoiceId === botVoiceId`):**
   - Heute: `ch.bassPc === cfPc` (harte Gleichheit für den ganzen Takt).
   - Neu: Der **erste strukturelle Akkordton** auf Takt-Eins (oder, falls Takt-Eins ein Bass-Vorhalt ist, dessen Auflösungston `resPitch`) muss `chord.bassPc` sein.
   - Zusätzlich: Wechselt die Bass-Melodie im Taktinneren auf die **Quinte** des Akkords (`chord.fifthPc`) und bleibt dort als Akkordton (kein schrittweiser Durchgang), entsteht ein verbotener Quartsextakkord (§54/§56) → dieser Akkord muss für Takt `m` abgelehnt oder stark bestraft werden.
3. **Verzögerte Validierung der Taktstrich-Überbindung:**
   Wenn die letzte Note der Vorgabemelodie in Takt `m` über den Taktstrich in Takt `m+1` gebunden ist, muss sie in `chord[m]` ein Akkordton sein (Vorbereitung §63), und in Takt `m+1` entweder Konsonanz bleiben oder sich schrittweise in einen Akkordton von `chord[m+1]` auflösen. Das passt perfekt in den bestehenden Takt-für-Takt-Übergang `m-1 -> m` in [`skeleton.js:143-195`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L143-L195).

#### Und wenn ein Takt *zwei* Harmonien braucht? (Für „beliebige Melodien“)
Bei einer echten Spezies-5-Melodie im Artinfuser-Sinn reicht (außer in der Penultima) fast immer 1 Harmonie pro Takt. Bei einer *beliebigen* Melodie (z. B. Bach-Choral, Liedmelodie, barockes Thema) wechseln die impliziten Harmonien jedoch häufig **halbtaktig** (Schlag 1–2 und Schlag 3–4).
- **Erweiterung in `skeleton.js`:** Wenn in Takt `m` kein einzelner Akkord `0 invalid_nct` erreicht (oder ein Modus „Freier harmonischer Rhythmus“ aktiv ist), erweitert `chordsPerMeasure[m]` die Kandidatenliste um **Halbtakt-Paare** `{ first: chordA, second: chordB, splitOffset: 2 * quarter }` (also ein 2-Harmonie-Takt analog zur bereits existierenden Penultima-Aufspaltung in `validator.js:355-366` und `speciesFive.js:279-303`).
- **Folge für `harmonies`:** `piece.harmonies` ist ohnehin bereits eine Liste von `{ startStep, endStep, chord }` und `harmonyAtStep[s]` ein Schritt-Array! Nur `skeleton.js` und `solver.js` indexieren bisher `harmonies[m]` per Taktnummer statt über `harmonyAtStep[s]` — das müsste durch `harmonyAtStep` ersetzt werden.

---

### 3.3 Entkopplung von `cantus === sp1` und dem Viertelraster in `skeleton.js`

In [`app/src/solver/skeleton.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js) müssen alle Stellen umgebaut werden, die den Cantus als statische ganze Note voraussetzen:

1. **`optionsByVoice[cantusVoiceId]` ([`skeleton.js:502`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L502)):**
   Statt `{ b1: cfPitch, b3: cfPitch, isDissonantSus: false, ... }` wird der echte Taktzustand der Vorgabemelodie eingetragen:
   - `b1`: Tonhöhe auf `m * barSteps` (oder `null`, falls die Vorgabe auf Takt-Eins pausiert!),
   - `b3`: Tonhöhe auf `m * barSteps + 2 * quarter` (für Intra-Bar-Prüfung gegen SP4),
   - `endPitch`: Tonhöhe auf `(m + 1) * barSteps - 1` (der **echte** letzte Ton vor dem Taktstrich, relevant für Parallelen, verdeckte Quinten/Oktaven und Tritonus-Auflösung in den nächsten Takt!),
   - `isDissonantSus` & `resPitch`: direkt aus der NCT-Analyse von Abschnitt 3.2! **Riesiger Vorteil:** Die gesamte existierende §52/§65-Vorhaltsprüfung in [`skeleton.js:970-1007`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L970-L1007) greift dann **automatisch auch für Vorhalte, die in der Vorgabemelodie liegen!**
2. **Aufbrechen der `role === 'cantus' || role === 'sp1'`-Abkürzungen:**
   - [`skeleton.js:1116-1260`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L1116-L1260): Intra-Takt- und Taktstrich-Prüfungen zwischen festen Stimmen dürfen nicht mehr annehmen, dass der Cantus zwischen Schlag 1 und Schlag 4 konstant ist. Für jedes Paar `(cantus, sp1/sp4)` müssen die **tatsächlichen Onsets der Vorgabe innerhalb von Takt `m`** (nicht nur `b1` und `b3`) gegen die gehaltene SP1/SP4-Note geprüft werden:
     - Kein vertikaler Zusammenprall zweier Akkordtöne (`R67_VERT_DISS`),
     - Keine illegale Quarte gegen den Bass (`R54_FOURTH`),
     - Kein verbotenes Kreuzen (`R50_CROSS_RED`),
     - Keine Parallelen / verdeckte 5/8 über den Taktstrich anhand von `state.endPitches[cantusVoiceId]` (letzte Note Takt `m-1`) → `chosen[cantusVoiceId].b1` (erste Note Takt `m`),
     - Bei `V7` (§8 Fn. 6, [`skeleton.js:957`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L957)) und Tritonus (§55C, [`skeleton.js:1213-1235`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L1213-L1235)): Prüfen, ob die Note am Taktende tatsächlich noch derselbe gehaltene Ton ist.
3. **Brückenprüfung für SP2/SP3 (`skeleton.js:1846-1870`):**
   - Heute: `fixedSlices[fId] = [b1, b1, b1, b1, nextB1]` für `cantus` und `sp1`.
   - Neu: `fixedSlices[cantusVoiceId]` wird direkt aus `melodyTrack.atStep` auf dem Achtelraster (`barSteps + 1` Schritte) gelesen. Eine SP2/SP3-Brückenfigur (die auf Viertel-/Halben-Schritten liegt) wird dann gegen **alle** Achtelschritte innerhalb ihrer Notendauer abgeglichen.
4. **Register-Disbalance §11 ([`skeleton.js:1393-1435`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L1393-L1435)):**
   - Nicht mehr pauschal `lowB1Fixed && lowB3Fixed => +4 Viertel`, sondern schrittweise über die tatsächliche Achtel-Belegung der Vorgabemelodie in Takt `m` akkumulieren (wie es `validator.js:287-322` bereits tut).
5. **Materialisierung ([`skeleton.js:2295-2308`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L2295-L2308)):**
   - `materializeFixedVoiceNotes` gibt für `cantusVoiceId` die unveränderten Original-`NoteSpan`s der Vorgabemelodie zurück (skaliert auf das gemeinsame Raster `stepsPerQuarter`) statt synthetischer ganzer Noten.

---

### 3.4 Achtelraster & Ereignis-Prüfung in Stage 2 und Stage 3 (`solver.js`, `figures.js`, `speciesFive.js`)

Dies ist der zweite große Umbau-Block, weil [`app/src/solver/solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js) an **33 Stellen** fest mit `* 4` und `k = 0..4` rechnet.

#### A. Einheitliches Zeitraster `quarter = fixedMelody.stepsPerQuarter`
- `assemblePieceFromVoices` ([`solver.js:488`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L488)) nimmt `stepsPerQuarter` entgegen und skaliert SP1/SP2/SP3/SP4-Spans (oder generiert sie direkt im Zielraster `barSteps = 4 * quarter`).
- `figures.js` selbst muss dafür kaum umgebaut werden! SP2 (Halbe = `2 * quarter`) und SP3 (Viertel = `1 * quarter`) behalten ihre Figurengrammatik — sie tragen lediglich `startStep` und `durationSteps` im Raster `quarter` (oder ein dünner Adapter skaliert beim Erstellen der `spans`).
- **Aber `checkFigureAgainstFixedVoices` ([`solver.js:894-1000`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L894-L1000)) und `checkAndScoreMeasureCoupling` ([`solver.js:1516-2050`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L1516-L2050)) müssen auf `barSteps` (z. B. `8` statt `4`) laufen:**
  - `scratch.pitchAt`, `onsetAt`, `chordToneAt` bekommen Länge `barSteps + 1` (statt `5`).
  - Für `fixedVoiceIds` wird `chordToneAt[k][id]` **nicht** mehr naiv über `hChord.pcsSet.has(mod12(step.pitch))` berechnet ([`solver.js:622`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L622)), sondern aus der echten NCT-Klassifikation der Vorgabemelodie (`isChordToneAtStep`)! Grund: Ein übergebundener Akkordton, der im neuen Takt dissonant wird, ist ab Takt-Eins *kein* Akkordton, sondern ein Vorhalt; und ein `V7`-Septimton oder eine Wechselnote muss exakt erkannt werden.
  - Bei jedem Schritt `k` (also auch auf Achtel-Offbeats `k = 1, 3, 5, 7`), auf dem die Vorgabemelodie ein Onset hat, prüft `checkAndScoreMeasureCoupling` alle vertikalen und satztechnischen Regeln gegen die laufenden Begleitstimmen:
    - §42 offene/gegenläufige 5/8, §43 nachschlagende 5/8 (Abstand `< barSteps`),
    - §47 gerade Bewegung in Sekunde/Septime/None,
    - §53B schiefe Bewegung aus kleiner/großer Sekunde in den Einklang,
    - §54 Quarte über dem Bass (inkl. Prüfung, ob die Bass-Vorgabe gerade schrittweise durchläuft!),
    - §65 Vorhalt-Auflösungs-Kollision (funktioniert dann in *beide* Richtungen: SP4 gegen Vorgabe **und** Vorgabe-Vorhalt gegen Begleitstimmen!),
    - §67 gleichzeitige NCTs nur in Gegenbewegung.

#### B. Vereinheitlichung mit `speciesFive.js`
Heute arbeitet [`app/src/solver/speciesFive.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/speciesFive.js#L57-L69) zweistufig: Erst rechnet `solveCounterpoint` im Viertelraster ein Fundament (`sp2`/`sp3`/`sp4`), dann hebt `liftToEighthGrid` alles aufs Achtelraster und `searchRhythms` variiert die `sp5`-Stimmen.
- Sobald `solveCounterpoint` selbst `stepsPerQuarter = 2` beherrscht, fällt der künstliche Medienbruch weg: `solveFoundation` kann direkt mit der achtelgenauen Vorgabemelodie rechnen, `liftToEighthGrid` wird zum No-op (wenn `stepsPerQuarter === 2`), und `searchRhythms` + `repairAccompaniment` in `speciesFive.js` funktionieren sofort weiter!
- Einziger Zusatz-Fix in `speciesFive.js`: [`searchPenultimateHarmony`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/speciesFive.js#L279-L303) prüft in Zeile 286 nur `cantus.atStep[penultimate.startStep].pitch` — bei einer floriden Vorgabe müssen *beide* Takthälften gegen `(firstChord, secondChord)` geprüft werden.

#### C. LNS-Politur (`polishWithLNS`, `solver.js:2101-2640`)
- Alle Taktgrenzen `m * 4` / `winStart + 4` auf `m * barSteps` umstellen.
- In Schritt `1c` (lokale 1-Takt-Reharmonisierung, [`solver.js:2477-2505`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L2477-L2505)) wird derzeit `cfPitch = atStep[m * 4].pitch` geholt und nur `ch.pcsSet.has(cfPc)` geprüft. Das muss durch denselben `evaluateMelodyAgainstChord`-Prüfer aus Stage 1 ersetzt werden.

---

### 3.5 Validator & Regelwerk (`validator.js`, `nct.js`, `entryPlan.js`)

Ohne Anpassung des Validators würde jede floride Vorgabemelodie dutzende falsche RED-Fehler erzeugen und den Solver in endlose Eskalationen treiben.

1. **Rolle/Flag für vorgegebene Melodie trennen:**
   Statt `role === 'cantus'` gleichzeitig als „vom Nutzer fixiert“ *und* „muss aus ganzen Noten bestehen“ zu interpretieren, braucht ein `VoiceTrack` ein orthogonales Flag **`isFixed: true`** (oder eine eigene Rolle `'melody'` / `'cantus_florid'`):
   - Bei `role === 'cantus'` (klassisch): streng wie bisher (ganze Noten, §17/§18/§19).
   - Bei `role === 'melody'` (floride/beliebige Vorgabemelodie, `isFixed: true`):
     - In [`nct.js:120`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/nct.js#L120): `const florid = track.role === 'sp5' || track.role === 'melody';` — damit Vorhalte, Achtel-Durchgänge, DNT, Cambiata und PDD der Vorgabemelodie **exakt klassifiziert** werden.
     - In [`validator.js:157-265`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/validator.js#L157-L265): Keine `R17_RHYTHM`-, `R11_RANGE`- oder `Y21_SP5_*`-Strafen auf der fixierten Vorgabe selbst (optional als informatives `GRAY`/Hinweis-Tag melden, aber nicht als Solver-RED!).
     - In [`validator.js:606-648`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/validator.js#L606-L648): Melodische Fehler innerhalb der Vorgabemelodie (`§24–36`) bleiben wie bei `isCF` aus der Solver-Wertung ausgeklammert.
     - **Achtung bei `R06_NCT` auf der Vorgabemelodie:** Wenn der Solver eine **schlechte Harmonie** wählt, die einen eigentlich guten Ton der Vorgabemelodie zu einem `invalid_nct` macht, *ist* das ein Harmoniefehler des Solvers — das muss also durchaus bestraft werden (allerdings getrennt von wirklich unharmonierbaren Fremdtönen der Vorgabe, siehe Folgeproblem 5!).
2. **Artinfuser-Ausnahmen „ohne Cantus Firmus“ aktivieren:**
   Das Artinfuser-Regelwerk selbst kennt den Fall „kein ganzer-Noten-Cantus“ explizit:
   - **§18** (`Artinfuser_Counterpoint_rules.md:200–203`): Ohne Cantus Firmus darf eine Spezies-5-Stimme ohne Pause einsetzen; beliebige Anfangspausen sind zulässig. [`entryPlan.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/entryPlan.js#L13-L40) muss darauf reagieren: Wenn die Vorgabemelodie selbst erst nach einer Pause (z. B. Schlag 2 oder 3) beginnt, muss eine Begleitstimme auf Schritt 0 einsetzen, damit Takt 1 nicht leer beginnt und die Tonika etabliert wird.
   - **§57 Fn. 37** (`Artinfuser_Counterpoint_rules.md:585`): Ohne Cantus Firmus darf Takt 1 auch mit einem anderen Akkord als `I` harmonisiert werden (extrem wichtig bei Auftakt oder melodischem Beginn auf Stufe II/IV/VI!).
   - **§58** (`validator.js:439-445`): Wenn die Vorgabemelodie in Takt `m` mit einer Überbindung über den Taktstrich beginnt, muss mindestens eine Begleitstimme auf Schlag 1 einen artikulierten Akkordton anschlagen (`hasArticulatedChordToneOnBeat1`), sonst entsteht `R58_AMBIGUOUS`.

### 3.6 Export & Notation (`musicxml.js`, `notation.js`)
Nur ein kleines, aber wichtiges Detail in [`app/src/io/musicxml.js:46-63`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/io/musicxml.js#L46-L63):
- `decomposeDuration` kennt bisher nur `whole`, `dotted half`, `half`, `quarter`, `eighth`.
- Für punktierte Viertel (`dur: 1.5 * quarter`, im Achtelraster `dur = 3`) muss `{ dur: 1.5 * quarter, type: 'quarter', dot: true }` ergänzt werden (unter Beachtung der Taktmitte — eine punktierte Viertel auf Schlag 2-und sollte im 4/4-Takt weiterhin als überbundene `Achtel + Viertel` über die Taktmitte notiert werden, wie es gute Notensatzregeln verlangen!).
- Für Sechzehntel und punktierte Achtel entsprechend `quarter / 4` (`16th`) und `0.75 * quarter` (`eighth` + `dot: true`) sowie `'16th': '16'` in [`app/src/ui/notation.js:9`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/ui/notation.js#L9).

---

## 4. Acht Folgeprobleme, die man unbedingt mitdenken muss

Selbst wenn alle oben genannten Code-Stellen sauber angepasst sind, entstehen durch beliebige/floride Vorgabemelodien **neue strukturelle Probleme**, die es beim ganzen-Noten-Cantus nie gab:

### Folgeproblem 1: Harmonische Überbestimmung („Kein einzelner Akkord erklärt diesen Takt“)
Eine freie Melodie enthält leicht Takte wie `C5 – E5 – G5 – F5 – D5 – B4` (Taktwechsel von I nach V in der Taktmitte) oder `C5 – E5 – G5 – Bb5` (Dominantseptakkord) oder einen Sprung in eine Vorhaltsnote ohne Vorbereitung.
- **Konsequenz:** Unter strengem „1 Dreiklang pro Takt“ hat *jeder* Akkord mindestens ein `invalid_nct`. Stage 1 findet 0 strenge Skelette und stürzt sofort in `best_effort`.
- **Gegenmaßnahme:** Eine **Harmonierungs-Eskalation** einführen, bevor `best_effort` greift:
  1. 1 Dreiklang/Takt (strenges Artinfuser-Regelwerk),
  2. Halbtakt-Harmonien (2 Dreiklänge auf Schlag 1 und 3) in Takten, die sonst unlösbar wären,
  3. Erweiterter Akkordvorrat (Septakkorde nicht nur in der Penultima, Zwischendominanten) im Modus „Beliebige Melodie“.

### Folgeproblem 2: Die „Dissonanz- und Vorhalts-Falle“ (Beam-Verhungern in 3–4 Stimmen)
Wenn die Vorgabemelodie selbst florid ist, schränkt sie die Begleitstimmen massiv ein:
- Ein Vorhalt der Vorgabe auf Takt-Eins sperrt nach §52 und §65 sowohl den Vorhaltston als auch den Auflösungston für *alle* anderen Stimmen.
- Achtel-Durchgänge der Vorgabe auf Schlag `3-und` verbieten gleichgerichtete NCTs in SP3/SP5 (§67) und erzeugen bei Bass-Bewegung plötzliche Quarten (§54).
- **Konsequenz:** Bei 4 Stimmen (z. B. floride Vorgabe + SP4 + SP3 + SP2) kollabiert der Stage-2-Beam viel häufiger auf `0` Überlebende, weil die `perVoiceChoices`-Obergrenze (`cap = 8..15` in [`solver.js:747`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L747)) die wenigen kompatiblen Figuren wegkürzt.
- **Gegenmaßnahme:** **Rhythmische Komplementarität** aktiv belohnen: Wo die Vorgabemelodie schnelle Bewegung (Viertel/Achtel) hat, sollten Begleitstimmen ruhige Notenwerte (Halbe, punktierte Halbe, liegende Akkordtöne) bevorzugen. Das klingt nicht nur musikalischer (echter Palestrina-Stil!), sondern erzeugt automatisch Seitenbewegung und entschärft §42/§47/§67 drastisch.

### Folgeproblem 3: Performance-Explosion in `checkAndScoreMeasureCoupling`
Wie die Profiling-Analyse in [`verbesserung.md`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/verbesserung.md#L22-L23) gezeigt hat, verbraucht `checkAndScoreMeasureCoupling` bereits heute **69,7 % der gesamten CPU-Zeit** (bei nur 5 Schritten `k = 0..4`).
- **Konsequenz:** Ein naives Umstellen der Schleife auf `k = 0..8` (Achtel) oder gar `k = 0..16` (Sechzehntel) verdoppelt bis vervierfacht die Laufzeit von Stage 2 — bei 4 Stimmen spürbar im Browser.
- **Gegenmaßnahme:** **Ereignisbasierte Schritt-Liste pro Takt!** Statt stur alle `k = 0..barSteps` durchzulaufen, berechnet man einmal pro Takt die Indizes `activeSteps` (alle Schritte, an denen `k === 0`, `k === barSteps` oder irgendeine Stimme ein Onset hat). Ein Takt mit ganzen/halben Begleitstimmen und einem Achtelpaar in der Vorgabe hat nur **5–6 aktive Zeitpunkte statt 9** — und für Sechzehntel/Triolen skaliert die Rechenzeit dann mit der *Anzahl der Noten*, nicht mit der Auflösung des Rasters!

### Folgeproblem 4: Binnenpausen, Auftakte und „Vorgabe pausiert im Bass“
Beliebige Melodien haben Atempausen, Auftakte oder Schlussnoten, die kürzer sind als ein voller Takt.
- **Code-Gefahr:** An zahlreichen Stellen (`skeleton.js`, `solver.js`, `speciesFive.js:286`) wird `atStep[s].pitch` direkt dereferenziert — bei einer Pause ist `atStep[s] === null` → `TypeError`.
- **Musiktheoretische Gefahr:** Pausiert eine **Bass-Vorgabemelodie** für einen halben Takt, wird plötzlich der Tenor (oder Alt) zur tiefsten klingenden Stimme (`actualBass`). Wenn dieser gerade die Akkordquinte hält, entsteht augenblicklich ein verbotener **Quartsextakkord** (`R08_CHORD` / `R54_FOURTH`)! Stage 1 und Stage 2 müssen also bei jedem Schritt, an dem der Bass schweigt, die nächsthöhere Stimme als temporären Bass behandeln.

### Folgeproblem 5: Fehler-Attribution („Schuld der Vorgabe“ vs. „Schuld des Solvers“)
Bei einem klassischen Cantus Firmus ist klar: Jeder RED-Fehler im Validator ist Schuld des Solvers und muss auf `0` gedrückt werden.
Bei einer beliebigen Melodie stimmt das nicht mehr:
- Was, wenn die Vorgabemelodie ein leiterfremdes `F#` in C-Dur enthält, oder eine unvorbereitete Synkope, oder auf der Quinte statt der Tonika schließt, oder im Schlusstakt nur eine Halbe + Halbe Pause hat?
- **Konsequenz:** Wenn der Validator dafür `redCount >= 1` meldet, glaubt die 3-Tier-Kaskade in [`solver.js:351-409`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L351-L409), sie habe versagt, eskaliert unnötig von `strict` nach `expanded` und `best_effort`, verwirft gute strenge Lösungen und verschwendet das gesamte LNS-Budget auf unlösbare Stellen.
- **Gegenmaßnahme:** Klare Trennung im Validation-Objekt zwischen:
  - `solverRedCount` / `solverYellowCost` (alles, was der Solver durch bessere Harmonie oder Stimmführung vermeiden kann), und
  - `inputWarnings` (unvermeidbare Regelabweichungen der Vorgabemelodie selbst, z. B. Binnenpause, Umfangsüberschreitung, Chromatik, Nicht-Tonika-Schluss).

### Folgeproblem 6: Raster-Granularität jenseits von Achteln (Sechzehntel, Triolen, Taktarten)
- Mit `stepsPerQuarter = 2` (Achtelraster) deckt man **alle** Spezies-5-Rhythmen ab: Ganze, punktierte Halbe, Halbe, punktierte Viertel, Viertel, Achtel, Überbindungen.
- Sobald eine „beliebige Melodie“ aber **punktierte Achtel + Sechzehntel** enthält, braucht man `stepsPerQuarter = 4`. Kommen **Triolen** dazu, braucht man das kleinste gemeinsame Vielfache `stepsPerQuarter = 12` (48 Schritte pro 4/4-Takt).
- Außerdem ist `4/4` (`STEPS_PER_MEASURE = 4`) aktuell fest in `constants.js`, `floridRhythm.js`, `entryPlan.js`, `figures.js` und `validator.js` (z. B. Penultima-Split auf Schlag 3/4, §17-Tabelle) verankert. Für 3/4 oder 6/8 müssten Taktlänge und Schwerpunkte (`strongBeats`) parametrisiert werden.

### Folgeproblem 7: Verborgene Oktav-/Stimmumfangs-Grenzen & automatische Transposition
[`fitCantusToVoiceRange`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/theory/score.js#L133-L220) und `alternateCantusShifts` in `speciesFive.js` gehen davon aus, dass die Melodie in den Artinfuser-Stimmumfang von 13 Stufen (21 Halbtöne, §11) passt.
- Eine beliebige Instrumental- oder Kunstlied-Melodie überschreitet 21 Halbtöne leicht oder springt stark zwischen Registern.
- Wenn die Vorgabemelodie im Sopran über 2 Takte im tiefen Register liegt, sperrt §11 (`R11_DISBAL_RED`: > 6 Viertel Register-Disbalance) jede hohe Lage im Bass — und umgekehrt. Die automatische Oktav-Umschaltung (`solver.js:208, 361`) muss dabei respektieren, dass eine zu weite Melodie nicht mehr durch bloße ±12-Transposition in den Bereich passt, und bei Bedarf die Register-Disbalance-Grenze für die Vorgabe korrekt mitführen.

### Folgeproblem 8: Zielkonflikt „Strenger Artinfuser-Kontrapunkt“ vs. „Freie Melodie-Begleitung“
Die vielleicht wichtigste Design-Entscheidung vor der ersten Zeile Code:
- **Szenario 1 — Spezies-5-konforme Vorgabemelodie:** Die Melodie hält sich im Wesentlichen an Palestrina/Artinfuser (diatonisch, Achtel paarweise schrittweise, keine Modulation, 4/4-Takt, sinnvolle Schlusskadenz). Hier kann der Solver weiterhin **echten 0-RED-Artinfuser-Kontrapunkt** erzeugen!
- **Szenario 2 — Wirklich beliebige Melodie (Choral, Volkslied, Bach-Thema, eigene Skizze):** Hier gibt es Halbtakt-Harmonien, Modulationen, chromatische Vorhalte, Auftakte, Binnenpausen, Septakkorde und Taktarten wie 3/4. Ein strenger Artinfuser-Validator *muss* hier Regeln brechen, wenn man ihn nicht um einen expliziten **„Freie-Melodie-Modus“** (gelockerte §17/§18/§19/§57/§59-Regeln bei weiterhin strenger Stimmführung §§42–55 gegen Parallelen, Dissonanzen und Stimmkreuzung) ergänzt.

---

## 5. Empfohlene Ausbau-Roadmap (in 3 sauberen Stufen)

| Stufe | Zielumfang | Kernänderungen im Code | Aufwand / Risiko |
|---|---|---|---|
| **Stufe A: Spezies-5-Vorgabe (4/4, Achtel + Punktierungen)** | Jede diatonische 4/4-Melodie mit Ganzen, Halben, Vierteln, Achteln, `H.`, `Q.`, Überbindungen & Anfangspause | 1. `fixedMelody` (`NoteSpan[]`, `stepsPerQuarter = 2`) in `score.js`/`key.js`/`solver.js`<br>2. `evaluateMelodyAgainstChord` in `skeleton.js` (nutzt `nct.js`)<br>3. `cantus`-Sonderfälle in `skeleton.js` auf echte `NoteSpan`s umstellen<br>4. `solver.js` Stage 2/3 auf `barSteps = 4 * quarter` (mit ereignisbasierter `activeSteps`-Schleife)<br>5. `validator.js`/`nct.js`: `role: 'melody'` mit `florid = true`, ohne `R17_RHYTHM` auf Vorgabe<br>6. `musicxml.js`: punktierte Viertel in `decomposeDuration` | **Mittel** — nutzt 80 % der bestehenden Engine weiter, 0-RED bleibt realistisch erreichbar |
| **Stufe B: Freie diatonische Melodien** | Zusätzlich Halbtakt-Harmonien (2 Akkorde/Takt), Binnenpausen, Auftakte, Nicht-Tonika-Anfang | 1. Halbtakt-Harmonie-Splits in `skeleton.js` + `harmonyAtStep`-Lookup statt `harmonies[m]`<br>2. Null-sichere Pausenbehandlung + dynamischer `actualBass` bei Bass-Pausen<br>3. `solverRedCount` vs. `inputWarnings` im Validator<br>4. `entryPlan.js` für Auftakt / pausierenden Melodiebeginn | **Mittel–Hoch** — größter musikalischer Sprung Richtung „jede diatonische Melodie“ |
| **Stufe C: Beliebige Melodien (Choral / Barock / frei)** | Zusätzlich Chromatik, lokale Modulationen, Septakkorde, Sechzehntel/Triolen, 3/4 & 6/8 | 1. Dynamisches `stepsPerQuarter` (LCM: 2, 4, 6, 12)<br>2. Parametrisierte Taktart (`beatsPerMeasure`, `strongBeats`) in `constants.js`, `figures.js`, `floridRhythm.js`<br>3. Erweiterter Akkordvorrat (Zwischendominanten, Septakkorde, chromatische Fremdtöne in Vorgabe) | **Hoch** — faktisch Übergang vom reinen Spezies-Solver zu einem allgemeinen polyphonen Harmonizer |

### Fazit
Wenn das Ziel ist, statt eines ganzen-Noten-Cantus eine **Spezies-5-artige Melodie** (mit Achteln, Punktierungen, Vorhalten und Überbindungen) einzugeben und dazu sauberen 2- bis 4-stimmigen Kontrapunkt berechnen zu lassen, ist **Stufe A** der ideale, architektonisch saubere Schritt: Die vorhandene `NoteSpan`- und `nct.js`-Infrastruktur trägt ihn bereits, die eigentliche Arbeit steckt in der **harmonischen Takt-Analyse der Vorgabe in `skeleton.js`** und der **Raster-Entkopplung von Stage 2 in `solver.js`**. Erst für wirklich *beliebige* Melodien (schneller harmonischer Rhythmus, Binnenpausen, Chromatik, andere Taktarten) werden die Stufen B und C unverzichtbar.
