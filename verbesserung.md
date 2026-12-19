# Verbesserungspotenziale für den Kontrapunkt-Solver: Literaturrecherche, Forschung, Konfliktanalyse & Umsetzungs-Vorbereitung

> **Status:** Recherche- & Planungsdokument (noch nichts im Code verändert)  
> **Ziel:** Den erzeugten Kontrapunkt musikalisch, klanglich, melodisch und stilistisch spürbar verbessern, ohne die bestehende 0-RED-Zuverlässigkeit und Artinfuser-Regeltreue zu gefährden.  
> **Basis:** Ist-Analyse der Codebase (`app/src/`, `Artinfuser_Counterpoint_rules.md` §§1–71) + systematische Auswertung historischer Kontrapunkt-Traktate, moderner Satzlehren, Psychoakustik/Musikpsychologie und aktueller computermusikologischer Forschung (2015–2025).

---

## 1. Einordnung des Ist-Zustands: Wo steht unser Solver musiktheoretisch?

Unser Solver basiert streng auf den **Artinfuser Counterpoint Rules (§§1–71)** und deckt bereits enorm viel ab:
- **Gattungen & Besetzungen:** 1.–5. Gattung (`sp1`–`sp5`), gemischte Gattungen (*mélange*, *grand mélange*), 2–5 Stimmen (S, M, A, T, B), `4/4` und `3/4`, beliebiger *Cantus Firmus* oder freie rhythmische `fixedMelody` als Anker.
- **Regel-Engine:** 74 Validator-Regelcodes (27 RED, 33 YELLOW, 14 GREEN, aufgeschlüsselt in 91 konfigurierbare `ruleProfile.js`-Unterregeln), eine 3-stufige Such-Pipeline (Stage 1 Harmonie-/Gerüst-Beam → Stage 2 Figuren-/Koppel-Beam → Stage 3 Multi-Pass LNS + `repairScore`) mit 3-stufiger Eskalationskaskade (`strict` → `expanded` → `best_effort`).
- **Bereits vorhandene Ästhetik-Heuristiken (`musicality.js`, `skeleton.js`, `figures.js`, `solver.js`, `texture.js`):** Grundlegende Wurzelbewegungen (Quintfall, Sekundstieg, Terzfall, Anti-`V→IV`, Anti-Ping-Pong), Tessitura-Komfort (`pitchRegisterCost`), Hochpunkt-Fenster `[0.35..0.85]` inkl. Stimm-Staffelung, Anti-Zickzack (`A-B-A-B`), Anti-Takt-Klonen, Pitch-Hammering-Limit (>20 %), Idiom-Boni mit abnehmendem Grenznutzen (Cambiata, DNT, verzierter Vorhalt, 5–6-Austausch), Oberstimmen-Abstand `≤ 12` Halbtöne, Anti-Sekund-Crush (`rawDist === 1`), Beat-3-Klarheit, einfacher Komplementärrhythmus-Bonus (`-6/Takt`, gedeckelt bei `-24`).

### Der zentrale musiktheoretische Befund
Artinfuser ist **kein reiner 16.-Jahrhundert-Palestrinastil** (Jeppesen/Zarlino/Daniel/Menke) und **kein reiner 18.-Jahrhundert-Bach-Kontrapunkt** (Kennan/Gauldin 18th C.), sondern ein **akkordbasiertes, konservatorisches Gattungskontrapunkt-Hybrid** (Fux gefiltert durch die 19.-Jh.-Schule à la Cherubini/Tanejew: expliziter Akkord pro Takt, funktionale Dur/Moll-Kadenzen mit `V7`-Penultima in 4 Stimmen, aber streng diatonische Kirchentonarten ohne *Musica Ficta* und ohne Imitation/Innenpausen).

Genau aus dieser hybriden Position ergeben sich **vier konkrete Lücken-Kategorien**:
1. **Stil- und Gesangsfeinheiten großer Kontrapunkt-Lehrwerke**, die Artinfuser gar nicht oder nur grob kodiert (z. B. Jeppesens Viertelnoten-/Hochtongesetz, Dead-Stop-Verbot, *Varietas*, Klausellehre, Gerüstton-Kontur, Bass-Autonomie).
2. **Erkenntnisse der Psychoakustik & Kognitionsforschung** (Huron, Harrison & Pearce, von Hippel, Narmour, Pearce/IDyOM), die messbar besseren Klang und hörbare Stimm-Unabhängigkeit erzeugen.
3. **Empirische Korpus- und Optimierungsforschung (2015–2025)** (Arthur & Light, Harasim/Moss/Rohrmeier, Tymoczko, Schubert/Cumming/CRIM, Herremans/Sörensen, Quality-Diversity).
4. **Kleine interne Artinfuser-Lücken & bereits im Code sichtbare Reibungspunkte**, die sofortiges Verbesserungspotenzial bieten.

---

## 2. Ausgiebige Recherche: Kontrapunkt-Regelwerke & Aktuelle Forschung

### 2.1 Historische & klassische Traktate (15.–19. Jahrhundert)

| Werk / Autor | Stil-Fokus | Was dort steht, das uns noch fehlt / stärken würde |
| --- | --- | --- |
| **Johannes Tinctoris** – *Liber de arte contrapuncti* (1477) | Spätmittelalter / frühe Renaissance (Ockeghem, Busnoys) | **8. Regel: *Varietas*** – aktive Vermeidung nicht nur identischer Tonhöhen-Wiederholungen, sondern auch einförmiger rhythmischer/melodischer Konturen und immer gleicher Konsonanzfolgen. Historischer Vorläufer der modernen Entropie- und Kontur-Diversität. |
| **Nicola Vicentino** – *L'antica musica ridotta alla moderna prattica* (1555) | 16. Jh. Vokalpolyphonie | **Textur- und Stimmenzahl-abhängige Stimmführung** (von Claire Arthur 2021 empirisch gegen Palestrina geprüft): Regeln wie Gegenbewegung, Sprungfreiheit und Abstand skalieren mit der aktuellen Stimmdichte (2v vs. 4v–5v). |
| **Gioseffo Zarlino** – *Le istitutioni harmoniche* (1558) | Hochrenaissance (Willaert/Josquin/Palestrina) | 1) **Modale Quint- und Quartgattungen (*Species diapente / diatessaron*)**: Jeder Modus hat charakteristische Gerüsttöne (*Finalis*, *Repercussa/Confinalis*) statt generischer Dur/Moll-Stufen. 2) ***Cadenza fuggita*** (abgebogene/vermiedene Kadenz) zur Formgliederung längerer Sätze. 3) **Akustische Stimmverteilung** („unten weit, oben eng“). 4) **Imperfekte Konsonanzen (3/6)** als klangliches Rückgrat im zweistimmigen Satz. 5) Vermeidung gleichzeitiger Sprünge in allen Stimmen. |
| **Pietro Pontio** (1588) & **Thomas Morley** – *A Plaine and Easie Introduction* (1597) | Late-Renaissance Praxis / Englische Schule | **Hierarchie modaler Kadenzen** (*cadenze principali / secondarie / di passaggio*) sowie feine Regeln zum **diatonischen Querstand (*mi contra fa* / *false relation*)**, v. a. zwischen Außenstimmen bei benachbarten Harmonien (z. B. unverbundenes `F` gegen `H`). |
| **Johann Joseph Fux** – *Gradus ad Parnassum* (1725) | 5-Gattungen-Kanon (*stile antico* barock gefiltert) | Basis unseres Systems; im Unterschied zu Artinfuser betont Fux im 2-stimmigen Satz noch stärker die Dominanz imperfekter Konsonanzen und das schrittweise Auflösen von Dissonanzen ohne starre Akkord-Etiketten. |
| **Luigi Cherubini** (1835) & **Heinrich Bellermann** – *Der Kontrapunkt* (1862) | Konservatorium (tonal) vs. 19.-Jh.-Palestrina-Revival | **Verdopplungshierarchie** im 3-/4-stimmigen Satz (Grundton > Quinte > Terz; keine Dur-Terz-Verdopplung in Außenstimmen; bei Sextakkorden wie `ii6`/`vii°6` hingegen gezielte Verdopplung der Bassterz), **sorgfältige Bassführung** (Balance Grundstellung vs. Sextakkord), **reine Stimm-Individualität** ohne klangliche Lücken. |

### 2.2 Maßgebliche moderne Kontrapunkt-Lehrwerke (20.–21. Jahrhundert)

