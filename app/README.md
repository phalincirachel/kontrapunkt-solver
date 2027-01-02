# Kontrapunkt schreiben und prüfen

Die Anwendung berechnet und prüft zwei- bis fünfstimmige Sätze in 3/4 und 4/4. Die fünf Stimmlagen reichen vom Sopran über Mezzosopran, Alt und Tenor bis zum Bass. Du kannst Spezies 1–5 kombinieren. Die Berechnung läuft lokal. [Regelquelle](../Artinfuser_Counterpoint_rules.md)

## Zwei Möglichkeiten zur Nutzung & Weitergabe

1. **Sofort lokal öffnen (Einzeldatei ohne Server):**
   - Einfach `standalone.html` im Browser doppelklicken (oder als einzelne Datei verschicken).
   - Enthält alle Module inklusive VexFlow, Web Worker, Audio-Wiedergabe und MusicXML/MIDI-Export. Die Datei funktioniert offline.

2. **Per Link teilen (z. B. GitHub Pages / Netlify / Cloudflare Pages):**
   - Den Inhalt dieses Ordners (`app/`) in ein GitHub-Repository hochladen und in den Repository-Einstellungen **GitHub Pages** aktivieren.
   - `index.html` lädt die sauberen ES-Module aus `src/` inklusive eigenem Hintergrund-Worker (`src/worker/solver.worker.js`) – komplett ohne Serverkosten.

## Vorgabemelodie schreiben

Cantus firmi und floride Melodien liegen in demselben Notensystem. Wähle einen Notenwert und klicke auf eine Notenlinie oder einen Zwischenraum. Die Einfügemarke rückt mit jeder neuen Note vor. Ein Klick auf eine vorhandene Note wählt sie für die Bearbeitung aus. Der freie Takt am Ende ist die nächste Eingabeposition. **+ Takt** fügt einen leeren Takt an der Einfügemarke ein.

Mit **Pause** setzt du eine Pause, mit **Punkt** punktierst du Halbe oder Viertel, und mit **Bindung** verbindest du gleiche Töne oder führst eine Note weiter. Eine über den Taktstrich gehaltene Note erscheint mit Haltebogen. Die Leiste und die Tastatur steuern dieselben Notenwerte. Unter **Tastaturbefehle** stehen die Kürzel.

**Datei laden** übernimmt eine Einzelstimme oben und öffnet einen mehrstimmigen Satz zur Prüfung unten. Unter **Notentext** lassen sich sowohl eine einfache Tonfolge wie `D4 F4 E4` als auch Takte mit Rhythmus eingeben.

```text
C5:Q. D5:E E5:H~ | E5:Q D5:H. | F5:H A5:H | D5:W | C5:W
```

`W`, `H`, `Q` und `E` stehen für Ganze, Halbe, Viertel und Achtel. Punktierte Halbe (`H.`) und Viertel (`Q.`), Pausen wie `R:H` und Bindungen `~` sind möglich. `|` trennt Takte. Für einen Auftakt wählst du die Länge neben der Taktart oder schreibst einen kurzen ersten Takt wie `G4:Q | C5:W | D5:W | C5:W`. Eine ausgeschriebene Pause wie in `R:H. G4:Q` gehört dagegen zu einem vollen Takt. Der erste Volltakt trägt die Nummer 1.

Ab drei Takten kann der Solver die Begleitstimmen berechnen. Eine Ganze auf jedem Taktbeginn verwendet die Cantus-Suche. Die floride Suche übernimmt das Achtelraster samt Pausen und Bindungen. Die Besetzung legt die Lage der Vorgabe und die Spezies der Begleitstimmen fest. Beim Transponieren werden alle Tonhöhen gemeinsam verschoben.

Das Regelwerk erlaubt zwei Harmonien in der Penultima, wenn die zweite auf Schlag 3 oder 4 beginnt. Die Option für zusätzliche Harmoniewechsel erlaubt auch in früheren Takten einen Akkordwechsel auf Schlag 3. Solche Wechsel erscheinen als Abweichungen von §57/§59 im Ergebnis. Eine ungeeignete Harmonisierung diatonischer Töne zählt weiterhin zur Regelprüfung.

