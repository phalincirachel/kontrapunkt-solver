# Basssprünge und überlagerte Dissonanzen

## Zwei Wechselnoten auf Schlag 4

Über C-Dur bewegt sich eine Stimme von G über A zurück nach G. Das A beginnt als Halbe auf Schlag 3. Eine andere Stimme spielt auf Schlag 3 bis zur nächsten Eins die Viertel C–H–C. Jedes Motiv für sich lässt sich als Wechselnote erklären. Auf Schlag 4 stehen aber A und H im Sekundabstand. Das A liegt bereits, die zweite Stimme tritt hinzu. Es gibt an dieser Stelle keine gemeinsame Gegenbewegung.

**Die Lehrwerke setzen unterschiedliche Grenzen.**

- [Ebenezer Prout, *Counterpoint, Strict and Free*, Kapitel XI, §§399–400 und 408](https://www.scribd.com/document/1052693323/Prout-Counterpoint) verlangt für gleichzeitige Durchgänge grundsätzlich einen untereinander korrekten Zusammenklang. Bei einer Dissonanz zwischen zwei bewegten Stimmen beschreibt er als Ausnahme die schrittweise, gegenläufige Annäherung und Fortsetzung. Bei der Kombination der zweiten und dritten Spezies verlangt er für den Eintritt in die Dissonanz Schritte in beiden Stimmen. Der gehaltene Ton im Beispiel erfüllt diese Voraussetzung nicht.
- [Knud Jeppesen, *Counterpoint. The Polyphonic Vocal Style of the Sixteenth Century*, S. 154–157, 184 und Zusammenfassung S. 290–291](https://www.a-misson.eu/Pub/09_Counterpoint%20C/jeppesen%2C%20knud%20-%20counterpoint.pdf#page=155) schränkt dissonante Halbe bei gleichzeitig laufenden Vierteln besonders stark ein. Bei mehreren bewegten Viertelstimmen über ruhenden Stimmen lässt er mehr Freiheit zu, wenn die Linien jeweils korrekt gegen die ruhenden Stimmen geführt sind. Bei Vorhalten sind Vorbereitung, Stellung zum Bass, Weg zur Auflösung und die Fortbewegung der anderen Stimme entscheidend.
- Für die **Referenzprüfung** der Anwendung gilt ausschließlich die [Regeldatei](Artinfuser_Counterpoint_rules.md). §§66–67 erlauben bestimmte Zusammenklänge harmoniefremder Töne, insbesondere in Gegenbewegung. §§44–48, 53 und 63–65 betreffen Bewegungsart, besondere Intervalle und Vorhalte. §65 regelt unter anderem das gleichzeitige Erklingen des Vorhalts und seines Auflösungstons mit konkreten Ausnahmen. Daraus folgt kein allgemeines Verbot gleichzeitiger Dissonanzen.

## Wie die Anwendung auswählt

Die Wiedergabeliste betrachtet ab drei Stimmen dissonierende Paare harmoniefremder Töne. Dazu zählen Sekunden, Septimen, deren Oktaverweiterungen, Tritoni und Quarten zum jeweils tiefsten klingenden Ton. Einer der Töne muss ein Vorhalt sein oder ein längerer Ton ab einer Halben gegen einen Ton von höchstens einer Viertel stehen. Die Vorbereitung eines Vorhalts zählt noch als Akkordton. Dieselbe gehaltene Reibung wird nicht in jedem Achtel erneut gewertet.

Der zusätzliche Klangwert beeinflusst die Suche. Er ist eine musikalische Präferenz. Er behauptet weder, dass alle denkbaren Vorhaltsfälle damit erfasst sind, noch dass jede angezeigte Stelle fehlerhaft klingt. Die reguläre Prüfung einer Figur und ihrer Auflösung bleibt bestehen. [Der gezielte Test](app/tests/test-repair.mjs) enthält die beiden Wechselnoten, einen Vorhalt und Gegenproben mit konsonanten Intervallen oder zwei Vierteln.

## Das Gehör: wie sehr eine Stelle auffällt

Eine Regel sagt nur, ob etwas erlaubt ist. Ob man es hört, entscheidet beim Cantus firmus zusätzlich das „Gehör“ ([ear.js](app/src/solver/ear.js)). Jede Auffälligkeit hat dort einen Grundwert. Drei Fragen bestimmen, wie viel davon zählt: Wie lange klingt sie? Wie weit außen liegen die Stimmen? Entschuldigt eine Gegenbewegung sie?

| Stelle | Wirkung |
| --- | --- |
| Zwei Durchgänge gemeinsam in Terzen oder Sexten | frei, gilt als eine Bewegung |
| Zwei Stimmen schlagen eine unerklärte Dissonanz gemeinsam an | schwer |
| Klang ohne Terz | schwerer, je länger er dauert |
| Klang ohne Quinte | leicht, erst ab vier Stimmen |
| Obere Wechselnote, Doppelwechselnote, steigende Cambiata | leicht |

Die Einstufung folgt Zählungen an Palestrina, Victoria, Josquin und Ockeghem ([Sigler, Wild und Handelman 2015](https://archives.ismir.net/ismir2015/paper/000153.pdf); [Sailor und Sigler 2017](https://malcolmsailor.com/assets/Sailor_Sigler_SMT_2017_Combined.pdf)). Der doppelte Durchgang ist dort die dritthäufigste Dissonanzfigur, untere Wechselnoten sind siebzehnmal so häufig wie obere. Bei unvollständigen Akkorden verlangt [Kitson, *The Art of Counterpoint*, Kapitel VIII](https://archive.org/stream/artofcounterpoin00kitsuoft/artofcounterpoin00kitsuoft_djvu.txt), den Akkord auf der Eins möglichst vollständig zu setzen und eher den Grundton als Terz oder Quinte zu verdoppeln. Die Rangfolge Terz vor Grundton vor Quinte ist daraus abgeleitet, sie steht dort nicht wörtlich.

Das Gehör steht immer unter den roten und gelben Regeln. Lieder und freie Melodien behalten ihre eigenen Gewichte. Die Messwerte lassen sich mit [renaissance-metrics.mjs](app/tests/renaissance-metrics.mjs) nachrechnen.

## Was gilt für einen Basssprung am Anfang?

[§25 und §26](Artinfuser_Counterpoint_rules.md) behandeln verschiedene Fragen. Eine Quinte darf ohne Vorbereitung beginnen, wenn die Stimme unmittelbar danach die Richtung umkehrt. Der spätere Ausgleich der Quinte und der Sprung **über einen Taktstrich** sind eigene Prüfungen. Für den Bass gibt es hier keine generelle Freistellung. Im Beispiel C | G–F kehrt die Stimme nach der Quinte um. Der Sprung über den Taktstrich hatte trotzdem keine vorangehende Gegenbewegung.

Bei gleichem Akkordgrundton greift die harmonische Ausnahme, außer bei I oder I⁶ nach I⁶₄. Zwischen I⁶₄ und V ist der Sprung erlaubt. Der erste Sprung der tiefsten Stimme über einen Taktstrich lässt sich unter **Regeln → §26** separat gewichten oder grün markieren. Die Referenz bleibt unverändert.

Der wiederholte Hochpunkt ist gemäß §32 grün, auch im Sopran. Ein Cantus ist davon ausgenommen. Die Terz beim ersten Einsatz ohne Synkope sowie Terz oder Quinte als Schlusston der Außenstimme werden nach §57A mit den Fußnoten 38 und 39 ebenfalls grün bewertet. Eine vorzeitige Kadenz bleibt eine eigene gelbe Meldung.