| Werk / Autor | Schwerpunkt | Konkrete Regeln & Stilhinweise, die unserem Kontrapunkt guttun |
| --- | --- | --- |
| **Heinrich Schenker** – *Kontrapunkt I & II* (1910/1922) & **Felix Salzer / Carl Schachter** – *Counterpoint in Composition* (1969/1989) | Gattungskontrapunkt als Fundament freier Komposition; lineare Stimmführung | 1) **„Fließender Gesang“ & Gerüstton-Linien (*Züge*)**: Die betonten Zählzeiten (Beat 1/3) einer figurierten Stimme (SP2/SP3/SP5) sollen selbst eine gerichtete, überwiegend stufenweise Linie ergeben (kein zielloses Mäandern). 2) **Versteckte Gerüst-Parallelen** auf strukturellen Schlägen (Beat 1 → Beat 1) vermeiden. 3) **Harmonischer Rhythmus & Prolongation**: Vermeidung schwacher Akkordfortschreitungen über den Taktstrich und zu häufiger Grundstellungs-Tonika-Rückkehr („Tonic Magnetism“). 4) **Latente Mehrstimmigkeit (*Compound Melody*)** bewusst kontrollieren (im Vokalstil unerwünschte Arpeggien begrenzen; im Barock-Stil gezielt zulassen). |
| **Ernst Kurth** – *Grundlagen des linearen Kontrapunkts* (1917) | Energetische Melodik (Bach) | **Kinetische Energie & Wellenkurven (*Bewegungszug*)**: Melodien leben von Spannungsaufbau (Steigen / rhythmische Verdichtung) und Entspannung (Fallen / Auslaufen) sowie von **kontrapunktischer Phasenverschiebung** der Bewegungsbögen zwischen den Stimmen (nicht nur gegenläufig am Taktstrich, sondern phrasenweise versetzte Auf- und Abstiege). |
| **Knud Jeppesen** – *The Style of Palestrina and the Dissonance* (1923) & *Kontrapunkt* (1930) | Empirisch exakter Palestrinastil (16. Jh.) | **Goldgrube für vokale Schönheit!** 1) **Viertelnoten-Sprunggesetz**: *Kein Aufwärtssprung aus einer betonten Viertelnote* (Beat 1/3); auch aus unbetonten Vierteln sind Aufwärtssprünge stark gemieden (Abwärtssprünge deutlich natürlicher). 2) **Schritt-vor-Sprung-Vermeidung nach oben**: Aufwärts-Stufenbewegung gefolgt von einem Aufwärtssprung klingt unvokal („Schießen“). 3) **Hochtongesetz**: Der Hochpunkt liegt bevorzugt auf einer *längeren* oder *betonten* Note (Halbe/Ganze/Synkope/Beat 1/3), nicht flüchtig auf einer unbetonten Viertel/Achtel; kein Wegspringen von unbetonten Spitzentönen. 4) **Kein „Dead Stop“ in der 5. Gattung**: Nach einer Viertelnoten-Kette nicht abrupt auf einer ungebundenen Halben/Ganzen „abbremsen“ (außer Kadenz oder Überbindung/Synkope). 5) **Graduelle rhythmische Beschleunigung** (Ganze → Halbe → Viertel → Achtelpaar) und gebundene Synkopenketten. |
| **Owen Swindale** – *Polyphonic Composition* (1962) & **Robert Gauldin** – *16th-Century* (1995) / *18th-Century Counterpoint* (1988) | Praktische Vokal- & Stilkomposition | **Klare Stiltrennung 16. vs. 18. Jh.**; bei 16. Jh.: organische Textur-Übergänge, Vermeidung „quadratischer“ 1-Takt-Kästchen, *Musica Ficta* an Kadenzen, gestaffelte Einsätze mit Kopf-Motivik; bei 18. Jh.: motivische Sequenzen, gerichtete Funktionsharmonik, *Compound Melody*, klare Generalbass-Basslinie. |
| **Kent Kennan** – *Counterpoint* (4. Aufl. 1999) | Tonaler Kontrapunkt (Bach) | **Harmonische Klarheit & Bass-Führung**: Starke Kadenzvorbereitung (`IV/ii6 → V → I`), bewusster Umgang mit Strebentönen (Leitton, Septime, verminderter Quint), melodische Ökonomie durch motivische Arbeit statt willkürlicher Füllnoten. |
| **Diether de la Motte** (1981), **Thomas Daniel** – *Kontrapunkt* (1997) & **Johannes Menke** – *Kontrapunkt I: Renaissance* (2015) / *Kontrapunkt II: Barock* (2017) | Moderne deutschsprachige historische Satzlehre | 1) **Historische Klausellehre**: *Cantizans* (oft mit Synkopen-Vorhalt 7–6 oder 4–3 und Diskantklausel-Figur), *Tenorizans* (2–1), *Bassizans* (5–1), *Altizans* (5–5 / 2–3), sowie **Phrygische Klausel** (`b2–1` + `b7–1`). 2) **Echter Komplementärrhythmus**: Lückenloser Puls durch versetzte Aktivität (wenn Stimme A lange Werte/Synkopen hat, fließt Stimme B in kürzeren Werten). 3) **Querstand-Kontrolle** (*mi contra fa*). 4) **Modale Autentizität** (Ambitus, *Repercussa*, *Musica Ficta* / *Una nota super la*). |
| **Peter Schubert** – *Modal Counterpoint, Renaissance Style* (2. Aufl. 2008) & **Julie Cumming** | Historische Improvisation & modulares Komponieren | **Unterscheidung harter vs. weicher Stilregeln**; **Kontrapunktische Module** (wiederverwendbare 2-stimmige Satzbausteine, *contrapunto fugato* / Kopf-Imitation), fließende Übergänge über den Taktstrich, Vermeidung künstlicher „Übungs-Monotonie“. |

### 2.3 Psychoakustik, Musikpsychologie & Aktuelle Forschung (2000–2025)

