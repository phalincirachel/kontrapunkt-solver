# Agent Instructions

## Token & Context Hygiene
- **NEVER read or grep** generated/vendor/legacy/scratch paths: `*.pdf`, `app/standalone.html`, `app/vendor/`, `app/.checks/`, `neuer 3er.html`, `kontrapunkt/`.
- **Lookup, don't dump**: Search `Artinfuser_Counterpoint_rules.md` (63 KB) by `§` number and read only the matching section. Only read root planning docs (`UMSETZUNGSPLAN.md`, `PRODUCT.md`, etc.) when the task explicitly needs them.
- **Targeted reads**: Grep for symbols/patterns first, then read only the needed line range. Avoid re-reading files already in context.
- **Scoped testing**: Iterate with the narrowest test file (`node tests/test-*.mjs`) before running full suites. Filter verbose command output to summary or failing lines.
- **Announce long runs**: thorough work with hours of calculation is welcome, but tell the user beforehand how long it may take and that the computer will be busy.
- **Delegate broad exploration**: Use a read-only subagent for wide multi-file searches so raw outputs stay out of the main context.

## Counterpoint Rules & Source of Truth
- **The aim is GOOD Renaissance counterpoint, not the strictest possible one.** The measure is what Josquin or Palestrina would let stand; the program is not meant to ape Fux. Where a rule of the file is stricter than that, the user wants it milder, not harsher.
- Sole rule reference: `Artinfuser_Counterpoint_rules.md` (§§1–71, severities, exceptions, footnotes).
- **Agreed departures from its text.** They were softened on 2026-12-20 with that aim in mind and, as the user recalled on 2026-12-31, by agreement. They are no mistakes: do not set them back to the wording of the file.
  - Yellow instead of red: `R11_DISBAL_RED`, `R32_MOTIF_RED`, `R25_LEAP_RED.compensation`, `R28_TRITONE.inner`, `R31_REPEAT_RED.voice`, `R43_BATTUTA.inner`, `R44_HIDDEN_OUT.step` (hidden fifths and octaves with a stepwise upper voice), `R68_DNT_UNISON.multi`.
  - Green instead of yellow: `Y11_DISBAL`, `Y17_SYNC_BREAK`, `Y18_SIM_START`, `Y21_SP5_WHOLE`, `Y23_SP5_REPEAT`, `Y24_STEPS`, `Y40_PAR_3_6`, `Y25_LEAPS.fifth`, `Y26_BAR_LEAP.small`, `Y32_MELODY.stagnation/tonic/frequency`, `Y57_MOD_CAD.cadence`, `Y59_HARM_RHYTHM.soft`.
  - New exception to §58, agreed on 2027-01-01: where the user asks for imitation, the given line may hold a note over the barline as long as no other voice has begun (`singsAlone`); then there is no chord that could be ambiguous. From the first entry on, and without imitation, §58 stays red.
  - Suspended for the notes of a soggetto that several voices sing note for note, where the user asks for imitation, agreed on 2027-01-02 ("das was josquin tun würde"): `SUSPENDED` in `validator.js`, that is §21 (rhythm and quavers), §31, §32 (stagnation) and the length of the resolution in §63. Only findings about a single line; each is shown in blue (`S_SOGGETTO`). `quotedPassages` reads off the notes what is quoted. Anything between voices, and every other note, is judged as ever. §32 follows from the same criterion, but its text was not quoted when the user was asked. To add a rule here, ask the user and show what Josquin does.
  - Yellow still means that the solver avoids it. The promise below holds all the same.
- Keep `app/src/validator/` faithful to the rules — never weaken validator checks to hide solver bugs.
- **Never loosen a rule to make a search succeed.** Loosening (red→yellow, yellow→green, a new exception) needs the user's explicit consent for that very rule, with its text quoted. Never change rule text, validator, search and sound measure together: then no test notices what was lost. This is how carols once came out in note values nobody had chosen.
- Apart from the agreed departures, the wording of the rule file decides in both directions. `tests/test-rule-text.mjs` quotes it; a new check gets a quoted case there.

