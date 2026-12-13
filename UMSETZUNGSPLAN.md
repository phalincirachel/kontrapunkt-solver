# Kontrapunkt Standalone – Arbeitsplan

Stand 13. Dezember 2026 · Bestandsaufnahme und Vorversuch im Anhang beziehen sich auf die Ausgangsfassung `a36d26f`.

## Aktueller Arbeitsstand

[Lokale Anwendung](app/standalone.html) · [Bedienung und Vergleichsläufe](app/README.md)

| Paket | Umgesetzt | Offen |
|---|---|---|
| 1 · Vergleich | 432 kurze Fälle definiert, paarweise Ausführung mit Fortsetzung und automatischer Kurzbilanz. | Breite Messreihe und Hörvergleich. Die zwei neuen Kurzpaare mit simulierter Solver-Uhr lieferten in beiden Stufen dieselben Noten und Akkorde. |
| 2 · Befunde | Gemeinsame Erklärung für Liste und Vignetten, Bedienung per Maus, Tastatur und Touch, Sprung zur Regel. | Weitere Meldungen um den Ausgangston und die konkrete Bewegung ergänzen. |
| 3 · Auftakte | Eingabe, Import, Begleitung, Prüfung, Wiedergabe und Export. Unten lassen sich die Taktstriche korrigieren. | Taktwechsel und feinere Unterteilungen als Achtel bleiben außerhalb des unterstützten Rasters. |
| 4 · Regelprüfer | Ein- und Mehrstimmigkeit unterscheiden, Stimmen zuordnen, Noten und Akkorde ändern, neu prüfen und Änderungen rückgängig machen. | Mehr unabhängige Referenzdateien mit überlappenden und sich kreuzenden Stimmen auswerten. |
| 5 · Regelmenü | Alle 71 Abschnitte nachschlagbar, 93 Prüfungen einstellbar. Beispiele und getrennte Einstellungen für den ersten Basssprung, den Hochpunkt und die Randtöne. | Frühe Suchfilter verwenden weiterhin die Standardregeln. Abdeckung der Einzelbedingungen weiter mit der Markdown-Quelle abgleichen. |
| 6 · Fixierungen | Noten einschließlich Bindungen, Pausen, Bereiche einer Stimme und Akkorde sperren. Lokale Überarbeitung, Konflikte weiter anzeigen, Änderungen rückgängig machen. | Rhythmus bleibt erhalten. Eine komplette Neugenerierung mit Sperren und die dauerhafte Speicherung der Sperren sind noch offen. |
| 8 · Fortlaufend | [Überlagerungen](KLANGPRUEFUNG.md) als Klangpräferenz und einzeln abspielbare Stellen. Die Reparatur prüft auch Tonpaare und Harmoniewechsel. | Mehr gelbe Befunde durch musikalische Änderungen vermeiden. Rechenzeit und Speicherverbrauch langer fünfstimmiger Sätze mit Spezies 5 bleiben offen. |

Im Vergleich mit dem vorherigen Stand fiel die Zahl gelber Hinweise in 110 Benchmarkfällen von 268 auf 234 und in 80 Vorlagenkombinationen von 179 auf 159. Alle 190 Ergebnisse blieben ohne Rot. 52 Fälle hatten weniger, 135 gleich viele und drei mehr gelbe Hinweise. Mehr Gelb gab es in den Benchmarkfällen 39 und 108 sowie in C-Dur mit vier Stimmen und Cantus im Alt. Der Benchmark arbeitet mit Zeitgrenzen, die Vorlagenmatrix mit simulierter Uhr.

Die Zahlen enthalten die korrigierten Einstufungen nach §§32 und 57. Der zusätzliche automatische Reparaturschritt allein senkte in einem der 190 Fälle den gelben Punktwert. Die Zahl der gelben Meldungen und der erfassten Überlagerungen blieb bei diesem Schritt gleich. In der gezielten Sechstaktprobe entfernte die manuelle Reparatur die Sekunde auf Schlag 4. Eine allgemeine Verbesserung der Geschwindigkeit oder der musikalischen Qualität ist noch nicht belegt. Die Suchstufe bleibt unverändert. Paket 7 ist weiterhin geplant.

**Erstes nutzbares Ziel ist ein verlässlicher Regelprüfer.** Wer eine Partitur lädt, soll eine markierte Stelle verstehen, die Note oder den Akkord ändern und die Wirkung sofort sehen können. Die lokale Überarbeitung erhält geschützte Stellen. Für die Imitation verwenden wir dieselbe Technik, um ein Motiv und seine zeitversetzte Antwort zu erhalten.

