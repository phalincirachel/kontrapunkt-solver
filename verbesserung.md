# Empirische Analyse & Verbesserungsplan: Musikalische Qualität im Artinfuser-Kontrapunkt-Solver

Diese Auswertung basiert auf einer vollständigen Code-Analyse von [`skeleton.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js), [`solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js), [`figures.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/figures.js), [`musicality.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js), [`validator.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/validator.js), realen Exporten ([`counterpoint_piano(35).musicxml`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/counterpoint_piano(35).musicxml)) sowie **11 isolierten Experimenten** (Diagnose, Rückwärts-Suche, Rückwärts-DP, Supergründlich-Skalierung, radikale Skelett-Revision, Ästhetik-Metriken, Such-Beschleunigung, CPU-Micro-Profiling und Komponenten-Ablation). Es wurden **keine Dateien im Repository verändert**.

---

## 1. Direkte Antworten auf deine vier Kernfragen

| Frage | Urteil | Kurzbegründung (empirisch belegt) |
|---|---|---|
| **1. Zusätzlich von hinten her aufbauen?** | **NEIN** | Reiner Rückwärts-Beam verschlechtert 0-RED und Yellows drastisch (Stage 1: nur 5/10 0-RED, AvgY `6.44` vs. `3.40`; Stage 2: nur 2/10 0-RED, AvgY `9.10` vs. `3.40`), weil zentrale Regeln vorwärts-kausal sind (§25 Sprungausgleich, §32 Sequenz/Verlauf, §43, §11 Dauerzähler). Auch exaktes **Backward-DP-Lookahead** in Stage 1 und Stage 2 gewann **0/10 Fälle** gegen vorwärts (exaktes 10/10-Unentschieden in Stage 1, sobald der Endtakt-Bug behoben ist). |
| **2. „SUPERGRÜNDLICH“-Modus einbauen?** | **NEIN (naiv)** / **JA (erst nach Entblockung)** | Ein naives Hochdrehen von `beamWidth`/`maxSkeletons` (`naive_super`, 12–41 s) brachte auf **0/5 Hero-Fällen** eine Verbesserung gegenüber `thorough` — und auf **4/5 Hero-Fällen** waren `fast`, `standard`, `thorough` und `naive_super` **auf den Punkt identisch**! Ursache sind **3 harte Code-Flaschenhälse** (Abschnitt 3.1–3.3). Erst *nach* deren Behebung + Stage-2-Speedup + 2-Phasen-Screening lohnt sich ein höheres Suchbudget — und schon `standard` schlägt danach ein naives `supergründlich`. |
| **3. Äußeres Skelett radikaler revidieren?** | **NEIN (lokal in Stage 3)** / **JA (global per Feedback)** | Lokale 1- bis 2-Takt-Umharmonisierung *innerhalb* von Stage 3 (selbst mit vollem gekoppeltem Mini-Beam inkl. SP4!) fand 71 legale 0-RED-Alternativen, verbesserte aber **0/8 Fällen** — eingefrorene Nachbartakte verschlechtern fast immer die Nahtstellen. **Wirksam ist stattdessen globale, bedingte Feedback-Re-Skelettierung (Stage 2 → Stage 1)** bei harten Fällen (`yellowCount >= 3`): auf H6 (`A-Min A=CF`) sank die Lösung bei gleichem Budget von `Y=7(1920) G=5 Mus=2009` auf **`Y=5(1460) G=2 Mus=1480`** (0 Regressionen auf den übrigen 7 Fällen). |
| **4. Was verbessert die musikalische Qualität wirklich?** | **JA — 3 konkrete Hebel** | (A) **6 konkrete Bugs/Flaschenhälse** beheben, die derzeit gute Lösungen wegwerfen oder falsch bestrafen; (B) **6 musikalisch-ästhetische Palestrina/Fux-Korrekturen** (Klimax-Position, Anti-Wechselnoten-Wackler, dualer §18-SP3-Einsatz, Kadenz-Leitton auf Schlag 4, SP3-Takt-1-Spannweite, Zielhierarchie-Feinjustierung); (C) **Stage-2-Hot-Path-Speedup (1,44×+)** + **2-Phasen-Screening** + **bedingte Feedback-Runde**. |

---

## 2. Diagnose: Wo die Qualität heute wirklich verloren geht

Basis-Benchmark über 16 gemischte Fälle (`standard`, 0 RED, 13 strict / 3 expanded, Ø `2.63 Yellow (715 Pkt)`, `4.81 Green (109 Pkt)`, `Mus = 1703`):

- **Laufzeit-Verteilung:** Stage 1 (Skelett) = **19 %**, Stage 2 (Florid) = **73 %**, Stage 3 (LNS) = **8 %**.
  Innerhalb von Stage 2 entfallen **69,7 %** der gesamten CPU-Zeit auf eine einzige Funktion: `checkAndScoreMeasureCoupling` (~294.000 Aufrufe pro 10 Skelette); `validatePiece` am Ende von Stage 2 kostet nur **1,7 %**!
- **Musikalitäts-Defekte (Musikerauswertung über 16 Fälle + reale MusicXML-Exporte):**
  - **45,8 %** aller Nicht-CF-Stimmen haben einen schlechten Klimax (in Takt 1/2, auf dem Schlusstakt oder mehrfach wiederholt — z. B. Sopran-Höhepunkt `G5` bereits in Takt 1 Schlag 3 in [`counterpoint_piano(35).musicxml`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/counterpoint_piano(35).musicxml)).
  - **16,2 %** aller SP3-Dreiton-Fenster (**32,3 %** aller SP3-Takte!) sind monotone Wechselnoten-Wackler (`X–Y–X`).
  - **Yellow-Hotspots:** `Y26_BAR_LEAP` (13×, davon **61,5 %** direkt in Takt 2 nach der Eröffnung!), `Y25_LEAPS` (8×), `Y43_UPBEAT_5_8` (4×), `Y31_SP1_REPEAT` (4×), `Y63_SUS_PREP` (2×), `Y17_SYNC_BREAK` (2×), `Y59_HARM_RHYTHM` (2×), `Y57_MOD_CAD` (2×).
  - **Green-Hotspots:** `G37_SIMILAR` (29×), `G32_CLIMAX` (12×), `G11_DISBAL` (11×), `G11_EXTREME` (9×), `G58_FULL_TRIAD` (8×), `G50_CROSSING` (7×).
  - **Verzerrte Strafen in `musicality.js`:** `beat3BassDiss` (Ø 335), `beat3Nct` (Ø 315 — durch einen SP4-Bug künstlich aufgebläht!), `wiggles` (Ø 315), `spacing` (Ø 306 — im 2-/3-stimmigen Satz durch einen Bug bis `+1976` falsch!), `leaps` (Ø 264).

---

## 3. Priorität 1 — Konkrete Bugs & Such-Flaschenhälse (sofortiger, risikofreier Gewinn)

Diese 6 Stellen sind **echte Implementierungsfehler**, die ohne jede Regeländerung direkt Qualität vernichten oder Suchbudget verpuffen lassen.

### 3.1 Bug im 2-Takt-LNS: `pMid`-Schleife bricht immer nach der tiefsten Tonhöhe ab
- **Wo:** [`app/src/solver/solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L2255-L2282) (`runFloridLnsPolish`, 2-Takt-Fenster `mA !== mB`).
- **Ursache:** `midTargets` enthält alle legalen Akkordtöne in Takt `mB` in **aufsteigender MIDI-Reihenfolge**. Die inneren Schleifen testen bis zu `5 × 5 = 25` Figurenkombinationen und brechen bei `candidateSpanLists.length >= 24` **alle drei Schleifen inkl. `for (const pMid of midTargets)` ab** (Zeile 2281). Damit wird **ausschließlich der allertiefste Akkordton `midTargets[0]`** jemals ausprobiert; mittlere und obere Anschlusspitches werden komplett ignoriert!
- **Konkreter Fix:**
  1. `midTargets` nach Nähe zum Mittelwert von `pStartA` und `pEndAfter` (bzw. Stimmmitte) sortieren statt aufsteigend nach MIDI.
  2. Cap **pro `pMid`** begrenzen (z. B. `figsA.slice(0, 3)` × `figsB.slice(0, 3)`, max. 4–6 Kombinationen pro `pMid`, Gesamtcap 36–48 über alle `pMid`).
