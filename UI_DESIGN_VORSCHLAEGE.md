# UI-Design-Vorschläge für Kontrapunkt

> **Status:** Reine Entwürfe zur Auswahl — noch nichts davon im Code umgesetzt.

---

## Kurze Recherche: Warum das aktuelle Design „KI-mäßig“ wirkt — und was gute Musiksoftware anders macht

### Diagnose des aktuellen Zustands
Die aktuelle Oberfläche kombiniert warmes Creme-Beige (`#faf9f5`), Salbei-/Tannengrün (`#28614c`), Georgia-Serifen-Überschriften und weich abgerundete Standard-Elemente. Genau diese Kombination („warmes Papier + Waldgrün + Serif-Headings + abgerundete Pillen“) hat sich in den letzten zwei Jahren als das typische Erkennungsmerkmal KI-generierter Web-Apps etabliert. Sie wirkt wie eine dekorative Redaktions-Website, nicht wie ein präzises Musikwerkzeug.

### Prinzipien aus guter Musik- und Werkzeugsoftware
Ein Blick auf bewährte Vorbilder in der Notations- und Audiowelt (**Steinberg Dorico**, **MuseScore 4** unter Martin Keary/Tantacrul, **G. Henle Verlag / Bärenreiter Urtext**, sowie **Dieter Rams / Braun** und **Ableton Live**) zeigt vier gemeinsame Grundregeln:

1. **Die Partitur ist der einzige Star (Content-First):** Das Notenbild braucht maximalen Kontrast (tiefes Schwarz auf hellem, ruhigem Papier). Alles rundherum tritt optisch zurück.
2. **Klare Trennung von Werkzeug und Musik:** Moderne Notationsprogramme nutzen für die Programmoberfläche nüchterne, sachliche Groteskschriften (Sans-Serif) und strenge Geometrie, damit die feine klassische Notengrafik (Bravura/SMuFL) als einziges organisches Element strahlt.
3. **Farbe als Signal, nicht als Dekoration:** Monochromatische Neutralskalen (Graphit, Aluminiumgrau oder kühles Steinweiß) mit **genau einer** disziplinierten Akzentfarbe für Primäraktion und aktive Auswahl — sonst keine Farbflächen.
4. **Formale Disziplin statt weicher Kärtchen:** Knappe Eckenradien (`0–4 px`), zusammenhängende Werkzeugleisten (Segmented Controls) und feine `1 px`-Trennlinien statt locker verstreuter abgerundeter Boxen.

---

## Überblick der 3 Vorschläge

| Merkmal | 1. Studio Slate | 2. Urtext & Blei | 3. Werkbank / Braun |
|---|---|---|---|
| **Vorbild** | Dorico, MuseScore 4 Dark | G. Henle Verlag, Schweizer Satzkunst | Dieter Rams / Braun, Ableton Live Light |
| **Grundton** | Dunkles Graphit (`#1b1e23` / `#242830`) | Kühles Archiv-Steingrau (`#f2f2ef`) | Mattes Aluminiumgrau (`#e6e8ec`) |
| **Notenblatt** | Reines Weiß (`#fcfcfa`) | Reines Weiß (`#ffffff`) | Eingelassenes Weiß (`#ffffff`) |
| **Akzentfarbe** | Stahlblau (`#4a88d8`) | Henle-Taubenblau (`#3b5d7a`) | Braun-Signalorange (`#c84b26`) |
| **Formensprache** | Flächige Workstation, `3–4 px` Radius | Streng rechtwinklig (`0–2 px`), `1 px`-Linien | Modulare Werkzeugleisten (`2–3 px`), bündige Gruppen |
| **Typografie** | Durchgehend sachliche Sans-Serif | Klassischer Titel + Schweizer Sans-Serif | Technische Sans-Serif + Tabular-Mono für Zahlenwerte |

---

## Vorschlag 1: „Studio Slate“ (Dorico / MuseScore 4)

![Studio Slate Entwurf](design-proposals/01-studio-slate.jpg)