[Reihenfolge](#reihenfolge-und-abhängigkeiten) · [Vergleichstests](#1-kurze-breite-vergleichstests) · [Regelprüfer und Editor](#4-ein-unteres-fenster-für-prüfung-und-bearbeitung) · [Regelkatalog](#5-regelkatalog-und-einstellbare-gewichtung) · [Fixierungen](#6-stellen-fixieren-und-den-übrigen-satz-verbessern) · [Imitation](#7-imitation-als-eigene-satzaufgabe) · [Messwerte](#anhang-messwerte-des-vorversuchs)

## Link und Version

- [Öffentlich erreichbar ist der ältere Generator für Spezies 1–3](https://phalincirachel.github.io/kontrapunkt/neuer%20gpt%20version%203er.html). Der Direktabruf lieferte HTTP 200 und den passenden Seitentitel.
- [Die aktuelle Standalone-Datei für Spezies 1–5 liegt hier im Projekt](app/standalone.html). Für diese Fassung konnte ich keinen öffentlichen Link bestätigen. Die geprüften GitHub-Pages-Adressen unter `kontrapunkt-solver` und die naheliegenden Standalone-Pfade unter `kontrapunkt` lieferten HTTP 404. Unter ChatGPT Sites war kein entsprechendes Projekt gelistet.
- Falls die neue Fassung öffentlich bereitgestellt werden soll, bietet sich ein eigener stabiler Pfad im bestehenden öffentlichen Projekt an. Dort nur die geprüfte Einzeldatei als `index.html` ablegen, den alten Link erhalten, den neuen Link ohne Anmeldung öffnen und die Funktionen anhand eines kurzen Imports prüfen. Anschließend den bestätigten Link in der README dokumentieren. Eine Veröffentlichung ist ein eigener Schritt.

## Bestandsaufnahme

| Bereich | Geprüfter Stand | Konsequenz |
|---|---|---|
| MusicXML und MXL | Der Dateiimport unterscheidet eine Melodie von zwei bis fünf Stimmen. Ein mehrstimmiger Satz gelangt bereits direkt in die untere Partitur und wird geprüft. Oben steht zusätzlich eine gewählte Stimme zur Verfügung. | Bestehenden Weg absichern. Erkennung und nachträgliche Korrektur der Zuordnung haben Vorrang. |
| Untere Partitur | Ein Klick in die ruhende Partitur öffnet bereits einen Editor. Notenänderungen lösen die Prüfung, eine automatische Harmonieprüfung und den Neuaufbau der Exporte aus. | Einstieg sichtbar machen, Bedienung beider Editoren angleichen und manuell gesetzte Akkorde schützen. |
| Vignetten und Liste | Farbige Markierungen besitzen bereits Browser-Hinweise über SVG-`title`. Die Tabelle zeigt §, Überschrift und Detail. | Eine gemeinsame, konkrete Formulierung für Tabelle und eigenes Hinweisfenster verwenden. |
| Regeln | `ARTINFUSER_RULES` enthält 71 Diagnosecodes. Manche bündeln mehrere Sachverhalte, andere gehören zum selben Paragraphen. | Die gleiche Zahl wie bei §§ 1–71 belegt keine vollständige Abdeckung. Zunächst jede Teilregel und Ausnahme zuordnen. |
| Auftakt | Anfangspausen lassen sich setzen. Beim Dateiimport wird ein verkürzter erster Takt erkannt, sein Zeitversatz aber auch späteren Takten zugeschlagen. | Die musikalische Zeitachse vor Fixierungen und Imitation korrigieren. |
| Suche | „Gründlich+“ ist in der Oberfläche voreingestellt. Je nach Suchweg werden mehr Entwürfe untersucht oder mehr Verbesserungsdurchgänge versucht. | Den Qualitätsgewinn pro Fall messen. Ergebnisse der beiden Stufen können auseinanderlaufen. |

### Drei kurze Prüffälle aus der Bestandsaufnahme

1. **Vierstimmiger Klavierauszug.** [Die mitgelieferte Datei](app/counterpoint_piano%2838%29.musicxml) hat acht Takte. Beim Laden ergaben sich vier Stimmen mit 20, 21, 19 und 17 Noten sowie 5 rote, 4 gelbe und 4 grüne Befunde. Nach Export und erneutem Import als Einzelstimmen und als Klavierauszug blieben Tonhöhen, Einsätze, Längen und diese Anzahlen gleich. Eine absichtliche Tonänderung erhöhte Rot von 5 auf 6. Das belegt die Neubewertung dieses Beispiels. Die musikalische Richtigkeit aller Befunde ist gesondert zu prüfen.
2. **Falsche Rollen trotz Beschriftung.** Bei einem dreitaktigen eigenen MusicXML-Export mit „Soprano (SP1)“ und „Bass (Melodie)“ wurde der Sopran beim Wiedereinlesen zum Cantus und der Bass zu Spezies 2. Die Stimmenzahl stimmt, die Prüfgrundlage kann trotzdem falsch sein.
3. **Viertelauftakt und drei volle Takte.** Im 4/4-Takt erwartet das bestehende Achtelraster die vier Einsätze bei 6, 8, 16, 24. Der Dateiimport liefert 6, 14, 22, 30. Im 3/4-Takt ergeben sich 4, 10, 16, 22 statt 4, 6, 12, 18. Die letzte Note dauert jeweils nur ein Viertel. Der bisherige MXL-Test prüft den ersten Einsatz, wodurch dieser Folgefehler unentdeckt bleibt.

Diese Stichproben liefen mit den JavaScript-Modulen unter Node.js. Die Bedienung mit Maus, Touch und Tastatur gehört zur späteren Abnahme im Browser.

## Reihenfolge und Abhängigkeiten

| Paket | Ergebnis für die Nutzer | Voraussetzung |
|---|---|---|
| 1 | Vergleichbare Ergebnisse für Qualität und Laufzeit | Aktueller Stand, vor Eingriffen in die Suche |
| 2 | Eine präzise Fehlerangabe und verständliche Vignetten | Kann gleichzeitig mit 1 beginnen |
| 3 | Verlässliche Taktpositionen und echte Auftakte | Kurze Importbeispiele aus der Bestandsaufnahme |
| 4 | Partitur laden, direkt prüfen, Noten und Akkorde ändern | Gemeinsame Angaben aus 2 und Zeitachse aus 3 |
| 5 | Regelkatalog und persönliche Gewichtungen | Katalog ab 2, Anwendung auf Suche und Bearbeitung nach 1 und 4 |
| 6 | Einzelne Stellen fixieren und den übrigen Satz verbessern | Bearbeitbarer Satz aus 4 und einheitliche Bewertung aus 5 |
| 7 | Motiv auswählen, imitieren und den Satz darum ausarbeiten | Zeitachse aus 3 und Fixierungen aus 6 |
| 8 | Schnellere Suche mit nachgewiesener Qualität | Erste Messungen ab 1, Prüfungen nach jeder Änderung und abschließend für 6 und 7 |

**Empfohlene erste Lieferung.** Die Pakete 2 bis 4 ergeben zusammen den Regelprüfer für MusicXML/MXL. Mit dem Vergleich aus 1 und der Laufzeitanalyse aus 8 gleichzeitig beginnen. Die Verwendung eigener Regelprofile in der Suche, das automatische Verbessern und die Imitation können dann jeweils gesondert erprobt und freigegeben werden.

## 1. Kurze, breite Vergleichstests

**Fragestellung.** Für welche Besetzungen liefert „Gründlich+“ hörbar oder regeltechnisch bessere Sätze, wie oft fällt es zurück und wie viel Wartezeit kostet der Unterschied?

**Warum eine Stichprobe sinnvoll ist.** Für den Cantus gibt es fünf Plätze. Jeder der vier übrigen Plätze bietet fünf Spezies oder „aus“. Wenn mindestens eine Begleitstimme aktiv ist, ergeben sich rechnerisch 5 × (6⁴ − 1) = 6.475 Rollenverteilungen. Mit sieben Modi, zwölf Grundtönen und zwei Taktarten sind das bereits 1.087.800 mögliche Einstellungen vor der Auswahl einer Melodie. Einige davon sind musikalisch problematisch. Deshalb alle Vorlagen systematisch erfassen und freie Kombinationen so auswählen, dass möglichst viele unterschiedliche Paare von Merkmalen vorkommen.

1. Einen gemeinsamen Fallkatalog für beide Stufen anlegen. Jeder neue Vergleich enthält **höchstens acht Takte einschließlich Auftakt**. Kurze Cantus firmi mit musikalisch schlüssigem Anfang und Schluss verwenden. Bei Varianten der längeren Vorlagen den Kadenzbereich erhalten und die neue Übergangsstelle prüfen. Eine abgeschnittene Phrase verfälscht das Ergebnis.
2. Für die schnelle Kontrolle zunächst vier bis sechs zum Eingriff passende Fälle verwenden. Die 24 festen Paare aus dem Anhang dienen dem nächsten Vergleich. Für die breite Untersuchung schlage ich **336 Kombinationen** vor. Sie ergeben sich aus 12 Besetzungsvorlagen × 7 Modi × 2 Taktarten × 2 unterschiedlichen Kurzmelodien. Je Kombination beide Stufen rechnen, also 672 gewertete Läufe vor Wiederholungen. Die zwölf Grundtöne sowie Längen von vier bis acht Takten ausgewogen verteilen. Kleine Dreitakter dienen zusätzlich als Grenzfälle.
3. Weitere **mindestens 96 gezielte Fälle** für freie Besetzungen, Cantus in allen verfügbaren Lagen einschließlich Mezzosopran, mehrere bewegte Stimmen, enge Stimmumfänge, Vorhalte, Spezies 5, rhythmisch freie Vorgaben, verschiedene Harmoniewechsel und Auftakte vorsehen. Später Fixierungen und Imitationen ergänzen. Für jeden Merkmalsvergleich die tatsächlich erfassten Kombinationen ausweisen. Seltene oder bisher fehlende Kombinationen gezielt nachziehen.
4. Fälle reproduzierbar in kleine fortsetzbare Gruppen teilen. Pro Fall beide Stufen auf derselben Maschine nacheinander messen und die Reihenfolge wechseln. Aufwärmläufe ausklammern. Zuerst breit messen, dann Abweichungen, langsame Fälle und eine vorab festgelegte Zufallsauswahl mindestens dreimal wiederholen. Keine parallelen Lasttests während der Zeitmessung. Einen Teil der Beispiele für die unabhängige Schlusskontrolle zurückhalten.
5. Zwei Messungen auseinanderhalten. Bei festem Arbeitsumfang wird geprüft, ob ein Codeumbau das Ergebnis ändert. Unter echten Zeitgrenzen wird geprüft, was Nutzer tatsächlich erhalten. Die aktuelle Suche nutzt teilweise Zeitlimits. Ein bloßer Zeitunterschied kann dadurch die gewählte Lösung ändern.

**Auswertung je Paar.** Vorgabe, Taktart, Stimmen, Noten, Akkorde, Transposition, Suchstufe, Abbrüche und Laufzeit speichern. Mit derselben unveränderten Referenz beide Ergebnisse neu prüfen. Zuerst die Zahl roter Befunde vergleichen, dann die gewichteten gelben, dann wie im Hauptsolver `14 × grüne Kosten + musikalischer Strafwert`. Beide Bestandteile auch einzeln ausweisen. Identische Partituren von unterschiedlich klingenden Gleichständen trennen.

Für Spezies 5 zusätzlich Rhythmuswarnungen, Vielfalt der Figuren und Beeinträchtigung der anderen Stimmen erfassen. Für rhythmisch freie Vorgaben auch deren exakte Erhaltung und zusätzliche Harmoniewechsel prüfen. Die jeweiligen Suchverfahren verwenden teilweise eigene Kriterien. Ein gemeinsamer Gesamtwert könnte einen Verlust in einer dieser Gruppen überdecken.

Ausgeben, wie oft Plus gewinnt, gleichzieht oder verliert, dazu typische Laufzeit, 95. Perzentil, langsamste Fälle und Zeit bis zur ersten brauchbaren Lösung. Fälle mit mehr Rot, neuem `best_effort`, Fehlern oder verlorenen Vorgaben einzeln aufführen. Auffällige Unterschiede und eine zufällige Auswahl verdeckt in wechselnder Reihenfolge anhören. Kriterien sind Singbarkeit, Eigenständigkeit der Stimmen, Spannungsbogen, Wiederholungen, Vorhaltsbehandlung und Kadenz. Rechnerische und gehörte Qualität getrennt dokumentieren.

**Entscheidung über Plus.** Bei verlässlichen Gewinnen die zusätzliche Suche erhalten. Wenn nur einzelne Gruppen profitieren, dort gezielt weiterrechnen. Bei Gleichstand die schnellere Lösung bevorzugen. Sobald Plus schlechtere Kandidaten liefern kann, soll es die beste gefundene „Gründlich“-Fassung behalten und nur bei nachweislicher Verbesserung ersetzen. Die Voreinstellung erst nach der breiten Messung beurteilen.

**Bestehende Tests einordnen.** `tests/quality-comparison.mjs` ist ein guter Ausgangspunkt. Es muss unter anderem Taktart, Stimmumfänge, Harmonierhythmus und die korrekte Länge der Schlusstakte erhalten. Der bestehende Benchmark verwendet `fast`, die Vorlagenmatrix `standard` und eine simulierte Uhr. Beide beantworten den Vergleich der zwei höchsten Stufen allein nicht.

## 2. Hinweise in der Partitur und Regelverzeichnis gemeinsam entwerfen

**Gestaltungsvorschlag.** In der normalen Ansicht stehen musikalische Begriffe im Vordergrund. Die Herkunft „Artinfuser“ einmal bei den Informationen zum Regelwerk nennen. Paragraphen und Querverweise sind im Untermenü nachschlagbar. In der Befundliste entfallen die eigene Paragraphenspalte und die zweite Überschrift. Schweregrad, Ort und Stimmen erscheinen pro Befund einmal. Die knappen Vignetten bleiben farbig und erhalten bei Bedarf ein kurzes musikalisches Kürzel wie „5∥“ mit ausgeschriebenem zugänglichem Namen.

> **Rot · Takt 3, Zählzeit 2 · Sopran und Bass**  
> Beide Stimmen steigen von C–G nach D–A. So entstehen zwei parallele reine Quinten.

- Die Meldung soll die konkrete Bewegung, gegebenenfalls den betroffenen Ton, den erwarteten Anschluss und die Ursache nennen. Als Daten dafür Ausgangs- und Zielstelle, beteiligte Stimmen, Tonhöhen und Intervalle erfassen. Nur tatsächlich bekannte Angaben einsetzen. Bei der Auswahl beide Stellen im Notenbild markieren.
- Eine gemeinsame Textfunktion für Liste, Vignette und Punkte an den Stimmen nutzen. In beiden vorhandenen Sprachen pflegen. Die Tabelle kann den Ort in einer eigenen Spalte zeigen, das kleine Fenster setzt ihn in die erste Zeile. Keine Dopplung innerhalb derselben Ansicht.
- Mit der Maus beim Überfahren, per Tastatur beim Fokussieren und auf dem Mobilgerät beim ersten Antippen ein eigenes Fenster öffnen. Bei mehreren Befunden an einer Stelle alle erreichbar machen. Über „Zur Liste“ gezielt springen. Escape, erneutes Tippen oder Tippen außerhalb schließt das Fenster. Keine Note setzen, Wiedergabe versetzen oder ungefragt scrollen.
- Für den Katalog jeden Diagnosecode einer oder mehreren Teilregeln mit eigener stabiler Kennung zuordnen. Mehrdeutige Sammelmeldungen zuerst auflösen. Eine andere Sprache, Farbe oder Gewichtung darf die Kennung nicht ändern.

**Abnahme.** Derselbe Befund hat in Liste und Partitur denselben Sinn. Bei zwei gleichzeitigen Fehlern ist jeder einzeln anwählbar. Nach einer Korrektur verschwinden veraltete Hinweise. Bei schmalem Bildschirm bleibt das Fenster vollständig lesbar.

**Betroffene Stellen** sind `ui/main.js`, `ui/scoreRenderer.js`, `ui/i18n.js`, `ui/staffInteraction.js` und die Diagnosedaten aus `validator/validator.js`. Alle Modulpfade im Plan beziehen sich auf `app/src/`.

## 3. Echte Auftakte und eine gemeinsame Zeitachse

1. Die beiden fehlerhaften Auftaktbeispiele aus der Bestandsaufnahme als Tests festhalten. Eine gemeinsame Funktion rechnet Takt und Zählzeit in die Position im Stück um. Ein Auftakt darf intern rechtsbündig im bestehenden Raster liegen. Seine tatsächliche Länge bleibt zusätzlich gespeichert. Der Versatz gilt genau einmal, ausschließlich am Anfang.
2. Neben der Taktart „Auftakt“ mit Länge im unterstützten Achtelraster anbieten. Den kurzen Takt als „Auftakt“ anzeigen, den ersten vollständigen Takt als Takt 1. Bei einer eingegebenen Anfangspause die volle Taktlänge erhalten. Eine später einsetzende Einzelstimme kann in einem vollständigen Takt beginnen.
3. Beim Einlesen die tatsächliche Taktlänge über alle Stimmen prüfen. Unvollständige Takte, explizite Anfangspausen, Taktwechsel und fehlende Stimmen unterscheiden. Unklare Fälle mit korrigierbarer Vorschau kennzeichnen. Dieselbe Zeitachse für Dateiimport, Notentext, Notensatz, Anklicken, Abspielen, Prüfen und Export verwenden.
4. Begleitstimmen dürfen im tatsächlich vorhandenen Auftakt oder erst im ersten vollen Takt einsetzen. Kein Ton darf in der rechnerischen Auffüllung vor dem Stück entstehen. Regeln für Cantus, Einsatz, Schluss, metrische Schwerpunkte und Harmonie anhand §§ 16–19, 22 und 57 abgleichen. Eine freie Auftaktmelodie als solche kenntlich machen. Einen verkürzten Schlusstakt beim Import erhalten und getrennt prüfen, keine automatische Kürzung des letzten Takts.

**Abnahme.** Achtel-, Viertel- und längere Auftakte in 3/4 und 4/4 testen, darunter eine übergebundene Note, eine erst im Volltakt einsetzende Stimme und eine echte Anfangspause als Gegenprobe. Nach MusicXML-Export und erneutem Import müssen sämtliche Einsätze, Dauern und Taktpositionen stimmen. MIDI und Wiedergabe beginnen ohne künstliche Vorlaufpause.

**Betroffene Stellen** sind `theory/meter.js`, `theory/score.js`, `ui/melodyDraft.js`, `io/musicxmlImport.js`, `io/parsers.js`, `io/musicxml.js`, `solver/entryPlan.js`, die jeweiligen Suchwege, Regelprüfung und Wiedergabe.

## 4. Ein unteres Fenster für Prüfung und Bearbeitung

### 4a. Datei öffnen und die Stimmen zuordnen

| Erkannter Inhalt | Verhalten |
|---|---|
| Eine Stimme | Oben laden. Taktfüllende gleich lange Töne als Cantus behandeln, bewegte Melodien mit ihrem Rhythmus erhalten. Ein früheres Ergebnis darf nicht als zugehörige Analyse erscheinen. |
| Zwei bis fünf eigenständige Stimmen | Originalsatz sofort unten zeigen und prüfen. Keine Neuberechnung der Noten. Eine erkannte Vorgabestimme kann zusätzlich oben stehen. |
| Unklare Zuordnung | Vorläufige Analyse kennzeichnen. Stimmen, Modus, Tonart, Spezies und gegebenenfalls Cantus in einer kompakten Vorschau korrigieren lassen. Auch „Kein Cantus“ zulassen, wenn die Partitur als freier Satz geprüft wird. |
| Nicht vollständig darstellbare Datei | Betroffene Spuren, Takte oder Notenwerte nennen und eine bewusste Auswahl anbieten. Keine Stimmen stillschweigend verwerfen und keine unbemerkte Rundung. |

- MusicXML/MXL zuerst absichern. Part- und Stimmbezeichnungen, Notensystem, Stimmnummer, gleichzeitige Töne, Pausen, Bindungen und Verlauf gemeinsam auswerten. Eindeutige Beschriftungen mit musikalischer Plausibilität abgleichen. Bei Kreuzungen die Identität der Stimme bewahren. Vermutungen kenntlich machen. Die fehlende Cantus-Angabe darf keine Stimme von der Prüfung ausnehmen.
- Jede Rollenänderung muss den Satz unten neu prüfen. Die gewählte Kopie oben für die nächste Generierung und die Prüfrolle unten verständlich unterscheiden. Änderungen unten vor einem versehentlichen Überschreiben durch eine neue Berechnung schützen.
- Vorhandene Akkordangaben, soweit darstellbar, übernehmen. Andernfalls Akkorde vorschlagen und als geschätzt markieren. Die Analyse darf einen fraglichen Akkord nicht ungefragt austauschen, um die Fehlerzahl zu verkleinern. Bei einem geladenen Satz „Geprüft“ anzeigen. Die heutige Kennzeichnung als Suchergebnis mit `best_effort` ist dafür missverständlich.
- MIDI liest bisher nur Tonanfänge einer geeigneten Spur, ABC liefert eine Tonfolge. Im nächsten Ausbauschritt MIDI-Spuren, Kanäle, Einsätze und Enden sowie bei ABC explizite Stimmen und Dauern auswerten. Bei unsicherer Trennung eine Zuordnung anbieten. Die einfache Texteingabe bleibt für einzelne Melodien verfügbar.

**Abnahme.** Mit beschrifteten Referenzdateien Stimmenzahl, Stimmverlauf, Tonhöhe und Schreibweise, Einsatz, Dauer, Takt, Rollen und erkannte Befunde getrennt vergleichen. Einzelstimmen, Klavierauszüge, Stimmkreuzungen, mehrere Stimmen auf einem System, vom Programm selbst exportierte Sätze und absichtlich regelwidrige Beispiele einbeziehen. Ein mehrstimmiger Satz soll auch ohne Start des Generators vollständig prüfbar sein.

### 4b. Noten und Akkorde ändern

1. „Bearbeiten“ in der unteren Werkzeugleiste sichtbar anbieten. Die vorhandenen Befehle für Auswahl, Notenwerte, Punktierung, Pausen, Bindungen, Vorzeichen, Transposition, Kopieren, Löschen, Rückgängig und Wiederholen mit dem oberen Editor teilen. Direkte Notenauswahl erhalten. Aktive Stimme deutlich markieren.
2. Durch Anklicken eines Akkords Stufe, Qualität, Umkehrung und Geltungsbereich ändern. Auch Akkordwechsel innerhalb eines Takts bearbeiten. Zwischen vorgeschlagenem, manuell gesetztem und für die Suche fixiertem Akkord unterscheiden. Die Option „Automatisch bestimmen“ stellt die Schätzung gezielt wieder her.
3. Nach jeder abgeschlossenen Eingabe die ganze Partitur neu bewerten, inklusive benachbarter Takte und aller Stimmen. Regelwidrige Eingaben zulassen und anzeigen. Noten oder manuelle Akkorde nur auf ausdrücklichen Verbesserungsbefehl verändern. Kurze Eingabefolgen zusammenfassen und veraltete Berechnungsergebnisse verwerfen.
4. Ein gemeinsamer, versionierter Bearbeitungsstand hält Noten, Notenschreibweise, Stimmenrollen, Taktstruktur, Akkorde und später Fixierungen. Darauf greifen Analyse, Notenbild, Wiedergabe, Exporte und Rückgängig zu. Die heute getrennten Verfahren zur Akkorderkennung bei Import und Bearbeitung vereinheitlichen.

**Abnahme.** In einem geladenen und einem berechneten Satz eine Quintparallele erzeugen und wieder beseitigen. Einen Akkord unabhängig von den Noten ändern, anschließend eine Nachbarnote bearbeiten. Der manuelle Akkord muss erhalten bleiben. Rückgängig und Wiederholen stellen jeweils auch die richtige Analyse her. Exporte enthalten den zuletzt angezeigten Stand im Umfang des jeweiligen Formats.

**Betroffene Stellen** sind `io/musicxmlImport.js`, `io/parsers.js`, `ui/main.js`, `ui/resultEditor.js`, `ui/melodyEditor.js`, `ui/scoreRenderer.js`, `theory/score.js`, `worker/solver.worker.js` und `io/musicxml.js`.

## 5. Regelkatalog und einstellbare Gewichtung

**Oberfläche.** Das Untermenü „Regeln“ enthält alle §§ 1–71, thematisch sortiert nach Grundlagen, Rhythmus, Melodik, Zusammenklang, Harmonie und harmoniefremden Tönen. Suche nach Begriff oder Paragraph, Filter für Spezies, Stimmenzahl, Ampelfarbe und geänderte Einstellungen. Vom Hinweis in der Partitur gelangt man direkt zur zutreffenden Teilregel.

1. Ausschließlich [Artinfuser_Counterpoint_rules.md](Artinfuser_Counterpoint_rules.md) verwenden. Pro Teilregel eine kurze Erklärung, ein Notenbeispiel, Geltungsbereich, Ausnahmen, Fußnoten und Originaleinstufung dokumentieren. Auch relevante Tabellen abbilden. Grundlagen, Erlaubnisse und rein beschreibende Absätze als solche darstellen. Für sie wäre ein Strafwert irreführend.
2. Zu jeder prüfbaren Teilregel die Verbindung zu Diagnose, Testfall und den entscheidenden Stellen der Suche festhalten. Pro Regel mindestens einen passenden und einen unauffälligen Beispielsatz vorsehen, zusätzlich Grenzfälle und Ausnahmen. Fehlende Prüfungen offen ausweisen und vervollständigen. Bei einer neu erkannten roten Bedingung gleichzeitig Gerüstsuche, Ausarbeitung und abschließende Prüfung anpassen.
3. Das Standardprofil bleibt unverändert wiederherstellbar. Bei der ersten Änderung entsteht eine persönliche Kopie. Für die Farbe stehen Rot, Gelb und Grün zur Wahl. Regler und Zahlenfeld zeigen immer dasselbe Gewicht. Originalwert und Änderung anzeigen, einzelne Regeln oder das ganze Profil zurücksetzen können. Profil lokal speichern und bei Bedarf als Datei sichern.
4. Eine Prüfung ermittelt die zutreffenden Sachverhalte. Daraus entstehen sowohl die Referenzbewertung als auch die persönliche Wertung. Das aktive Profil steht am Ergebnis. Bei einem Wechsel den vorhandenen Satz sofort neu bewerten, ohne die Noten zu ändern. Die Referenz bleibt jederzeit einsehbar.
5. Die gewählte Einstufung muss auch die Generierung und Reparatur steuern. Rot hat in der Suche Vorrang. Gewichte ordnen Konflikte innerhalb derselben Stufe. Bei gleicher Gewichtung gelten die bisherigen Entscheidungsregeln. Wer eine Regel abstuft, muss auch passende Kandidaten erhalten können, die frühe Suchschritte bisher verwerfen. Ein hochgestuftes Verbot muss umgekehrt in allen Suchwegen ankommen. Technische Grenzen wie überlappende Noten einer einzelnen Stimme gesondert behandeln.

**Abnahme.** Einen Satz mit genau bekanntem Befund laden. Wechsel von Rot zu Gelb, Änderung nur des Gewichts und Rückkehr zum Standard einzeln testen. Liste, Vignetten, Summen, Suche, Reparatur und gespeicherte Einstellungen müssen zusammenpassen. Die Referenzprüfung desselben Satzes bleibt identisch. Außerhalb des Standardprofils ist klar erkennbar, welche Bewertung verwendet wurde.

## 6. Stellen fixieren und den übrigen Satz verbessern

**Bedienung.** Eine Note, eine Pause, einen Akkord oder eine markierte Passage auswählen und mit einem Schloss schützen. Die geschützte Stelle bleibt im Notenbild sichtbar. „Umgebung verbessern“ bietet eine Vorschau mit markierten Änderungen, Vorher-Nachher-Wiedergabe und Befundvergleich. Erst „Übernehmen“ ersetzt den bearbeiteten Satz. Verwerfen und Rückgängig bleiben möglich.

1. **Schutzumfang definieren.** Eine gesperrte Note behält Stimme, Einsatz, Dauer, Tonhöhe und Schreibweise, auch über einen Taktstrich. Eine gesperrte Pause bleibt frei. Ein gesperrter Akkord behält Lage im Takt, Dauer, Stufe und Umkehrung. Eine Bereichssperre schützt auch Lücken. Bei einer Kollision mit einer manuellen Bearbeitung die betroffenen Schlösser zeigen und gezieltes Entsperren anbieten.
2. **Vom vorhandenen Satz ausgehen.** Die unveränderte Partitur ist immer der erste Kandidat. Eine eventuell gewählte feste Vorgabestimme bewahren. Bei einer freien Analyse muss auch eine Reparatur ohne erfundenen Cantus möglich sein. Die bisherige Generierung erwartet exakt eine Vorgabestimme. Dafür einen eigenen Einstieg für die Überarbeitung vorsehen.
3. **Zuerst klein suchen.** Betroffene Stimmen und Takte aus den Befunden bestimmen. Zunächst einzelne Töne, dann ein bis zwei Takte mit ihrer Umgebung variieren. Erst bei Bedarf weitere Stimmen, Harmonien oder den ganzen freigegebenen Bereich hinzunehmen. Die Nachbartakte für Vorbereitungen, Auflösungen und Bewegung über Taktstriche immer mitprüfen.
4. **Schlösser in jeder Stufe durchsetzen.** Harmoniegerüst, Figuren, Spezies 5, freie Melodie, Nachbearbeitung und sämtliche Ausweichversuche müssen dieselben Fixierungen beachten. Auch bei Transposition oder Wechsel des Zeitrasters darf keine geschützte Stelle verrutschen. Vor der Übernahme jeden Schutz nochmals mit dem Original vergleichen.
5. **Konflikte sichtbar lassen.** Zwei festgelegte parallele Quinten bleiben ein Befund. Ein dritter, frei änderbarer Ton in ihrer Nähe kann trotzdem verbessert werden. Nur dann „durch Fixierung erzwungen“ melden, wenn alle relevanten Bedingungen feststehen. Ansonsten „keine bessere Lösung gefunden“ anzeigen. Eine Kollision zweier technisch unvereinbarer Vorgaben gesondert erklären.
6. **Kandidaten vergleichen.** Jede Verletzung einer Fixierung verwirft den Kandidaten. Unter den übrigen zuerst vermeidbare Regelverstöße senken, dann musikalische Qualität steigern. Bei Gleichstand so wenige ungeschützte Stellen wie möglich ändern. Eine Verschlechterung oder bloße Verlagerung der Fehler nicht automatisch übernehmen.

**Abnahmebeispiel.** In einem sechstaktigen Satz beide Stimmen einer Quintparallele in Takt 2 und 3 fixieren. In Takt 5 einen unabhängigen, lösbaren Fehler einbauen. Die Überarbeitung muss den zweiten Fehler beheben, den ersten zeigen und alle geschützten Noten exakt erhalten. Zusätzlich eine gesperrte Pause, einen übergebundenen Ton, einen falschen Akkord und einen vollständig gesperrten Satz prüfen.

## 7. Imitation als eigene Satzaufgabe

Nach § 15 ist Imitation eine eigene Übung. Deshalb schlage ich einen ausdrücklich aktivierbaren Modus vor. Standardmäßig bleibt das bisherige Verhalten erhalten. Die übrigen Regeln und etwaige Konflikte bleiben in der gewählten Bewertung sichtbar.

**Erste Ausbaustufe**

1. Oben in der Melodie oder unten in einer Stimme ein Motiv markieren. Quellstimme, Zielstimme, Ausschnitt, Einsatzabstand in Takten oder Zählzeiten, Richtung und Intervall wählen. Pausen, Auftakt und Bindungen gehören zum Motiv.
2. Wahlweise exakt um eine feste Zahl von Halbtönen transponieren oder diatonisch im gewählten Modus antworten. Die Vorschau zeigt beide Linien, den Zieltonumfang, betroffene vorhandene Noten und Konflikte mit Fixierungen. Vor einer Oktavversetzung oder einer Kürzung am Stückende eine Auswahl anbieten.
3. Für eine verbindliche Imitation das Motiv und die bestätigte Antwort schützen und alle freien Stimmen davor, dazwischen und danach ausarbeiten. Für eine flexible Antwort die erlaubten Abweichungen vorgeben, etwa am Kadenzanschluss. Jede Abweichung im Vergleich zum Motiv markieren. Eine unvereinbare Vorgabe begründen und alternative Einsatzzeiten oder Intervalle anbieten.
4. Bei einer Änderung der Vorlage die betroffene Antwort anzeigen und eine Neuberechnung anbieten. Bereits gesetzte fremde Fixierungen haben Bestand. Eine übernommene Antwort kann zur freien Bearbeitung gelöst werden.

**Konkreter Prüffall.** Der Sopran beginnt in C-Dur mit C5, D5, E5, G5 in Vierteln. Ein Takt später imitiert ihn der Tenor eine Oktave tiefer mit C4, D4, E4, G4. Im exakten Modus müssen alle vier Einsätze und Dauern übereinstimmen. Zweiter Test mit Auftakt und halbtaktigem Abstand. Dritter Test mit einer bereits gesperrten, widersprechenden Zielnote. Das Programm soll den exakten Konflikt zeigen und den vorhandenen Satz bewahren.

**Weitere Ausbaustufe.** Mehrere aufeinanderfolgende Einsätze, automatisch vorgeschlagene passende Einsatzorte, Engführung, Umkehrung, Vergrößerung und Verkleinerung der Notenwerte. Für jedes Verfahren erst die musikalische Abbildung prüfen, dann die Ausarbeitung der freien Stimmen. Diese Varianten sind Vorschläge für den Ausbau der zunächst offen beschriebenen Imitationsfunktion.

## 8. Laufzeit verkürzen und musikalische Qualität steigern

**Zuerst den langsamen Fall erklären.** Im ersten Vergleich mit drei Begleitstimmen in Spezies 2 dauerten sieben Takte in 3/4 rund 32 und 39 Sekunden. Die beiden Stufen lieferten denselben Satz. In dieser Besetzung können in der erweiterten Suche je Zwischenstand und Takt vor der Prüfung bis zu 10 × 10 × 10 Figurenkombinationen entstehen. Wie viel Zeit tatsächlich dort verloren geht, muss eine Laufzeitmessung zeigen.

### 8a. Rechenarbeit einsparen

1. Für kurze, typische und besonders langsame Beispiele getrennt messen, wie lange Harmoniegerüst, Vorauswahl, Ausarbeitung, erneute Versuche, Spezies 5, Regelprüfung und Schlussverbesserung dauern. Anzahl geprüfter und verworfener Kandidaten sowie den Zeitpunkt jeder echten Verbesserung protokollieren. In der Browserfassung zusätzlich Notensatz, Vorschau, Datenübertragung und Export messen.
2. Bei mehreren bewegten Stimmen schon während der Kombination eindeutige Unverträglichkeiten zwischen Figuren prüfen. Die restlichen Stimmen nur dann ergänzen, wenn der bereits feststehende Teil noch möglich ist. Alle Stimmenpaare und Ausnahmen berücksichtigen, besonders bei Kreuzungen. Bedingungen, die eine weitere Stimme oder Auflösung beeinflussen kann, erst mit vollständigem Kontext entscheiden.
3. Die vorhandenen Zwischenspeicher für Intervalle und Figuren vermessen. Identische Teilberechnungen aus Vorauswahl, breiterer Suche und Nachbearbeitung wiederverwenden, wenn Tonart, Takt, Stimmumfang, Harmonie, Stimmverlauf, Fixierungen und Regelprofil übereinstimmen. Speicher begrenzen. Gültigkeit mit Vergleichen gegen eine Berechnung ohne Zwischenspeicher belegen.
4. Bei häufig verworfenen Kombinationen das wiederholte Kopieren ganzer Notenfolgen vermeiden. Neue Takte zunächst durch Verweise auf die Vorgeschichte darstellen. Bei Gleichstand die bisherige Auswahlreihenfolge und die Vielfalt mehrtaktiger Harmonieverläufe erhalten.
5. Für den Editor die Regelprüfung unmittelbar ausführen. Die drei Exportfassungen erst beim Abruf oder nach einer kurzen Eingabepause erstellen und an den aktuellen Stand binden. Bei einer Teilprüfung stets auch übergreifende Regeln beachten und gegen die vollständige Prüfung vergleichen.

### 8b. Frei gewordene Zeit musikalisch einsetzen

- Den besten vollständigen Satz sichern. Plus kann von diesem Stand aus zusätzliche Harmonien, andere Einsatzzeiten und lokale Varianten untersuchen. Gemeinsame Vorarbeit wiederverwenden, um zwei vollständige Durchläufe zu vermeiden. Besonders prüfen, ob eine bessere Zwischenlösung durch einen Zeitablauf oder eine frühere Auswahl verloren geht.
- An wiederkehrenden Schwächen arbeiten. Bei stockenden Linien alternative Tonfolgen erproben, bei gleichzeitigem Höhepunkt mehrerer Stimmen eine Linie versetzen, vor der Kadenz Leittonführung und Bassbewegung zusammen prüfen. Bei Vorhalten Vorbereitung und Auflösung gemeinsam verändern. Jede Maßnahme einzeln gegen dieselben Fälle messen und anhören.
- Suchbreite, Zahl der geprüften Schlüsse oder Regeln pauschal zu reduzieren wäre mit dem Qualitätsziel unvereinbar. In der erweiterten Suche bleiben gelbe Ausnahmen möglich. Zeitabhängige Regeln mit den wirklichen Einsatzzeiten und Dauern prüfen. Bei einem gezielten Oktavversuch keine weitere automatische Oktavverschiebung auslösen.

**Freigabekriterien.** Bei reinen Beschleunigungen unter festem Arbeitsumfang sollen die Ergebnisse einschließlich Akkorden und Befunden identisch bleiben. Bei musikalischen Verbesserungen muss es auf der zurückgehaltenen Stichprobe nachvollziehbare Gewinne geben. Keine Verschlechterung eines Vergleichsfalls durch einen besseren Mittelwert verdecken. Zusätzliche rote Befunde, neue Ausweichlösungen, höhere Strafwerte, hörbare Rückschritte und beschädigte Vorgaben einzeln klären. Bei geänderten Prüfregeln alte und neue Partituren nochmals mit derselben korrigierten Referenz prüfen. Laufzeitgewinne müssen sich im Median und bei langsamen Fällen wiederholen. Eine Stichprobe kann für alle denkbaren Eingaben keine Verlustfreiheit beweisen.

## Prüfungen und Auslieferung

| Zeitpunkt | Vorgesehene Prüfung aus `app/` |
|---|---|
| Während der Arbeit | Kurze Fälle des jeweiligen Pakets, `npm test` und `npm run test:rules`. Für die Suche zusätzlich `npm run loop` als erste Diagnose. |
| Vor und nach Änderungen an Solver oder Validator | `npm run benchmark` mit allen 110 Fällen sowie `npm run test:presets` über alle acht Original-Cantus. Längen, Schlusston und Kadenz der Vorlagen separat prüfen. Die Vorlagenmatrix lässt Besetzungen mit Spezies 5 aus, daher diese zusätzlich mit allen Vorlagen erfassen. |
| Für musikalische Änderungen | `npm run quality`, `npm run test:sp5`, `npm run test:melody`, die kurze Vergleichsmatrix und der verdeckte Hörvergleich. |
| Nach Änderungen unter `app/src/` oder an `app/index.html` | Neue Module in den Standalone-Build aufnehmen und `npm run bundle` ausführen. Modulversion und Einzeldatei offline im Browser mit derselben kurzen Prüffolge vergleichen. |

Die neuen Geschwindigkeits- und Qualitätsvergleiche bleiben bei höchstens acht Takten. Die vorhandenen Originalvorlagen umfassen neun bis zwölf Takte. Für die vorgeschriebenen Kontrollen vor und nach Solver- oder Validatoränderungen bleiben diese separat und unverändert. Damit werden die langen Läufe aus der täglichen Optimierung herausgehalten.

**Gemeinsame Schlussprobe.** Eine vierstimmige Datei mit Auftakt laden, eine falsche Rollenzuordnung korrigieren, einen Hinweis antippen, einen Akkord ändern, ein Motiv sperren und eine Antwort erzeugen. Danach die freien Stimmen verbessern, die Änderung rückgängig machen, wiederholen, abspielen und erneut exportieren. Dasselbe mit einer generierten Partitur prüfen. Deutsch und Englisch, Maus, Tastatur und Touch einbeziehen. Zum Schluss die veralteten Angaben zu Stimmenzahl, Taktarten und Import in [app/README.md](app/README.md) aktualisieren.

## Anhang Messwerte des Vorversuchs

**Umfang.** Alle zwölf Besetzungsvorlagen aus `ENSEMBLE_PRESETS` mit jeweils zwei siebentaktigen Cantus firmi. Für 4/4 wurde C-Dur mit C4, D4, E4, F4, E4, D4, C4 verwendet. Für 3/4 wurde D-Dorisch mit D4, F4, E4, G4, F4, E4, D4 verwendet. Die automatische Transposition blieb aktiv. Da sich Taktart, Modus und Melodie zugleich ändern, lassen sich die Zeitunterschiede zwischen den zwei Spaltengruppen keiner einzelnen Ursache zuschreiben.

**Methode.** Node.js 24.12.0, jeweils ein Aufwärmlauf je Stufe, anschließend pro Fall je ein gewerteter Lauf mit wechselnder Reihenfolge. Gemessen wurde die Zeit für `solveCounterpoint` ohne Notensatz, Audiowiedergabe oder Dateiexport. Beide Resultate wurden anschließend separat mit `validatePiece` und `computeMusicalityPenalty` bewertet. G steht für „Gründlich“, G+ für „Gründlich+“. Zeiten in Sekunden. „Identisch“ bedeutet gleiche Tonhöhen, Einsätze, Dauern und Akkordfolgen einschließlich Wechselzeitpunkten in den verglichenen Stimmen.

| Stimmen · Cantus und Besetzung | 4/4 G | 4/4 G+ | 4/4 Ergebnis | 3/4 G | 3/4 G+ | 3/4 Ergebnis |
|---|---:|---:|---|---:|---:|---|
| 4 · Sopran, Mischung | 9,26 | 9,35 | Plus vorn | 6,74 | 8,42 | identisch |
| 4 · Sopran, dreimal Spezies 2 | 4,48 | 5,99 | identisch | 32,36 | 38,62 | identisch |
| 4 · Sopran, Vorhalte | 4,07 | 4,00 | identisch | 4,54 | 5,54 | identisch |
| 4 · Bass, Mischung | 9,51 | 12,17 | identisch | 5,00 | 5,35 | identisch |
| 4 · Tenor, Mischung | 6,22 | 7,40 | identisch | 8,41 | 10,02 | identisch |
| 4 · Alt, Mischung | 9,81 | 12,28 | identisch | 6,18 | 7,33 | identisch |
| 3 · Bass, Mischung | 5,44 | 6,38 | identisch | 5,73 | 7,04 | identisch |
| 2 · Bass, Spezies 3 | 3,01 | 3,32 | identisch | 1,30 | 1,48 | identisch |
| 2 · Tenor, Spezies 4 | 0,13 | 0,13 | identisch | 0,25 | 0,26 | identisch |
| 2 · Bass, Spezies 5 | 3,45 | 4,29 | identisch | 1,77 | 1,96 | identisch |
| 5 · Sopran, Mischung | 13,82 | 15,91 | identisch | 23,06 | 25,93 | identisch |
| 5 · Sopran, florid | 19,05 | 21,92 | identisch | 53,52 | 59,53 | identisch |

| Messwert über 24 Fälle je Stufe | Gründlich | Gründlich+ |
|---|---:|---:|
| Gesamtzeit | 237,11 s | 274,63 s |
| Median | 5,96 s | 7,18 s |
| 95. Perzentil nach Rang | 32,36 s | 38,62 s |
| Fälle ohne Rot | 24 | 24 |
| Fälle mit `best_effort` | 0 | 0 |
| Summe der gelben Strafwerte | 8.160 | 8.160 |

**Ergebnis.** In 23 von 24 Paaren ergaben sich identische Sätze. Plus lag einmal in der rechnerischen Rangfolge vorn und brauchte insgesamt 37,53 Sekunden mehr, entsprechend 15,8 %. Im langsamsten Fall, fünf Stimmen mit Spezies 5 in 3/4, dauerten die sieben Takte mit Plus fast eine Minute. Diesen Fall neben der Besetzung mit drei Stimmen in Spezies 2 zuerst untersuchen. Bei Spezies 5 die Zeiten für wiederholte Harmoniegerüste und die anschließende Rhythmussuche getrennt ausweisen.

**Einordnung.** Die Stichprobe umfasst zwei Melodien. Mehrere Messwiederholungen, weitere Modi, frei zusammengestellte Besetzungen und die rhythmisch freie Vorgabe stehen für den breiten Vergleich noch aus. Es gab keinen bewerteten Hörtest. Für eine pauschale Empfehlung von Plus reicht das Ergebnis bislang nicht.

### Die beiden unterschiedlichen Fassungen anhören

| Fassung | Wiedergabe mit 96 Vierteln pro Minute | Partitur für den Import |
|---|---|---|
| A | [MIDI A](hoervergleich/A.mid) | [MusicXML A](hoervergleich/A.musicxml) |
| B | [MIDI B](hoervergleich/B.mid) | [MusicXML B](hoervergleich/B.musicxml) |

Beide Fassungen verwenden dieselbe Vorgabe und dieselbe Besetzung. Im ersten Durchgang den ganzen Satz anhören. Beim zweiten Durchgang besonders auf den Verlauf des Tenors und den harmonischen Übergang von Takt 3 zu Takt 4 achten. Für den Vergleich der Einzelstimmen können die übrigen Stimmen nach dem MusicXML-Import stummgeschaltet werden.

<details>
<summary>Zuordnung und musikalischer Unterschied</summary>

**A ist „Gründlich+“, B ist „Gründlich“.** Beim gesonderten Kontrolllauf mit umgekehrter Reihenfolge entstanden dieselben beiden Partituren wie im ersten Vergleich. Diese Wiederholung ist in den obigen Zeiten nicht enthalten. Die MusicXML-Dateien wurden erneut eingelesen und auf Übereinstimmung der Noten und Akkordfolgen mit den erzeugten Sätzen geprüft.

In Takt 3 verwendet A einen vollständigen e-Moll-Dreiklang. In B fehlt beim C-Dur-Sextakkord auf der ersten Zählzeit das G. Dafür springt der Tenor in A innerhalb des dritten Taktes von G3 auf G4. Bei B bewegt er sich dort von C4 über D4 und C4 nach G3. Auch die Harmonie im vierten Takt unterscheidet sich.

| Wert, jeweils niedriger ist besser | A | B |
|---|---:|---:|
| Rote Befunde | 0 | 0 |
| Gelbe Kosten | 200 | 200 |
| Grüne Kosten | 36 | 66 |
| Separater musikalischer Strafwert | 527 | 271 |
| Gewichteter Stilwert | 1.031 | 1.195 |

Der Abstand von 30 grünen Punkten entspricht bei der aktuellen Gewichtung 420 Punkten. Das überwiegt rechnerisch den um 256 Punkte höheren musikalischen Strafwert von A. Wer die beiden Sätze hört, kann die Stimmführung anders gewichten. Der Vorversuch zeigt, warum sich das Qualitätsurteil nicht allein auf die Gesamtsumme stützen sollte.

</details>