| Quelle / Forschungslinie | Zentrale empirische Erkenntnis | Direkte Ableitung für unseren Solver |
| --- | --- | --- |
| **David Huron** – *Tone and Voice* (2001) & *Voice Leading: The Science Behind a Musical Art* (MIT Press, 2016) | Leitet klassische Stimmführungsregeln aus 6 psychoakustischen Prinzipien der *Auditory Scene Analysis* ab: **Toneness, Temporal Continuity, Minimum Masking, Tonal Fusion, Pitch Proximity, Pitch Co-modulation**. Dazu: **Perzeptive Dominanz der Oberstimme**, **Asynchrone Onsets** gegen Stimm-Verschmelzung, **Lower-Interval Limit** (kritische Bandbreite in tiefen Lagen). | 1) **Registerabhängiges Minimum-Masking / Lower-Interval Limit**: Enge Intervalle (Terzen, erst recht Sekunden) im Bass/Tenor (`loPitch < C3 / MIDI 48`) massiv rauer als oben → registerabhängige Spacing-Kurve! 2) **Asynchrone Onsets**: Gleichzeitige Anschläge über alle Stimmen verschmelzen Stimmen perzeptiv → echte Onset-Asynchronitäts-Metrik! 3) **Höheres Melodik-Gewicht für den Sopran** (höchste perzeptive Salienz). |
| **Paul von Hippel & David Huron** (2000) – *Why Do Skips Precede Reversals?* & **Eugene Narmour** (1990) *Implication-Realization* | *Post-Skip Reversal* ist statistisch primär ein Effekt von **Tessitura & Regression zur Mitte**: Sprünge *an den Rand* der Stimmlage verlangen dringend Gegenbewegung; Sprünge *zur Lagenmitte* hinein klingen auch ohne erzwungene Kehrtwende natürlich. **Melodic Arch (Huron 1996)**: Typischer asymmetrischer Bogen (Anstieg → Gipfel nach Mitte → ruhiger Abstieg). | **Tessitura-sensitive Sprung-Kompensation**: Sprünge weg von der Lagenmitte stärker auf Gegenbewegung belohnen/bestrafen als Sprünge zurück in die bequeme Mitte — verhindert unnötiges Zickzack! Dazu: **Tiefpunkt-Kontrolle** (v. a. im Bass). |
| **Peter M. C. Harrison & Marcus T. Pearce** (2020, *Psychological Review*) – *Simultaneous Consonance in Music Perception and Composition* | Vertikale Wohlklang-Wahrnehmung ist ein Komposit aus **1) Rauigkeit (Roughness / kritische Bandbreite)**, **2) Harmonizität (Periodizität / virtueller Grundton)** und **3) kultureller Vertrautheit**. Ein und derselbe Dreiklang klingt je nach Voicing/Register psychoakustisch drastisch unterschiedlich! | **Schnelles Voicing-Qualitätsmodell** (O(1)-Lookup für Rauigkeit tiefer Intervalle + harmonische Klarheit von Grundstellung vs. enger Tieflage) verbessert den realen Höreindruck direkt in WebAudio & Notation. |
| **Marcus T. Pearce** – *IDyOM* (*Information Dynamics of Music*, 2005/2018; Sauvé & Pearce) | Informationstheoretische Bewertung von Melodien über **Information Content (Überraschung)** und **Entropie (Unsicherheit)** entlang der **Wundt-Kurve (optimale Komplexität)**: Zu vorhersagbare Linien sind langweilig; zu unvorhersagbare Linien wirken chaotisch. | **Komplexitäts-Band (Anti-Langeweile & Anti-Hektik)**: Kontur-Entropie / Intervall-Diversität belohnen einen mittleren Bereich statt extrem starrer, über-vorsichtiger „Minimal-Kosten-Linien“. |
| **Claire Arthur** (2021, *JNMR*) & **Light & Arthur** (2021, *Palestrina's 104 Masses*) | Korpusanalyse aller 104 Messen Palestrinas: **Note-Level vs. Pulse-Level** Stimmführung verhalten sich unterschiedlich; Stimmdichte (2v vs. 4v–5v) und Außen- vs. Innenstimmen steuern erlaubte Bewegungen systematisch. | **Zwei-Ebenen-Prüfung**: Neben dem Noten-Level auch die **Puls-Ebene (Beat 1 → Beat 1 / Beat 3)** auf versteckte Parallelen, starre Wiederholungen und Gerüstton-Fluss bewerten; Innenstimmen milder, Außenstimmen schärfer gewichten. |
| **Daniel Harasim, Fabian C. Moss, Matthias Ramirez & Martin Rohrmeier** (2021, *Humanities & Social Sciences Comm.*) & **Christopher White & Ian Quinn** (2018, *Music Theory Spectrum*, YCAC) | Empirischer Nachweis, dass Renaissance-Polyphonie **4 statistisch distinkte modale Cluster** (nicht bloß Dur/Moll!) ausbildet und **nicht** wie Riemannsche Funktionsharmonik (T-S-D-T) funktioniert; **Finkensiep, Neuwirth & Rohrmeier** modellieren wiederkehrende kontrapunktische *Skip-Grams* / Schemata. | **Schluss mit der Einheits-Dur-Brille in Kirchentonarten!** Modale Akkord-Priors nach Modus differenzieren (`bVII` in Dorisch/Mixolydisch/Äolisch aufwerten, phrygisches Gefälle fördern, modale Gerüsttöne stärken). |
| **Dmitri Tymoczko** – *A Geometry of Music* (2011) & *Tonality: An Owner's Manual* (2023) | Modelliert Stimmführung geometrisch über **Voice-Leading Efficiency (L1-Distanz)**, **nicht-kreuzende Räume** und das Prinzip **„Counterpoint leads Harmony“** (Terz- und Quintketten entstehen aus sparsamer Stimmführung). | **Sanfte Stimmführungs-Ökonomie (Common-Tone-Retention & kleine L1-Schritte)** in ruhigen Mittelstimmen (SP1/SP4) zwischen Taktwechseln → geschmeidigerer Gesamtklang ohne statische Langeweile. |
| **CRIM-Projekt** (Freedman, Schubert, Cumming) & **Computational Counterpoint / Evaluation (2020–2025)** (Herremans & Sörensen *FuX/Optimuse*, Ebcioğlu *CHORAL*, Banar & Colton 2022 *Quality-Diversity*, Kader & Karmaker 2025) | 1) Reine Regel-Erfüllung reicht nicht für menschlich empfundene Musikalität. 2) **Prioritäts-Bänder** (Ebcioğlu) verhindern, dass kleine Stilregeln harte Regeln überstimmen. 3) **Quality-Diversity (QD)**: Besser mehrere stilistisch unterschiedliche, regelkonforme Top-Lösungen ausgeben statt nur ein starres Optimum. 4) **Hybrid/Neurosymbolisch**: Korpus-N-Gramm-Priors als weiche Tie-Breaker über exakter Regel-Engine. | 1) **Saubere Gewichtungs-Bänder** + Überprüfung von `GREEN_COST_WEIGHT = 14`. 2) **QD-Option** (Top-3 diverse 0-RED-Lösungen aus vorhandenem `validateTopK`). 3) Optional perspektivisch winzige, offline vorcomputierte **Korpus-Übergangstabelle** als sanfter Tie-Breaker. |

---

## 3. Systematische Lücken- & Chancen-Analyse gegen unsere Codebase

### 3.0 Vorab: Vier sofort behebbare interne Reibungspunkte / Bugs im Bestand
Bei der Codebase-Prüfung fielen vier konkrete Stellen auf, die den bestehenden Satz schon heute unnötig schwächen:

1. **5-Stimmen-Spacing-Bug (`app/src/solver/skeleton.js:1507`):**  
   `b1Map` enthält nur `{ 0, 1, 2, 3 }` und vergisst Stimme `4` (Mezzosopran). In `choralSpacingCost` (`skeleton.js:1615–1622`) wird `undefined` nicht als `null` abgefangen → `gap = NaN`, sodass **S–M und M–A Abstandsprüfungen im 5-stimmigen Satz in Stage 1 komplett übersprungen werden**.
2. **`3/4`-Takt SP4-Vorhalts-Tippfehler (`app/src/solver/solver.js:1987–1988`):**  
   `const uIsSus = voiceRoles[uId] === 'sp4' && !uCT && k < 2;` nutzt fest `k < 2` statt `k < (qPerBar === 3 ? 1 : 2)` (im Gegensatz zu `solver.js:1690`). Im `3/4`-Takt wird Beat 2 einer SP4-Stimme dadurch fälschlich als laufender Vorhalt behandelt.
3. **Gewichtungs-Diskrepanz bei `G32_CLIMAX.top` (`skeleton.js:1805`, `solver.js:1627` vs. `validator.js:1322`):**  
   Im Validator ist ein wiederholter Sopran-Hochpunkt nur noch **GREEN** (`cost: 24`, effektiv `336`), aber Stage 1 und Stage 2 strafen ihn noch mit dem alten YELLOW-Gewicht **`+580`** ab (so hoch wie `Y25_LEAPS`/`Y26_BAR_LEAP`!). Dadurch opfert der Beam mitunter echte YELLOW-Vermeidungen oder eine bessere Melodielinie, nur um eine harmlose GREEN-Wiederholung zu vermeiden.
4. **Die „GREEN-Klippe“ (`musicality.js:18`, `GREEN_COST_WEIGHT = 14`):**  
   Ein einziges GREEN (`18..35 * 14 = 252..490` Punkte) überstimmt fast die gesamte `computeMusicalityPenalty`-Bewertung (`-6` bis `-44`). Eine einzelne `G11_EXTREME`-Grenzton-Berührung (`308` Pkt.) erzwingt u. U. eine eckige, blutleere Melodie mit schlechtem Spacing und ohne Vorhalte. Eine Kalibrierung (oder differenzierte GREEN-Gewichtung) ist zentral, damit feine Musikalitätsregeln im Ranking überhaupt „durchkommen“.

---

### 3.1 Konkrete Regel- & Stil-Erweiterungen nach Priorität

#### Kategorie I — Stilneutrale Qualitäts-Booster (100 % Artinfuser-kompatibel, höchster ROI, geringstes Risiko)