- **Farbwelt:** Dunkles Graphit-Chrome (`#1b1e23`, Flächen `#242830`, feine Haarlinien `#323844`) kombiniert mit **hellem, gestochen scharfem Notenpapier (`#fcfcfa`)** und einem einzigen zurückhaltenden Stahlblau (`#4a88d8`).
- **Form & Aufbau:** Randlose Desktop-Workstation ohne dekorative Kartenränder; schmale 42-px-Kopfzeile; kompakte dunkle Werkzeugleisten und dunkles Mixer-Popover mit vertikalen Fadern.
- **Wirkung:** Sofort als ernsthafte Musiksoftware (wie Dorico, MuseScore 4 oder Logic/Cubase) erkennbar. Durch den Hell-Dunkel-Kontrast springt das Notenbild sofort ins Auge und die Augen ermüden bei längeren Sitzungen weniger.
- **Vorteil / Abwägung:** Maximaler Kontrast für die Partitur und null „Web-Template“-Anmutung; allerdings ein klarer Wechsel in ein dunkles Programm-Chrome (für sehr helle Umgebungen evtl. kontrastreicher als ein helles Theme).

---

## Vorschlag 2: „Urtext & Blei“ (Henle Verlag / Schweizer Satzkunst)

![Urtext und Blei Entwurf](design-proposals/02-urtext-blei.jpg)

- **Farbwelt:** Weg von warmem Creme und Grün — stattdessen kühles, neutrales Archiv-Steingrau (`#f2f2ef`), tiefes Druckerschwarz (`#15171a`), kühle Schieferlinien (`#c6cacf`) und das charakteristische **Henle-Taubenblau (`#3b5d7a`)** als alleiniger Akzent.
- **Form & Aufbau:** Streng architektonisches Schweizer Raster mit **scharfen `0–2 px`-Ecken**, klaren `1,5 px`-Abschnittstrennern und flachen, unverspielten Schaltflächen. Keine abgerundeten Pillen, keine weichen Schattenboxen. Die Besetzungstabelle liest sich wie ein sauber gesetztes Partitur-Vorwort.
- **Wirkung:** Ruhig, sachlich, akademisch-zeitlos — wie ein professionelles Musikwissenschafts- oder Konservatoriums-Werkzeug statt einer modernen SaaS-Seite.
- **Vorteil / Abwägung:** Bleibt hell und tageslichttauglich, wirkt extrem aufgeräumt und hochwertig; bewusst streng und unverspielt.

---

## Vorschlag 3: „Werkbank / Braun“ (Dieter Rams / Ableton Live Light)

![Werkbank Braun Entwurf](design-proposals/03-werkbank-braun.jpg)

- **Farbwelt:** Kühles, mattes Aluminiumgrau (`#e6e8ec` / `#eff1f4`) als ruhiges „Gehäuse“, darin sauber eingerahmte, reinweiße Notenblätter (`#ffffff`) mit `1 px`-Kante (`#b9bec6`) und ein sparsam eingesetztes **Braun-Signalorange (`#c84b26`)** ausschließlich für Primäraktionen (*Kontrapunkt berechnen*, *Anhören* und aktive Statuspunkte).
- **Form & Aufbau:** Bündig zusammengefügte Werkzeugleisten (Segmented Controls statt Einzelbuttons), kompakte tabellarische Zahlenwerte (`4/4`, `96 BPM`, `C4–G5`, `100%`) und ein präziser, von Studio-Hardware inspirierter Mixer mit feiner Skala.
- **Wirkung:** Nüchternes, ehrliches Präzisionsinstrument („Weniger, aber besser“) — fühlt sich an wie ein gut durchdachtes Audio-Utility oder Ableton im hellen Modus.
- **Vorteil / Abwägung:** Sehr hohe Klarheit und Strukturdichte ohne Schwere; die orangefarbene Akzentfarbe setzt klare Fokuspunkte, wirkt aber deutlich technischer als *Urtext & Blei*.

---

## Nächster Schritt
Wenn dir eine Richtung (oder eine Mischung daraus, z. B. *Urtext & Blei* mit der bündigen Toolbar aus *Werkbank*, oder *Studio Slate* als umschaltbares Theme) zusagt, sag einfach Bescheid — dann setzen wir das gezielt um, ohne den Solver zu berühren.
