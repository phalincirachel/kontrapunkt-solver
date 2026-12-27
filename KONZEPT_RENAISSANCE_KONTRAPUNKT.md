---
document: kontrapunkt-renaissance
version: 1
date: "2026-12-26"
status: proposal_only
implementation_authorized: false
source: "Arbeitsbaum auf d608446 einschließlich lokaler Änderungen"
rule_source: "Artinfuser_Counterpoint_rules.md"
code_root: "app/src/"
test_root: "app/tests/"
design_file: "design-proposals/kaffee-startfenster.html"
first_read: [Z01, B01, B02, V01, M02, U02, T01]
---

# Kontrapunkt komponieren, hören und weiterführen

**Vorschlag für die nächste Entwicklungsstufe von Kontrapunkt / Counterpoint**

Die stärkste neue Funktion wäre ein musikalischer Wunsch direkt in den Noten. Ich markiere vier Töne und wähle **„Im Sopran beantworten“**. Ich höre die bisherige und die vorgeschlagene Fassung ab demselben Schlag. Die Partitur zeigt, wo der Sopran die Figur aufgreift, welche Stimme dafür weichen musste und wo sich die neue Linie wieder löst. Ich kann die Stelle übernehmen, eine zweite Antwort hören oder meine ursprüngliche Fassung behalten.