| # | Regel / Stilprinzip | Herkunft | Was heute fehlt | Konkreter Nutzen für den Satz |
| --- | --- | --- | --- | --- |
| **I.1** | **Psychoakustisches *Lower Interval Limit* & *Minimum Masking*** | Huron (2001/2016), Harrison & Pearce (2020), Zarlino, Bellermann | `choralSpacingCost` prüft nur `Tenor-Bass <= 2` (nur Stage 1!) und `upper > 12`. Keine Strafe für tiefe Terzen (`< C3`) oder enge Bass-Cluster auf allen Schlägen. | Sofort transparenterer, weniger „matschiger“ Klang im Bass/Tenor-Fundament (besonders hörbar im WebAudio-Synth und bei 4–5 Stimmen). |
| **I.2** | **Jeppesens Viertelnoten- & Hochtongesetz** (*Sprunggesetz* & metrisches *Hochtongesetz*) | Jeppesen (1930), Daniel (1997), Schubert (2008) | Keine Strafe für Aufwärtssprünge aus betonten Viertelnoten (Beat 1/3) oder Schritt+Sprung aufwärts in Vierteln; Hochpunkt-Prüfung (`musicality.js:249–255`) ignoriert Dauer und metrische Position des Gipfeltons. | SP3- und SP5-Linien klingen spürbar gesanglicher, „palestrinahafter“ und weniger kantig/instrumentell. |
| **I.3** | **SP5 Anti-„Dead-Stop“ & Rhythmischer Fluss** | Jeppesen (1930), Gauldin (1995), Schubert (2008) | `musicality.js:202–211` bestraft nur ungebundene lange Note am Taktende mit winzigen `+14`. Kein Schutz gegen abruptes Stehenbleiben nach Viertelketten auf Beat 1 (`Q Q Q Q \| H ...` ungebunden). | 5. Gattung fließt organisch über Taktstriche hinweg statt „taktweise zu ruckeln“. |
| **I.4** | **Echter Onset-Komplementärrhythmus** (statt bloßer Notenzählung) | Huron (2001/2016 *Asynchronous Onsets*), Zarlino, Daniel, Menke, Artinfuser §23B | `musicality.js:428–439` vergleicht nur die *Anzahl* der Noten pro Takt (`-6`, Cap `-24`), nicht die **tatsächlichen Onset-Zeitpunkte**! Artinfuser §23B fehlt im Validator komplett. | Deutlich hörbarere Stimmen-Unabhängigkeit bei ≥ 3 Stimmen (besonders in SP5, gemischten Gattungen und `fixedMelody`). |
| **I.5** | **Modale Harmonie-Differenzierung** (statt Einheits-Dur/Moll) | Zarlino, Pontio, Menke, Schubert, Harasim/Moss/Rohrmeier (2021), White & Quinn (2018) | `skeleton.js:263` & `musicality.js:58` bestrafen `VII` im Inneren pauschal (`+48`/`+32`), obwohl `bVII` in Dorisch, Mixolydisch und Äolisch ein Kernklang ist! `V→IV` wird auch modal abgestraft; phrygische Farbtöne/Klauseln werden nicht belohnt. | Kirchentonarten klingen endlich *echt modal* (dorisch, phrygisch, mixolydisch, äolisch) statt wie „kaputtes Dur/Moll“. |
| **I.6** | **Klangfülle: 2v-Imperfekt-Anteil, Verdopplungshierarchie & Bass-Sextakkord-Balance** | Zarlino, Fux, Bellermann, Salzer & Schachter, Kennan | Kein Soft-Bonus für 3/6 vs. hohle 5/8 im 2v-Inneren; keine Verdopplungs-Präferenz (Grundton > Quinte > Terz; keine Dur-Terz-Verdopplung in Außenstimmen; `ii6`-Bassterz bevorzugen); kein Zielkorridor für Bass-Sextakkord-Anteil (~25–35 %). | Vollere, klangschönere 2-Stimmen-Sätze, sattere 4-/5-Stimmen-Akkorde und flüssigere, weniger „hüpfende“ Basslinien. |
| **I.7** | **Diatonischer Querstand (*Mi contra Fa*) als Soft-Hinweis** | Morley (1597), Zarlino, Jeppesen, Schenker, Daniel | `R36_CHROM_RED`/`Y35_MEL_MINOR` prüfen nur chromatische VI/VII in `melodic_minor`, aber keinen direkten unverbundenen `F ↔ H`-Querstand zwischen Außenstimmen über den Taktstrich. | Verhindert raue, stilfremde „Tritonus-Reibungen über Eck“ in Dur und den Kirchentonarten. |

#### Kategorie II — Struktur-, Kontur- & Satztechnik-Verfeinerung (Mittlerer Aufwand, hoher Mehrwert)

| # | Regel / Stilprinzip | Herkunft | Was heute fehlt | Konkreter Nutzen für den Satz |
| --- | --- | --- | --- | --- |
| **II.1** | **Gerüstton- / Pulse-Level-Kontrolle (*Linear Progressions* & Beat-1-Parallelen)** | Schenker (1910/22), Salzer & Schachter (1969/89), Light & Arthur (2021) | §43 erfasst nur Parallelen mit `< 1 Takt` Abstand; versteckte P5/P8 auf aufeinanderfolgenden Takt-Einsen (genau 1 Takt Abstand) oder zielloses Umkreisen desselben Gerüsttons in SP3/SP5 bleiben unbemerkt. | Stark spürbare Steigerung der großräumigen Linienführung („Fließender Gesang“ statt lokal korrektem Geflimmer). |
| **II.2** | **Tessitura-sensitive Sprung-Kompensation + Bass-Tiefpunkt + Sopran-Salienz** | von Hippel & Huron (2000), Huron (2016), Narmour | Sprünge zur Mitte vs. zum Rand werden gleich behandelt; kein Tiefpunkt-Bogen für den Bass; Melodik-Gewichte skalieren noch kaum nach Außenstimmen-Salienz (Sopran vs. Alt/Tenor). | Weniger künstliches Zickzack, ausdrucksstärkerer Sopran, markanter geformte Basslinien. |
| **II.3** | ***Varietas* & Kontur-Entropie (Anti-Kontur-Klonen & Wundt-Komplexitätsband)** | Tinctoris (1477), Zarlino, Pearce (*IDyOM*, 2018) | Bisher nur exakte Pitch-Klone (`curr.every(...)`), keine transponierten Kontur-Klone (gleiche Intervall-Richtungsfolge in 3+ Takten) und kein Schutz gegen extrem monotone „Nur-Sekunden-Linien“ niedriger Entropie. | Lebendigere, abwechslungsreichere Stimmen ohne mechanische Wiederholungsmuster. |
| **II.4** | **Sanfte Voice-Leading-Effizienz (Common-Tone-Retention in Mittelstimmen)** | Tymoczko (2011/2023), Salzer & Schachter | Keine gezielte Belohnung ruhiger gemeinsamer Töne / minimaler L1-Bewegung in SP1/SP4-Innenstimmen über Harmonie-Wechsel. | Ruhigeres, „geerdeteres“ harmonisches Bett, vor dem sich die bewegten Außenstimmen klar abheben. |
| **II.5** | **Historische Klausel-Veredelung (Synkopen-Diskantklausel & Phrygische Klausel)** | Daniel (1997), Menke (2015), Zarlino, CRIM | Nur `cadenceLeadingToneCost` (`-30`); kein spezieller Bonus für idiomatische Diskantklauseln (4–3/7–6-Vorhalt → Leitton → Finalis in SP4/SP5) oder authentische phrygische Klauseln (`b2→1` + `b7→1`). | Schlüsse klingen authentisch musikalisch statt nur „irgendwie korrekt auf I gelandet“. |
| **II.6** | **Fehlende Artinfuser-Feinheiten nachziehen** | `Artinfuser_Counterpoint_rules.md` (§§23B, 43, 50, 63, 68) | 5-Stimmen-Lockerungen (§43/§50), SP5 §23B-Prüfung, §68 schrittweiser DNT-Anschluss (Soft), §63 punktierte Halbe-Synkope (`[6, 2] tieIn` in `floridRhythm.js`). | Schließt verbleibende Artinfuser-Lücken, besonders im 5-stimmigen und floriden Satz. |

#### Kategorie III — Stil-Profile, *Musica Ficta*, Quality-Diversity & Daten-Priors (Design-Entscheidung nötig!)

| # | Konzept | Herkunft | Beschreibung & Potenzial |
| --- | --- | --- | --- |
| **III.1** | **Umschaltbare Stil-Profile** (*Artinfuser Klassisch* / *Palestrina 16. Jh.* / *Barock 18. Jh.*) | Jeppesen/Daniel/Menke vs. Kennan/Gauldin vs. Artinfuser | Löst Stil-Widersprüche sauber auf (z. B. Arpeggien/Compound Melody im Barock erlaubt, bei Palestrina bestraft; funktionale Quintfall-Harmonik im Barock gestärkt, bei Palestrina modal gelöst). Basiert sauber auf `ruleProfile.js` + neuem `stylePreset`-Objekt für `musicality.js`/`skeleton.js`/`figures.js`. |
| **III.2** | **Optionale *Musica Ficta* in Kirchentonarten** (Subsemitonium & Picardische Terz) | Zarlino, Jeppesen, Schubert, Menke | Erlaubt historische Kadenz-Leittöne (`C#→D` in Dorisch, `F#→G` in Mixolydisch, `G#→A` in Äolisch) sowie optional große Terz im Schlussakkord. **Achtung:** erfordert Anpassung in `key.js`, `validator.js` und UI-Toggle, da Artinfuser §4/§27 strikt diatonisch ist! |
| **III.3** | **Quality-Diversity (Top-3 stilistisch verschiedene 0-RED-Vorschläge)** | Banar & Colton (2022), Herremans & Sörensen | Der Solver evaluiert bereits `validateTopK` (25–60) vollständige Kandidaten! Durch minimale Diversitäts-Selektion (nach Harmonie-Sequenz, Vorhaltsdichte, Kontur-Distanz) kann man ohne signifikante Mehrzeit 3 wirklich unterschiedliche Top-Lösungen zur Wahl anbieten. |
| **III.4** | **Leichtgewichtiger Korpus-N-Gramm-Prior (Palestrina / Bach)** | Pearce (*IDyOM*), Finkensiep/Rohrmeier, Herremans | Eine winzige, statisch vorcomputierte Intervall-3-Gramm- / Rhythmus-2-Gramm-Log-Wahrscheinlichkeitstabelle (< 15 KB JSON, 0 ms Trainingszeit, 100 % offline) als feiner Soft-Tie-Breaker (`±15–25` Punkte) in `musicality.js`. |