Die JavaScript-Schnittstelle `solveCounterpoint` akzeptiert `fixedMelody: { measures, stepsPerQuarter, notes }` mit `pitch`, `startStep` und `durationSteps` pro Note. Die Eingabe verwendet `stepsPerQuarter: 1` oder `2`. Pausen sind Lücken zwischen Spans. Überbindungen sind ein durchgehender Span. Die vorgegebene Stimme wird über die Rolle `melody` oder `cantus` ausgewählt. `harmonicRhythm: 'half-bars'` aktiviert die zusätzlichen Akkordwechsel. Der Ganze-Noten-Eingang verwendet `cantusPitches`.

## Einen vorhandenen Satz prüfen

1. Lade MusicXML, MXL, MIDI (Format 0 oder 1) oder eine einfache ABC-Datei. Partitur und Befunde erscheinen unten. Oben bleibt eine getrennte Kopie einer einzelnen Stimme für die nächste Berechnung.
2. Prüfe bei einer vorläufigen Analyse die Stimmen, Spezies und Tonart im aufklappbaren Bereich. Du kannst einen Cantus, eine freie Vorgabe oder **Kein Cantus** wählen. Bei unmarkiertem Auftakt im MIDI verschiebt die Auswahl unten die Taktstriche und bewahrt die klingenden Dauern. Oben fügst du mit der Auswahl einen Auftakt zum Schreiben hinzu.
3. Zeige auf ein farbiges Zeichen oder tippe darauf. Du kannst vom Hinweis zur Liste und direkt zur zugehörigen Regel wechseln. Escape oder ein Klick außerhalb schließt ihn.
4. Über **Bearbeiten** oder die Auswahl einer Note erreichst du die Werkzeuge. Klicke einen Akkord an, um Stufe, Qualität, Umkehrung und Zeitraum zu ändern. Du kannst die Harmonie auch neu schätzen lassen. Eine Notenänderung lässt manuelle Akkorde stehen. Rückgängig und Wiederholen umfassen den gesamten Satz und seine Bewertung.

MusicXML mit getrennten Stimmen enthält die meisten Informationen. Das Raster reicht bis zur Achtel. MIDI-Zeiten werden gerundet und die Anwendung meldet Abweichungen. Bei gemeinsam gespeicherten Stimmen ist die Aufteilung eine Schätzung. In ABC werden unter anderem einfache Einzelnoten, Pausen, Bindungen und getrennte Stimmen unterstützt. Komplexe ABC-Syntax und Taktwechsel sind nicht abgedeckt.

## Besetzung und Wiedergabe

**Aus** nimmt die Stimme aus der nächsten Berechnung. Weise die Vorgabemelodie genau einer aktiven Stimme zu. Die Schaltflächen bei **Wiedergabe** schalten einzelne Stimmen sofort stumm oder wieder hörbar. Sie ändern weder die Partitur noch den Export.

Der Tenor steht zunächst im Violinschlüssel mit einer kleinen 8 darunter. Ein Klick auf diesen Schlüssel wechselt zum Bassschlüssel und zurück. Die Wahl gilt für beide Notenfelder und den SATB-Export. Die klingende Tonhöhe bleibt gleich.

## Imitation

Zwei Häkchen über der Gründlichkeit, beide zunächst aus, gelten für die nächste Berechnung.

**Imitation** lässt alle Gegenstimmen nacheinander mit dem Anfang der Vorgabemelodie einsetzen, dem Soggetto. Sie folgen ihm mindestens vier Töne lang und weiter, solange es gut klingt, danach singen sie frei.

- **Stufe:** Jede Stufe ist möglich. Oktave, Quarte und Quinte werden bevorzugt. Springt die Melodie zwischen Grundton und Quinte, darf die Antwort Quinte und Quarte tauschen (tonale Antwort).
- **Notenwerte:** Jede Stimme antwortet in den Notenwerten ihrer Spezies. Eine Stimme in Halben singt die Melodie also doppelt so schnell.
- **Zusatztakte:** Brauchen die Einsätze mehr Platz, singt der Cantus bis zu acht Takte weiter und kadenziert neu. Eine Melodie in gemischten Notenwerten bleibt dabei in ihrem Rhythmus: Sie wiederholt ihre letzten Takte oder ihren Anfang, auch auf einer anderen Stufe, und schließt wie zuvor.
- **Lage:** Haben die anderen Stimmen mehr Platz, wenn die Melodie eine Oktave höher oder tiefer liegt, rückt sie dorthin. Das geschieht nur, wenn **Vorgabe an die Stimmlage anpassen** angekreuzt ist.
- **Wenn der Anfang nicht geht:** Kann eine Stimme ihn in ihrer Spezies nicht singen, nimmt sie ihn in der Umkehrung oder greift eine andere markante Stelle der Melodie auf. Das trifft vor allem Spezies 4, weil Vorhalte nicht stufenweise steigen können. Erst wenn sich für alle Stimmen zusammen kein Satz ohne Rot und Gelb findet, setzen einzelne Stimmen frei ein.
- **Ganze Noten:** Eine Stimme in ganzen Noten pausiert bis zu ihrem Einsatz. §18 sieht das sonst nicht vor. Es gilt nur mit diesem Häkchen und nur für eine Stimme, die wirklich mit dem Soggetto einsetzt.
- **Allein am Anfang:** Solange die Melodie noch allein singt, darf sie einen Ton über den Taktstrich binden. §58 verlangt sonst in jedem Akkord einen frisch angesetzten Akkordton. Ab dem ersten Einsatz einer anderen Stimme gilt das wie immer.