- **Gemessener Effekt (isoliert in Ablation `C3_lnsMid`, 0 ms Mehrzeit):**
  - `H1 (D-Dor S=CF)`: `G=3(77) → G=2(53)`, fehlerhafte Klimaxe `33 % → 0 %`, sogar schneller (`5994 ms` vs. `6637 ms`).
  - `H2 (D-Dor A=CF)`: `G=3(56) → G=2(38)`, `mFix 1820 → 1380 (-24 %)`, `Wig 21 % → 13 %`.

### 3.2 Endtakt-Beam-Kollaps in Stage 1 (`maxPerFull = 2` im Schlusstakt)
- **Wo:** [`app/src/solver/skeleton.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L184-L186) und [`pruneSkeletonBeam`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L1672-L1697).
- **Ursache:** Im Schlusstakt (`isLast === true`) laufen alle harmonischen Pfade auf dieselben 3–6 Tonika-Voicings zusammen. `pruneSkeletonBeam` kappt trotzdem mit `maxPerFull = 2` (Zeile 1677/1696) auf Basis von `(chord.id, endPitches)`! Dadurch kollabiert ein 450-Zustände-Beam auf **nur 8–24 Skelette** (7 von 10 Fällen), selbst wenn `thorough` 24 oder `naive_super` 60 Skelette anfordert. In `exp0b` lieferten Top-9, Top-14, Top-20, Top-40 und Top-60 exakt dasselbe Ergebnis!
- **Konkreter Fix:** Im Schlusstakt (`isLast === true`) `pruneSkeletonBeam` entweder **nicht** mit `maxPerFull = 2` kappen (da Zeilen 190–215 direkt danach ohnehin `progSig`/`prefSig`-Diversität anwenden), oder im Schlusstakt nach `(parent.chord.id, chord.id, progPrefix)` statt nur nach `endPitches` deduplizieren.
- **Gemessener Effekt:** Stellt überhaupt erst echte Skelett-Diversität (>15–40 verschiedene harmonische Verläufe) für `standard`, `thorough` und das 2-Phasen-Screening her.

### 3.3 Stage-2-Endvalidierung prüft nur `beam.slice(0, 10)` von ~100 fertigen Verläufen
- **Wo:** [`app/src/solver/solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L740).
- **Ursache:** Stage 2 trägt einen Beam von 72–120 vollständigen Stücken bis zum letzten Takt — wirft aber in Zeile 740 alle Zustände ab Index 10 blind weg, obwohl der Stage-2-Heuristik-Score nicht exakt mit `validatePiece` + `computeMusicalityPenalty` übereinstimmt.
- **Messung (`exp0b` & `exp5`):**
  - Auf **20 von 83 getesteten Skeletten (24,1 %!)** lag die beste echte Lösung im Bereich **`beam[10..91]`** und schlug `beam[0..9]` teils massiv (z. B. `-1020` Yellow-Pkt. auf H4, `-840` Yellow-Pkt. auf H5, `-822` Mus-Pkt. auf H7).
  - Gleichzeitig verbraucht `valEnd` nur **1,7 %** der Stage-2-Rechenzeit (~194 ms bei 10 Skeletten).