#### Kategorie IV — Langfristige Architektur-Projekte (bewusst von schnellen Qualitäts-Updates trennen)
- **Kopf-Imitation / *Contrapunto fugato*** (Zarlino, Schubert, Cumming): Widerspricht Artinfuser §15; sprengt zudem die aktuelle Stage-1→Stage-2-Trennung (erfordert motivisches Seeding + rückgekoppelte Harmonieplanung).
- **Phrasen-Innenpausen** (Swindale, Menke, Zarlino): Widerspricht `R17_RHYTHM` (RED); benötigt Phrasen-Segmentierung und modifizierte Validator-Regeln für freien Satz.
- **Temporäre Modulation (§60)** & **weitere Taktarten (`2/2`, `3/2`, `6/4`, `2/4`)**: Erfordert dynamisches `keyCtx` pro Takt bzw. Generalisierung aller `qPerBar === 3`-Verzweigungen.

---

## 4. Konflikt- & Risikoanalyse: Wo könnte es im bisherigen Satz knallen — und wie vermeiden wir das?

Neue Kontrapunktregeln klingen auf dem Papier oft großartig, können aber in einem mehrstufigen Beam-Solver schnell **unerwartete Regressionen** auslösen. Hier sind die **7 zentralen Konfliktfelder** und ihre konkreten Schutzmaßnahmen:

### Konflikt 1: Feasibility-Kollaps & RED/YELLOW-Inflation
- **Risiko:** Wenn neue Stilregeln (z. B. Jeppesens Viertel-Sprunggesetz, Lower-Interval-Limit, Anti-Dead-Stop, diatonischer Querstand) als harte Filter (`return null` / `rejectOrPen`) in `figures.js`, `skeleton.js` oder `solver.js` eingebaut werden, verhungern enge Besetzungen (4–5 Stimmen, Phrygisch, enger CF-Umfang, `fixedMelody`) → der Solver fällt in `expanded` oder `best_effort` ab, oder die 0-RED-Rate im 110-Fälle-Benchmark bricht ein.
- **Schutzmaßnahme:**
  - **Goldene Regel (verankert in `AGENTS.md`):** Alle neuen Stilregeln außerhalb von Artinfuser-RED sind **ausschließlich weiche Kosten (Soft Penalties / Boni)** — niemals RED und niemals harter Reject im `expanded`-Tier (`allowSoftFallback = true`).
  - Selbst im `strict`-Tier werden Stilregeln nur als Kosten addiert, niemals als Ausschlusskriterium in `figures.js` oder `skeleton.js`.

### Konflikt 2: Gewichtungs-Kollision („Scoring-Schatten“ & YELLOW-Verdrängung)
- **Risiko (zwei entgegengesetzte Fehler):**
  1. *Zu schwach in `musicality.js`:* Durch `GREEN_COST_WEIGHT = 14` wiegt ein einziges GREEN `252–490` Punkte. Ein neuer Stil-Score von `+15` wird komplett überschattet und bleibt wirkungslos.
  2. *Zu stark in Stage 1 / Stage 2:* Im Beam (`skeleton.js`, `solver.js`) kosten echte YELLOW-Vermeidungen `~420–680` Punkte. Summieren sich neue Stil-Strafen (z. B. `Lower-Interval + Jeppesen + Querstand + Verdopplung`) im selben Takt auf `> 400`, verdrängen sie im Beam echte Artinfuser-YELLOW-freie Pfade → **mehr YELLOWs im Benchmark!**
- **Schutzmaßnahme — Verbindliches 4-Bänder-Gewichtsbudget (nach Ebcioğlu):**

| Band | Bedeutung | Gewicht in Stage 1 / Stage 2 | Gewicht in `musicality.js` |
| --- | --- | --- | --- |
| **Band 1** | Artinfuser RED | `10000` (oder Reject) | Priority 1 (`redCount`) |
| **Band 2** | Artinfuser YELLOW | `420–680` | Priority 2 (`yellowCost`) |
| **Band 3** | Starke klangliche/vokale Stilregeln (Lower-Interval Bass-Terz, Jeppesen-Viertel-Aufwärtssprung, SP5 Dead-Stop, Beat-1-Gerüst-Parallele) | **`30–95`** (Einzel-Cap!), pro Takt gedeckelt auf max. `~160` | **`35–110`** |
| **Band 4** | Feine musikalische Nuancen (2v-Imperfekt-Anteil, Verdopplung, L1-Mittelstimmen-Ruhe, modale Farbe, Varietas, Klausel-Bonus) | **`6–28`** | **`8–35`** |

- **Zusätzlich:** `GREEN_COST_WEIGHT = 14` (`musicality.js:18`) evaluieren (z. B. Absenkung auf `6–8` oder getrennte Gewichte für echte strukturelle GREENs wie `G50_CROSSING`/`G58_FULL_TRIAD` vs. kosmetische GREENs wie `G11_EXTREME`/`G25_TWO_THIRDS`), damit gute Gesamtlinien nicht wegen eines einzelnen Randtons verworfen werden.

### Konflikt 3: Stage-1 / Stage-2 / Post-Scoring-Fehlausrichtung (*Beam Starvation*)
- **Risiko:** Eine neue Belohnung nur in `musicality.js` (z. B. modale `bVII`-Akkorde oder bessere Bass-Sextakkord-Balance oder Jeppesen-Viertelkontur) läuft ins Leere, wenn Stage 1 (`skeleton.js`) `bVII` vorher mit `+48` wegprunt oder `figures.js:selectBalancedFigures` (Cap `22 + 22`) die jeppesen-sauberen Figuren schon vor Stage 2 wegwirft!
- **Schutzmaßnahme:** Jede neue Regel nach dem **Pipeline-Alignment-Prinzip** einbauen:
  - *Harmonie-/Bass-Regeln* (Modalität, Bass-Sextakkord-Anteil, Verdopplung, Lower-Interval auf Beat 1): **Stage 1 (`skeleton.js`) + `musicality.js`** gemeinsam aktualisieren.
  - *Viertel-/Kontur-Regeln* (Jeppesen-Sprunggesetz, Schritt-vor-Sprung): **Stage 2a (`figures.js`) + Stage 2b (`solver.js`) + `musicality.js`** (und `speciesFive.js:motionCost`).
  - *Globale/Langstrecken-Regeln* (Gerüstton-Bogen, Kontur-Entropie, Tiefpunkt, echte Onset-Komplementarität): Primär **`musicality.js`** (steuert `validateTopK`-Wahl + Stage 3 `polishWithLNS` + `repairScore` + `speciesFive.js`), ggf. mit leichtem lokalen Proxy in Stage 2.
  - `pruneSkeletonBeam` (Harmonie-Präfix-Diversität) und `pruneFloridBeam` (`deferred backfill`) unangetastet lassen!

### Konflikt 4: Widersprüche zwischen historischen Stilen
- **Risiko:**
  - *Funktionsharmonik (Dur/Moll) vs. Modalität:* `V→IV` und `bVII` sind in Dur schwach, in Mixolydisch/Dorisch/Äolisch aber stilprägend.
  - *Palestrina vs. Bach:* Dreiklangsbrechungen (zwei Terzen in gleicher Richtung) sind bei Jeppesen unvokal, bei Bach (*Compound Melody*) idiomatisch.
  - *Musica Ficta vs. Artinfuser §4/§27:* Erhöhte Leittöne in Kirchentonarten erzeugen ohne Validator-Anpassung sofort `R27_MEL_INT` (RED!).
  - *L1-Stimmführungs-Ökonomie (Tymoczko) vs. Stagnation (`Y32_MELODY.stagnation`) & Ambitus:* Zu viel Liegenbleiben erzeugt tote, monotone Linien.
- **Schutzmaßnahme:**
  - Harmonie-Regeln strikt nach `keyCtx.isAncient` und `keyCtx.mode` verzweigen (z. B. `dorian`, `phrygian`, `mixolydian`, `aeolian`, `lydian` vs. `major`/`melodic_minor`).
  - L1-Effizienz / Common-Tone-Bonus **nur für ruhige Innenstimmen** (Alt, Tenor, Mezzo in SP1/SP4) und **gedeckelt**, niemals wenn die Stimme bereits Stagnations-Nähe erreicht (`span < 5` oder 4+ Noten in ≤ 3 Halbtönen).
  - *Musica Ficta* und stil-spezifische Gegensätze (Palestrina vs. Barock) niemals stillschweigend vermischen, sondern nur über explizite Profil-/Modus-Schalter aktivieren.