Unter der Partitur steht, welche Stimme wann und auf welcher Stufe einsetzt.

Am besten eignet sich ein kurzes Soggetto von fünf bis acht Takten. Drei stehen in der Auswahl unter **Soggetti nach Josquin**: die Anfänge der Motette *Ave Maria … virgo serena* sowie von Kyrie und Christe der *Missa Pange lingua*, jeweils mit ergänztem Schluss. Von einem langen Lied nimmst du besser nur die ersten Takte und lässt sie mit einer Kadenz enden. Mit dem ganzen Lied dauert die Suche lange und findet nicht immer eine Imitation.

**Eine Pause innerhalb einer Stimme** lässt eine Stimme höchstens einen Takt lang schweigen und neu einsetzen. Zusammen mit der Imitation singt sie von Anfang an mit und kehrt nach der Pause mit dem Soggetto zurück, falls das den besseren Satz ergibt. Nach §18 zählt die Pause als Gelb, deshalb erscheint genau diese eine Meldung. Stimmen der Spezies 4 und 5 pausieren nicht.

## Einen Satz verbessern

1. **Bearbeiten** öffnet die Werkzeuge. Mit **N** wechselst du zwischen Auswahl und Eingabe. Im Schreibmodus zeigt das Raster die Zählzeit, etwa **2+** für das Achtel nach Schlag 2. Beim Verlängern über einen Taktstrich entsteht ein Haltebogen.
2. Im Auswahlmodus wählst du Noten oder Pausen mit einem Klick aus, mit **Strg** auch mehrere. Ein Klick daneben markiert den Takt. **Auswahl fixieren** schützt eine einzelne Note, eine Pause oder einen zusammenhängenden Abschnitt einer Stimme. Für mehrere Stimmen setzt du die Fixierungen einzeln. Türkise Striche zeigen den Schutz. Im Akkordfenster gibt es **Aktuellen Akkord fixieren**.
3. **Satz verbessern** erscheint bei Fixierungen. Die Gründlichkeit oben bestimmt, wie viele Varianten die Suche höchstens prüft. Rhythmus und fixierte Stellen bleiben erhalten. Änderungen lassen sich rückgängig machen.
4. **Mit Fixierungen neu komponieren** startet für die untere Partitur eine eigene Suche mit der oben gewählten Gründlichkeit. Sie braucht mindestens drei Takte, eine Vorgabestimme und mindestens eine weitere Stimme. Die Vorgabe, geschützte Noten, Pausen und Akkorde bleiben erhalten. Die übrigen Stimmen können auch neue Rhythmen erhalten. Die Suche kombiniert neue Sätze und Abschnitte an gemeinsamen Taktgrenzen und prüft das Ergebnis im Zusammenhang. Findet sie keine mindestens gleichwertige Alternative, bleibt der Satz unverändert. Eine übernommene Fassung lässt sich rückgängig machen.
4. **Dissonanzen zusammen anhören** erscheint bei auffälligen Paaren. Ein Klick spielt die Passage ab einer Zählzeit vor der Stelle. Die Klanghinweise sind unabhängig von der Ampel. Die [Erläuterung zu Basssprüngen und Dissonanzen](../KLANGPRUEFUNG.md) beschreibt die Grenzen dieser Auswahl.

## Regeln einstellen

Unter **Regeln** findest du die Prüfungen nach musikalischen Themen geordnet. **Nur Befunde im Satz** zeigt die betroffenen Prüfungen mit Anzahl und Punktwert. Manche Abschnitte beschreiben Grundlagen oder teilen sich eine Prüfung. Die verfügbaren Regler beziehen sich auf die automatisch erkannten Befunde.

