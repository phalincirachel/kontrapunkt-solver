# Imitation im Renaissance-Kontrapunkt

Diese Fassung läuft unabhängig von der parallel weiterentwickelten Anwendung. Zum Ausprobieren [app/standalone.html](app/standalone.html) im Browser öffnen. Die Datei enthält auch die Notendarstellung und die Rechenprogramme. Beide neuen Schalter im Bereich „Besetzung“ sind anfangs aus.

## Ausprobieren

1. Einen Cantus und eine Besetzung wählen. Für den ersten Versuch eignet sich der dorische Fux-Cantus mit zwei Stimmen und Spezies 3.
2. **Imitation** einschalten und den Kontrapunkt berechnen. Die neue Zeile bei der Partitur nennt Quelle, Antwort, Takt, Schlag, Tonzahl und gegebenenfalls die Verkürzung der Notenwerte. „Intervallgetreu“ bezeichnet gleiche Halbtonabstände. Bei einer diatonischen Antwort stimmen die Stufenabstände überein, etwa eine kleine anstelle einer großen Terz.
3. **Binnenpausen** lässt unabhängig davon eine kurze Pause in einer Gegenstimme zu. Die Suche bevorzugt eine Stelle direkt vor dem imitierten Motiv. Ein späterer erster Einsatz ist keine Binnenpause. Der Schalter erzwingt keine Pause.
4. Zum Vergleich beide Schalter ausschalten und erneut rechnen. Änderungen an den Schaltern betreffen die nächste Berechnung. Die Eingabe und eine bereits fertige Partitur bleiben erhalten.

Die beiden Optionen betreffen die Erzeugung eines neuen Satzes. Eine nachträgliche Bearbeitung kann ein Motiv verändern. Deshalb zeigt die Anwendung für eine bearbeitete Fassung keine alten Treffer weiter an. Für eine spätere Neuberechnung mit Fixierungen lassen sich die betreffenden Noten wie gewohnt schützen.

## Drei Hörbeispiele

Die WAV-Dateien verwenden den eingebauten Klang der Anwendung bei 92 Vierteln pro Minute. Im [vierstimmigen C-Dur-Satz](Hoerbeispiele/01-C-Dur-zwei-Antworten.wav) antwortet der Alt bei etwa 4 Sekunden und der Tenor bei etwa 12 Sekunden. Im [dorischen Duo](Hoerbeispiele/02-Dorisch-Intervalltreue-Antwort.wav) setzt die Antwort bei 2,7 Sekunden ein. Im [G-Dur-Trio](Hoerbeispiele/03-G-Dur-Binnenpause.wav) hört man vor der Antwort bei 5,3 Sekunden die Sopranpause.

Die Zeitangaben gelten für die beigelegten Dateien. Ein neuer Suchlauf kann eine andere Fassung finden. Im Mischer lassen sich die beteiligten Stimmen zum Vergleich einzeln hören. Die Zahlen beziehen sich auf die Prüfung inklusive Dissonanzen vor dem Export.

| Beispiel | Hörstelle | Rot / Gelb / Grün |
| --- | --- | --- |
| [C-Dur als MIDI](Hoerbeispiele/01-C-Dur-zwei-Antworten.mid) · [MusicXML](Hoerbeispiele/01-C-Dur-zwei-Antworten.musicxml) | Der Sopran beginnt mit C–D–E–F–G in Ganzen. Der Alt setzt in Takt 2 auf Schlag 3 mit A–H–C–D in Halben ein. In Takt 5 auf Schlag 3 führt der Tenor A–H–C–D–E in Vierteln weiter. | 0 / 0 / 9 |
| [Dorisch als MIDI](Hoerbeispiele/02-Dorisch-Intervalltreue-Antwort.mid) · [MusicXML](Hoerbeispiele/02-Dorisch-Intervalltreue-Antwort.musicxml) | Der Bass singt D–F–E–D. Der Sopran antwortet ab Takt 2 auf Schlag 1 mit A–C–H–A in Vierteln. | 0 / 0 / 1 |
| [G-Dur als MIDI](Hoerbeispiele/03-G-Dur-Binnenpause.mid) · [MusicXML](Hoerbeispiele/03-G-Dur-Binnenpause.musicxml) | Der Sopran pausiert in Takt 2 auf Schlag 4. In Takt 3 antwortet er mit D–E–Fis–D auf G–A–H–G des Basses. | 0 / 1 / 4 |

Die einzige gelbe Meldung im dritten Beispiel ist die Binnenpause selbst. Beim erneuten Einlesen von MIDI oder MusicXML bleiben die klingenden Noten und Pausenzeiten erhalten. Die Freigabe der Binnenpause und der Motivbericht sind Informationen aus dem Suchlauf und werden nicht als eigene Datenfelder exportiert. Bei erneuter strenger Prüfung kann die Lücke daher rot erscheinen.

## Was als gute Antwort zählt

Die Suche verwendet die tatsächlich klingende Vorgabe einschließlich der vom normalen Solver gewählten Oktavlage. Ein Motiv besteht aus zusammenhängenden Neuansätzen. Eine Bindung liefert keinen zweiten Ton. Eine Pause beendet das Motiv. Die Suche bevorzugt vier bis sechs Töne am Beginn, prüft auch markante Wendungen im weiteren Verlauf und kann bei schwierigem Material auf drei verschiedene Töne mit einem Sprung zurückgehen. Eine bloße Dreitonleiter genügt dafür nicht.