### Konflikt 5: Über-Optimierung auf CF-Sätze zulasten von `fixedMelody` & kurzen Stücken
- **Risiko:** Globale Regeln wie „eindeutiger Hochpunkt in `[0.35..0.85]`“, „keine Takt-Kontur-Wiederholung“, „starke *Varietas*“ oder „Binnenkadenz“ schaden bei kurzen 4–6-taktigen Sätzen oder bei periodischen Melodien (`fixedMelody`, z. B. Weihnachtslieder mit A–A–B-Struktur, wo wiederkehrende Begleitfiguren sogar erwünscht sein können!).
- **Schutzmaßnahme:**
  - Längen-Guards: Globale Kontur-/Entropie-/Tiefpunkt-Regeln erst ab `measures >= 6` (Binnenkadenzen erst ab `measures >= 10`).
  - Kontext-Guard: `hasFixedMelody = activeVoiceIds.some(id => voices[id].role === 'melody')` — dort Anti-Kontur-Klonen und strenge Hochpunkt-Fenster sanfter gewichten (`0.5×`).

### Konflikt 6: Species-5-Lokalminima bei gekoppeltem Komplementärrhythmus
- **Risiko:** `speciesFive.js` (`searchRhythms`, `polishVoiceLeading`) verändert immer nur **eine SP5-Stimme in einem Takt** auf einmal. Wenn man gleichzeitige Onsets oder §23B zu hart bestraft, können sich zwei SP5-Stimmen gegenseitig blockieren.
- **Schutzmaßnahme:**
  - Onset-Komplementarität als **glatten, kontinuierlichen Score** formulieren (Anteil der Schläge mit genau 1–2 Onsets statt binärer Strafe für „alle gleichzeitig“), sodass bereits der Einzelstimmen-Wechsel den Score monoton verbessert.
  - Zusätzlich in `speciesFive.js` die bestehende `repairYellowsInSpeciesFive`-Infrastruktur (die bereits 2-Stimmen-Paarzüge kann) optional um 1–2 gekoppelte Takt-Rhythmus-Swaps ergänzen, falls §23B aktiv verletzt bleibt.

### Konflikt 7: Rechenzeit-Explosion in inneren Beam-Schleifen & LNS-Budget-Verlust
- **Risiko:** `skeleton.js` (bis 24 000 Expansionen), `solver.js` (tight `cap = 6–15` bei 3–5 Stimmen) und `polishWithLNS` (feste Wall-Clock-Deadlines: 850–4200 ms) reagieren empfindlich auf teure Schleifen. Jede zusätzliche Millisekunde in Stage 1/2 stiehlt Stage 3 wertvolle LNS-Polier-Iterationen!
- **Schutzmaßnahme:**
  - **O(1)-Lookup statt Physik-Formel:** Psychoakustisches *Lower-Interval Limit* als kleine, vorcomputierte Funktion über `(loPitch, rawDist)` (keine Oberton-Summen!).
  - **Billige lokale Checks im Inner-Loop, globale Checks nur in `musicality.js`** (nur 25–60 Aufrufe pro Solve + LNS-Deltas).
  - Laufzeit im `benchmark-suite.mjs` mitmessen (Akzeptanzgrenze: max. +10–15 % Laufzeit bei `standard`/`thorough`).

---

## 5. Konkrete Vorbereitung für den nächsten Agenten (Umsetzungs-Blueprint)

Dieser Abschnitt dient direkt als technischer Leitfaden für die spätere Implementierung, sodass der nächste Agent sofort gezielt starten kann, ohne die Codebase neu durchforsten zu müssen.

### 5.1 Empfohlene Phasen-Reihenfolge (nach Kosten/Nutzen/Risiko)

#### Phase 0 — Hygiene, Bugfixes & Mess-Baseline (Aufwand: klein, Risiko: minimal)
1. **Baseline-Snapshot erfassen** (vor jeder Codeänderung):
   - `npm run test:presets`
   - `npm run benchmark` (110 Fälle: 0-RED-Rate, Ø YELLOW, Ø GREEN, Ø Musicality, Gesamtlaufzeit)
   - `npm run quality` (Hero-Cases & Matrix)
   - `node tests/species-five-matrix.mjs` & `node tests/fixed-melody-matrix.mjs`
2. **Drei lokale Bugs / Inkonsistenzen beheben:**
   - `app/src/solver/skeleton.js:1507`: `b1Map` dynamisch über `activeVoiceIds` bauen (damit Voice `4` Mezzo-Soprano enthalten ist!) und in `choralSpacingCost` (`L1615`) `pU == null || pL == null` prüfen.
   - `app/src/solver/solver.js:1987–1988`: `k < 2` ersetzen durch `k < (qPerBar === 3 ? 1 : 2)`.
   - `app/src/solver/skeleton.js:1805` & `app/src/solver/solver.js:1627`: Climax-Wiederholungsstrafe für Top-Voice prüfen (`+580` → z. B. `+280..340`, passend zur GREEN-Klassifikation `G32_CLIMAX.top`), damit im Beam keine echten YELLOWs mehr für einen GREEN-Hochpunkt geopfert werden.
3. **Neue objektive Mess-Metriken in `app/tests/quality-loop.mjs` (`analyzeMusicalDiagnostics`) ergänzen** (rein lesend/diagnostisch, ändert noch kein Solver-Verhalten!):
   - `lowRegisterMaskingCount` (Intervalle unterhalb des Lower-Interval Limits, z. B. Terz unter `C3`, Quarte/Quinte unter `G2`)
   - `jeppesenQuarterUpLeaps` (Aufwärtssprünge ≥ 3 Halbtöne aus betonten Vierteln; Schritt+Aufwärtssprung in Vierteln)
   - `climaxOnWeakShortNote` (Globaler Hochpunkt einer Stimme auf unbetonter Viertel/Achtel)
   - `sp5DeadStops` (SP5-Übergang `≥ 2 Viertel → ungebundene Halbe/Ganze` im Satzinneren)
   - `onsetAsynchronyScore` (Anteil der Schläge in ≥ 3v mit gestaffelten statt synchronen Onsets)
   - `pulseLevelParallels` (Beat-1 → Beat-1 perfekte Parallelen über genau 1 Takt)
   - `imperfectConsonanceRatio2v` (Anteil Terzen/Sexten im Inneren von 2v-Sätzen)
   - `contourCloneCount` (identische 4-Noten-Richtungs-/Intervallkontur über ≥ 3 Takte)

#### Phase 1 — Stilneutrale Klang-, Melodik- & Rhythmus-Upgrades (Kernpaket, höchster ROI)

Jedes Unterpaket einzeln implementieren, gegen die Baseline aus Phase 0 messen und nur behalten, wenn 0-RED-Rate stabil (oder besser), YELLOWs nicht steigen und die neuen Diagnostik-Metriken + Stichproben-Partituren klar besser werden!

##### Paket 1A: Psychoakustisches *Lower Interval Limit* (Huron / Harrison & Pearce)
- **Ziel-Dateien:**
  - Neu: kleine reine Hilfsfunktion `lowerIntervalMaskingCost(loPitch, hiPitch, isStrongBeat)` in `app/src/solver/texture.js` (zentral wiederverwendbar!).
  - Einbinden in: `app/src/solver/skeleton.js` (`choralSpacingCost`, `L1606–1626`), `app/src/solver/solver.js` (`checkAndScoreMeasureCoupling`, `L1860–1940`), `app/src/solver/musicality.js` (`L305–385`), `app/src/solver/fixedMelody.js` (`scoreEvent`, `L433–549`).
- **Konkrete O(1)-Faustformel (abgeleitet aus Plomp & Levelt / Huron 2001 / Standard Lower-Interval-Limit-Tabelle):**
  - `dist = hiPitch - loPitch` (Halbtöne):
    - **Kleine/große Terz (`dist = 3` oder `4`)**: unterhalb `E3 (52)` leicht rau (`loPitch < 52`: `+10`), unterhalb `C3 (48)`: `+35`, unterhalb `A2 (45)`: `+65` (auf Beat 1: `1.3×`).
    - **Quarte (`dist = 5`, in Oberstimmen/Vorhalt) & Tritonus (`6`)**: unterhalb `A2 (45)`: `+28`, unterhalb `F2 (41)`: `+50`.
    - **Quinte (`dist = 7`)**: unterhalb `G2 (43)`: `+18` (nur sehr tiefes Bass-Brummen, moderat!).
    - **Große Sekunde (`dist = 2`, z. B. Vorhalt/Durchgang)**: unterhalb `G3 (55)`: `+22`, unterhalb `C3 (48)`: `+55`.
    - *(Kleine Sekunde `dist = 1` ist bereits stark bestraft — nur bei `loPitch < 52` leicht verstärken.)*