Die erste Änderung von Farbe oder Gewicht aktiviert das persönliche Profil. Die Anwendung bewertet die vorhandenen Noten sofort neu. Mit **Referenz anzeigen** vergleichst du den Satz mit dem Standard. **Sichern** und **Laden** übertragen das Profil als JSON. Je nach Browser bleibt ein lokal gespeichertes Profil an die geöffnete Datei gebunden.

Bei der Berechnung beeinflusst das persönliche Profil die Rangfolge vollständiger Vorschläge und die anschließende Suche nach besseren Noten und Akkorden. Die Vorauswahl von Gerüsten und Figuren verwendet weiterhin die Standardregeln. Eine Herabstufung öffnet daher noch nicht jeden denkbaren Lösungsweg.

## Tests & Standalone-Build lokal ausführen (Node.js)

```bash
cd app
npm test            # Musiktheorie-, Validator- und 4-Stimmen-Integrationstests
node tests/test-repair.mjs # Kurzer Test der Fixierungen, Regelprofile und Dissonanzen
npm run test:clean   # Zusage: jeder Beispiel-Cantus in jeder Besetzung ohne Rot und Gelb und mit den gewählten Notenwerten
npm run test:clean -- unseen # dasselbe mit Melodien, auf die das Programm nie eingestellt wurde (auch variety, wild, songs, unseen-songs)
npm run test:presets # Alle Cantus-Vorlagen mit allen Besetzungen für Spezies 1–4
npm run test:sp5     # Spezies 5 in verschiedenen Lagen und Modi
npm run test:melody  # Floride Vorgaben in sieben Modi und wechselnder Besetzung
npm run test:songs   # Alle Liedvorlagen als Choral, mit musikalischen Kennzahlen (test:songs -- tenor,duo standard für andere Besetzungen)
npm run compare -- smoke 2 fixed # zwei kurze Paare mit simulierter Solver-Uhr
npm run benchmark   # 110-Läufe-Benchmark über 15 Cantus Firmi (Dur, Melodisch Moll, Kirchentonarten)
npm run bundle      # Aktualisiert standalone.html aus index.html + src/
```

### Gründlich und Gründlich+ vergleichen

`npm run compare -- all 6 real .checks/vergleich.jsonl` rechnet die nächsten sechs Paare. Derselbe Befehl setzt die Messreihe fort. Mit Limit 0 wertest du nur vorhandene Ergebnisse aus. Für einen anderen Programmstand einen neuen Dateinamen wählen. Für Zeitmessungen die Läufe einzeln ohne parallele Rechenlast starten.

Der Katalog enthält 336 Kombinationen der Vorlagen und 96 zusätzliche Fälle mit höchstens acht Takten. Die Datei mit der Endung `.summary.json` enthält den Vergleich der beiden Stufen, Laufzeiten, Zeit bis zum ersten Vorschlag ohne Rot, Abdeckung und auffällige Fälle. Die JSONL-Datei enthält Noten und Details für die musikalische Nachprüfung. Bei `fixed` wird die Uhr für interne Abbruchgrenzen simuliert. Die Zahlen eignen sich dann vor allem zum Vergleichen der Suchergebnisse.

Für eine knappe Auswertung in PowerShell einen frischen Ordner verwenden. Die beiden Läufe schreiben nur die Kennzahlen vor und nach der automatischen Reparatur, keine Noten. Das Prüfskript meldet zusätzliche rote oder gelbe Befunde, höhere Gelbkosten, mehr oder schärfere Überlagerungen sowie fehlende Fälle. Die Prüfung deckt keine Hörurteile ab.

```powershell
$dir = ".checks/vergleich-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Force $dir | Out-Null
$env:REPAIR_LOG = "$dir/benchmark.jsonl"
npm.cmd run benchmark > "$dir/benchmark.log"
$env:REPAIR_LOG = "$dir/presets.jsonl"
npm.cmd run test:presets > "$dir/presets.log"
Remove-Item Env:REPAIR_LOG
node tests/repair-report.mjs $dir 190
```