Das Beispiel in [B02](#b02) zeigt, dass dafür manchmal zwei vertauschte Viertel genügen. Die größere Aufgabe besteht darin, solche Antworten gezielt zu finden, ihre musikalische Umgebung mitzudenken und dem Menschen die Entscheidung zu lassen.

**Stand dieser Datei.** Bestandsaufnahme, Entwurf und Codebeispiele. Keine der vorgeschlagenen Programmänderungen ist eingebaut. Die [Entwurfsmappe zum Startfenster](design-proposals/kaffee-startfenster.html) läuft getrennt vom Programm. Sie enthält drei Ansichten und löst keine Zahlung aus.

## Leseanleitung für Menschen und Sprachmodelle

- **IST** bezeichnet am aktuellen Arbeitsbaum geprüften Code. **MESSUNG** kennzeichnet lokale Einzelversuche. **VORSCHLAG** bezeichnet künftige Architektur, Tests oder Oberflächentexte. **HÖRFRAGE** ist eine prüfbare ästhetische Hypothese.
- Die stabilen Abschnittskennungen sind Arbeitspakete. Pfade wie `solver/solver.js` beginnen in `app/src/`. Pfade mit `app/` beginnen im Projektstamm. Zeilen sind Orientierungspunkte dieses Arbeitsstands. Vor einem späteren Eingriff das genannte Symbol erneut suchen.
- **Probe** ist ein eigenständig aus `app/` ausführbares ES-Modul für Node. **Baustein** ist ein isolierbarer Funktionsvorschlag mit genannten Abhängigkeiten. **Integration** zeigt die beabsichtigte Änderung an einer vorhandenen Stelle. **Pseudocode** benennt auch noch zu bauende Hilfsfunktionen.
- Bei einer späteren Umsetzung nur die beauftragten IDs bearbeiten. Zuerst Voraussetzungen und Gegenprobe lesen. Messwerte dieser Datei sind Vergleichsdaten und keine zu erzwingenden Sollwerte. Keinen ausstehenden Nutzerentscheid als Freigabe behandeln.

| ID | Fragestellung | Voraussetzung | Ergebnis eines späteren Schritts |
|---|---|---|---|
| [Z01](#z01) | Wann klingt eine Fassung eigenständig? | – | Hörziele und drei Arbeitsweisen |
| [B01](#b01) | Was kann der aktuelle Arbeitsbaum? | – | Karte der Aufrufe, Modelle und Grenzen |
| [B02](#b02) | Welche Unterschiede sind nachweisbar? | B01 | Zwei Tauschproben und acht Suchläufe |
| [V01](#v01) | Was bedeutet eine Bewertung? | B01 | Vergleichbare Vollprüfung und Regelabgleich |
| [M01](#m01) | Wo soll sich die Musik hinbewegen? | Z01 | Phrasen, Stimmen und Kadenzen planen |
| [M02](#m02) | Wie findet eine Stimme eine Antwort? | M01 | Motiv erkennen, suchen und erklären |
| [M03](#m03) | Wie wechseln Spannung und Ruhe? | M01, V01 | Rhythmus, Vorhalt, Dissonanz und Klang |
| [S01](#s01) | Wie bekomme ich echte Alternativen? | V01, B02 | Bis zu drei eigenständige Endfassungen |
| [S02](#s02) | Wie kommt das Ziel in die Suche? | M02, M03, S01 | Gerüst, Figuren, Sonderpfade und Politur |
| [U01](#u01) | Was bearbeite ich gerade? | B01 | Verlässliche Eingabe und Suchaufträge |
| [U02](#u02) | Wie höre und übernehme ich Unterschiede? | U01, V01 | Vergleich, Schleife, Tastatur und Rücknahme |
| [U03](#u03) | Wie bleibt Arbeit erhalten? | U01, U02 | Import, Projektdatei, Export, Bedienbarkeit |
| [K01](#k01) | Wie wirkt die Einladung zum Kaffee? | unabhängig | Drei Entwürfe und Dialogverhalten |
| [T01](#t01) | Was muss einen Umbau überstehen? | je nach Paket | Tests, Hörversuch, Abnahme und Rückweg |

<a id="z01"></a>
## Z01 · Musikalisches Ziel

**VORSCHLAG.** „Musikalischer Renaissance-Kontrapunkt“ ist hier ein Kompositionsziel. Wir erproben, ob selbstständig singbare Stimmen einen Gedanken aufnehmen, zueinander in Spannung treten und gemeinsam zur Ruhe kommen. Für automatische Regeln bleibt [Artinfuser §§1–71](Artinfuser_Counterpoint_rules.md) die einzige Quelle. Ein erfolgreiches Hörbeispiel belegt weder historische Authentizität noch die Handschrift eines bestimmten Komponisten.

| Hörfrage | Beobachtbares Merkmal | Gegenbeispiel, das wir erhalten wollen |
|---|---|---|
| Kann ich den Tenor allein nachsingen und im Satz wiederfinden? | Eigener Zielton, Kontur und entspannter Ausgleich nach einem Sprung | Eine kurze Liegestimme darf den Zusammenklang bewusst tragen. |
| Höre ich eine Beziehung zwischen den Stimmen? | Eine markante Wendung kehrt zeitversetzt in einer anderen Stimme wieder und setzt sich frei fort. | Eine gemeinsame Tonleiter ist noch keine erkennbare Antwort. |
| Wo liegt die Spannung eines Abschnitts? | Bewegung wechselt die Stimme, ein Vorhalt löst sich hörbar, der folgende Einsatz bekommt Platz. | Ein bewusst dichter Abschnitt darf auf einen ruhigen folgen. |
| Höre ich den Unterschied zwischen Atemstelle und Ende? | Binnenziel bleibt offen, im Schluss greifen die letzten tatsächlichen Schritte ineinander. | Ein Lied darf an einem erkannten Phrasenende deutlich schließen. |
| Kann ich zwischen zwei Lesarten entscheiden? | Dieselbe Vorgabe und dieselben Fixierungen, hörbar andere Fortsetzung | Ein anderer Akkordname über denselben klingenden Noten ist keine zweite Hörfassung. |

### Drei Arbeitsweisen mit demselben Notenmodell

1. **Schreiben.** Der Einstieg zeigt „Melodie“, „Besetzung“ und „Kontrapunkt berechnen“. Der kurze Weg behält die heutige Automatik. Unter „Musikalische Idee“ stehen zunächst *Freier Verlauf*, *Motiv beantworten* und *Vorhalt zum Schluss*. „Freier Verlauf“ belässt die vorhandene Suche. Je nach Besetzung stehen weitere Ideen wie *Bewegung weitergeben* zur Verfügung.
2. **Studieren.** Eine konkrete Spezies, ein Umfang oder eine Stelle kann verbindlich vorgegeben sein. Der Lernende kann eine Gegenstimme zunächst selbst schreiben, den Rest fixieren und genau eine Passage mit einem Vorschlag vergleichen. Referenzregel, persönliche Regel und Klangbeobachtung haben jeweils eigene Bezeichnungen.
3. **Prüfen und weiterarbeiten.** Ein vorhandener Satz öffnet sich in der Partitur. Zuerst hören, dann auf Wunsch Stimmen zuweisen, eine Stelle ändern oder darum herum weiterkomponieren. Unsichere Erkennungen bleiben sichtbar. Kein automatischer Eingriff in importierte Noten.

**Entscheidungsvorschlag.** Diese Arbeitsweisen als kontextabhängige Aktionen derselben Oberfläche anbieten. Kein vorgeschalteter Moduszwang. Der vorhandene Knopf „Regeln“ bleibt erreichbar. Die Wahl der Spezies beschreibt die Aufgabe, der Stilwunsch die bevorzugte Lösung, die Gründlichkeit das Rechenbudget und das Regelprofil die persönliche Beurteilung. Diese vier Dinge erhalten getrennte Felder.

<a id="b01"></a>
## B01 · Bestandsaufnahme

**IST.** Die Anwendung arbeitet lokal. Die Quellen verwenden ES-Module, einen Browser-Worker mit optionalen Helfern und eine Ausführung im Hauptthread als Rückfall. Die Prüfung umfasst aktive Quellmodule, ausgewählte Tests und die einschlägigen Projektbeschreibungen. Der Arbeitsbaum enthält bereits eigene, noch nicht eingecheckte Änderungen, darunter `solver/ear.js` und neue Tests. Ein Checkout allein von `d608446` bildet diesen Stand nicht ab.

### Weg durch das Programm

| Station | Aktueller Einstieg | Konsequenz für den Entwurf |
|---|---|---|
| Start, Sprache und Besetzung | `app/index.html:455–465,566–643`, `ui/main.js:49–66,1268–1275`, `ui/i18n.js:6–45,451` | 14 Besetzungsvorlagen, DE/EN, eigene Stimmumfänge, Ficta, Tonart, Gründlichkeit und Livevorschau berücksichtigen. |
| Vorgabe | `io/parsers.js` mit `PRESET_CANTUS_FIRMI` und `PRESET_MELODIES`, `ui/melodyDraft.js`, `ui/melodyEditor.js`, `ui/main.js:283–321,982–1040` | Acht Cantus-Vorlagen und zehn Melodievorlagen. Beim Start sind `florid_study` und `4v_s_cf_melange` vorgesehen. Damit erreicht man auch ohne Import den Pfad für rhythmische Melodien. |
| Datei und Stimmenzuweisung | `io/musicxmlImport.js:612–660,681–726`, `io/timedImport.js`, `ui/main.js:606–670`, `ui/scoreControls.js:35–94` | MusicXML/MXL, MIDI und ABC haben unterschiedliche Informationsverluste. Zuordnung, Auftakt und erkannte Unsicherheiten vor dem Ändern zeigen. |
| Zeit, Tonart und Stimmen | `theory/meter.js:55–97`, `theory/score.js:51–122,172–216`, `theory/key.js:253`, `theory/constants.js` | UI für 3/4 und 4/4. Zwei bis fünf Stimmen, Reihenfolge `[0,4,1,2,3]` für Sopran, Mezzo, Alt, Tenor, Bass. Ältere Produkttexte mit maximal vier Stimmen sind überholt. |
| Arbeitsauftrag | `ui/main.js:1498–1577`, `worker/solver.worker.js:51–89`, `worker/solverPool.js` | Hauptsuche, Neukomposition und Hilfsaufgaben haben unterschiedliche Nachrichten. Für alle gelten Abbruch und reproduzierbare Einstellungen. |
| Verzweigung | `solver/solver.js:105–198` mit `solveCounterpoint` und `solveBase` | Profil optional vor der abschließenden Reparatur. `iso` kann aus einem Cantus eine rhythmische Vorgabe machen. Spezies 5 kann beide Vorgabearten betreffen. |
| Cantus mit Spezies 1–4 | `solver/entryPlan.js:14–76`, `solver/skeleton.js:32,258,1942`, `solver/figures.js:53,914`, `solver/solver.js:260,697,1337,1972,2515` | Einsätze, harmonisches Gerüst, Figuren, taktübergreifende Geschichte, Kopplung der Stimmen, Auswahl der weitergeführten Zustände. |
| Melodie und Lied | `solver/fixedMelody.js:35–205,474–530,720–748`, `solver/melodyHarmony.js:91`, `theory/phrase.js:7–85` | Eigene Harmoniepläne und Vorausschau. Lied, Choral und durchgehende Vorgabe unterscheiden. Die Option `half-bars` ist ausdrücklich wählbar. |
| Spezies 5 | `solver/speciesFive.js:37–126,258,341`, `theory/floridRhythm.js` | Erst Grundlage, dann Rhythmus und Stimmführung. Eine Grundlage ist noch keine vorzeigbare Endfassung. |
| Analyse und Auswahl | `validator/validator.js:165–315`, `validator/nct.js`, `validator/ruleProfile.js:131,170`, `solver/profileSearch.js:22` | Aufgeschlüsselte Befunde, Analyse harmoniefremder Töne, persönliche Schweregrade. Suchkontext und Anzeige können voneinander abweichen. |
| Musikalische Kosten | `solver/musicality.js:47,197,313,520,593,632,911,967,1004`, `solver/ear.js:55–134`, `solver/texture.js:44`, `theory/dissonance.js` | Höhepunkte, Konturwiederholung, Vorhalte, Schlusswendungen, Einsatzversatz und hörbare Reibung sind bereits modelliert. `earCost` fließt hier nur ohne Rolle `melody` ein. |
| Überarbeiten | `solver/repair.js:19–43,152`, `solver/recompose.js:45,123,148,251–268`, `solver/composeAround.js:26,761`, `theory/locks.js:5–62` | „Verbessern“ erhält Rhythmus. „Neu komponieren“ darf den freien Bereich neu rhythmisieren. Eigene Schutzprüfungen und Zielordnungen beibehalten. |
| Partitur und Noteneingabe | `theory/checkedScore.js:8–64`, `theory/harmonyEdit.js`, `ui/scoreRenderer.js:101`, `ui/notation.js`, `ui/staffInteraction.js`, `ui/resultEditor.js:71,379,870` | Noten, Pausen, Akkorde, Schlüssel, Fixierungen, Rücknahme und Neubewertung greifen ineinander. Ein bloßer Ansichtswechsel darf keine Bearbeitung auslösen. |
| Hören und erklären | `ui/audioPlayer.js:95–248`, `ui/scoreControls.js:96`, `ui/diagnostics.js:56,366`, `ui/ruleMenu.js:210–275`, `ui/main.js:1723–1854` | Mischer, Wiedergabecursor, Regelmarker, persönliches Profil und Referenzumschalter als Ausgangspunkt nutzen. |
| Ausgabe und Distribution | `io/musicxml.js`, `ui/main.js:969–980`, `app/scripts/build-standalone.mjs:14–49,70–119` | Stimmen- und Klavier-MusicXML, MIDI, lokales Einzeldateipaket. Neue Module in die Build-Liste aufnehmen. |

### Datenkonventionen für jede Weiterentwicklung

- `stepsPerQuarter ?? 1` ist die Zahl der Schritte je Viertel. `barStepsFor(piece.meter, q)` und `timeBounds(piece)` liefern Taktbreite und den spielbaren Bereich `[start,end)`. Bei Auftakt oder verkürztem Schluss ist `[0,totalSteps)` dafür ungeeignet.
- `voices[id].notes` enthält klingende Spannen. Lücken sind Pausen. `atStep[s]` kann leer sein. Nur `isOnset` zählt als Neuansatz. Eine übergebundene Note bleibt ein Ereignis. Eine selbst neu angeschlagene gleiche Tonhöhe bleibt ein zweites Ereignis.
- Die Reihenfolge für die Stimme kommt aus `activeVoiceIds`. Für den klingenden Bass an einer konkreten Stelle den tiefsten klingenden Ton ermitteln. Bei Kreuzungen zusätzlich die notierte Stimmidentität behalten. Alle Paare prüfen, auch bei nicht benachbarten Stimmen.
- Fixierungen liegen in Achteln relativ zum ersten spielbaren Zeitpunkt. `lockWindow` und `lockSteps` in beide Richtungen verwenden. `assertLocks` prüft ganze sich überschneidende Spannen samt Schreibweise oder Akkorddaten. Eine geschützte Pause bleibt leer.
- `checkedResult` erzeugt eine Anzeigeversion mit Referenz, Revision und Export-Gettern. Suchdaten, Vergleichsdaten und gespeicherte Projekte nur aus expliziten Feldern bilden. Ein flaches Kopieren eines Anzeigeobjekts kann sofort alle drei Exporte berechnen.

<a id="b02"></a>
## B02 · Zwei musikalische Gegenproben und acht Suchläufe

### MESSUNG 1 · Eine Antwort steckt schon im Notenmaterial

`fux_d_dorian` beginnt mit **D–F–E–D**, also einer diatonischen Terz aufwärts und zwei Schritten abwärts. Im dreistimmigen Satz erklingt die Vorgabe im Bass ab D3. Im dritten Takt liegt E3 im Bass, der Tenor hat G3 und G4, die Harmonie ist VII⁶. Ein Tausch im Sopran verändert die Beziehung der Stimmen.

| Fassung | Sopran Takt 3, vier Viertel | Diatonische Bewegung | Rot | Gelbkosten Suche / Anzeige | Grünkosten | Musikkosten |
|---|---|---|---:|---:|---:|---:|
| A, Solver | C5 D5 E5 C5 | +1, +1, −2 | 0 | 0 / 340 | 36 | 1061 |
| B, Tausch im Speicher | C5 E5 D5 C5 | +2, −1, −1 | 0 | 0 / 340 | 36 | 1209 |

Beide Fassungen haben bei der Anzeige einmal `Y61_DISSONANCE.loose` und vier Stellen in `roughMoments`. Der Sopran in B greift die Anfangsbewegung des Basses in einem Viertel der Notenwerte auf. Die Antwort beginnt, während die Vorgabe noch läuft. Die heutige Kostenfunktion bevorzugt A. Das ist ein guter Grund, B hören zu können. Aus 148 Punkten Differenz lässt sich kein sinnvoller Motivbonus ableiten.

**HÖRFRAGE.** Zuerst Bass und Sopran von Takt 1 bis 4, dann alle drei Stimmen. Ist die Verwandtschaft in B auch ohne farbige Markierung wahrnehmbar? Trägt sie über die zwei Oktavlagen des Tenors hinweg? Führt die Linie in Takt 4 plausibel weiter? Wer A bevorzugt, soll A behalten können.

### MESSUNG 2 · Derselbe Handgriff kann den Satz beschädigen

Bei `4v_t_cf_melange` mit derselben Vorgabe singt der Sopran in Takt 5 bereits **G4 H4 A4 G4**. Die scheinbar glattere Folge **G4 A4 H4 G4** senkt die Musikkosten von 1801 auf 1795. Gleichzeitig erzeugt sie `R42_PAR_5_8.fifths` mit Rot und `R43_BATTUTA.inner` mit 300 Gelbpunkten. Vorher beides null. Die vollständige Gegenprobe hat Vorrang vor jedem Motiv- oder Glättungsvorschlag.

**Probe P1 · beide Beispiele reproduzieren.** Nur in einem eigenen Node-Prozess ab `app/` ausführen. Die simulierte Uhr folgt dem Prinzip von `tests/preset-matrix.mjs`. Der Tausch ist ein analytischer Eingriff in eine Kopie. Die Anwendung und ihre Vorlagen bleiben unverändert.

```js
// P1
import { PRESET_CANTUS_FIRMI } from './src/io/parsers.js'
import { ENSEMBLE_PRESETS } from './src/ui/main.js'
import { solveCounterpoint } from './src/solver/solver.js'
import { replaceVoiceInPiece } from './src/theory/score.js'
import { validatePiece } from './src/validator/validator.js'
import { computeMusicalityPenalty } from './src/solver/musicality.js'
import { roughMoments } from './src/solver/ear.js'

const cf = PRESET_CANTUS_FIRMI.find(x => x.id === 'fux_d_dorian')
for (const [id, bar] of [['3v_melange', 3], ['4v_t_cf_melange', 5]]) {
  const voiceRoles = ENSEMBLE_PRESETS.find(x => x.id === id).roles
  const realNow = Date.now
  let tick = 0, original
  try {
    Date.now = () => tick++
    original = (await solveCounterpoint({
      cantusPitches: cf.pitches, voiceRoles,
      mode: cf.suggestedMode, effort: 'fast'
    })).piece
  } finally {
    Date.now = realNow
  }
  // Nur diese Beispiele haben 4/4, Viertelraster und keinen Auftakt.
  const s = 4 * (bar - 1)
  const track = original.voices[0]
  const flipped = track.notes.map(n => {
    const k = n.startStep - s
    if (k !== 1 && k !== 2) return n
    return { ...n, pitch: track.atStep[s + 3 - k].pitch }
  })
  for (const p of [original, replaceVoiceInPiece(original, 0, flipped)]) {
    const v = validatePiece(p, { dissonance: true })
    console.log(id, {
      pitches: p.voices[0].notes.filter(n => n.startStep >= s && n.startStep < s+4)
        .map(n => n.pitch),
      red: v.redCount, yellow: v.yellowCost, green: v.greenCost,
      music: computeMusicalityPenalty(p, v),
      rough: roughMoments(p, v.nctMap).length,
      findings: v.violations.filter(x => x.severity !== 'green')
        .map(x => x.ruleId || x.code)
    })
  }
}
```

### MESSUNG 3 · Wie viele Optionen kommen am Ende wirklich infrage?

Acht Einzelversuche mit Node 24.12.0, `effort: 'standard'`, ohne persönliches Profil und ohne Worker, pro Fall eine ab 0 inkrementierte `Date.now`-Uhr. Vorlagen verwenden den vorgeschlagenen Modus, bei der Melodie zusätzlich Tonika, Metrum und Harmonierhythmus aus dem Preset. Alle Endfassungen hatten in der erneuten Prüfung null Rot und `validStrict === true`. Das beschreibt diese Stichprobe, keine allgemeine Erfolgsquote.

| Vorgabe · Besetzung | Takt | Meldungen | Notentexte | gleiche Lage | davon 0 Rot | davon gleiche Gelbkosten wie Ende | Ende schon gemeldet | Gelbkosten Suche → Anzeige |
|---|---|---:|---:|---:|---:|---:|---|---:|
| `fux_d_dorian` · `4v_s_cf_melange` | 4/4 | 41 | 11 | 11 | 11 | 0 | nein | 0 → 0 |
| `fux_d_dorian` · `4v_s_cf_sp4` | 4/4 | 41 | 14 | 14 | 14 | 1 | nein | 220 → 560 |
| `e_phrygian_fux` · `3v_melange` | 3/4 | 30 | 7 | 7 | 7 | 5 | nein | 0 → 0 |
| `g_mixolydian_fux` · `2v_sp5` | 4/4 | 1 | 1 | 1 | 1 | 1 | ja | 0 → 0 |
| `florid_study` · `4v_s_cf_melange` | 4/4 | 319 | 315 | 246 | 108 | 12 | ja | 220 → 1240 |
| `fux_d_dorian` · `5v_grand_melange` | 4/4 | 71 | 31 | 31 | 31 | 0 | nein | 600 → 1280 |
| `e_phrygian_fux` · `2v_sp4` | 4/4 | 14 | 14 | 14 | 14 | 8 | ja | 0 → 0 |
| `c_major_classic` · `4v_s_iso` | 4/4 | 154 | 142 | 142 | 142 | 2 | nein | 0 → 0 |

**Definitionen.** Meldungen zählen Aufrufe von `onCandidate`. Notentexte sind unterschiedliche geordnete Folgen von `[pitch,startStep,durationSteps]` je aktiver Stimme innerhalb eines Laufs. Bei gleicher Folge behielt die Probe die letzte Meldung. „Gleiche Lage“ verlangt dieselbe `cantusTranspositionSemitones` wie das Endergebnis. Rot und der Vergleich mit den Gelbkosten beziehen sich auf `validatePiece(p,{dissonance:true})`. Wenn das Endergebnis selbst enthalten ist, zählt es mit. Die letzten beiden Zahlen jeder Zeile betreffen denselben fertigen Notentext.

**Grenze der Messung.** `onCandidate` beeinflusst bei `fixedMelody.js:530,720–748` den Suchweg und die Ausführlichkeit der Prüfung. Die Meldungen sind Zwischenstände. Die Tabelle misst keine Laufzeit und keine Anzahl gleichwertiger fertiger Alternativen. Besonders bei `florid_study` zeigt sie, warum die Endprüfung separat nötig ist. Die drei zusätzlichen gelben Befunde dort sind `Y61_DISSONANCE.parallel`, `.attack` und `.leap`, je 340 Punkte.

**Schlussfolgerung für die Oberfläche.** Niemals die ersten drei Meldungen als fertige Versionen ausgeben. Die vorhandene Endfassung A sichern. Weitere Lesarten bei Bedarf zu Ende rechnen. Wenn nur eine Familie das musikalische Ziel und die Prüfbedingungen erfüllt, darf die Antwort schlicht „Keine weitere passende Fassung gefunden“ lauten.

<a id="v01"></a>
## V01 · Suchentscheidung, Referenz und persönliche Sicht trennen

**Priorität P0 · Voraussetzung für jedes Versprechen über eine „bessere“ Fassung.**

**IST.** `compareResultScores` in `solver/solver.js:46–58` vergleicht zuerst die Anzahl roter Befunde, danach Gelbkosten, danach `greenCost * GREEN_COST_WEIGHT + music`. Das Grüngewicht beträgt 14. `profileSearch.js:8–11` berücksichtigt unter anderem Rotkosten und Stilausnahmen. `repair.js:31–43` schützt zusätzlich die Anzahl und die Kosten von Überlagerungen. `recompose.js:123–145,251–268` berücksichtigt offene Takte und trennt Verbesserungen von Alternativen. Diese Verfahren lösen verschiedene Aufgaben.

`validator/validator.js:148–180` beurteilt Y61 in der normalen Neusuche standardmäßig nicht. `theory/checkedScore.js:8` prüft die Anzeige ausdrücklich mit `dissonance:true`. Ein abgeschlossenes `validStrict` verlangt null Rot und keine `styleExceptions`. `strictNotes` sind gesonderte Hinweise. Gelbe Meldungen können auch bei `validStrict` vorhanden sein. Die Suchstufe `strict` besagt lediglich, auf welchem Weg eine Lösung gefunden wurde.

**VORSCHLAG.** Je fertiger Vergleichsfassung einen Bericht bilden. Die Vorschau darf während der Suche weiterhin schnell und unvollständig sein. Einen abgebrochenen, verkürzten oder nur abschnittsweise geprüften Stand niemals in die Endliste übernehmen.

**Baustein V1** für ein neues `solver/candidateReview.js`. Die vorhandenen Importe stammen aus `validator/validator.js`, `validator/ruleProfile.js`, `solver/musicality.js`, `solver/texture.js` und `solver/ear.js`.

```js
// V1
function reviewFinal(piece, rawProfile, origin) {
  const reference = validatePiece(piece, { dissonance: true })
  if (reference.aborted) throw new Error('Unvollständige Prüfung')
  const personal = evaluateProfile(reference, normalizeProfile(rawProfile ?? {}))
  const texture = textureIssues(piece, reference)
  const hasMelody = piece.activeVoiceIds.some(id => piece.voices[id].role === 'melody')
  return {
    piece, origin, reference, personal,
    redFree: reference.redCount === 0,
    validStrict: reference.validStrict,
    music: computeMusicalityPenalty(piece, reference),
    overlap: texture.reduce((sum, item) => sum + item.cost, 0),
    overlapCount: texture.length,
    rough: hasMelody ? null : roughMoments(piece, reference.nctMap)
  }
}
```

`origin` enthält nur Herkunftsdaten wie Suchstufe, ursprüngliche Rotzahl, Gelbkosten, verwendete Oktavverschiebung und Modus des Auftrags. `null` bedeutet „hier nicht ausgewertet“. Das Objekt intern im Worker halten. Keine gesamten Prüfberichte pro Zwischenkandidat an die Oberfläche senden. Jede Anzeige aus dem tatsächlichen Endstück erzeugen. Das persönliche Profil kann von der Referenz abweichen. Ein profilkonformer Satz mit Referenz-Rot trägt ausdrücklich **„Persönliches Profil · Referenz hat rote Befunde“** und qualifiziert sich nicht als referenzfehlerfreie Alternative.

### Nebenläufigkeit der Dissonanzprüfung

**MESSUNG.** `withDissonanceRule` verändert eine Variable auf Modulebene und setzt sie in `finally` zurück. Im isolierten Prozess lässt sich die Reihenfolge A beginnt, B beginnt, A endet, B endet erzwingen. A setzt den Standard vor dem Ende von B auf aus. B stellt zuletzt den zwischenzeitlichen Wert an wieder her. Die Miniatur `clash` aus `app/tests/test-ear.mjs:51–58` meldet bei aktivierter Prüfung `Y61_DISSONANCE.attack` an Schritt 6. Das ist ein reproduziertes Risiko innerhalb eines JS-Kontexts. Es wurde kein entsprechender Vorfall im Browser beobachtet.

**Integration V2.** Die Einstellung dem Auftrag mitgeben. `recompose.js:221` ruft für die zweite Suche derzeit die globale Hülle auf. Der bisherige Unterschied zwischen gewöhnlicher und zusätzlicher Suche bleibt erhalten.

```js
// V2 · künftiger Baustein je Auftrag
function validatorFor({ dissonance }) {
  if (typeof dissonance !== 'boolean') throw new TypeError('Prüfmodus fehlt')
  return (piece, options = {}) => validatePiece(piece, { ...options, dissonance })
}
```

Übergabe als einfacher boolescher Wert durch `solveBase`, `searchWithProfile`, feste Melodie, Spezies 5, Hilfsaufgaben und Reparatur. Die Funktion nach Empfang im jeweiligen Thread erzeugen. Sonderfälle wie ein ausdrücklich eingestelltes Y61-Profil und beide Wertungen der Neukomposition zunächst als Vergleichstests sichern. Den globalen Standard erst entfernen, wenn die Aufrufkette vollständig abgedeckt ist. Bei Abbruch und überlappenden Prüfungen darf die nächste unabhängige Suche nicht beeinflusst werden.

### Abgleich einzelner Regeln vor jedem Umbau

**IST und Prüfauftrag.** Diese Liste benennt konkrete Spannungen im Arbeitsbaum. Sie erhebt keinen Anspruch auf eine vollständige Zertifizierung aller 71 Abschnitte. Der effektive Schweregrad steht nach den Überschreibungen in `issue.severity`. Buchstaben im Namen einer Regel sind dafür unzuverlässig.

| Quelle und Fundstelle | Beobachtung | Vorbeugung und Test |
|---|---|---|
| §11 mit Fn. 7, `validator/validator.js:38–39,66,107,517–565` | Umfang ist in der Quelle gelb, `R11_RANGE` im Code rot außerhalb der Rolle `cantus`. Dauerhafte Registerdisbalance ist in der Quelle rot mit Ausnahmen, `R11_DISBAL_RED` über sechs Viertel gegenwärtig gelb. Der mittlere Zweig vergleicht mit einer Taktlänge und ist effektiv grün. | Singbarer Arbeitsbereich, erzwungene Eingabestimme und Regelschwere einzeln spezifizieren. Dauer in Vierteln über Taktstriche führen. 3½, 4, 6 und 6½ Viertel in beiden Metren testen. In 3/4 entspricht ein Takt keiner Ganzen. `app/tests/test-fixed-melody.mjs:101–102` hält heutiges Verhalten fest. |
| §53A/B mit Fn. 32/33, `validator/validator.js:2154–2184` | Auf der Eins im Binnenbereich trennt der Code im Wesentlichen benachbarte Nicht-Außenpaare ab drei Stimmen vom Rest. Der Text nennt ausdrücklich fünf Stimmen und das tiefste Paar bei vier Stimmen unter einer Bedingung. Die Annäherung ist eine eigene Frage. | Alle Paare prüfen, die Ausnahme eng auslegen. Testfall unten um Anfang, Ende, Kreuzungen, zwei und vier Stimmen sowie getrennte Annäherungsfälle ergänzen. |
| §57A/B und Fn. 37–40, `validator/validator.js:57,653–730` | Anfang, Schluss und vorletzter Akkord laufen teilweise über `R57_CADENCE`. Die Quelle unterscheidet gelbe Harmonieziele, grüne Einzelstimmfragen und rote Vorgaben zum zweiten Akkord. | Unterfälle mit jeweiliger Bedingung und Ausnahme tabellieren. Kein pauschales Umfärben von `R57_CADENCE`. Getrennte Tests für Lied, Cantus, Bassauflösung, Leitton, Lage, Teilung der Penultima und explizite Halbtaktoption. |
| §§57, 59, `validator/validator.js:136,838–844` | §59 markiert die Fortdauer einer Liedharmonie in den dritten anrechenbaren Takt gelb. Der Zweig `Y59_HARM_RHYTHM.soft` ist grün. §57 und §59 behandeln Mehrfachharmonien mit unterschiedlichen Bewertungen. | Fälle mit und ohne Auftakt sowie geänderter Umkehrung prüfen. Festhalten, welche Bedingung aus welchem Abschnitt greift. Doppelte Meldungen und unklare Rangfolge vor einer Regeländerung klären. |
| §58 Fn. 41/42 und §§63–67, `theory/dissonance.js`, `validator/nct.js`, `solver/ear.js` | Ein vorbereiteter Ton, der Einsatz einer Reibung und die Auflösung fallen oft auf verschiedene Rasterpunkte. Eine zulässige gemeinsame Bewegung kann sonst zusätzlich als Klangproblem gezählt werden. | Nacheinander Vorbereitung, Eintritt, Dauer, Auflösungsziel und gleichzeitige Stimmen testen. Doppeldurchgänge, hinzutretende gehaltene Töne und leichte Viertel jeweils mit Gegenfall. |

**Konkrete Regression für §53.** Fünf Stimmen in der Reihenfolge `[0,4,1,2,3]`, je drei ganze Noten in 4/4, Spezies 1. S `[76,72,76]`, M `[72,67,72]`, A `[64,67,64]`, T `[60,60,60]`, B `[48,48,48]`. Der Filter auf §53 ergibt im zweiten Takt an Schritt 4 `Y53_UNISON_4V` für Mezzo und Alt. Nur den fraglichen Befund isolieren. Die Miniatur ist kein Muster für einen rundum geprüften Satz.

**Reihenfolge.** Pro Unterregel zuerst Quelltext, Ausnahme und minimalen Gegenfall festhalten. Jede neue oder verschärfte rote Bedingung im selben Änderungssatz durch `validator.js` bzw. `nct.js`, `skeleton.js`, `solver.js` und `figures.js` führen. Die Pfade für Melodie, Spezies 5, Reparatur und Neukomposition ebenfalls testen. Gelb bleibt in `expanded` und der Figurenerzeugung eine weiche Präferenz. Keine Validatorabschwächung zur Rettung eines Solverfalls. Redaktionelle Regelkorrekturen getrennt von musikalischen Experimenten messen. Profil-IDs, Übersetzungen und bestehende Profile bei einer Aufteilung mitführen.

<a id="m01"></a>
## M01 · Eine längere Linie planen

**Priorität P1 · musikalischer Kern.** Der vorhandene Solver weiß viel über die lokale Schönheit und Zulässigkeit eines Übergangs. Für die nächste Stufe soll er sich eine einfache Absicht für die folgenden Takte merken. Das Ziel ist beim Singen überprüfbar.

Eine musikalische Idee beschreibt eine Zeitspanne, die beteiligten Stimmen und eine gewünschte Wirkung. Alle Zeiten im Auftrag werden wie Fixierungen in Achteln ab dem spielbaren Beginn angegeben. Eine Taktangabe in der Oberfläche wird erst für den konkreten Satz umgerechnet.

**Datenbeispiel M1.** Für die ersten vier Ganzen des Beispiels B02 wäre folgender Auftrag sinnvoll. Die Zeitfenster dürfen sich überlappen. Das Ziel ist die vollständige neue Figur innerhalb des Antwortfensters.

```json
{
  "schemaVersion": 1,
  "intent": "answer",
  "source": { "voice": 3, "start": 0, "end": 32 },
  "target": { "voice": 0, "start": 16, "end": 24 },
  "durationScale": { "numerator": 1, "denominator": 4 },
  "preserveOutsideTarget": true,
  "protectedVoices": [3],
  "maxVersions": 3
}
```

Für „diese Stelle ändern“ bleibt jedes Ereignis außerhalb des Ziels samt Bindung erhalten. Bei einem Ereignis über die Grenze hinweg die ganze Spanne schützen oder eine sichtbare Erweiterung anbieten. Bei „ganzen Satz neu denken“ dürfen freie Begleitstimmen mitreagieren. Ein Kandidat mit anderer Tonika, Oktavlage der Vorgabe, Besetzung, Taktstruktur oder anderer fest gewählter Spezies löst einen anderen Auftrag.

### Beispiel für einen elftaktigen dorischen Cantus

| Abschnitt | Idee für diesen einen Satz | Woran der Vergleich scheitern kann |
|---|---|---|
| T. 1–2 | Den Beginn D–F im Bass deutlich lassen. Oberstimmen nach einer zulässigen Einsatzordnung hinzunehmen. | Gleichzeitige Sequenzen verdecken den Anfang. Zu spätes Eintreten lässt den Cantus ungewollt allein. |
| T. 3–4 | Der Sopran antwortet C–E–D–C. Der Tenor bekommt Gelegenheit, die Figur durchzuhalten oder danach selbst in Bewegung zu kommen. | Der Sopran zitiert mechanisch weiter. Die Gegenstimme gerät bei ihrem nächsten Sprung in Schwierigkeiten. |
| T. 5–7 | Zum Hochpunkt A der Vorgabe eine andere Stimme in ruhigerer Lage führen. Eine frühere Gegenspitze als zweite Lesart erhalten. | Alle Stimmen steuern gleichzeitig ihren höchsten und lautesten Ton an. |
| T. 8–9 | Die Bewegung an eine andere Stimme übergeben. Im Vergleich eine Version mit weniger Neuansätzen vor dem Schluss hören, soweit die Rollen es erlauben. | Die gleiche Betonung jedes Taktes bleibt bestehen oder ein zu starker Binnenschluss unterbricht die Linie. |
| T. 10–11 | Vom Ziel D aus prüfen, welche Stimmen es schrittweise erreichen und wer den Schluss trägt. Nur bei geeigneter Rolle einen Vorhalt erproben. | Die Harmoniebezeichnung stimmt, doch eine Innenstimme springt unmittelbar vor dem Ziel aus dem hörbaren Bogen. |

Diese Gliederung ist eine Lesart dieses Cantus. Keine festen Prozentgrenzen für alle Stücke einbauen. Bei drei Takten kann der Schluss allein die ganze Form tragen.

### Gewinnung der Form und der Stimmenziele

1. **Explizite Markierungen zuerst.** Atemstelle, Zielton, gewünschte Antwort und fixierte Phrasengrenze unterscheiden. Eine gewünschte Atemstelle ist keine ausdrückliche Pause und keine Genehmigung für eine zusätzliche Harmonie.
2. **Lied.** `phraseEndNotes(notes, barSteps, quarter)` in `theory/phrase.js:56–69` erkennt längere Werte mit Pause, langer Dauer oder agogischem Taktende. Als angebotene Markierung verwenden. Manuelle Bestätigung für die Kompositionsabsicht ändert die automatische Regelausnahme nach §57 nicht.
3. **Cantus.** Keinen Segmentwechsel pro ganzer Note erzeugen. Zunächst den Schluss und höchstens eine gut begründete Binnenstelle markieren. Indizien sind die Rückkehr aus einem Bogen und ein anschließender Richtungswechsel. Bei schwacher Evidenz auf die Binnenstelle verzichten. Ein Nutzer kann sie selbst setzen.
4. **Rückwärts vom Schluss.** Für zulässige vorletzte und letzte Harmonien aus `skeleton.js` und `melodyHarmony.js` wenige passende Stimmenpaare suchen. Die letzten zwei tatsächlich verschiedenen klingenden Töne pro Stimme, die letzte Bindung, Zielstufe, Richtung und die metrische Position helfen, Schlussvarianten zu unterscheiden.
5. **Vorwärts in der Suche.** Das Gerüst prüft früh nur die Erreichbarkeit eines Ziels. Figuren und Spezies 5 entscheiden später über die klingende Vorbereitung und Auflösung. Dieselbe Vermutung nie in drei Stufen auf den Endwert addieren.

**Baustein M2** für ein neues `theory/phrasePlan.js`. Ein Diagnosemerkmal für den Schluss, ohne Behauptung über die regelgerechte Qualität. Für Binnenziele ein konkretes Zielereignis mit seinem wirklichen Einsatz übergeben.

```js
// M2
function arrival(piece, id, targetStep) {
  const track = piece.voices[id]
  const at = track.atStep[targetStep]
  if (!at) return null
  const to = track.notes[at.noteIndex]
  const from = track.notes[at.noteIndex - 1]
  const held = to.startStep < targetStep
  if (!from || from.endStep !== to.startStep || held) {
    return { id, held, pitch: to.pitch, interval: null, targetStep }
  }
  return {
    id, held, pitch: to.pitch, interval: to.pitch - from.pitch,
    previousPitch: from.pitch, targetStep
  }
}
```

**Grenze des Bausteins.** Bei Repetition wird hier ein Intervall 0 gemeldet. Für die längere Linie zusätzlich rückwärts gleiche zusammenhängende Tonhöhen überspringen, ohne eine Pause zu überbrücken. Den tatsächlichen Neuansatz separat zeigen. `arrival` ersetzt weder `analyzeInterval` noch die Klassifikation von Auflösungen. Für gebundene Ziele den späteren Auflösungseinsatz gesondert untersuchen.

**Modus und Ficta.** In `musicality.js:911–963` gibt es bereits Schlussvorhalte und ein phrygisches Bewegungsmuster. In `phrase.js:72–79` sind I und V an Liedenden besonders günstig. Darauf aufbauen. Erst tatsächliche Stimmwege vergleichen, dann die Akkordbezeichnung als Erklärung ergänzen. Für Phrygisch die schon erkannten absteigenden und aufsteigenden Wege im Paar anzeigen. Bei ausgeschalteter Ficta keine chromatischen Hilfstöne erzwingen. Bei eingeschalteter Ficta Herkunft, Schreibweise und Auflösung eines veränderten Tons im Vergleich kenntlich machen.

**Abnahme.** Vollständiger Cantus ohne Pausen erhält keine Reihe künstlicher Liedschlüsse. Das phrygische Duo aus B02 macht die beiden Schlussstimmen einzeln hörbar. Ein Lied mit Auftakt bekommt die Markierung an seiner tatsächlichen Zählzeit. Im Schluss eines übergebundenen Alts zeigt die Analyse das Eintreten der Reibung getrennt von der späteren Auflösung.

<a id="m02"></a>
## M02 · Ein Motiv zwischen Stimmen weiterreichen

**Priorität P1 · erster hörbarer Versuch.** `musicality.js:562–649` sucht unter anderem wenig abwechslungsreiche Konturen und Wiederholungen in einer Stimme. Ein späterer Einsatz eines verwandten Gedankens in einer anderen Stimme ist ein eigener musikalischer Vorgang.

Die erste Version versteht eine Auswahl von vier zusammenhängenden Neuansätzen in genau einer Stimme. Die Figur wird als Folge diatonischer Abstände und proportionaler Dauern gespeichert. Eine Antwort darf auf einem anderen Ton und in einem vereinbarten Notenwert beginnen. Quelle und Antwort liegen in verschiedenen Stimmen. Die Antwort muss später einsetzen. Die Figuren dürfen sich zeitlich überlagern. Im ersten Versuch keine Umkehrung, kein Krebs und keine automatisch ergänzten Pausen. Solche Möglichkeiten brauchen jeweils einen erkennbaren Hörtest.

**Baustein M3** für ein neues `solver/motif.js`. Benötigt `diatonicPos` aus `theory/key.js`. Vorhandene explizite Notenschreibweise hat Vorrang. Die Funktion erwartet vollständige, zeitlich sortierte klingende Spannen aus derselben Partitur.

```js
// M3
function staffPosition(note, keyCtx) {
  const { step, octave } = note.spelling ?? {}
  if (typeof step === 'string' && /^[A-G]$/.test(step) && Number.isInteger(octave)) {
    return 7 * octave + 'CDEFGAB'.indexOf(step)
  }
  return diatonicPos(note.pitch, keyCtx)
}

function fourNoteShape(notes, keyCtx) {
  if (notes.length !== 4) return null
  const degrees = [], durations = []
  for (const [i, n] of notes.entries()) {
    if (!Number.isInteger(n.pitch) || !(n.durationSteps > 0)) return null
    if (i > 0) {
      const prev = notes[i-1]
      if (prev.startStep + prev.durationSteps !== n.startStep) return null
      degrees.push(staffPosition(n, keyCtx) - staffPosition(prev, keyCtx))
    }
    durations.push(n.durationSteps)
  }
  return { degrees, durations, start: notes[0].startStep }
}

function matchesAnswer(source, reply, scale) {
  if (!source || !reply || reply.start <= source.start) return false
  const { numerator: a, denominator: b } = scale
  if (![a,b].every(x => Number.isSafeInteger(x) && x > 0)) return false
  return source.degrees.every((d,i) => d === reply.degrees[i]) &&
    source.durations.every((v,i) => v * a === reply.durations[i] * b)
}
```

**Aufrufervertrag.** Nur aktive, unterschiedliche `voice`-IDs zulassen. Das vollständige Zielmotiv muss im gewünschten Fenster liegen, die Quelle muss unverändert sein. Positionen vorher mit `lockSteps` in dasselbe Raster bringen. Bei gemischter expliziter und errechneter Schreibweise den vorhandenen Tonartkontext nutzen und einen Test für B und H ergänzen. Die diatonische Form kann sich trotz anderer Halbtonabstände entsprechen. Bei einer ausdrücklich intervallgetreuen Antwort auch die Halbtonabstände verlangen.

### Wie eine Antwort entsteht

1. **Nur beobachten.** Für vollständig berechnete Partituren gleitende Fenster aus vier Noten anderer Stimmen prüfen. Gleiche Richtung allein genügt nicht. Bei automatisch gewählten Motiven gleichförmige Tonwiederholungen und bloße Skalen mit einheitlichen Werten nicht hervorheben. Eine ausdrücklich gewählte Skala des Benutzers bleibt zulässig.
2. **Lokale Suche.** Die Zielstimme an einer freigegebenen Stelle aus den zulässigen Figuren neu aufbauen. Für das erste Beispiel in B02 reicht eine kleine Nachbarschaft mit zwei vertauschten Vierteln. Dabei die Tonhöhe samt gültiger Schreibweise behandeln. Nicht blind ein altes `spelling` auf eine neue MIDI-Höhe übernehmen. Bei einer Bindung nie nur den sichtbaren Teil austauschen.
3. **Vorausschau.** Für vier Töne über mehrere Takte pro Suchzustand nur den passenden Präfix, den letzten Einsatz und den erwarteten Abstand weiterreichen. Bei Pausen abbrechen. Bei einem neuen möglichen Anfang auch überlappende Präfixe berücksichtigen. Keine unbeschränkte Kopie der Notengeschichte im Cache.
4. **Übergang.** Einen Takt vor und mindestens einen Takt nach dem Ziel mitprüfen. Bei längeren Bindungen bis zur tatsächlichen Auflösung gehen. Am Ende immer die ganze Partitur validieren. Gleiche Kontur plus unvorbereiteter Absprung gleich nach dem Zitat ist eine schlechte Antwort.
5. **Auswahl.** Pro Ziel und Phrase höchstens eine Bestätigung. Nach dem Wiedererkennen darf die Stimme frei weiterlaufen. §32 bleibt vollständig wirksam. Zusätzliche Wiederholungen erhöhen den Erfolg nicht.

**Pseudocode M4** für eine lokale Variante.

```text
für jedes zulässige Einsatzfenster innerhalb der Auswahl
    bestimme mögliche Anfangstöne aus Tonart, Umfang und aktueller Harmonie
    behalte eine mögliche freie Fortsetzung als Vergleich
    für jeden Anfangston und jede passende Figur
        füge nur ungeschützte Ereignisse der Zielstimme neu ein
        prüfe Rhythmus, echte Spannen und unveränderte Umgebung
        prüfe Quelle, festgelegte Stimme und alle Fixierungen
        berechne den vollständigen Bericht V1
        verwerfe unzulässige Vergleichsversionen gemäß S01
        erkenne Antwort samt Zeitfenster erneut am fertigen Notentext
        speichere höchstens einen Treffer pro musikalisch eigener Fortsetzung
```

**Hörbare Erklärung.** „Der Sopran greift in Takt 3 die ersten vier Töne des Basses auf. Die Ganzen werden zu Vierteln.“ Darunter „Bass und Sopran hören“, „Alle hören“, „Übernehmen“. Bei einer Teilübereinstimmung „Ähnliche Kontur“ und die abweichende Stelle zeigen. Bei fehlendem Treffer „In diesem Takt passt keine geprüfte Antwort. Auch Takt 4 einbeziehen?“ Die Erweiterung erfolgt nur nach einer Auswahl.

**Risiken.** Ein vierstimmiger Satz kann zufällige Treffer enthalten. Melodische Erkennbarkeit mit verdeckten Hörtests prüfen. Ein Motiv darf weder ein falsches Vorzeichen noch ein neues Rot aufwiegen. Eine Antwort ist kein neuer Validatorbefund. Für eine erste Gegenprobe müssen B02-A und B02-B als unterschiedliche Lesarten erkannt werden, und die parallelen Quinten der zweiten Tauschprobe müssen die Variante ausschließen.

<a id="m03"></a>
## M03 · Bewegung weitergeben und Vorhalte bis zum Ende hören

**Priorität P1.** Ein zweiter musikalischer Wunsch lautet „Hier soll der Alt die Bewegung übernehmen“. Bei einer starren Spezies kann ein solcher Wechsel nur über melodische Aktivität, Richtung und Register erfolgen. Bei Spezies 5 kann zusätzlich der Rhythmus wechseln. Eine vorgeschriebene isorhythmische Begleitung behält ihre gemeinsamen Einsätze.

### Rhythmus und Rollen

**IST.** `entryPlan.js:14–48` verteilt die Einsätze nach Rolle und einer Priorität von Stimmen. `musicality.js:967–1001` bewertet versetzte Neuansätze und ähnliche Masken. Ein gleichbleibendes Verhältnis „Sopran bewegt sich immer, Tenor hält immer“ kann einen hohen Versatz erzielen und trotzdem auf Dauer eintönig werden.

**VORSCHLAG.** Innerhalb einer Phrase in kurzen überlappenden Fenstern erfassen, *wer* sich bewegt. Vorgabe und geschützte Ereignisse zählen für die hörbare Umgebung. Nur frei veränderbare Stimmen erhalten einen Auftrag. Eine Stimme mit langen Werten kann die melodische Führung durch einen markanten Zielton übernehmen. Daher ist Bewegungsdichte lediglich ein Indiz.

**Baustein M5.** Im ersten Versuch nur als Diagnose in der Auswertung. `start` und `end` sind vorher begrenzte, rastergenaue Schritte.

```js
// M5
function voiceActivity(piece, id, start, end) {
  const track = piece.voices[id]
  const q = piece.stepsPerQuarter ?? 1
  let attacks = 0, changes = 0, sounding = 0
  for (let s = start; s < end; s++) {
    const at = track.atStep[s]
    if (!at) continue
    sounding++
    if (!at.isOnset) continue
    attacks++
    const prev = track.atStep[s-1]
    if (prev && prev.pitch !== at.pitch) changes++
  }
  return {
    id, attacks, changes,
    soundingQuarters: sounding / q,
    changesPerQuarter: sounding ? changes * q / sounding : null
  }
}
```

Vergleichen, ob die bewegte Stimme über eine Strecke wechselt. Sehr kurze Einsätze und Gleichstand als unbekannt behandeln. Ein bewusst zusammengeführtes Ende aus der Bewertung für Durchhörbarkeit im Inneren herausnehmen. **Keine Pflicht zum Wechsel alle zwei Takte.** Als erste A/B-Probe zwei bewegliche Stimmen in Spezies 5 verwenden. Bei ausschließlich festen Rhythmen den Wunsch als „Melodischen Schwerpunkt verlagern“ erklären. Erst nach ausdrücklicher Änderung der Besetzung darf der Solver eine andere Spezies verwenden.

### Eine Reibung hat einen zeitlichen Verlauf

**IST.** `validator/nct.js:11–18,177–185,227–237,499–581` trennt vorbereiteten Ton, `susStep` und `resSpanIndex`. `solver/ear.js:55–134` gewichtet Dauer, Exposition und Klang. `solver/texture.js` erfasst weitere Überlagerungen. Eine pauschale Belohnung jeder Dissonanz würde diese Differenzierung beschädigen.

**Baustein M6.** Festgestellte Vorhalte bündeln, damit eine Erklärung vom Beginn der Vorbereitung bis nach dem Auflösungston reicht. Benötigt `timeBounds` aus `theory/meter.js`. Ein Treffer ist zunächst ein klassifiziertes Ereignis. Die Vollprüfung entscheidet über seine Zulässigkeit.

```js
// M6
function suspensionWindows(piece, reference) {
  const bounds = timeBounds(piece)
  const q = piece.stepsPerQuarter ?? 1
  const windows = []
  for (const id of piece.activeVoiceIds) {
    const notes = piece.voices[id].notes
    const labels = reference.nctMap.get(id) ?? []
    for (const [i, info] of labels.entries()) {
      if (info?.type !== 'suspension' || !info.isDissonantSuspension) continue
      const prep = notes[i], res = notes[info.resSpanIndex]
      if (!prep || !res || !(prep.startStep < info.susStep &&
                             info.susStep < res.startStep)) continue
      windows.push({
        voice: id, friction: info.susStep, resolution: res.startStep,
        from: Math.max(bounds.start, prep.startStep - q),
        until: Math.min(bounds.end, res.endStep + q)
      })
    }
  }
  return windows
}
```

**Anwendung.** Bei „Vorhalt zum Schluss“ die zulässigen Lösungen in zwei Gruppen sortieren. Mindestens eine Stimme mit geeigneter Rolle trägt eine echte vorbereitete Reibung in die Zielwendung oder der Satz schließt ohne sie. Erst Zustand und Richtung der Auflösung sowie den zeitgleichen Bass prüfen. Bei verzierten Auflösungen dem gespeicherten Index folgen. Eine Vorhaltskette kann reizvoll sein, ein gleiches Muster über jeden Takt ist kein Qualitätsgewinn. Zunächst beide Fassungen zum Hören anbieten. Schweigt die passende Stimme oder ist sie geschützt, eine Erklärung geben.

**Klangprüfung ohne doppelte Strafe.** Für dasselbe Stimmenpaar und dieselben klingenden Spannen die Reibung einmal mit Dauer protokollieren. Wechselt die Bassfunktion oder der harmonische Kontext, darf die Klassifikation wechseln. Die zulässigen Doppeldurchgänge aus §67 erhalten einen positiven Gegenfall. Bei überlagerten Wechselnoten aus `KLANGPRUEFUNG.md` bleibt das gehaltene A gegen das hinzutretende H ein eigener Hörfall. Die Erläuterung ist eine Projektnotiz, die Regelprüfung bleibt bei Artinfuser. Prüfen, ob ein Phänomen bereits in `earCost`, `textureIssues`, NCT-Bewertung oder dem Regelbericht vorkommt. Keinen weiteren Summanden ohne isolierten Vergleich einführen.

**HÖRFRAGE.** Liegt die stärkste Reibung dort, wo sie sich hörbar auflöst? Lässt die auflösende Stimme den folgenden Einsatz durch? Die Aufnahme für den Test beginnt vor der Vorbereitung. Zusätzlich nur das fragliche Paar, danach das vollständige Ensemble hören. Bei der freien Melodie zunächst ausschließlich diagnostisch arbeiten, weil dort bislang eigene Gewichte gelten.

<a id="s01"></a>
## S01 · Aus einer Suche mehrere hörbar verschiedene Fassungen gewinnen

**Priorität P0 für das Sammeln, P1 für die Auswahl.** A bleibt die vollständig bearbeitete heutige Endfassung oder die geöffnete Partitur. B und C erscheinen nur auf Wunsch. Zunächst genügt A/B. C benötigt eine zweite eigenständige Idee. Beispielhafte Beschriftungen sind „Sopran antwortet in T. 3“ und „Alt hält über T. 9 hinaus“. Jede Beschriftung muss sich an den fertigen Noten belegen lassen.

### Einen konkreten Fehler vor dem Sammeln beseitigen

**MESSUNG.** `solver/profileSearch.js:28–38` erhält Ergebnis, Stück, Musikkosten, Transposition und Stufe. Die Weiterleitung in Zeile 31 enthält nur die Bewertung. `solver/recompose.js:174–177,203–212` erwartet als zweites Argument das Stück und überspringt eine leere Übergabe. Das abschließende Ergebnis ist weiterhin verfügbar. Zwischenvorschläge gehen verloren.

Mit `[60,64,62,60]`, `{0:'cantus',3:'sp2'}`, C-Dur, `fast` und dem Profil aus `app/tests/test-checker.mjs:175–177` erhielten ohne Profil 6 von 6 Rückrufen ein Stück, mit Profil 0 von 131. Der Test soll Vollständigkeit prüfen. Die konkrete Anzahl ist kein stabiler Vertrag.

**Integration S1** in `searchWithProfile` innerhalb von `consider`. Zunächst einen Test mit und ohne Profil hinzufügen.

```diff
-    input.onCandidate?.(validation);
+    input.onCandidate?.(validation, piece, music, shift, tier, reference);
```

**Risiko.** Die Neukomposition könnte durch die zusätzliche Vollprüfung hunderter Zwischenstände langsamer werden und in zeitabhängigen Läufen andere Lösungen finden. Vor `combineScores` billige exakte Duplikate erkennen. Eine begrenzte Vorauswahl je Herkunft behalten. Die endgültige Spende des besten Ergebnisses unabhängig davon verarbeiten. Bei der Vorfilterung Noten, Lage, Schreibweise und harmonische Informationen unterscheiden. Für das spätere Hören gelten gröbere Kriterien.

### Wo Endfassungen abgegriffen werden

| Pfad | Sammelpunkt | Zu vermeiden |
|---|---|---|
| Cantus | `solver.js:624–668` nach `polishWithLNS` je bearbeitetem Kandidaten. Zusätzlich A nach `repairScore` in Zeilen 112–127 übernehmen. | Vorabmeldungen aus Zeilen 370 und 420 als versandfertig behandeln. |
| Feste Melodie | Die besten abgeschlossenen Endzustände unterschiedlicher Harmoniepläne in `fixedMelody.js:145–205` gesondert nachbearbeiten. | `onCandidate` global setzen. Das schaltet u. a. den Helferpfad bei Zeile 530 aus. |
| Spezies 5 | In `speciesFive.js:107–142` nach `polishVoiceLeading`, auch bei alternativen Grundlagen. | Die frühe Meldung bei Zeile 90 oder die Grundlage selbst ausgeben. |
| Persönliches Profil | `profileSearch.js` nach den lokalen Änderungen und vor der abschließenden Auswahl. | Befunde aus unterschiedlichen Referenzmodi vermischen. |
| Bestehender Satz | Geprüfte Alternativen aus `recompose.js:251–268`, nach abschließender Politur und Fixierungsprüfung. | Automatisch schlechteste noch erlaubte Ausweichlösung übernehmen. |

Ein **laufbezogener Sammler** gehört in den koordinierenden Worker oder die entsprechende Hauptthread-Ausführung. Als Startversuch höchstens zwei Vorstufen je musikalischer Familie und insgesamt acht behalten. Das sind zu messende Speichergrenzen. Nur vollständige, unveränderliche Zustände oder neu aufgebaute Kopien halten. `buildPiece` versieht Harmonien mit Indizes. Geteilte veränderliche Harmonieobjekte vor Neuaufbau kopieren.

### Vergleich in drei Schritten

1. **Gleiche Aufgabe sicherstellen.** Auftragsrevision, effektiver Umfang, Modus, Tonika, Ficta, Besetzung, Rollen, Takt, Auftakt, Schluss, erlaubter Harmonierhythmus und effektive Transposition der Vorgabe vergleichen. Die gehaltene Vorgabe einschließlich Pausen und Schreibweise über die volle spielbare Dauer zusätzlich als Schutzbereich prüfen. `assertLocks(A, B, locks)` muss für vorhandene Fixierungen und den unangetasteten Bereich bestehen. Bei Fehler nur die betroffene Alternative verwerfen und den Grund erfassen.
2. **Gleiche Aussage über Qualität sicherstellen.** Mit V1 vollständig prüfen. In der ersten Ausbaustufe für einen referenzfehlerfreien Hörvergleich null Rot, keine zusätzlichen Stilausnahmen, keine höheren Gelbkosten oder mehr gelbe Befunde und keine stärkeren Überlagerungen zulassen. Auch die vom Benutzer höher gewichteten persönlichen Befunde berücksichtigen. Dies ist eine Auswahl für fertige Alternativen. Gelbe Befunde bleiben in der Suche weich. Reparatur und Ergänzung lückenhafter Fremdsätze behalten ihre eigene Vergleichslogik.
3. **Einen hörbaren Unterschied nachweisen.** Exakte Klangduplikate entfernen. Danach Unterschiede in Rhythmusverlauf, melodischer Antwort, tragender Stimme, Stimmführung am Schluss und Bassbewegung bestimmen. Bei einer lokalen Aufgabe darf ein einziger charakteristischer Ton genügen. Beim ganzen Satz soll B eine andere Verlaufsidee haben. C muss sich von A und B unterscheiden.

**Baustein S2** nach der Prüfung auf gleiche Aufgabe. `lockWindow` kommt aus `theory/locks.js`. Die Signatur erkennt für diesen Zweck auch Gleichheit zwischen Viertel- und Achtelraster. Die getrennte Prüfung auf Notenschreibweise und Harmonie bleibt nötig.

```js
// S2
function soundKey(piece) {
  return JSON.stringify(piece.activeVoiceIds.map(id => [
    id, piece.voices[id].notes.map(n => {
      const t = lockWindow(piece, id, n.startStep, n.endStep)
      return [t.start, t.end, n.pitch]
    })
  ]))
}

function comparableFinal(base, other) {
  for (const key of ['reference', 'personal']) {
    const x = base[key], y = other[key]
    if (y.aborted || y.redCount !== 0 || y.yellowCount > x.yellowCount ||
        y.yellowCost > x.yellowCost ||
        (y.styleExceptions?.length ?? 0) > (x.styleExceptions?.length ?? 0)) {
      return false
    }
  }
  return other.overlapCount <= base.overlapCount &&
         other.overlap <= base.overlap &&
         soundKey(other.piece) !== soundKey(base.piece)
}
```

**Grenze.** S2 allein berechtigt nicht zur Übernahme. Auch bei gleichen Summen können neue Befunde an anderen Stellen auftreten. Differenz der Tupel `[ruleId ?? code, Stimmen, Position in Achteln, Schwere]` anzeigen. Bei einem absoluten Benutzerausschluss die betreffende Stelle gezielt prüfen. Eine Fassung mit anderer musikalischer Wertung nur „Alternative“ nennen. Die Bezeichnung „Verbesserung“ bleibt den bestehenden strengeren Vergleichen vorbehalten.

**Pseudocode S3 · Auswahl ohne Zufall.**

```text
ausgewählt = [A]
solange weniger als drei Fassungen ausgewählt sind
    entferne Klangduplikate aller bereits ausgewählten Fassungen
    behalte nur Kandidaten mit erfülltem Auftrag und bestandener Prüfung S2 gegen A
    für jeden Kandidaten
        ermittle seine kleinste musikalische Distanz zu den gewählten Fassungen
        belege mindestens einen Unterschied mit Stimme, Zeitpunkt und Noten
    wenn kein belegter Unterschied übrig ist, beende die Auswahl
    wähle zuerst nach Treffer des konkreten Wunsches, dann nach Distanz
    löse Gleichstand über vorhandene Qualitätsordnung und stabile Signatur auf
```

**Distanzvorschlag.** Vergleiche je frei bearbeitbarer Stimme die zeitlich ausgerichteten Mengen der Neuansätze sowie der diatonischen Bewegungen mit Position. Pro Menge `1 − |Schnittmenge| / |Vereinigung|`, bei zwei leeren Mengen keine Aussage. Dazu Unterschiede der Schlussbewegung und der Antwortstelle nur bei tatsächlich vorliegenden Merkmalen. Erst pro Stimme mitteln, dann über Stimmen, damit viele Achtel im Sopran den Bass nicht verdrängen. Unterschiedliche Akkordetiketten allein zählen nie. Als Gegenprobe ein exaktes Duplikat mit anderer Akkordbezeichnung, einen einzigen belanglosen Durchgang und den Tausch aus B02 bewerten. Eine Belohnung bloßer Entfernung kann zu Exzentrik führen. Daher Distanz ausschließlich innerhalb vorgeprüfter, musikalisch erklärbarer Optionen verwenden.

<a id="s02"></a>
## S02 · Musikalische Ziele in die Suchstufen einbauen

**Priorität P2.** Erst beginnen, wenn die passive Auswertung aus S01 zeigt, welche erwünschten Varianten bereits existieren. So bleiben die Wirkungen einer besseren Auswahl und einer veränderten Erzeugung messbar.

### Etappe A · Plan je Auftrag

Ein kleiner, serialisierbarer Plan enthält das Fenster aus M1, die bestätigten Phrasenpunkte, zulässige Zielstimmen und eine begrenzte Menge von Fortsetzungen. Der bisherige Weg ohne Plan bleibt vollständig vorhanden. Bei Konflikten mit Fixierungen, Rolle oder Umfang die Ursache melden. Keine versteckte Änderung von Stimmumfang, Ficta, Besetzung oder Oktave.

**Integration S4** in `solver/solver.js`. Ein zusätzliches Feld `intentPlan = null` in den destrukturierten Optionen von `solveBase`, `solveFloridForSkeleton` sowie beiden Sonderpfaden definieren. Sowohl im lokalen Aufruf um Zeile 351 als auch im Task um Zeile 396 mitsenden und in `runElaborateSkeletonTask` um Zeile 3305 wieder einlesen. Nur Daten über die Workergrenze geben.

```js
// S4 · Ausschnitt aus der Rekonstruktion einer Hilfsaufgabe
const plan = task.intentPlan ?? null
const guide = plan ? { ...plan, targetVoice: plan.target.voice } : null
// Beim Aufruf von solveFloridForSkeleton ergänzen
// intentPlan: guide,
```

S4 illustriert den Antwortplan. Für weitere Absichten einen nach `intent` unterscheidbaren Typ mit eigener Prüfung anlegen. Ein reiner Schlusswunsch braucht kein Quellmotiv. Stets denselben Plan im lokalen und im Worker-Pfad interpretieren. Die Vorschau darf ihn nicht mutieren.

### Etappe B · Gerüst und Figuren

- **Gerüst.** `skeleton.js:170,215–217,258,1942` behält unter anderem verschiedene Harmonieanfänge. Eine weitere Präferenz darf solche Familien nicht verdrängen. Beim gleichen Schlussakkord zwei verschiedene Annäherungen oder verschiedene Träger der Auflösung erhalten. Ein bereits festgelegter Bass und eine nicht erreichbare Innentonlage müssen früh erkannt werden. Die Wunschform ist eine weiche Führung.
- **Figuren.** `figures.js:53–71` verwendet einen Cache. Kontextabhängige Kosten eines Motivs erst nach `histRes.ok` in `solver.js:926–942` an der Auswahl berechnen. `fig` bleibt unverändert. Die Rolle der anderen Stimmen erst nach `checkAndScoreMeasureCoupling` beurteilen.
- **Ausdünnung.** Bei der Auswahl der besten Teilverläufe in `pruneSkeletonBeam` die Vielfalt harmonischer Präfixe erhalten. In `pruneFloridBeam` zurückgestellte Verläufe wieder nachfüllen. Die Kontingente für auf- und absteigende Annäherung in den Außenstimmen bei `solver.js:947ff.` bleiben erhalten. Bei einem ausdrücklichen Versuch in anderer Oktave `allowOctaveSwitch = false` belassen, siehe `solver.js:528–531`.

**Integration S5** für den kleinen Fall einer vollständigen Viertelfigur innerhalb eines Takts. `intentPlan` enthält hier zusätzlich `sourceShape`, `fromStep` und `untilStep`, einmalig auf das Raster der Cantus-Suche umgerechnet. Das Quellmotiv ist vorab als unveränderlich geprüft. `guideWeight` ist ein experimenteller Parameter mit Ausgangswert 0.

```js
// S5 · innerhalb der Schleife nach "if (!histRes.ok) continue"
let answerGuide = 0
if (intentPlan?.intent === 'answer' && vId === intentPlan.target.voice &&
    fig.spans.length === 4 && fig.spans[0].startStep >= intentPlan.fromStep) {
  const last = fig.spans[3]
  if (last.startStep + last.durationSteps <= intentPlan.untilStep) {
    const shape = fourNoteShape(fig.spans, keyCtx)
    if (matchesAnswer(intentPlan.sourceShape, shape, intentPlan.durationScale)) {
      answerGuide = -guideWeight
    }
  }
}
// In choices.push den Wert des bestehenden Feldes so bilden
const histDeltaCost =
  histRes.cost + fig.localCost + guideBonus + nonRootFinalPen + answerGuide
```

Die letzten beiden vorhandenen lokalen Variablen müssen an dieser Stelle bereits definiert sein. Den letzten Ausdruck anstelle des bisherigen Feldwerts einsetzen. Dieser Versuch betrifft einen einzigen Takt. Für taktübergreifende Antworten den Präfix aus M02 im Suchzustand weitergeben. Bei mehreren Treffern erst am fertigen Satz genau eine Erfüllung pro Auftrag feststellen. Die Suchhilfe geht nicht erneut als Punktgewinn in V1 ein.

### Etappe C · Unterschiedliche Generierungswege

| Pfad | Eingriff | Fehlerbild und Schutz |
|---|---|---|
| `fixedMelody.js`, `melodyHarmony.js` | Bestehende Harmoniepläne und Vorausschau behalten. Innerhalb erreichbarer Pläne verschiedene Rollen der Begleitstimmen bis zur nächsten bestätigten Phrasengrenze erproben. | Eine Melodie mit Auftakt wird verschoben oder ihr Rhythmus geändert. Die gesamte Vorgabe per zeitnormalisiertem Vergleich sichern. |
| `speciesFive.js:258,341` | Zulässige Rhythmusfolgen für je eine Phrase nach Vorbereitung, Bewegung und Entspannung gruppieren. Erst in einer Stimme versuchen, danach ein Paar koordinieren. | „Florid“ wird zu möglichst vielen kurzen Werten. Pro Rollenwechsel nur einen Erfolg, Bindungen und Auflösungsraum vor jedem Umbau prüfen. |
| `repair.js:152` | „Satz verbessern“ mit gleichem Rhythmus belassen. Lokale Motivvarianten als eigene Aktion anbieten. | Ästhetische Variante umgeht die Sicherungen von `improves`. Gemeinsame Vollprüfung, getrennter Übernahmeweg. |
| `composeAround.js:761`, `recompose.js:148` | Neue Abschnitte nur an zulässigen Schnittstellen einsetzen. Für Phrasenübergänge eine überlappende Umgebung mitprüfen. | Neue Parallelen, übersehene Auflösungen und überschrittene Stimmgrenzen nach dem Zusammenfügen. Vollprüfung nach jeder letzten Änderung und `assertLocks` vor Übergabe. |

### Budget, Abbruch und Rückweg

Die erste Fassung darf nicht auf die zusätzlichen Ideen warten. Nur auf „Weitere Fassung“ einen eigenen, abbrechbaren Auftrag auslösen. Bei lokaler Auswahl zuerst im Ziel suchen, dann gegebenenfalls ein größeres Fenster anbieten. Suchbreite und Anzahl der Familien getrennt messen. Kein unbeschränkt wachsender Kandidatenspeicher. Zwischen teuren Gruppen `shouldCancel` prüfen, auf dem Hauptthread die Ereignisschleife freigeben. Ergebnisse bei identischer Kostenordnung nach stabiler Signatur ordnen. Die Fertigstellungsreihenfolge von Helfern darf ein Unentschieden nicht entscheiden.

**Abnahme.** Ohne Auftrag und mit deaktivierter Erweiterung die alte Auswahl reproduzieren. Mit Plan null neue Referenz-Rots in angebotenen fehlerfreien Varianten. Die gewünschte Wendung muss nach Politur und Reparatur noch nachweisbar sein. Verliert sie sich dabei, die Fassung neu beschriften oder aussortieren. Bei Abbruch bleibt A vollständig spielbar.

<a id="u01"></a>
## U01 · Die Bedienung beginnt bei einer klaren Partitur

**Priorität P0.** Wer bereits einen guten Takt geschrieben hat, muss jederzeit wissen, ob ein Klick eine Vorgabe verändert, eine Alternative vorhört oder die Partitur ersetzt. Der größte Gewinn entsteht durch die Trennung dieser Zustände.

### Ein konkreter Weg vom Start zur eigenen Fassung

1. Nach dem leicht schließbaren Startfenster liegt die bereits geladene Vorlage vor mir. „Vorlage wählen“, „Selbst schreiben“ und „Datei öffnen“ sind direkt am Cantus erreichbar. Ich kann die Vorgabe sofort hören.
2. Unter der Vorgabe steht die wirksame Besetzung in einer Zeile, etwa „Sopran führt · Alt in Halben · Tenor in Vierteln · Bass in Ganzen“. Die bestehenden Speziesbezeichnungen bleiben in der Detailansicht sichtbar. Bei 3/4 die vorhandenen metrumspezifischen Rollentexte aus `ui/i18n.js` verwenden.
3. „Kontrapunkt berechnen“ startet mit den sichtbaren Einstellungen. Die Suchphase heißt etwa „Stimmen ausarbeiten“. Fortschritt und Abbruch bleiben an derselben Stelle. Zwischenstände sind mit „Vorschau“ bezeichnet und können den letzten gespeicherten Satz nicht überschreiben.
4. Sobald der Satz fertig ist, bekommt die Partitur den meisten Raum. Die Vorgabe lässt sich auf eine Zeile zusammenfassen. Maskierte Funktionen werden durch „Vorgabe bearbeiten“ und „Besetzung“ wieder zugänglich. Eine Änderung oben markiert die Partitur unten mit „Basiert auf der früheren Vorgabe“.
5. Auswahl eines Taktes oder Motivs bringt daneben „Stelle hören“, „Fixieren“, „Antwort suchen“ und bei Bedarf „Warum?“ hervor. Ohne Auswahl stehen Wiedergabe, Bearbeitung und Export bereit. Das Regelwerk bleibt über die bestehende Kopfzeile erreichbar.

**Strukturskizze für den Arbeitszustand auf dem Desktop.** Die Beschriftungen sind Vorschläge. Der gezeichnete Takt ist ein Platzhalter für die bestehende Notengrafik.

```text
Kontrapunkt                               Regeln     Kaffee     DE / EN
────────────────────────────────────────────────────────────────────────
Vorgabe    D dorisch · 11 Takte · Bass       Anhören    Bearbeiten
Besetzung  Drei Stimmen · 4/4                Details     Neu berechnen
────────────────────────────────────────────────────────────────────────
Partitur     Abspielen   Pause   Stopp     96 BPM    Mischer    Export
Fassung      A Original     B Antwort im Sopran       Unterschiede

Sopran     ────────────────── [ C  E  D  C ] ───────────────────────────
Tenor      ────────────────── [ G     G    ] ───────────────────────────
Bass       ─ D ───── F ────── [ E          ] ─ D ───────────────────────

T. 3 · Sopran antwortet auf den Bass in Vierteln
Stelle hören    Nur Sopran + Bass    Schleife    Übernehmen    Verwerfen
Befunde         Referenz    Mein Profil    Klangstellen
```

**Kleine Bildschirme.** Vorgabe und Besetzung aufklappbar, Wiedergabe und „Zur Auswahl“ in einer schmalen erreichbaren Zeile. Besetzung, Mischer und Details nacheinander öffnen. Die Partitur erhält die volle Breite mit sinnvollem Umbruch. Nur das Notenfeld darf bei großer Zoomstufe horizontal verschiebbar sein. Bei geöffneter Tastatur darf die aktive Note nicht hinter der Werkzeugleiste verschwinden.

### Vier konkrete Fehlerquellen

| IST | Änderung | Gegenprobe |
|---|---|---|
| `ui/main.js:283–295,552–570,990` lässt nicht angewendeten Text und eine veränderte grafische Vorgabe nebeneinander bestehen. | Einen Textentwurf mit seiner grafischen Ausgangsrevision speichern. Bei Konflikt beide Vorschauen erhalten und „Text übernehmen“, „Noten behalten“ und „Zurück“ anbieten. | Text editieren, dann eine Note versetzen, anschließend hören und berechnen. Beide Aktionen verwenden dieselbe bestätigte Eingabe. Syntaxfehler erhalten den Text. |
| `applyPreset` um Zeile 310 kann bei `half-bars` und Bass `sp1` eine ganze Choralbesetzung wählen. | „Passende Besetzung übernehmen“ neben dem Melodiewechsel anzeigen. Eigene Rollen und Umfänge behalten, bis der Vorschlag übernommen ist. Bei Erststart ohne eigene Änderungen bleibt eine passende Vorbelegung möglich. | Eigenen Alt auf Spezies 4 setzen, Liedvorlage wählen, ablehnen und rückgängig machen. |
| `refreshSketch` und `currentRunId` um Zeilen 1230 und 1498–1577 unterscheiden laufende Jobs, aber nicht jede neue Eingabe während desselben Jobs. | Eingaberevision je semantischer Änderung erhöhen. Sofort abbrechen oder separat als frühere Fassung anbieten. Auch vorgemerkte Vorschaubilder prüfen. | Langsame Suche, neue Tonika, verspätete Antwort des Workers. Keine alte Fassung tritt an die Stelle der neuen Eingabe. |
| `app/index.html:621–639` bietet tiefe Suche und Livevorschau. Die erste Notenausgabe kann mit dem fertigen Ergebnis verwechselt werden. | „Erste Fassung“ und „Weitere Fassung suchen“ getrennt anbieten. Erst nach Zeitmessung entscheiden, ob die Voreinstellung `deep` geändert werden soll. | Vergleich mit der aktuellen Vorgabe in 2/3/4/5 Stimmen. Auf schwachen Geräten bleibt Abbruch erreichbar. |

**Integration U1** in `ui/main.js`. Ein Revisionszähler wird an den gemeinsamen Änderungsstellen erhöht. Die vorhandenen Abbruchfunktionen bleiben für Bereinigung und Neustart des Workers zuständig.

```js
// U1
let inputRevision = 0
let solveStamp = null

function inputChanged() {
  inputRevision++
  if (isSolving) cancelSolve()
}

function isCurrentSolve(runId) {
  return isSolving && runId === currentRunId &&
    solveStamp?.runId === runId && solveStamp.revision === inputRevision
}

// In startSolve, unmittelbar nach const runId = currentRunId
// solveStamp = { runId, revision: inputRevision }

// In handleWorkerMessage vor progress, preview, result und error
// if (!isCurrentSolve(msg.runId)) return

// Dieselbe Bedingung für runOnMainThread und verzögerte Vorschaubilder
// shouldCancel: () => !isCurrentSolve(runId) || cancelMainThread
```

**Einbindung.** Eingabe, Rollen, Takt, Tonart, Umfang, Transposition, Ficta, Harmonie, aktives Profil und neuer musikalischer Auftrag invalidieren die Suche. Für einen noch offenen Textentwurf vor dem Start klären, was gilt. BPM, Sprache, Zoom, Tabwechsel und Solo verändern die Kompositionsaufgabe nicht. Programmatische Neuformatierung beim Sprachwechsel darf `inputChanged` nicht auslösen. `cancelSolve` räumt das alte UI auf. Ein erkennbar veralteter Fehler darf den nächsten Job nicht beenden. Im eigenen Neukompositions-Worker die vorhandene `stale()`-Prüfung um den abgebildeten Auftrag ergänzen. Dort gibt es bisher ein anderes Nachrichtenformat.

<a id="u02"></a>
## U02 · Eine Stelle hören und eine Fassung bewusst übernehmen

**Priorität P0 · frühester eigenständiger Nutzen.** Noch bevor ein neuer Solver existiert, können Nutzer den vorhandenen Vorschlag einer Reparatur mit der ursprünglichen Stelle vergleichen.

### Vom Befund zum Hören

**IST.** `ui/scoreControls.js:96–118` spielt auffällige Paare ab einem Viertel vor dem Befund. `ui/main.js:724–761` bezieht sich dabei auf `lastResult`. `ui/audioPlayer.js:95–117,151–185,187–248` begrenzt den Anfang und spielt bis zum Stückende. Die Tabelle in `ui/main.js:1802–1854` und `ui/diagnostics.js:56,366` beherrscht bereits das Markieren.

**VORSCHLAG.** Derselbe Knopf „Stelle hören“ erscheint bei einer Auswahl, einem Regelbefund und einem Klanghinweis. Eine kurze Stelle beginnt einen Schlag vor der fraglichen Bewegung und endet einen Schlag nach dem Ziel. Ein Vorhalt verwendet M6. Bei einer motivischen Antwort kann das Fenster die ganze erste Äußerung und Antwort umfassen. „Nur beteiligte Stimmen“ ist ein temporärer Hörfilter. „Alle Stimmen“ stellt den bisherigen Mix wieder her. Keine Änderung der Noten oder der Exportdaten.

**Baustein U2** für `ui/audioPlayer.js`, mit `timeBounds` aus `theory/meter.js`. Die Untergrenze der Schleife wird getrennt von der aktuellen Abspielposition geführt.

```js
// U2
function playbackRange(piece, opts = {}) {
  const { start, end } = timeBounds(piece)
  const lo = Math.max(start, opts.rangeStart ?? start)
  const hi = Math.min(end, opts.endStep ?? end)
  const cursor = opts.startStep ?? lo
  if (![lo, hi, cursor].every(Number.isFinite) || hi <= lo) {
    throw new RangeError('Ungültiger Hörbereich')
  }
  return { lo, hi, position: cursor >= hi ? lo : Math.max(lo, cursor) }
}

function clippedNote(span, position, hi) {
  const a = Math.max(position, span.startStep)
  const b = Math.min(hi, span.endStep ?? span.startStep + span.durationSteps)
  return b > a ? { start: a, duration: b - a } : null
}
```

**Integration U3** innerhalb von `play`. Die erste Hälfte ersetzt die bisherige Bereichsberechnung. Den Schleifenkörper bei der vorhandenen Erzeugung von Oszillator und Hüllkurve fortführen.

```js
// U3
const { lo, hi, position } = playbackRange(piece, opts)
this.rangeStart = lo
this.totalSteps = hi
this.lastOpts = { onStepChange, onEnded, mutedVoices, getVoiceGain,
                  rangeStart: lo, endStep: hi }
const clampedStart = position

// Innerhalb der bestehenden Stimmschleife
for (const span of track.notes) {
  const clip = clippedNote(span, clampedStart, hi)
  if (!clip) continue
  const tStart = now + (clip.start - clampedStart) * this.secondsPerStep
  const duration = clip.duration * this.secondsPerStep
  const tEnd = tStart + duration
  // Vorhandene Hüllkurve auf diese Dauer begrenzen
}
```

- **Gleiche Stelle.** Das Ohr vergleicht denselben Zeitraum mit demselben Tempo und Pegel. `lockWindow` erzeugt den Vergleichsbereich. `lockSteps` übersetzt ihn je Fassung. Wenn die feinere Fassung einen halben Schritt im gröberen Raster erfordert, die Grenzen auf ein gemeinsames genau darstellbares Raster abbilden oder beide Wiedergabekopien in Achteln aufbauen. Kein unabhängiges Abrunden pro Fassung.
- **Pause und Sprung.** `pause`, `seek` und `resume` an beide Grenzen binden. Bei `seek` ans Ende bewusst zwischen Stoppen und Schleifenanfang entscheiden. `tick` an der tatsächlichen Audiodauer ausrichten, den Notencursor separat auf einen gültigen Schritt abbilden. Bei Klick auf Stopp alle geplanten Quellen und Schleifen abbrechen. Pro vollständigem Abspielvorgang maximal ein Endereignis.
- **Wechsel A/B.** Zuerst eine einfache Folge „A, kurze Pause, B“ anbieten. Ein Wechsel während des Hörens startet auf Wunsch am selben Fensteranfang. Kein hörbares Klicken beim Abschalten und keine doppelt laufenden Töne. Für eine spätere nahtlose Schleife die nächste Runde nach der Audio-Uhr vorplanen. `requestAnimationFrame` zeichnet nur den Cursor.
- **Tempo.** `ui/main.js:720–722` passt zunächst die Anzeige an. Bei laufendem Audio den Abspielpunkt über `AudioContext.currentTime` bestimmen und ab dort mit dem neuen Tempo planen. Die alte Planung ausblenden und freigeben. Bis dahin Änderungen eindeutig als „ab nächster Wiedergabe“ anzeigen.

### Eine Vorschau ist noch keine Bearbeitung

**IST.** `presentResult` in `ui/main.js:1772–1795` leert Historie, Auswahl, Mischerzustand und Filter für ein neues Werk. `search(full)` prüft in Zeilen 884–947 bereits auf veraltete Ergebnisse und ruft bei Erfolg `resultEditor.commitResult(next)` auf.

**VORSCHLAG.** An den beiden bisherigen Übernahmestellen die aktuelle Partitur und das geprüfte `next` in einem Vergleich halten. Für die Dauer des Vergleichs `lastResult` und die Historie unangetastet lassen. Nur Anzeige und Wiedergabe lesen die Vorschau. „Übernehmen“ wird einmalig zur Bearbeitung. „Verwerfen“ stellt Ansicht und Hörposition wieder her. Wer in der Vorschau editieren will, wählt zuerst die Fassung. Export bezieht sich eindeutig auf die übernommene Fassung oder hat eine gesondert bezeichnete Wahl.

**Integration U4** in der Nähe von `search(full)`. Die Funktion erwartet zwei bereits geprüfte Versionen desselben Stücks. Die Vorprüfung aus S01 bzw. die bestehende Annahmeprüfung der Reparatur bleibt davor.

```js
// U4
function stageComparison(base, next) {
  const revision = base.revision
  const profile = JSON.stringify(ruleMenu.current())
  const inputAtStart = inputRevision
  let open = true
  return {
    original: base, proposal: next,
    discard() { open = false },
    accept() {
      if (!open || isSolving || activeSearch || lastResult !== base ||
          lastResult.revision !== revision || inputRevision !== inputAtStart ||
          JSON.stringify(ruleMenu.current()) !== profile) return false
      assertLocks(base.piece, next.piece, base.locks)
      open = false
      player.stop()
      resultEditor.commitResult(next)
      return true
    }
  }
}
```

Für einen stabilen Profilvergleich die Schlüssel des normalisierten Profils vor dem Serialisieren sortieren, wenn die Reihenfolge variieren kann. Eine unveränderliche Kopie der Fixierungen zum Auftragsstart halten. Bei einem Fehler in `assertLocks` die ursprüngliche Fassung erhalten, eine verständliche Meldung zeigen und die betroffene Variante aus der Auswahl nehmen. Schaltflächen erst nach der Bereinigung von `activeSearch` aktivieren. Wenn mehrere Fassungen verfügbar sind, macht jede Übernahme die übrigen noch offenen Aufträge ungültig.

### Tastaturkorrektur mit kleiner Reichweite

`ui/resultEditor.js:688–689` kehrt während der Wiedergabe früh zurück. Die Leertaste in Zeile 753 erreicht dann den in `ui/main.js:862–865` bereits vorgesehenen Pausenzweig nicht. Den Leertastenfall vor die Wiedergabesperre setzen und den alten Zweig entfernen. Keine Eingabefelder oder fokussierten Unterelemente abfangen.

```js
// U5 · Anfang des vorhandenen keydown-Handlers
if (!drawer.classList.contains('open') || activeVoiceId == null) return
if (event.key === ' ') {
  if (event.target !== container || event.altKey || event.metaKey ||
      event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  if (!event.repeat) onTogglePlay?.()
  return
}
if (isPlaying()) return
```

**Abnahme.** 3/4 mit Auftakt, gehaltene Note am linken Rand, verkürzter Schluss rechts, Pause, Tempoänderung, Wechsel, Schleife, Stopp. Danach exakt ein Undo-Schritt für „Übernehmen“ und keiner für beliebig viele Hörvergleiche. „Verwerfen“ lässt Noten, Profile, Mix, sichtbare Befundarten, Cursor und Export unverändert. Dieselben Fälle mit Maus, Touch und Tastatur prüfen.

<a id="u03"></a>
## U03 · Import, Weiterarbeit, Export und Zugänglichkeit

**Priorität P1 für Import und verlässliche Bearbeitung, P2 für eine Projektdatei.**

### Import als musikalische Entscheidung

`ui/main.js:606–670` fragt bei vielen Spuren per `prompt` nach Nummern. Stattdessen einen kleinen Dialog mit Name, Umfang, ersten Takten, Zahl der Ereignisse, Vorhörknopf und vermuteter Stimme zeigen. Eine Spur als Vorgabe oder zwei bis fünf zum Prüfen wählen. Bei sechs Spuren die Auswahlgrenze erklären und eine bereits gewählte Spur leicht austauschbar machen. Keine still verworfene Stimme. Für ungeeignete Taktarten und nicht genau darstellbare Dauern eine Vorschau der Abweichung anbieten.

`io/musicxmlImport.js:612–660,681–726,794` und `io/timedImport.js` liefern Material und Hinweise. Zuordnungswerkzeuge aus `ui/scoreControls.js:35–94` wiederverwenden. Vor dem Austausch des alten Satzes Tonartvorschlag, Auftakt, verkürzten Schluss, getrennte Stimmen, harmonische Unsicherheiten und Rasterrundung kompakt zeigen. **Abbrechen** erhält die vorherige Partitur, ihre Fixierungen, Auswahl und Wiedergabeposition. Bei zwei schnellen Dateiauswahlen nur die letzte Antwort anwenden.

### Projektdatei für die nächste Probe

MusicXML und MIDI bleiben Austauschformate. Für die spätere Weiterarbeit eine lokale, versionierte Projektdatei ergänzen. Das heutige JSON-Regelprofil bleibt als eigener Dateityp erhalten. Eine Projektdatei darf das persönliche Standardprofil erst nach einer bewussten Entscheidung ersetzen.

**Baustein U6.** Dieser Teil serialisiert nur die Stimmen und die Zeitachse. Der umgebende Datensatz erhält `schemaVersion`, Vorgabeentwurf, wirksame Einstellungen, Benutzerwünsche, geschützte Bereiche, Akkorddaten, Importhinweise und die übernommenen bzw. bewusst gespeicherten Varianten.

```js
// U6
function scoreData(piece) {
  return {
    meter: piece.meter ?? '4/4',
    measures: piece.measures,
    stepsPerQuarter: piece.stepsPerQuarter ?? 1,
    pickupSteps: piece.pickupSteps ?? 0,
    finalSteps: piece.finalSteps ?? 0,
    harmonicRhythm: piece.harmonicRhythm,
    key: { root: piece.keyCtx.root, mode: piece.keyCtx.mode,
           musicaFicta: Boolean(piece.keyCtx.musicaFicta) },
    voices: Object.fromEntries(piece.activeVoiceIds.map(id => [id, {
      role: piece.voices[id].role,
      notes: piece.voices[id].notes.map(({ pitch, spelling, startStep, durationSteps }) =>
        ({ pitch, spelling, startStep, durationSteps }))
    }]))
  }
}
```

**Laden in dieser Reihenfolge.**

1. Version, Typen, Dateigröße und sinnvolle Obergrenzen prüfen, bevor große Raster angelegt werden. Stimme 0 ist eine gültige ID. Keine doppelten, unbekannten oder überlappenden Ereignisse. Dauern positiv, MIDI-Höhen ganzzahlig, Zeitgrenzen gültig. Importierte Prüfsätze ohne gewählte Vorgabestimme für die Analyse zulassen. Erst zum Komponieren genau eine Vorgabe verlangen.
2. Tonart mit `buildKeyContext(root, mode, {musicaFicta})` wiederherstellen. Akkorde über stabile musikalische Daten wie Grundstufe, Tonklassen, Qualität und Umkehrung auflösen. Interne Indexnummern alleine reichen bei zukünftigen Änderungen nicht. Unbekannte oder geschätzte Akkorde als solche behandeln. Keine stille Umharmonisierung.
3. `buildPiece` mit neu aufgebauten Stimmen, Harmonien, Rastern, Umfängen und verkürzten Takten aufrufen. `atStep`, `harmonyAtStep`, Cache, Audiodaten und alte Regelberichte nie aus der Datei übernehmen. `normalizeProfile`, `checkedResult` und Fixierungsprüfung auf dem neuen Stück ausführen.
4. Erst bei Erfolg den alten Zustand ersetzen. Bei Fehler die Datei mit dem betroffenen Feld benennen, die geöffnete Arbeit bewahren und ein erneutes Laden ermöglichen. In einer späteren Version kann ein optionales lokales Wiederherstellen nach einem Absturz hinzukommen.

**Exportabnahme.** Dieselbe übernommene Fassung als Stimmen-MusicXML, Klavier-MusicXML und MIDI ausgeben. Stimmen-ID, klingende Tenorlage beim Schlüsselwechsel, Oktavverschiebung, Vorzeichen, Taktwechselgrenzen des unterstützten Metrums, Pausen, Bindungen und gekürzte Ränder prüfen. Beim MIDI-Vergleich klingende Ereignisse und Tempo prüfen. Enharmonische Schreibweise und Regelprofil sind keine verlässlichen MIDI-Rückgabedaten.

### Verständliche Diagnostik und Zugänglichkeit

- **Drei Ebenen.** Im Notenbild „T. 3 · Sopran und Tenor“. Im Detail „Beide Stimmen erreichen hier …“. Daneben „Stelle hören“, „Regel öffnen“ und bei entsperrter Stelle „Alternative suchen“. Für reine Klangbeobachtungen „Anhören“ ohne Fehlerbehauptung. Mit `issueNoteKeys` dieselben Noten markieren wie in der Tabelle.
- **Sichtbarkeit.** Rot, Gelb und Grün zusätzlich durch Text oder Form unterscheiden. Filterzustand und Zahl der sichtbaren Befunde ausgeben. Ausgeblendete Befunde beeinflussen weiterhin die Referenzprüfung. Profiländerungen zusammen mit einem direkten Rückweg zum Standard anzeigen.
- **Tastatur.** `#scoreContainer` als benannte Gruppe mit `aria-labelledby="resultTitle"` führen. Fokus an der bearbeiteten Note mit Stimme, Ton, Dauer und Position beschreiben. Nach Neuzeichnen die logische Position wiederfinden. Keine globalen Buchstabenkürzel während der Texteingabe oder in Dialogen.
- **Fortschritt.** `#progressWrap` als Fortschrittsanzeige mit Namen und Wertbereich auszeichnen. `aria-valuenow` nur bei messbarem Fortschritt setzen. `#statusBanner` meldet Phasenwechsel, Abschluss oder Fehler. Keine Sprachausgabe bei jedem internen Suchkandidaten.
- **DE und EN.** Neue Texte in `ui/i18n.js` hinterlegen. `voiceName`, `formatSpelling` und bestehende Positionsfunktionen verwenden. Beispiel „H“ in deutscher, „B“ in englischer Schreibweise. Sprachwechsel und Zoom während einer aktiven Auswahl testen. Das ausgewählte Notenereignis bleibt identisch.

<a id="k01"></a>
## K01 · Startfenster und Kaffee per PayPal

**Eigene Entscheidung, unabhängig vom Solver.** Die Datei [kaffee-startfenster.html](design-proposals/kaffee-startfenster.html) ist eine lokale Entwurfsmappe. Im Browser zwischen A, B und C wechseln, DE/EN ausprobieren oder alle drei Ansichten drucken. Der Arbeitsbereich dahinter ist eine stilisierte Vorschau. Die Grafiken stecken als Vektoren in der Datei. Alle Schließwege und die erneute Anzeige können ausprobiert werden. Die Mappe speichert keine dauerhafte Entscheidung, hat keinen Zahlungslink und öffnet keinen externen Tab.

| Entwurf | Aufbau und Etikett | Stärke | Möglicher Nachteil |
|---|---|---|---|
| **A · Notenblatt** | D–F–E–D auf einer Notenzeile, dazwischen eine grüne Tasse. „Willkommen bei Kontrapunkt“. Breiter Einstieg, darunter eigene helle Kaffeezeile mit umrandetem Knopf. | Führt neue Nutzer kurz zur Melodie. Der Knopf für die Musik hat optisch Vorrang. | Braucht etwas mehr Höhe als C. |
| **B · Kaffeepause** | Zwei Notenlinien im Dampf, grün-goldene Illustration links, persönliche Einladung „Zeit für einen Kaffee?“. Goldfarbener PayPal-Knopf. | Die persönlichste Variante und ein starkes eigenständiges Bild für die Weitergabe der Anwendung. | Der Unterstützungswunsch kann beim ersten Besuch zu viel Aufmerksamkeit erhalten. |
| **C · Widmung** | Kupferfarbenes Signet, „Viel Freude mit Kontrapunkt!“, eine Zeile zur Unterstützung, dezenter Link neben dem Einstieg. | Am wenigsten Platzbedarf, schneller Weg für regelmäßige Nutzer im Unterricht. | Erklärt den ersten Arbeitsschritt kaum. |

**Empfehlung A.** Die kurze Melodie im Kopf greift genau den Cantus aus B02 auf. Die erste große Schaltfläche führt zur Musik. Der persönliche Satz „Gefällt dir Kontrapunkt? Ich freue mich über einen Kaffee.“ bleibt sichtbar, ohne den Einstieg von einer Entscheidung über Geld abhängig zu machen. C wäre die Wahl für eine besonders zurückhaltende Oberfläche. Je Installation genau eine Variante verwenden, keine zufällige Rotation.

### Vorgeschlagenes Verhalten im späteren Programm

- Bei einem frischen Programmstart genau einmal zeigen, nachdem Sprache und Arbeitsbereich bereit sind. Ein Häkchen „Beim Start nicht mehr anzeigen“ speichert den Wunsch über Neustarts hinweg. Ohne Häkchen erscheint das Fenster beim nächsten Öffnen der Anwendung wieder. Keine Wiederholung beim Berechnen, Übersetzen, Importieren oder Zurückkehren aus einem anderen Tab.
- Mit **Zur Partitur**, gut sichtbarem **×**, **Escape** und Klick auf den Hintergrund sofort schließen. Keine Wartezeit. „Zur Partitur“ führt beim Erststart zum vorhandenen Arbeitsbereich mit der Vorgabe, ohne Berechnung oder automatisches Abspielen. Das Fenster darf keine offene Bearbeitung ersetzen.
- Eine kleine Tasse mit „Kaffee“ neben „Regeln“ öffnet dieselbe Ansicht später erneut. Hier kann das Häkchen wieder entfernt werden. Bei der Erstanzeige nach dem Schließen zur Melodievorlage, beim manuellen Öffnen zum Auslöser zurückkehren.
- Native Dialogsemantik und Fokusbegrenzung verwenden. Anfangsfokus auf „Zur Partitur“. Texte beider Sprachen aus der bestehenden Anwendung beziehen. Sprachwechsel auch für Erstnutzer erreichbar halten. Die separate Mappe hat absichtlich erreichbare Umschalter außerhalb des jeweiligen Beispiels.
- In der späteren Anwendung „Kaffee per PayPal“ als deutlich gekennzeichneten externen Link erst anzeigen, wenn ein vom Betreiber bestätigtes Ziel vorliegt. Keine erfundene Empfängeradresse, kein vorgewählter Betrag, kein PayPal-Skript beim Start und keine Partitur- oder Profildaten in der URL. Keine Erfolgsmeldung bei bloßem Öffnen. Ohne hinterlegtes Ziel bleibt der Einstieg vollständig nutzbar.

**Integration K1 · spätere Skizze, nicht eingebaut.** `app/index.html:455–463` enthält bereits `#ruleDialog`, Zeile 684 `#chordDialog`. Ein eigener nativer Dialog folgt neben dem Regeln-Knopf. Die Gestaltung in `#coffeeDialog` kapseln, da die allgemeinen Dialogstile um Zeile 413 auch Schaltflächen betreffen. Die Skizze zeigt die Struktur, die Grafik stammt aus der gewählten Variante.

```html
<button id="coffeeOpen" type="button" aria-haspopup="dialog">Kaffee</button>
<dialog id="coffeeDialog" aria-labelledby="coffeeTitle" aria-describedby="coffeeIntro">
  <form method="dialog">
    <button value="close" aria-label="Schließen">×</button>
    <h2 id="coffeeTitle">Willkommen bei Kontrapunkt</h2>
    <p id="coffeeIntro">Wähle eine Vorlage oder schreib deine eigene Melodie.</p>
    <button autofocus value="continue">Zur Partitur</button>
    <div id="coffeeOffer" hidden>
      <p>Gefällt dir Kontrapunkt? Ich freue mich über einen Kaffee.</p>
      <a id="coffeeLink" target="_blank" rel="noopener noreferrer">
        Kaffee per PayPal <span> ↗</span>
      </a>
    </div>
    <label><input id="coffeeSkip" type="checkbox"> Beim Start nicht mehr anzeigen</label>
  </form>
</dialog>
```

**Integration K2** einmal in `initApp` nach `applyI18n` und `applyPreset` um `ui/main.js:1268–1275` aufrufen. `confirmedUrl` darf ausschließlich eine fest konfigurierte und geprüfte PayPal-Zieladresse des Betreibers sein. Keine URL aus einer Projektdatei, Adresszeile oder importiertem Profil übernehmen.

```js
// K2
function setupWelcome(confirmedUrl = null) {
  const byId = id => document.getElementById(id)
  const dialog = byId('coffeeDialog')
  const opener = byId('coffeeOpen')
  const skip = byId('coffeeSkip')
  const key = 'counterpoint.hideWelcome.v1'
  if (typeof dialog?.showModal !== 'function') {
    opener.hidden = true
    return
  }
  let returnTo = byId('cfPresetSelect')
  try { skip.checked = localStorage.getItem(key) === '1' } catch {}
  if (confirmedUrl) {
    byId('coffeeLink').href = confirmedUrl
    byId('coffeeOffer').hidden = false
  }
  function show(from) {
    if (dialog.open || document.querySelector('dialog[open]')) return
    returnTo = from
    dialog.showModal()
  }
  opener.addEventListener('click', () => show(opener))
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right ||
        event.clientY < r.top || event.clientY > r.bottom) dialog.close()
  })
  dialog.addEventListener('close', () => {
    try {
      if (skip.checked) localStorage.setItem(key, '1')
      else localStorage.removeItem(key)
    } catch { /* Auch ohne Speichermöglichkeit bleibt die App bedienbar. */ }
    if (returnTo?.isConnected) returnTo.focus({ preventScroll: true })
  })
  if (!skip.checked) show(returnTo)
}
```

**Vor der Freigabe.** Alle Dialogtexte einschließlich „öffnet neuen Tab“ übersetzen. Falls Speicherung blockiert ist, beim Versuch kurz erklären, dass die Auswahl nur für das aktuelle Öffnen greift. Bei sehr kleinen Höhen begrenzte Dialoghöhe mit eigener Scrollfläche und erreichbarem Schließen-Knopf. Kein Auslösen beim Ziehen aus dem Dialog nach außen. Auf Touchgeräten Beginn und Ende des Hintergrundklicks prüfen. Bei bestehender Sitzung andere Dialoge und laufende Bearbeitungen respektieren. Bei fehlendem Zahlungsziel den manuellen Auslöser als „Willkommen“ beschriften oder die Kaffeezeile samt Auslöser ausblenden und das Zurücksetzen unter Einstellungen ermöglichen.

<a id="t01"></a>
## T01 · Nachweis, Reihenfolge und Rückweg

### Richtige Kennzahlen vor neuen Gewichten

**IST.** `app/tests/quality-loop.mjs:182–200` erfasst nur Viertelpositionen außerhalb der Eins und gibt bei fehlenden Messpunkten den Wert 1 zurück. Das kann bei einem Duo wie 100 Prozent Einsatzversatz aussehen. `musicality.js:974–990` berücksichtigt dagegen auch die inneren Achtelschritte. In `app/tests/renaissance-metrics.mjs:36,124–129` wird `noFifthTime` initialisiert, aber nicht hochgezählt. `leanTime` beschreibt einen Klang mit zwei Tonklassen unter bestimmten Bedingungen. Es ist kein allgemeiner Nachweis einer fehlenden Quinte.

**Baustein T1** als zusätzliche Metrik für das vollständige Raster, ohne die alte Berichtsreihe still umzudeuten. Die Gruppierung entspricht dem bestehenden Vergleich bewegter Stimmen. Für Aufgaben mit vorgeschriebener Homorhythmik das Ergebnis nur beschreiben, keine Belohnung auslösen.

```js
// T1
function onsetReport(piece) {
  const { start, end, bar } = timeBounds(piece)
  const ids = piece.activeVoiceIds.filter(id =>
    !['cantus', 'melody', 'sp1'].includes(piece.voices[id].role))
  let active = 0, staggered = 0
  if (ids.length >= 2 && piece.activeVoiceIds.length >= 3 && piece.measures >= 4) {
    for (let m = 1; m < piece.measures - 1; m++) {
      for (let k = 1; k < bar; k++) {
        const s = m * bar + k
        if (s < start || s >= end) continue
        const hits = ids.filter(id => piece.voices[id].atStep[s]?.isOnset).length
        if (hits) active++
        if (hits > 0 && hits < ids.length) staggered++
      }
    }
  }
  return { active, staggered, ratio: active ? staggered / active : null }
}
```

**Integration.** Alte Viertelmetrik ebenfalls bei leerem Nenner auf `null` umstellen. In `quality-loop.mjs:346,401,416` und `quality-variants.mjs:113,124` die Anzahl auswertbarer Stücke separat zählen. Für fehlende Werte einen Gedankenstrich zeigen. Neben dem Mittel je Stück optional das nach Messpunkten gewichtete Mittel ausweisen. Keine Vermischung von 3/4 und 4/4 oder zwei und fünf Stimmen ohne Gruppenbericht. `heroRed` aus `quality-loop.mjs:315–330` zusätzlich zum Fehlerstatus der großen Matrix prüfen.

```js
// T2 · am Ende von quality-loop.mjs, vorhandene Einzelfehler weiter ausgeben
if (heroRed > 0 || redFailures.length > 0) process.exitCode = 1
```

Für `noFifthTime` vor der Implementierung klären, was gezählt wird. Wenn der Anteil der Zeit ohne Akkordquinte gemeint ist, den tatsächlichen Akkord und die klingenden Tonklassen verwenden, Auflösung und Ausnahmen nach §58 separat dokumentieren. Unbekannte Harmonie ist kein Beweis einer fehlenden Quinte. Wenn kein Bericht diese Zahl benötigt, das unbefüllte Feld nach Versionswechsel entfernen.

### Automatische Tests für den späteren Umbau

| Testbereich | Positive Probe | Gegenprobe und Fehlerkriterium |
|---|---|---|
| P1, M3 · neues `test-motif.mjs` | Viertelantwort C–E–D–C auf D–F–E–D erkennen. Auch bei expliziter Schreibweise. | C–D–E–C, Pause dazwischen, falscher Faktor, gleiche Stimme oder vorzeitige Antwort liefern keinen Zieltreffer. |
| M2, M6 · `test-florid-rules.mjs`, `test-ear.mjs` | Vorhalt über den Taktstrich, verzierte Auflösung, doppelter Durchgang. | Noch konsonante Vorbereitung nicht als Reibung zählen. Keine neue Belohnung einer ungeklärten Dissonanz. |
| V1, V2 · `test-validator.mjs`, `test-checker.mjs` | Vollprüfung bei gleicher Partitur stimmt mit Anzeige überein. | Verschachtelte und überlappende Aufträge, Abbruch, Profilwechsel, Y61 an/aus. Kein Zustand läuft in den Folgetest. |
| S1, S2 · neues `test-variants.mjs` | Jeder weitergereichte Kandidat hat eine Partitur. A auch dann vorhanden, wenn keine Alternative entsteht. | Profilfall aus B02/S01, identischer Klang bei anderem Raster, nur anderer Akkordname, geänderte Vorgabe, zusätzliche rote Parallele. |
| S5 · `test-compose-around.mjs`, `test-recompose.mjs`, `test-repair.mjs` | Neue innere Linie, unveränderte geschützte Stimme. | Übergebundene Note, geschützte Pause, Akkord und Schreibweise über der Schnittkante erhalten. Ein defekter Vorschlag ändert A nie. |
| U1 · `test-melody-draft.mjs` plus Browser | Grafischer Entwurf und Text stimmen beim Hören und Berechnen überein. | Veraltetes Ergebnis nach Import, Tonartwechsel oder zweitem Auftrag. Sprachwechsel und Zoom bleiben erlaubt. |
| U2–U5 · Audio-Mocks in `test-tasks-9-13.mjs` plus Browser | Zeitfenster mit neuem und gehaltenem Ton, Position nach Pause, Undo nach Übernahme. | Kein Ton hinter dem Ende, kein doppeltes Ende, Leertaste pausiert ohne andere Schaltflächen auszulösen. |
| U6 · neues `test-project.mjs` | Speichern und Laden mit Mezzo, Auftakt, Pause, Tenorschlüssel und Fixierungen. | Beschädigte Version, überlange Raster, ungültige Spannen und unbekannter Akkord dürfen bestehende Arbeit nicht löschen. |
| K1/K2 · späterer Browser-Test | Erster Start, alle Schließwege, erneutes Öffnen, DE/EN, Tastatur, 200 Prozent Zoom. | Speicher gesperrt, kein Link, offline, sehr geringe Höhe, anderer Dialog offen, kein Netzaufruf vor bewusster Aktion. |
| T1 · neue Metrikprobe | Drei Stimmen mit zwei bewegten Stimmen, versetzte Achtel zwischen Vierteln. | Beide treffen gleichzeitig, nur eine setzt ein, kein auswertbarer Schlag, Duo. Werte 0, 1 und `null` unterscheiden. |

### Befehle und Vergleichsbedingungen

Alle folgenden Befehle sind für die spätere Implementierung ab `app/` vorgesehen. Zuerst die engste passende Testdatei ausführen. Für Solver- oder Validatoränderungen vor und nach dem Eingriff sowohl Benchmark als auch Preset-Matrix mit derselben Umgebung und demselben Datenstand messen. Zwischenberichte nur außerhalb der Programmquellen ablegen. Die Vorlagen bleiben unverändert.

```powershell
node tests/test-ear.mjs
node tests/test-validator.mjs
npm run benchmark
npm run test:presets
npm run test:sp5
npm run test:melody
npm run test:songs
npm run quality
npm test
```

- Die acht Einträge von `PRESET_CANTUS_FIRMI` auf eindeutige ID, MIDI-Umfang, Mindestlänge, Schlussgrundton, letzten Schritt und Zahl der ausgeschriebenen Takte prüfen. Nach jedem Lauf die Vorgabe um `cantusTranspositionSemitones` zurückrechnen und Ton für Ton vergleichen. Für rhythmische Vorgaben zusätzlich Pausen, Dauern und Schreibweise vergleichen.
- Die Preset-Matrix enthält derzeit 8 × 12 = 96 Kombinationen, weil sie beide Besetzungen mit Spezies 5 herausfiltert. Der Benchmark umfasst 110 Fälle mit zwei bis vier Stimmen und Spezies 1–4. Gesonderte Prüfungen für fünf Stimmen, freie Melodien, Lieder, Florid, Profil, Auftakt und 3/4 sind deshalb wesentlich. `npm run loop` ist eine schnelle Diagnose.
- Ausweisen je Fall und Gruppe in einer maschinenlesbaren Tabelle. Felder `caseId, sourceRevision, settings, path, workers, clock, effort, tier, shift, redCount, yellowCount, yellowCost, greenCost, validStrict, styleExceptionCount, overlapCount, motifHits, eligibleWindows, uniqueVersions, firstMs, totalMs`. Keine personenbezogenen oder importierten Noten hochladen.
- Simulierte Uhr für reproduzierbare Auswahl, echte Uhr für Laufzeit. Getrennt messen, besonders bei parallelen Helfern. Vorher und nachher dieselbe Eingabereihenfolge und auch die umgekehrte Reihenfolge prüfen. Median und langsames 95. Perzentil für erste Fassung und weitere Fassungen getrennt ausweisen.
- Neue Module bei der späteren Implementierung in `app/scripts/build-standalone.mjs` berücksichtigen. Nach Änderungen an `app/src/` oder `app/index.html` einmal am Ende `npm run bundle` aufrufen. Diese Konzeptarbeit verändert weder diese Quellen noch das Paket.

### Hörversuch als Entscheidungskriterium

Die Messungen in B02 beruhen auf Noten und Bewertungen. Ob B als musikalisch überzeugender wahrgenommen wird, ist offen. Der folgende Versuch ist ein Vorschlag für eine erste kleine Hörprobe, keine durchgeführte Studie.

1. **Material trennen.** Eine Lernmenge für die Entwicklung und eine zuvor zurückgehaltene Auswahl für die Entscheidung bilden. Transpositionen derselben Melodie in derselben Gruppe halten. Für die erste Sitzung zwölf Paare aus Duo, Trio, vier und fünf Stimmen, 3/4 und 4/4, Modus, Lied, Florid, Vorhalt und lokalen Änderungen zusammenstellen. Kurze und längere Linien mischen.
2. **Gleiche Bedingungen.** Identischer Klang, Pegel, Mix, Tempo, Start und Ende. Reihenfolge A/B über Paare und Hörer ausbalancieren. Erst ohne sichtbare Noten, Punktzahlen oder verräterische Namen. Ein identisches Paar als Kontrolle einfügen. Jede Person darf „gleichwertig“ und „nicht beurteilbar“ wählen.
3. **Zuerst musikalisch fragen.** „Welche Fassung würdest du weitersingen?“ „Wo hörst du eine Antwort?“ „An welcher Stelle verlierst du eine Stimme?“ „Welcher Schluss kommt überzeugender an?“ Erst danach die Absicht benennen und die Stimmen einzeln hören. Eine konkrete Zeitmarke ist wertvoller als eine bloße Note von 1 bis 5.
4. **Personen getrennt auswerten.** Lernende, Lehrende und erfahrene Musiker einbeziehen. Präferenzen je Fall und Ziel, Gleichstände und Gegenstimmen berichten. Nicht jede Antwort derselben Person als unabhängige Bestätigung behandeln. In einer zweiten Runde Erfahrungen bei der Bedienung und beim Korrigieren getrennt erfragen.
5. **Konsequenz.** Ist die Antwort erkennbar, wird aber selten bevorzugt, bleibt sie eine gezielte Alternative. Wenn das Ergebnis nur durch sichtbare Markierungen überzeugt, kein automatisches Höhergewichten. Erst bei nachvollziehbaren Präferenzen auch auf zurückgehaltenem Material über einen neuen Standard entscheiden.

### Empfohlene Arbeitspakete für eine spätere Freigabe

| Reihenfolge | Umfang eines überschaubaren Auftrags | Abnahme | Rückweg |
|---|---|---|---|
| 1 · Beobachten | B02, V01, T01. Vergleichsberichte, Fixierung der aktuellen Beispiele, Tests für Profilübergabe und Kennzahlen. | Die bestehende Musikauswahl bleibt reproduzierbar. Suche und angezeigte Prüfung sind erklärbar. | Diagnose abschalten. Keine Regeländerung in diesem Schritt. |
| 2 · Hören | U01, U02. Eine vorhandene Reparatur zuerst als A/B zeigen. Kurze Hörfenster an Befunden und Markierungen. | Alte Fassung und Mix bleiben beim Verwerfen erhalten. Übernahme erzeugt genau eine Rücknahme. | Ursprünglichen Ablauf für eine einzelne Fassung beibehalten. |
| 3 · Ein Motiv | M01, M02, S01. Vier Töne markieren, genau eine benannte Zielstimme, zuerst lokale Varianten. | Das dreistimmige Beispiel wird erkannt, die unzulässige Gegenprobe abgewiesen. Keine Änderungen außerhalb des Ziels. | Nur Erkennung und Markierung anbieten. |
| 4 · Mehrere Verläufe | M03, S02. Bewegungswechsel, Vorhalte und Schlussplanung schrittweise in getrennten Experimenten. | Neue Fassung belegt ihren Unterschied. Referenzprüfung, Fixierungen, Zeit und Hörtest bestehen. | Den jeweiligen Plan deaktivieren. Klassischen Suchweg erhalten. |
| 5 · Werkstatt | U03. Spurauswahl, Projektdatei, vollständige Rundreise durch Speichern und Laden. | Fehlerhafte Datei beschädigt keine offene Arbeit. Stimmen und Zeiten sind nach dem Laden identisch. | Bestehende Austauschformate bleiben verfügbar. |
| Separat · Regelabgleich | Je eine Unstimmigkeit aus V01 mit kompletter Quellenprüfung und parallelen Suchänderungen. | Für jede Regel mindestens ein Positivfall und eine Ausnahme. Vergleichsmatrizen vorher und nachher. | Änderungsumfang pro Unterregel isolieren. |
| Separat · Start | K01 nach Wahl eines Entwurfs und Vorliegen des bestätigten Links. | Beim Start leicht schließbar. Ohne Zahlung oder Netzwerk vollständig benutzbar. | Startanzeige bzw. Kaffeeangebot unabhängig abschaltbar. |

**Empfohlener erster Auftrag an eine spätere Entwicklungsinstanz**

> Bearbeite ausschließlich B02, V01 und T01 als Diagnoseschritt. Lege für die beiden Tauschproben und die Profilübergabe gezielte Tests an. Erfasse die Suchwertung und die vollständige Anzeigewertung getrennt. Weise fehlende Rhythmusmessungen mit null aus und zeige den Nenner. Verändere zunächst weder Bewertungsgewichte noch Regeln noch Generierung. Berichte die Unterschiede an den bestehenden Beispielen und kennzeichne offene Quellenkonflikte. Die Auswahl der Startansicht ist ein eigenständiger Auftrag.

### Was für dieses Dokument geprüft wurde

- Aktuelle Quellen und bestehende lokale Änderungen in den in B01 genannten Bereichen untersucht. Ausgewählte Regelabschnitte gezielt mit den betreffenden Zweigen verglichen. Keine vollständige historische oder regelweise Zertifizierung.
- Acht Cantus-Vorlagen auf Datenintegrität geprüft. Acht Einzelversuche und zwei musikalische Tauschproben im Arbeitsspeicher ausgeführt. Zwei vorhandene Tests, `node tests/test-validator.mjs` einschließlich der Florid-Prüfungen und `node tests/test-ear.mjs`, bestanden.
- Die 19 JavaScript-Blöcke syntaktisch geprüft, den Ausschnitt U5 in seinem Funktionskontext. Die Probe P1 sowie V1, V2, M2, M3, M5, M6, S2, U2, U6 und T1 mit aktuellen Modulen und ausgewählten Fällen im Speicher ausgeführt. Die Fassung B der ersten Tauschprobe besteht S2. Der Test von M6 fand in einem weiteren zweistimmigen dorischen Versuch acht vollständige Vorhaltsfenster. Das ist keine Aussage darüber, wie viele Vorhalte musikalisch wünschenswert sind.
- Die Entwurfsmappe in Chrome bei Desktopbreite und bis 320 CSS-Pixel Breite geprüft. Variantenwechsel, beide Sprachen, Schließen, erneute Anzeige, Zahlungsattrappe und Druckansicht geprüft. Keine externen Unterressourcen geladen. Die echte Anwendung hat keinen neuen Dialog erhalten.
- Kein Hörurteil einer Testgruppe, keine vollständige Benchmark-, Qualitäts- oder Preset-Matrix, kein Umbau und kein Neubau des Programms. Die offenen Fragen sind der gewünschte Grad der musikalischen Initiative, die Wahl der Startansicht und für eine spätere Zahlung das tatsächliche Ziel des Betreibers.