- **Konflikt-Check:** Nur Soft-Kosten (Band 3, max. `~65–85`), nie Reject! Bei tiefem Bass-CF (`F2`) kann der Tenor sauber eine Quinte/Sexte/Oktave darüber liegen, ohne in `expanded` gedrängt zu werden.

##### Paket 1B: Jeppesens Viertelnoten- & Hochtongesetz
- **Ziel-Dateien:**
  - `app/src/solver/figures.js` (`scoreQuarterContour`, `L724–837`)
  - `app/src/solver/speciesFive.js` (`motionCost`, `L653–695`)
  - `app/src/solver/musicality.js` (`L120–158` und Climax-Block `L235–256`)
- **Konkrete Regeln (Band 3, `25–75` Punkte):**
  1. **Aufwärtssprung aus betonter Viertelnote** (Beat 1 oder Beat 3 in `4/4`, Beat 1 in `3/4`, `dur === quarter`, `move >= 3` Halbtöne): `+55` (bei `move >= 5`: `+75`; Cambiata/DNT ausgenommen).
  2. **Aufwärtssprung aus unbetonter Viertelnote** (`move >= 5`, ohne anschließende schrittweise Gegenbewegung): `+35`.
  3. **„Schritt vor Sprung“ nach oben in Vierteln** (`prevMove > 0 && prevMove <= 2 && currMove >= 4` in Vierteln): `+42`.
  4. **Hochtongesetz (Metrik & Dauer des globalen Hochpunkts in `musicality.js:235–256`)**:
     - Globaler Hochpunkt auf unbetonter Viertel oder Achtel (`beat % 2 !== 0` in `4/4` oder `dur <= quarter` auf schwachem Taktteil): `+38` (Sopran `+52`).
     - Globaler Hochpunkt auf betonter Halber/Ganzer/Synkope (oder Beat 1): `-14` Bonus.
     - Hochpunkt durch Sprung `≥ 4` Halbtöne *verlassen* ohne vorherige Gegenbewegung: `+28` (bisher nur `+10` wenn *beide* Seiten Sprung `> 4` sind!).
- **Konflikt-Check:** In `figures.js:selectBalancedFigures` bleiben trotzdem bis zu 22 aufsteigende + 22 absteigende Figuren erhalten; keine Figur wird hart gelöscht.

##### Paket 1C: SP5 Anti-„Dead-Stop“ & Echter Onset-Komplementärrhythmus
- **Ziel-Dateien:**
  - `app/src/solver/speciesFive.js` (`evaluate`, `L184–224` & `searchRhythms`)
  - `app/src/solver/musicality.js` (`L202–211` & `L428–439`)
  - `app/src/solver/fixedMelody.js` (`scoreEvent`, `L495`)
- **Konkrete Regeln (Band 3/4):**
  1. **SP5 Dead-Stop**: Wenn in einer SP5-Stimme ein Takt mit ≥ 2 Vierteln/Achteln endet (`endDur <= quarter`) und der nächste Takt (nicht Schluss-Takt!) mit einer **ungebundenen** Note `>= 2 * quarter` (Halbe/Ganze) beginnt: `+55` (reduziert auf `+20`, wenn eine *andere* Stimme genau auf Beat 2 weiterläuft).
  2. **Echter Onset-Komplementärrhythmus (≥ 3 Stimmen, ≥ 2 bewegte Stimmen):**
     - Pro Takt (`m = 1 .. M-2`) über alle Viertel-/Achtel-Schläge `s` messen:
       - Wie viele *taktinterne* Schläge (Beat 2, 3, 4 bzw. Beat 2, 3 in `3/4`) haben **genau 1 bewegte Stimme mit Onset** (ideal asynchron, Huron!) vs. **alle bewegten Stimmen gleichzeitig mit Onset** (synchron, Verschmelzung!) vs. **0 Onsets auf Beat 3** (Stillstand in SP5!).
       - Belohnung: `-10` pro gut komplementärem Takt (Cap `-60` statt bisher `-24`), Strafe `+24` pro Takt, in dem alle bewegten Stimmen exakt dasselbe Onset-Bitmasken-Muster teilen (weiche Umsetzung von Artinfuser §23B!).
- **Konflikt-Check:** Da der Score kontinuierlich pro Takt/Onset arbeitet, funktioniert er auch im Einzelstimmen-Koordinatenabstieg von `speciesFive.js` ohne Lokalminima-Blockade.

##### Paket 1D: Modale Harmonie-Differenzierung & Bass-Autonomie
- **Ziel-Dateien:**
  - `app/src/solver/skeleton.js` (`scoreHarmonyAndProgression`, `L230–329`)
  - `app/src/solver/musicality.js` (`L49–78`)
- **Konkrete Anpassungen (`keyCtx.isAncient` / `keyCtx.mode`):**
  1. **`bVII` in Dorisch, Mixolydisch, Äolisch:** Statt `+48` (`skeleton.js:263`) / `+32` (`musicality.js:58`) → **`-6`** (kernmodaler Klang! Auch `bVII → I` als modale Kadenz-Alternative nicht bestrafen, sofern `R57_CADENCE` erfüllt bleibt).
  2. **Phrygisch (`mode === 'phrygian'`):** `ii` (`II`, Dur-Dreiklang auf `b2`, z. B. F-Dur in E-Phrygisch!) und `iv` (`a-Moll`) als starke modale Pfeiler (`-8`), `v` (`h-vermindert` nur als `vii°6` bzw. `d-Moll` als `vii`) sauber abbilden; `iv6 → I` / `vii6 → I` an der Penultima besonders belohnen (`-20`).
  3. **`V → IV` im modalen Kontext (`keyCtx.isAncient`):** Strafe halbieren oder aufheben (`+46` → `+10` in Modi, da `v → IV` in Dorisch/Mixolydisch typisch modal ist!).
  4. **Bass-Sextakkord-Balance (ab `measures >= 6` in `musicality.js`):** Anteil der Sextakkorde (`inversion === 1`) im Satzinneren berechnen: Zielkorridor `20 %–45 %`; bei `0 %` (nur starre Grundstellungen) `+35`, bei `> 55 %` (zu instabil) `+35`.
  5. **Diatonischer Querstand (*Mi contra Fa*, Außenstimmen):** Über Taktstrich `m-1 → m`, wenn Sopran `F` (Stufe 4 in Dur / `fa`) verlässt und Bass direkt auf `H` (Stufe 7 / `mi`) springt (oder umgekehrt, Tritonus-Bezug zwischen den Pitch-Classes über zwei Stimmen ohne Schrittverbindung): `+32` (Band 3, Soft).

##### Paket 1E: Klangfülle (2v-Imperfekt-Balance, Verdopplungshierarchie, Mittelstimmen-Effizienz)
- **Ziel-Dateien:**
  - `app/src/solver/skeleton.js` (`evaluateMeasureCombination`)
  - `app/src/solver/musicality.js`
- **Konkrete Regeln (Band 4, `8–30` Punkte):**
  1. **2-stimmiger Imperfekt-Anteil (`activeVoiceIds.length === 2`):** Auf Beat 1 der Innentakte (`m = 1 .. M-2`) perfekte Konsonanzen (P5/P8/P1) leicht mit `+14` (bzw. imperfekte 3/6 mit `-10`) gewichten → automatisch ~70–80 % Terzen/Sexten (Fux/Jeppesen/Zarlino).
  2. **Verdopplungshierarchie (4–5 Stimmen, volle Dreiklänge auf Beat 1):**
     - Grundstellung: Grundton verdoppelt `-6`, Quinte verdoppelt `0`, **Dur-Terz verdoppelt** `+18` (in Außenstimmen `+28`).
     - Sextakkord (`inversion === 1`): bei `ii6`/`vii°6` Bassterz verdoppelt `-8`, bei `I6`/`IV6`/`V6` Bassterz verdoppelt `+16`.
  3. **Tymoczko-Effizienz (nur ruhige Innenstimmen SP1/SP4 in ≥ 4v):** Liegenlassen eines gemeinsamen Tons oder Sekundschritt über Taktstrich `-5`, unnötiger Sprung `≥ 5` Halbtöne in Innenstimme `+14` (aber **deaktiviert**, wenn die Stimme in den letzten 5 Takten `< 4` Halbtöne Ambitus hatte → kein Stagnations-Konflikt!).

#### Phase 2 — Struktur-, Gerüstton- & Klausel-Intelligenz (nach Verifikation von Phase 1)
1. **Gerüstton-/Pulse-Level-Prüfung (`musicality.js`, optional leichter Proxy in `solver.js`):**
   - Beat-1-zu-Beat-1 P5/P8 zwischen Außenstimmen über genau 1 Takt (wenn nicht durch klare Gegenbewegung dazwischen entschärft): `+45`.
   - Gerichteter Gerüstton-Zug (Beat-1-Noten einer SP3/SP5-Stimme über 3–4 Takte bilden stufenweisen Zug): `-8`.
