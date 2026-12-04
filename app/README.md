# Strikter Kontrapunkt-Generator (Spezies 1–4 · Artinfuser-Regelwerk)

Reiner Client-Side-Kontrapunkt-Solver für **2 bis 4 Stimmen** (reine und gemischte Spezies **1, 2, 3 und 4**) nach den 71 Paragraphen aus `Artinfuser_Counterpoint_rules.pdf`, mit frei wählbarer Cantus-Firmus-Stimme (**Sopran, Alt, Tenor oder Bass**).

## Zwei Möglichkeiten zur Nutzung & Weitergabe

1. **Sofort lokal öffnen (Einzeldatei ohne Server):**
   - Einfach `standalone.html` im Browser doppelklicken (oder als einzelne Datei verschicken).
   - Enthält alle Module inklusive VexFlow, Web Worker, Audio-Wiedergabe und MusicXML/MIDI-Export. Die Datei funktioniert offline.

2. **Per Link teilen (z. B. GitHub Pages / Netlify / Cloudflare Pages):**
   - Den Inhalt dieses Ordners (`app/`) in ein GitHub-Repository hochladen und in den Repository-Einstellungen **GitHub Pages** aktivieren.
   - `index.html` lädt die sauberen ES-Module aus `src/` inklusive eigenem Hintergrund-Worker (`src/worker/solver.worker.js`) – komplett ohne Serverkosten.

Im Cantus-Editor setzt ein Klick auf eine Notenlinie oder einen Zwischenraum eine ganze Note. Im freien Takt am Ende wächst die Melodie weiter. Vorhandene Takte lassen sich bearbeiten, löschen oder durch einen Takt davor ergänzen. Unter „Texteingabe, Dateiimport und Tastatur“ stehen die weiteren Eingabewege.

## Tests & Standalone-Build lokal ausführen (Node.js)

```bash
cd app
npm test            # Musiktheorie-, Validator- und 4-Stimmen-Integrationstests
npm run benchmark   # 110-Läufe-Benchmark über 15 Cantus Firmi (Dur, Melodisch Moll, Kirchentonarten)
npm run bundle      # Aktualisiert standalone.html aus index.html + src/
```

## Architektur-Überblick (`src/`)
- `src/theory/` – Stimmumfänge & Register (§11), Modi (§4), diatonisch korrekte Notenschreibweise (inkl. Melodisch Moll VI#/VII#) und Akkordvorrat (§8).
- `src/validator/` – Unabhängige, eingefrorene Artinfuser-Prüfinstanz (§§1–71), streng getrennt in **Rot (Verboten)**, **Gelb (Ausnahmefall)** und **Grün (Stilqualität)**.
- `src/solver/` – Dreistufiger Solver:
  1. `skeleton.js`: Harmonie-, Kadenz- und Strukturgerüst-CSP (inkl. Spezies-4-Vorhalten & Brückenprüfung für bewegte Stimmen).
  2. `figures.js`: *Correct-by-Construction*-Figurengrammatik für Spezies 2 & 3 (Durchgänge, Wechselnoten, Doppelwechselnoten §68, Nota Cambiata §69).
  3. `solver.js`: Gekoppelte Taktsuche + **Large Neighborhood Search (LNS)** zur globalen Politur gegen den eingefrorenen Validator.
- `src/io/` – Parser (Text, ABC, MIDI, MusicXML) & Exporter (MusicXML SATB, MusicXML Klavierauszug mit Überbindungen, MIDI).
- `src/ui/` & `src/worker/` – Web-Oberfläche, Cantus-Editor, Partitur, Web-Audio-Wiedergabe und Web Worker.
- `vendor/` – VexFlow 4.2.5 mit Bravura-Notenschrift und Lizenztexten. Der Standalone-Build bettet Bibliothek und Lizenzen ein.