## Commands (run from `app/`)
- `npm test` — full unit/integration suite
- `npm run test:rules` — Artinfuser rule validator tests
- `npm run test:presets` — `PRESET_CANTUS_FIRMI` matrix
- `npm run test:clean` — the promise below, case by case; other groups: `-- variety`, `unseen`, `wild`, `songs`, `unseen-songs` (usage in `tests/clean-matrix.mjs`)
- `npm run benchmark` — 110-case multi-mode/species benchmark
- `npm run quality` — extended quality & musicality matrix
- `npm run loop` — 20-case quick diagnostic (`tests/smart-loop.mjs`)
- `npm run bundle` — rebuild `app/standalone.html` once at the end whenever `app/src/` or `app/index.html` changed

## Solver & Validator Guardrails
- **The promise**: every example cantus comes out in every ensemble of the interface with 0 red and 0 yellow findings and in the note values that were chosen. One failing case is a failure; averages do not count. `tests/fixtures/open-cases.json` may only get shorter and never holds a cantus of the interface. Songs come second.
- **No narrow optimizing**: never tune to single melodies. A solver change has to hold on melodies the program was never tuned on (`test:clean -- unseen`, `wild`, `unseen-songs`), old against new.
- **Independent referee**: `tests/note-values.mjs` checks the chosen note values without asking the validator. Do not import program logic there and do not adapt it to results.
- **Freedoms last**: the search counts the freedoms of the rule text (`SPARED` in `validator.js`) as warnings (`solver/judge.js`) and uses them only where nothing else is left. The interface judges by the rule text (`sparing: false`).
- **The writer** (`solver/writer.js`, `rewrite.js`) composes all voices at once and has quick rules of its own. They may only say earlier what the validator says anyway: change them together with the validator and run `node tests/test-writer.mjs`.
- **Imitation** (`solver/imitation.js`, `theory/soggetto.js`) is an entry of its own in the list of each voice; without it every result stays exactly as it was, and florid stays florid. What counts is the whole soggetto, or its beginning, from its first note, in its own note values, on the same beat, at the unison, octave, fifth or fourth. Voices that do not imitate sing from the first bar in their species. Where no such piece is found the program says so; never hand out one that only looks like imitation. `tests/imitation-referee.mjs` checks the entries without program logic, like `note-values.mjs`; read the notes as well. No ensemble of the interface contains it, so the promise above does not cover it: two voices in whole notes, a syncopated bass or a song in 3/4 may come to nothing.
- **The rest within a voice** (`solver/rest.js`) is an option, off by default: without it every result stays exactly as it was. It is always the one yellow finding it is by §18 (`Y18_REST`).
- **Validation gate**: Never optimize against `smart-loop.mjs` alone; run both `npm run benchmark` and `npm run test:presets` before/after solver or validator changes, and verify `PRESET_CANTUS_FIRMI` data integrity.
- **RED rule 1-to-1 alignment**: When hardening a validator RED rule (`validator.js`, `nct.js`), update Stage 1 (`skeleton.js`) and Stage 2 (`solver.js`, `figures.js`) in the same change.
- **YELLOW rules stay soft**: Never hard-reject YELLOW-only rules in `expanded` (`allowSoftFallback = true`) or `figures.js` — soft-penalize them so `expanded` remains a 0-RED rescue tier.
- **Invariants & granularity**: Check pairwise invariants (e.g., §53A beat-1 unison) across all `(i, j)` voice pairs when crossing is enabled; model duration-sensitive rules (e.g., §11) at beat granularity.
- **Beam & octave stability**: Preserve harmonic prefix diversity in `pruneSkeletonBeam` and backfill deferred histories in `pruneFloridBeam`; keep `allowOctaveSwitch = false` in explicit alternate-octave retries.