2. **Tessitura-sensitive Sprung-Kompensation + Bass-Tiefpunkt + Sopran-Salienz:**
   - Sprung-Faktor in `musicality.js`: Sprung *hin zur Lagenmitte* `0.75×`, Sprung *weg von der Mitte ins obere/untere Drittel* `1.25×` (von Hippel & Huron 2000).
   - Eindeutiger, gut platzierter **Tiefpunkt im Bass** (`[0.35..0.90]`, oft direkt vor oder auf der Schlusskadenz): `-18`.
   - Sopran-Melodik-Gewicht in `musicality.js` leicht anheben (`1.15×`), Alt/Tenor-Melodik leicht entspannen (`0.85×`) → Huron-Salienz.
3. ***Varietas* & Kontur-Entropie (`musicality.js`, `measures >= 6`, nicht bei `fixedMelody`):**
   - Richtungs-Signatur pro Takt (`sign(p[i]-p[i-1])`): ≥ 3 Takte mit identischer 3-Schritt-Kontur in SP3/SP5 → `+35`.
   - Intervall-Entropie-Guard: Zu hoher Sekund-Anteil (`> 92 %` Schritte in SP1/SP2 oder `> 96 %` in SP3 ohne jeden charaktervollen Sprung) → `+24` (Wundt-Kurve / *Varietas*).
4. **Historische Klausel-Veredelung (`musicality.js`, `skeleton.js`):**
   - Echte Synkopen-Diskantklausel (4–3 oder 7–6 Vorhalt in Penultima → Leitton → Finalis): `-28` Extra-Bonus.
   - Authentische Phrygische Klausel in `mode === 'phrygian'` (`b2→1` im Bass/Tenor + `b7→1` in Oberstimme): `-28`.
5. **Artinfuser-Restlücken schließen:**
   - 5-Stimmen-Lockerungen (§43, §50) in `validator.js` + `skeleton.js` + `solver.js` (wichtig: gemäß `AGENTS.md` 1-zu-1-Alignment!).
   - Punktierte Halbe-Synkope `[6, 2]` mit `tieIn: true` in `app/src/theory/floridRhythm.js` (§63).
   - §68 schrittweiser Zugang/Abgang um DNT als Soft-Bonus in `musicality.js`.

#### Phase 3 — Stil-Profile, *Musica Ficta* & Quality-Diversity (nach Nutzer-Entscheidung)
- **Stil-Profile (`stylePreset`):** Neue Datei `app/src/theory/stylePresets.js` mit Multiplikatoren für `artinfuser` (Default), `palestrina` (16. Jh. Vokal: Jeppesen stark, Arpeggien stark bestraft, Modalität stark, *Musica Ficta* optional), `baroque` (18. Jh. Bach: Funktionsharmonik & Sequenzen/Compound Melody gestärkt, strenger Leitton, klare Generalbass-Linie).
- **Quality-Diversity (`solveCounterpoint` Option `returnTopK: 3`):** Aus dem ohnehin am Ende von `solveFloridForSkeleton` / `polishWithLNS` vorhandenen Kandidaten-Pool die 3 besten 0-RED-Lösungen mit maximaler struktureller paarweiser Distanz (Harmonie-Sequenz + Vorhalts-Muster + Sopran-Kontur) auswählen.

---

### 5.2 Verbindliches Abnahme- & Regressions-Protokoll für den nächsten Agenten

Gemäß `AGENTS.md` darf **niemals** nur gegen `smart-loop.mjs` optimiert werden. Für jedes umgesetzte Paket gilt:

1. **Gezielte Unit-Tests während der Entwicklung:**
   - `node tests/test-validator.mjs` (falls Validator/Nct berührt)
   - `node tests/test-florid-rules.mjs` (für SP5 / Figuren)
   - `node tests/test-fixed-melody.mjs` (für `fixedMelody`)
2. **Pflicht-Gate vor Abschluss jedes Pakets (aus `app/` ausführen):**
   - `npm test` (gesamte Unit-/Integrations-Suite: 100 % grün)
   - `npm run test:presets` (`PRESET_CANTUS_FIRMI`-Matrix: Integrität & 0 RED)
   - `npm run benchmark` (110-Fälle-Matrix: **0-RED-Rate darf NICHT sinken**; Ø YELLOW darf **nicht steigen**; Gesamtlaufzeit max. +15 %)
   - `npm run quality` (Hero-Cases & neue Diagnostik-Metriken aus Phase 0.3: messbare Verbesserung der Ziel-Metriken ohne Verschlechterung der bestehenden!)
   - `node tests/species-five-matrix.mjs` & `node tests/fixed-melody-matrix.mjs`
3. **Abbruch- / Rollback-Kriterium:**
   - Wenn eine neue Soft-Regel im Benchmark auch nur **1 zusätzlichen RED-Fall** erzeugt oder die durchschnittliche YELLOW-Zahl spürbar erhöht (`> +0.05` Ø YELLOW), sind die Gewichte in Stage 1/2 zu aggressiv → sofort ins kleinere Gewichtungsband zurückskalieren oder rein in `musicality.js` (Post-Scoring) verlagern!
4. **Abschluss-Build:**
   - Ganz am Ende einmalig `npm run bundle` ausführen, wenn `app/src/` oder `app/index.html` geändert wurde.

---

## 6. Offene Entscheidungsfragen vor der Umsetzung

Bevor der nächste Agent loslegt, sind folgende **5 echte Richtungsentscheidungen** sinnvoll:

1. **Ein universeller Stil vs. umschaltbare Stil-Profile:**  
   Soll der Solver weiterhin *einen* universell optimierten, 100 % Artinfuser-konformen „Sweet-Spot“-Kontrapunkt erzeugen (Phase 0 + 1 + 2), oder möchtest du explizit wählbare **Stil-Profile** in der UI (z. B. *Artinfuser Standard*, *Palestrina / 16. Jh. Vokal*, *Barock / 18. Jh. Tonal*)? *(Relevant, weil sich Regeln wie Dreiklangsbrechungen/Compound Melody oder Funktions- vs. Modalharmonik zwischen 16. und 18. Jh. widersprechen.)*
2. ***Musica Ficta* in Kirchentonarten (Kadenz-Leittöne & Picardische Terz):**  
   Sollen Dorisch, Mixolydisch und Äolisch strikt diatonisch nach Artinfuser §4/§27 bleiben — oder möchtest du eine (optionale oder standardmäßige) ***Musica-Ficta*-Option** für historische Kadenz-Erhöhungen (`C#→D`, `F#→G`, `G#→A`) und ggf. Picardische Terz? *(Greift in `key.js` und `validator.js` ein.)*
3. **Gewichtung von Artinfuser-GREEN vs. Musikalität (`GREEN_COST_WEIGHT = 14`):**  
   Aktuell wiegt ein einziger leichter GREEN-Hinweis (`252–490` Pkt.) schwerer als fast alle feinen Musikalitätsregeln zusammen. Darf ein kosmetisches GREEN (z. B. ein einmaliger Grenzton `G11_EXTREME` oder `G25_TWO_THIRDS`) künftig gegen eine deutlich bessere Melodie/Klangbalance abgewogen werden (z. B. differenzierte GREEN-Gewichte statt pauschal `×14`), oder soll „0 GREEN“ weiterhin fast absolut Vorrang haben?
4. **Grenzen des strengen Gattungskontrapunkts (Imitation & Innenpausen):**  
   Soll der Solver streng im klassischen Cantus-Firmus-Kontrapunkt ohne Innenpausen und ohne Imitation (Artinfuser §15/§17) bleiben, oder wünschst du dir perspektivisch einen optionalen **Imitations- / Phrasenpausen-Modus** (v. a. für 5. Gattung und `fixedMelody`)?
5. **Start-Fokus für die Umsetzung:**  
   Womit soll der nächste Agent beginnen?
   - **Option A (Empfohlen):** **Phase 0 + Phase 1 komplett** (Bugfixes + Diagnostik-Baseline + Psychoakustik/Lower-Interval + Jeppesen-Viertel/Hochton + SP5 Anti-Dead-Stop & Onset-Komplementarität + Modale Harmonie + 2v/Verdopplungs-Klangfülle) — breiter, risikoarmer Qualitätsgewinn über alle Gattungen.
   - **Option B:** Erst **Phase 0 + 1 + 2** gezielt fokussiert auf **5. Gattung & 3–5-stimmige Vokalpolyphonie**.
   - **Option C:** Zuerst **Quality-Diversity (Top-3 diverse 0-RED-Vorschläge)** + **Stil-Profile** als Fundament, danach die Regel-Pakete.