- **Konkreter Fix:** `beam.slice(0, 45)` (in `fast`: `25`, in `thorough`: `60`) validieren — praktisch kostenloser Qualitätsgewinn.

### 3.4 SP4-Vorhaltsvorbereitung auf Schlag 3 fälschlich als Beat-3-NCT (`+210`) bestraft
- **Wo:** [`app/src/solver/musicality.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js#L239-L240) und [`L265-L266`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js#L265-L266).
- **Ursache:** Eine SP4-Vorhaltsnote hat eine einzige `noteIndex`-Zuordnung `info.type = 'suspension'`, obwohl sie **auf Schlag 3 konsonant vorbereitet** und erst auf Schlag 1 des Folgetakts dissonant ist. `musicality.js` prüft `info.type !== 'chord'` statt `isChordToneAtStep(info, s)` (wie es der Validator selbst korrekt tut). Sobald eine zweite Stimme auf Schlag 3 einen Durchgangston hat, verhängt Zeile 242 **`+210` Strafe (`beat3Nct`)** — fast **5× stärker** als die `-44`-Vorhaltsbelohnung!
- **Konkreter Fix:** Bei `info.type === 'suspension'` (und `info.type === 'anticipation'`) prüfen, ob die aktuelle Beat-Position bereits die dissonante Hälfte ist (für SP4-Vorhalt: nur `s % barSteps < 2 * quarter`, also Schlag 1–2 des gebundenen Takts, nicht die Vorbereitung auf Schlag 3–4!).

### 3.5 Abstandsfehler (`> Oktave`) im 2- und 3-stimmigen Satz
- **Wo:** [`musicality.js:227`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js#L227), [`skeleton.js:1474`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L1474), [`solver.js:1464`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L1464) und [`solver.js:1477`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L1477).
- **Ursache:** Die Bedingung `!(l === 3 && activeVoiceIds.length >= 3)` soll eigentlich nur **echt benachbarte Oberstimmenpaare (S–A `0–1`, A–T `1–2`)** auf ≤ 12 Halbtöne begrenzen. Stattdessen greift die >12-Halbton-Strafe fälschlicherweise auch im **2-stimmigen Satz** (z. B. Sopran–Bass oder Sopran–Tenor) und im **3-stimmigen Satz ohne Alt** (Sopran–Tenor `0–2`!). Auf Fall `M6 (2v G-Mix B=CF S=SP3)` erzeugte das **`+1.976` Schein-Spacing-Strafe** und zwang den Sopran in künstliche Enge (`mFix: -43 → -174` nach Fix!).
- **Konkreter Fix:** An allen 4 Stellen exakt auf benachbarte Oberstimmen einschränken:
  `const isAdjacentUpperPair = (u === 0 && l === 1) || (u === 1 && l === 2);` — nur dann gilt die 12-Halbton-Regel (und `l === 3` darf im 3/4-stimmigen Satz wie bisher frei > 12 bleiben).

### 3.6 Fehlende §57B/C-Modulationsstrafen in Stage 1 (`bVII → III` und `ii° → III`)
- **Wo:** [`app/src/solver/skeleton.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L303-L310) (im Vergleich zu [`validator.js:518-538`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/validator/validator.js#L518-L538)).
- **Ursache:** `skeleton.js` bestraft in Moll nur §57A (`IV → bVII`, `+420`), hat aber §57B (`bVII → III`) und §57C (`ii° → III`) vergessen — beide erzeugen im Validator `Y57_MOD_CAD` (380 Yellow-Pkt., z. B. direkt im Diagnose-Lauf aufgetreten).
- **Konkreter Fix:** Direkt nach Zeile 310 analog `+380` Strafe für `prevChord.rootDeg === 6 && chord.rootDeg === 2` (Moll `bVII → III`) und `prevChord.rootDeg === 1 && prevChord.quality === 'diminished' && chord.rootDeg === 2` (Moll `ii° → III`) ergänzen.

---

## 4. Priorität 2 — Echte musikalisch-ästhetische Verbesserungen (Palestrina/Fux-Linienführung)

Diese Maßnahmen richten sich direkt gegen die hörbaren Schwächen der generierten Sätze (frühe/wiederholte Höhepunkte, nervöse SP3-Wackler, hohle Kadenzen, unnötige Takt-2-Sprünge). In der Ablation (`exp4a` + `exp6`) senkten sie den Musikalitäts-Score um **25–53 %**, verdoppelten echte 4-Noten-Skalenläufe (`sc4: 3 → 6` auf H2, `2 → 4` auf H1) und reduzierten Wackler und Klimax-Fehler deutlich.

### 4.1 Klimax-Bogen (Positionierung & Stimm-Staffelung statt bloßem `hiCount === 1`)
- **Wo:** [`musicality.js:158-162`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js#L158-L162) sowie leichte Führung in `solver.js` (Verlaufshistorie) und `skeleton.js`.
- **Problem:** `musicality.js` belohnt nur `hiCount === 1`, egal **wo** der Höhepunkt liegt. Dadurch liegen **45,8 %** der Höhepunkte in Takt 1–2 oder im Schlusstakt (vgl. `G5` auf Takt 1 Schlag 3 in `counterpoint_piano(35).musicxml`).
- **Konkreter Fix in `computeMusicalityPenalty`:**
  - Relative Position `pos = hiNote.startStep / totalSteps` des eindeutigen Höhepunkts jeder Nicht-CF-Stimme bewerten:
    - Idealzone **`0.35 <= pos <= 0.85`**: Bonus **`-28`** (statt nur `-16`).
    - Zu früh (**Takt 0 oder Takt 1**, `pos < 0.22`) oder auf dem **Schlusstakt** (`m === measures - 1`): Strafe **`+55`**.
  - **Staffelung zwischen Stimmen:** Wenn zwei Nicht-CF-Stimmen ihren einzigen Höhepunkt im exakt selben Takt erreichen, leichte Strafe **`+28`** (fördert polyphone Unabhängigkeit).
  - **Wichtig:** Nicht als harte Regel, sondern weich in `musicality.js` (und sanft beim Stage-2-Scoring für Takt 0–1: oberste 2 Halbtöne des Stimmumfangs in Takt 0 leicht mit `+18` dämpfen).

### 4.2 SP3-Wechselnoten-Wackler (`X–Y–X`) eindämmen & echte Skalenbögen fördern
- **Wo:** [`figures.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/figures.js) (`generateSp3Figures` Scoring), [`solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js) (`scoreVoiceFigureHistory`), [`skeleton.js:597-600`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L597-L600) und [`musicality.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js).
- **Ursachen (3 zusammenwirkende Fehler):**
  1. **Gegensätzlicher Bias in `skeleton.js:597-600`:** Für SP3 bestraft Stage 1 Takt-1-zu-Takt-1-Abstände von Quarte/Quinte (`dist = 4..5: +10`, `dist = 6..9: +26`) und bevorzugt kleine Abstände (`dist = 1..3: +2`). Eine gute 4-Viertel-Skalenlinie im 3. Gattungs-Kontrapunkt legt aber typischerweise eine **Quarte oder Quinte (5–7 Halbtöne)** pro Takt zurück! Durch die Strafe drängt Stage 1 SP3-Stimmen in stationäre Terz-/Sekund-Pendel (`X–Y–X`).
  2. **Fehlende 5-Noten-Zickzack-Ausrichtung in Stage 2:** `musicality.js` bestraft 5-Noten-Zickzack (`+42`), aber Stage 2 (`scoreVoiceFigureHistory`) kennt diese Strafe gar nicht — der Beam selektiert also Wackler bis zum Ende durch.
  3. **Zu schwache Wackler-Dämpfung in `figures.js`:** Nachbarnoten-Umkehrungen (`p0 === p2` mit `|p1 - p0| <= 2`) werden in SP3 kaum schlechter bewertet als gerichtete 4-Noten-Durchgänge.
- **Konkreter Fix:**
  - In [`skeleton.js:597-600`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L597-L600) für `role === 'sp3'`: `dist === 0` (`+28`), `dist 1..2` (`+6`), **`dist 3..7` (`-4`, idealer Skalenbogen!)**, `dist >= 8` (`+16`). (Für `role === 'sp2'` alte Gewichtung beibehalten.)
  - In `figures.js` (`generateSp3Figures`): `X–Y–X`-Wechselnote innerhalb eines Taktes `+18`, gerichtete 4-Noten-Skala (`p0 < p1 < p2 < p3` oder absteigend mit Schritten ≤ 2) `-14`.
  - In `solver.js` (`scoreVoiceFigureHistory`): Taktübergreifendes `X–Y–X` (`+24`) und 5-Noten-Zickzack (`+36`) synchron zu `musicality.js` ergänzen.

### 4.3 Dualer legaler §18-SP3-Einsatz in Takt 0 (`rQ Q Q Q` UND `rQ rQ rQ Q` parallel)
- **Wo:** [`app/src/solver/entryPlan.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/entryPlan.js) / [`figures.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/figures.js) (`generateSp3Figures`, Takt `m === 0`).
- **Befund (`exp4b` Part 3):** Laut Artinfuser §18 darf eine SP3-Stimme mit 1 Viertelpause (`entryStep = 1`, `rQ Q Q Q`) **oder** mit 3 Viertelpausen (`entryStep = 3`, `rQ rQ rQ Q` als Auftakt zu Takt 1) einsetzen. Der aktuelle `entryPlan.js` nagelt einzelne SP3-Stimmen starr auf `entryStep = 1` fest. Im Experiment schlug `entryStep = 3` die Standard-Vorgabe auf **4 von 8 Hero-Fällen (50 %!)**:
  - `H1`: `-80` Yellow-Pkt., `-453` Mus
  - `H3`: `-80` Yellow-Pkt., `-189` Mus
  - `H6`: **`Y=7(1920) → Y=6(1560)`**, `-263` Mus
  - `H8`: `-230` Yellow-Pkt.
  - Auf `H7` scheiterte `entryStep = 3` allein — man darf also **nicht** fest umschalten, sondern **beide** Einsätze parallel anbieten!
- **Konkreter Fix:** Wenn eine SP3-Stimme laut §18 sowohl auf Schlag 2 als auch auf Schlag 4 einsetzen darf (ohne den Eröffnungs-Eintritt der übrigen Stimmen nach §18 zu verletzen — insbesondere wenn sie die einzige SP3-Stimme ist oder keine Kollision mit anderen Pausenregeln besteht), in `generateSp3Figures` für `m === 0` **beide Figurenformen (`rQ Q Q Q` und `rQ rQ rQ Q`)** in denselben Stage-2-Beam einspeisen. Kostet kaum Laufzeit (nur Takt 0!), bringt aber auf 50 % der harten Fälle freie Entlastung genau dort, wo **61,5 % aller `Y26_BAR_LEAP`-Fehler** entstehen (Takt 1 → 2).

### 4.4 Kadenz-Leitton-Integrität auf Schlag 4 der Penultima (verhindert „verschwundenen Leitton“)
- **Wo:** [`solver.js:1563`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L1563) (Stage-2-Penultima-Prüfung) und [`musicality.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js).
- **Problem:** Der Validator verlangt den Leitton in der Penultima auf *irgendeinem* Schlag. In [`counterpoint_piano(35).musicxml`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/counterpoint_piano(35).musicxml) (und `H6`) erklingt der Leitton `B3` im Tenor (SP3) nur auf Schlag 1 der Penultima und verschwindet danach — auf Schlag 4 erklingen drei `F`s ohne Leitton, und die eigentliche Klausel verpufft hörbar.
- **Konkreter Fix:** In `musicality.js` (und parallel im Penultima-Scoring von `solver.js`): Wenn in der Penultima (`m === measures - 2`) auf **Schlag 4** (`step = (measures - 2) * 4 + 3`) keine Stimme den Leitton hält oder anschlägt (und direkt in die Tonika im Schlusstakt aufsteigt), eine klare weiche Strafe (**`+120`**) vergeben; wenn eine Ober-/Mittelstimme die klassische `7 → 1`-Klausel auf Schlag 4 → Takt-Ende ausführt, **`-30`** Bonus. (Bleibt weich, damit keine 0-RED-Lösung blockiert wird.)

### 4.5 Warnung aus der Ablation: SP4-Vorhaltsbonus in `skeleton.js` NICHT aggressiv anheben!
- **Befund (`exp4a` vs. `exp6`):** Das Verdoppeln des SP4-Vorhaltsbonus in `skeleton.js` (`-28 → -54`) schien musikalisch verlockend, führte aber auf **2 von 3 SP4-Fällen zu massiven Yellow-Regressionen** (`H4: Y=2 → Y=5`, `M2: Y=5 → Y=6`), weil der Beam harmonisch enge Sackgassen nur wegen eines zusätzlichen Vorhalts bevorzugte.
- **Empfehlung:** Den SP4-Bonus in `skeleton.js` **unverändert bei `-28` lassen** und stattdessen nur Bug 3.4 (`beat3Nct` auf Vorhaltsvorbereitungen) beheben — das entfernt die *falsche* Bestrafung von SP4, ohne den Beam zu verzerren.

### 4.6 Nuancierte Justierung der Auswahlhierarchie (`isBetterResult`)
- **Wo:** [`app/src/solver/solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L30-L35).
- **Befund:**
  1. `greenCost * 24 + candMusic` (Kommentar sagt noch `* 14`, Code nutzt `* 24`!): Eine einzige harmlose `G58_FULL_TRIAD`-Notiz (`30 × 24 = 720 Pkt.`) oder ein einzelnes `G37_SIMILAR` (`18 × 24 = 432 Pkt.`) übertrumpft heute eine um **400–700 Punkte schönere Melodieführung** (z. B. `H1`: `G=2(53) Mus=2646` schlägt `G=3(77) Mus=1213` mit extrem besserem Stimmfluss!).
  2. Zudem kann `candVal.yellowCost < bestVal.yellowCost` eine Lösung mit **gleicher Yellow-Anzahl** (`Y=2(460), G=6, Mus=1546`) gegenüber einer deutlich musikalischeren Lösung (`Y=2(690), G=1, Mus=612`) bevorzugen.
- **Konkreter Fix (vorsichtig testen!):**
  - `greenCost`-Multiplikator von `24` auf **`14–16`** zurückführen (entspricht dem ursprünglichen Kommentar und balanciert Green-Hinweise gegen echte Melodiequalität).
  - `yellowCount` **nicht** aufweichen (Artinfuser-Treue bleibt Vorrang!), aber `greenCost * 14 + candMusic` gibt spürbar schönere Entscheidungen bei gleichem Yellow-Niveau.

---

## 5. Priorität 3 — Sucharchitektur & Performance (macht bessere Suche erst bezahlbar)

### 5.1 Stage-2-Hot-Path-Optimierung (`checkAndScoreMeasureCoupling` = 69,7 % CPU)
- **Wo:** [`app/src/solver/solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L1219-L1620) und [`app/src/theory/intervals.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/theory/intervals.js).
- **Messung (`exp5` & `exp5b`):**
  - `checkAndScoreMeasureCoupling` wird ~294.000× pro 10 Skelette aufgerufen (**69,7 %** der gesamten Stage-2-Zeit).
  - Durch 3 einfache, allokationsfreie Optimierungen erreichte `exp5b` bereits **`1,44×` Speedup** (`27,6 s → 19,1 s`):
    1. **Flache `128×128`-Lookup-Tabelle** für `analyzeInterval(p1, p2)` (eliminiert Millionen Objekt-Allokationen pro Lauf).
    2. **Vorab berechnete Bitmasken** `onsetMask` & `ctMask` direkt auf jedem Figure-Objekt in `figures.js` (statt wiederholter Beat-Lookups in der inneren Schleife).
    3. **Verzögerte Kopie von `nextLastPerf`** (`lastPerf`-Map erst klonen, wenn alle harten RED-Checks bestanden sind — ~80 % der Aufrufe scheitern vorher!).
    4. *(Zusatzpotenzial)* Modul-lokale wiederverwendete `pitchAt[5][4]`-Puffer statt pro Aufruf 5 neue Arrays zu allozieren.
  - **Wichtig für 100 % Regelparität:** Keinen vereinfachten Florid-Florid-Vorab-Reject einbauen (der verursachte in `exp5b` auf H1/H5 kleine Abweichungen) — die Lookup-Tabelle + Bitmasken + verzögerte `lastPerf`-Kopie + Puffer-Wiederverwendung sind **100 % ergebnisidentisch**!

### 5.2 2-Phasen-Screening über mehr Skelette (statt gleichmäßigem Budget)
- **Wo:** [`app/src/solver/solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L200-L290) (Hauptschleife über `skeletons`).
- **Idee & Messung (`exp4b` Part 1):** Nach Behebung des `isLast`-Kollapses (3.2) liefert Stage 1 problemlos 24–40 echt verschiedene Skelette. Statt 10 Skelette blind mit voller Beam-Breite (`beamWidth = 92`) zu rechnen:
  - **Phase 1 (Fast Probe):** **24 diverse Skelette** mit schmalem Beam (`beamWidth = 24`, ~4× schneller pro Skelett) screenen.
  - **Phase 2 (Deep Polish):** Nur die **Top 5–6 Skelette** aus Phase 1 mit voller Breite (`beamWidth = 110`, `validateTopK = 45`) ausrechnen.
- **Gemessener Effekt auf 8 Hero-Fällen (`exp4b`):**
  - Baseline (`10 × bw92`): `AvgY = 3.13 (879 Pkt.)`, Gesamtzeit **`80,0 s`**.
  - 2-Phasen-Screening (`24 × bw24 → Top 5 × bw110`): **`AvgY = 2.75 (776 Pkt.)`**, Gesamtzeit **`65,3 s`** (**`1,22×` schneller UND auf 5/8 Fällen streng besser**, u. a. `H4: Y5→Y4`, `H5: Y2→Y1`, `H6: Y7→Y6`!).
- **Ersatz für „SUPERGRÜNDLICH“:** Zusammen mit 5.1 (~1,44×) und 3.1–3.3 liefert `standard` in **derselben Zeit** bessere Ergebnisse als ein naives `supergründlich`. Ein optionaler `deep`/`gründlich+`-Modus wäre erst *auf dieser Basis* sinnvoll (`40 × bw28 → Top 8 × bw140` + bedingte Feedback-Runde 5.3).

### 5.3 Bedingte, globale Feedback-Re-Skelettierung (Stage 2 → Stage 1) für harte Fälle
- **Wo:** Neue optionale 2. Runde zwischen Stage 1 und Stage 2 in [`solver.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js) + kleiner optionaler Parameter `feedbackPenalty(m, chordId, voicePitches)` in [`skeleton.js`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js).
- **Wann auslösen:** **Nur bedingt**, wenn Runde 1 noch `redCount > 0` oder `yellowCount >= 3` liefert (kostet bei leichten/sauberen Fällen **0 ms**!).
- **Wie genau (wichtige Lehre aus `exp3` vs. `exp3b`!):**
  - Aus den besten Stage-2-Ergebnissen von Runde 1 die **konkreten Verstoß-Takte `m`** (`Y26`, `Y25`, `Y43`, `Y63`, `Y17`, `Y59`, `Y57`, `Y31`) extrahieren.
  - In Runde 2 **ausschließlich** die an diesen Verstoß-Takten beteiligten `(m, chord.id)` (`+320`) und `(m, vId, pitch)` (`+180`) in Stage 1 bestrafen — **KEINE pauschale Tabu-Strafe auf saubere Takte!** (In `exp3b` verschlechterte eine pauschale `+220`-Strafe auf allen Akkorden H3/H4/M2 massiv von `Y5→Y9`!)
- **Gemessener Effekt (`exp3` Part 3A, gleiches Gesamtbudget `8+8` vs. `16 blind`):**
  - Gesamt über 8 Hero-Fälle: `AvgY 3.13(851) → 2.88(794)`, `AvgG 4.75 → 4.38`, `AvgMus 1777 → 1711`.
  - Auf dem härtesten Fall `H6 (A-Min A=CF)`: **`Y=7(1920) G=5 Mus=2009 → Y=5(1460) G=2 Mus=1480`** (**-2 Yellows, -3 Greens, -529 Mus**), **0 Regressionen** auf allen übrigen 7 Fällen.

---

## 6. Explizite Negativ-Liste — Was NICHT eingebaut werden sollte (empirisch widerlegt)

Diese Ideen klingen theoretisch vielversprechend, brachten aber in unseren sauberen Experimenten **nachweislich keinen Gewinn oder klare Verschlechterungen**:

1. **Reine Rückwärts-Suche (Stage 1 oder Stage 2 von hinten nach vorne, `exp1`):**
   - Stage 1 rückwärts: nur `5/10` 0-RED, `AvgY 6.44(1722)` vs. vorwärts `3.40(927)`.
   - Stage 2 rückwärts: nur `2/10` 0-RED, `AvgY 9.10(2603)` vs. vorwärts `3.40(927)`.
   - Ursache: Zentrale Kontrapunktregeln (§25 Sprungausgleich danach, §32 Sequenz/Verlauf, §43, §11 Dauerzähler, SP4-Vorbereitung→Auflösung) sind asymmetrisch vorwärts gerichtet; rückwärts entstehen hohe Wartungskosten und doppelter Regelcode für negativen Nutzen.
2. **Exaktes Backward-DP-Lookahead in Stage 1 (`exp1b`) oder Stage 2 (`exp1`):**
   - Stage 1 mit exaktem `f = g + 0.7 · h_back`: **10/10 exakte Unentschieden (`0` Siege)**, sobald der `isLast`-Bug behoben ist. Bei 8–12 Takten und Beam 220–260 behält der Vorwärts-Beam die optimalen Kadenzpfade bereits ohne Lookahead.
   - Stage 2 mit Rückwärts-DP: `0/10` Siege (`AvgY 3.50` vs. `3.40`).
3. **Naiver „SUPERGRÜNDLICH“-Modus (einfach `beamWidth` / `maxSkeletons` verdoppeln/verdreifachen, `exp2`):**
   - Auf **5/5 Hero-Fällen (H1–H5)**: `0/5` Siege gegenüber `thorough` bei 1,5–2× Laufzeit (`12–41 s`); auf **4/5 Fällen (H2–H5)** sogar bit-identisch zu `fast` (`5–8 s`)! Ohne die Fixes aus Abschnitt 3 verpufft mehr Budget fast vollständig.
4. **Lokale 1- bis 2-Takt-Umharmonisierung / Joint-All-Voices-Surgery in Stage 3 (`exp3` & `exp3b`):**
   - Selbst mit vollständig gekoppeltem 2-Takt-Mini-Beam inkl. SP4-Ketten und allen Stimmen: 71 valide 0-RED-Alternativen gefunden, aber **`0/8` Verbesserungen**. Starre Nachbartakte (`mA-1`, `mB+1`) machen lokale Harmoniewechsel fast immer schlechter als Stage 1s globalen Beam. (Auch der bestehende Step 1c in [`solver.js:2313-2438`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L2313-L2438) ist deshalb sehr begrenzt wirksam — lieber die globale Feedback-Runde 5.3 nutzen.)
5. **Zwei-Harmonie-Penultima (§57, z. B. `ii6 → V` im vorletzten Takt, `exp4a`):**
   - Verbesserte **`0/10` Fällen** für SP1–SP4 (für SP5 kann es später separat sinnvoll sein, für SP1–4 nicht).
6. **SP2-Kadenzvorhalt (§17) als Stage-3-Nachbearbeitung (`exp4b` Part 2):**
   - **`0/8` Verbesserungen** (zu eng an die bestehende Harmonie/Stimmführung gekoppelt).
7. **3-Takt-Einzelstimmen-DP-LNS & gekoppeltes 2-Takt-Zweistimmen-LNS bei fixem Skelett (`exp4b` Part 2):**
   - Gekoppeltes 2-Takt-LNS: **`0/8` Verbesserungen**.
   - 3-Takt-Einzelstimmen-DP: nur **`1/8` marginale Verbesserung** (`H7: G6→G5, Mus 2886→2854`) bei deutlichem Mehraufwand. Der echte Hebel in Stage 3 ist schlicht das Beheben des **`pMid`-Bugs (3.1)**, nicht noch tiefere lokale Fenster!

---

## 7. Empfohlene Umsetzungsreihenfolge (Minimal-invasiv, maximaler Nutzen)

1. **Welle 1 — Sofort-Fixes (kleiner Diff, höchster ROI, 0 Architekturrisiko):**
   - `3.1` `pMid`-Loop-Fix ([`solver.js:2255-2282`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L2255-L2282))
   - `3.2` `isLast`-Beam-Kollaps fixen ([`skeleton.js:185-186`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L185-L186), [`L1677`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L1677))
   - `3.3` Stage-2-Endvalidierung `beam.slice(0, 45)` ([`solver.js:740`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L740))
   - `3.4` SP4-Vorbereitung auf Schlag 3 nicht als NCT zählen ([`musicality.js:239-240,265-266`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/musicality.js#L239-L240))
   - `3.5` 2v/3v-Spacing-Bug (`(u===0&&l===1)||(u===1&&l===2)`) an allen 4 Stellen
   - `3.6` §57B/C (`bVII→III`, `ii°→III`) in [`skeleton.js:303-310`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/skeleton.js#L303-L310)
2. **Welle 2 — Musikalische Palestrina/Fux-Qualität:**
   - `4.1` Klimax-Bogen & Stimmstaffelung (`musicality.js`)
   - `4.2` Anti-Wackler + SP3-Downbeat-Spannweite `3..7` (`skeleton.js:597-600`, `figures.js`, `solver.js`)
   - `4.3` Dualer §18-SP3-Einsatz (`rQ Q Q Q` + `rQ rQ rQ Q` in Takt 0 von `figures.js`)
   - `4.4` Kadenz-Leitton auf Schlag 4 der Penultima (`solver.js`, `musicality.js`)
   - `4.6` `greenCost * 14` statt `* 24` in `isBetterResult` ([`solver.js:34`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/app/src/solver/solver.js#L34))
3. **Welle 3 — Speedup & Tiefensuche (macht `standard` schneller & `thorough` erst wirklich tief):**
   - `5.1` Stage-2-Hot-Path-Optimierung (Lookup-Tabelle, `onsetMask`/`ctMask`, verzögertes `lastPerf`-Klonen)
   - `5.2` 2-Phasen-Screening (`24 × bw24 → Top 5–6 × bw110`)
   - `5.3` Bedingte globale Feedback-Re-Skelettierung (Stage 2 → Stage 1) bei `yellowCount >= 3`

> **Verifikation bei Umsetzung (gemäß [`AGENTS.md`](file:///c:/Users/Stephan/Desktop/kontrapunkt/neuer%20spezies%203%20solver/AGENTS.md)):** Nach jeder Welle `npm test`, `npm run test:rules`, `npm run benchmark` (110 Fälle) **und** die komplette `PRESET_CANTUS_FIRMI`-Matrix laufen lassen, bevor `npm run bundle` ausgeführt wird.