## Architektur-Überblick (`src/`)
- `src/theory/` – Stimmumfänge & Register (§11), Modi (§4), diatonisch korrekte Notenschreibweise (inkl. Melodisch Moll VI#/VII#) und Akkordvorrat (§8).
- `src/validator/` – Referenzprüfung mit getrennter persönlicher Bewertung in **Rot (Verboten)**, **Gelb (Ausnahmefall)** und **Grün (Stilqualität)**.
- `src/solver/` – Vierstufiger Solver:
  1. `skeleton.js`: Harmonie-, Kadenz- und Strukturgerüst-CSP (inkl. Spezies-4-Vorhalten & Brückenprüfung für bewegte Stimmen).
  2. `figures.js`: *Correct-by-Construction*-Figurengrammatik für Spezies 2 & 3 (Durchgänge, Wechselnoten, Doppelwechselnoten §68, Nota Cambiata §69).
  3. `solver.js`: Gekoppelte Taktsuche + **Large Neighborhood Search (LNS)** zur globalen Politur gegen den eingefrorenen Validator.
  4. `refine.js`: Zweites Durchhören fertiger Sätze über einem Cantus firmus. Alle Begleitstimmen und inneren Akkorde sind gleichzeitig frei. Kurze Stellen werden gestört und Ton für Ton neu beruhigt, jedes Mal am ganzen Satz geprüft. Ein Ergebnis zählt nur, wenn es weniger rote oder gelbe Meldungen hat als der Ausgangssatz oder bei gleichen Meldungen besser klingt. Bleibt Gelb übrig oder kostet das Entfernen Klang, werden auch Sätze mit anderen Harmonien angehört. Lieder behalten ihre eigene Suche.
     `rewrite.js` und `writer.js` schreiben außerdem alle Begleitstimmen gleichzeitig neu, Note für Note von vorn bis hinten, und behalten nur Anfänge ohne Rot und Gelb. Das gilt auch unter Liedern. Was schon die Liedmelodie allein gegen eine Regel hat, hält sie dabei nicht auf: Das heilt keine Begleitung, und der Befund bleibt sichtbar. Freiheiten, die der Regeltext erlaubt, kommen erst zum Zug, wenn es ohne sie nicht geht (`judge.js`). Findet sich gar kein Satz ohne Warnung, sucht der letzte Durchgang den mit den wenigsten, und die Oberfläche sagt das dazu.
- `imitation.js` läuft nur mit den Häkchen für Imitation und Pause. Es lässt `writer.js` alle Stimmen gemeinsam um ihre Einsätze herum schreiben, mit verschieden vielen Zusatztakten und in verschiedenen Oktavlagen gleichzeitig. Wo die ersten Versuche weit kommen, setzen die nächsten an. Das Modul gibt den besten Satz zum Nachhören an `refine.js`. Die Einsätze bleiben dabei, wie sie sind. `soggetto.js` sagt, was als Antwort zählt und wie ein Cantus oder ein Lied weitersingen kann. Jede gemeldete Antwort wird an den fertigen Noten nachgeprüft.
- Im Browser verteilen sich alle vier Stufen auf bis zu sechs Helfer (`src/worker/solverPool.js`). Sie starten nach dem Laden der Seite im Leerlauf, damit die erste Suche nicht auf sie wartet. Gerüste, die wahrscheinlich als Nächstes gebraucht werden, entstehen schon nebenher. Genügt bei Spezies 5 das erste Gerüst nicht, suchen die Helfer die übrigen gleichzeitig, samt den floriden Stimmen darüber.
- Bewertung und Prüfung bestehen aus vielen kleinen Funktionen, eine je Regel. Das ist auch eine Frage der Geschwindigkeit: Sehr lange Funktionen übersetzt der Browser immer wieder neu, und das dauerte zeitweise länger als die Suche selbst. Der Suche genügt oft die Auskunft „zu teuer“: Mit `stopWhen` hört die Prüfung auf, sobald das feststeht.
- `speciesFive.js` arbeitet floride Stimmen auf einem Achtelraster über dem Harmoniegerüst aus. Der Validator prüft dabei alle Stimmen gemeinsam.
- `melodyHarmony.js` klassifiziert die Töne der Vorgabe über benachbarte Harmonien. `fixedMelody.js` sucht die Begleitung auf den echten Einsatz- und Pausenzeitpunkten und prüft Kandidaten mit demselben Validator.
- `src/io/` – Parser (Text, ABC, MIDI, MusicXML) & Exporter (MusicXML SATB, MusicXML Klavierauszug mit Überbindungen, MIDI).
- `src/ui/` & `src/worker/` – Web-Oberfläche, Melodieeditor, Partitur, Web-Audio-Wiedergabe und Web Worker.
- `vendor/` – VexFlow 4.2.5 mit Bravura-Notenschrift und Lizenztexten. Der Standalone-Build bettet Bibliothek und Lizenzen ein.