Die Antwort muss später in einer anderen Stimme beginnen. Die Suche berücksichtigt Stimmlage, Einsatzzeit, Überlappung, Tonabstände, die Proportion der Dauern und den umgebenden Satz. Eine zweite Gegenstimme kann denselben Kopf mit abweichender Fortsetzung übernehmen. Die letzten zwei Takte bleiben für die Kadenz frei. In einem kurzen Satz oder bei sehr gleichförmigem Material kann die normale Lösung musikalisch die bessere Wahl bleiben. Dann nennt die Anzeige den Grund.

Jeder Vorschlag wird als ganze Partitur mit den Standardregeln und gegebenenfalls dem persönlichen Profil geprüft, jeweils auch in der Dissonanzprüfung des Editors. Eine neue Antwort darf weder Rot enthalten noch die Anzahl oder Kosten der übrigen gelben Befunde erhöhen. Bereits im normalen Satz vorhandene Warnungen können bleiben. Die Suche prüft außerdem Klangschärfe, das Zusammentreffen harmoniefremder Töne, Rhythmus und melodische Qualität. Grüne Hinweise können sich in begrenztem Umfang ändern.

**§18 und die Pause.** Die [Regelquelle](../Artinfuser_Counterpoint_rules.md) führt zusätzliche Pausen in Gegenstimmen als Gelb. Der bestehende Solver behandelt jede Lücke innerhalb einer Stimme als Rot. Nur für die eine ausdrücklich geplante Pause prüft diese Kopie Stimme, Anfang, Ende, Lage und Dauer separat und meldet `Y18_REST`. Das ist eine sichtbare gelbe Meldung. Nicht geplante Lücken, Überlappungen, Eingriffe in den Cantus und ein abgeschnittener Schluss erhalten keine Freigabe. Wer möglichst null Gelb erreichen möchte, lässt „Binnenpausen“ aus.

## Ergebnisse der Testläufe

Im Modus „Schnell“ wurden die acht Cantus-Vorlagen jeweils zwei- und dreistimmig geprüft. Acht weitere Fälle decken verschiedene Besetzungen, die Spezies 4 und 5, Isorhythmik, Dreiertakt und eine rhythmische Vorgabe ab. Die Prüfung umfasst die Dissonanzmeldungen des Editors.

| Test mit 24 Fällen | Imitation | Imitation und Binnenpausen |
| --- | ---: | ---: |
| Ohne Rot | 24 | 24 |
| Ohne Rot und Gelb | 20 | 11 |
| Antwort nachgewiesen | 22 | 22 |
| Davon mit mindestens vier Tönen | 19 | 19 |
| Davon mit dem Cantusanfang | 20 | 19 |
| Tatsächliche Binnenpause | 0 | 12 |

Die drei kurzen Antworten und die beiden Fälle ohne geeignete Imitation sind in der Gesamtbilanz enthalten. Ohne Binnenpausen waren 20 der 22 nachgewiesenen Antworten frei von Rot und Gelb. Die beiden Fassungen ohne Antwort betreffen den dreistimmigen mixolydischen Cantus und eine kurze rhythmische Vorgabe. Bei der mixolydischen Aufgabe hätten die untersuchten kurzen Antworten die Dissonanzen stärker hervortreten lassen.

Die vier Fälle mit Gelb im ersten Lauf wurden zusätzlich mit „Gründlich+“ geprüft. Beim vierstimmigen C-Dur-Satz mit Cantus im Tenor entfielen zwei gelbe Befunde. Der Sopran antwortete eine Oktave über dem Tenor. Bei der rhythmischen Vorgabe gelang ein Satz ohne Rot und Gelb, weiterhin ohne Antwort. In den dreistimmigen Sätzen mit dorischem und mixolydischem Cantus blieb je eine Warnung nach §61. Diese gezielte Nachprüfung ist keine zweite vollständige Testreihe.

Der allgemeine Benchmark blieb bei ausgeschalteten Zusatzoptionen vor und nach der Änderung in 110 von 110 Fällen rotfrei. Die mittlere Zahl gelber Befunde betrug 1,24 vor und 1,23 nach der Änderung. Die zeitabhängige Suche kann sich zwischen Läufen unterscheiden.

Die separate Vorlagenprüfung mit stabilen Zeitbudgets ergab vor und nach der Änderung 96 von 96 Sätzen ohne Rot, davon 58 ohne Gelb. In allen 96 Kombinationen waren die Zahl der roten, gelben und grünen Befunde sowie die Suchstufe jeweils gleich. Die Prüfung kontrollierte auch die Tonfolge des Cantus nach Rückrechnung der Transposition. Die vollständige Testsuite und der Browsertest der Einzeldatei in Chrome waren erfolgreich.

## Hintergrund und Übergabe

[Musikalische Vorbilder und Grenzen](IMITATION.md) erläutert die Entscheidungen anhand von Josquin und Palestrina. Der Ordner ist ein separater Arbeitsstand. Für die spätere Übernahme die Änderungen gezielt mit dem dann aktuellen Solver abgleichen. Eine komplette Rückkopie würde die parallele Weiterentwicklung überschreiben.
