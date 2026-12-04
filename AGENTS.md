# Agent Instructions

## Counterpoint Rules Source of Truth
- **NEVER read `Artinfuser_Counterpoint_rules.pdf`** (or any `.pdf` file in this repository).
- **ALWAYS use `Artinfuser_Counterpoint_rules.md`** as the sole reference for the Artinfuser Counterpoint Rules (§§1–71, severities, exceptions, footnotes, and tables).

## Build, Validation & Testing Conventions
- Run tests from `app/`:
  - `npm test` — theory, validator, and integration test suite
  - `npm run test:rules` — Artinfuser rule validator tests
  - `npm run loop` — smart diagnostic & audit loop (`tests/smart-loop.mjs`, 20 cases)
  - `npm run benchmark` — broad 110-case multi-mode/multi-species benchmark (`tests/benchmark-suite.mjs`)
  - `npm run quality` — extended quality & musicality matrix (`tests/quality-loop.mjs`)
  - `npm run bundle` — rebuild `app/standalone.html` whenever anything under `app/src/` or `app/index.html` changes
- Keep `src/validator/` faithful to `Artinfuser_Counterpoint_rules.md` — never weaken validator rules to hide solver mistakes; fix both validator blind spots and solver generation/polishing logic.

## Engineering Guardrails & Lessons Learned
- **Never optimize against `smart-loop.mjs` alone**: A 20-case loop can report 20/20 0-RED while normal UI presets (`PRESET_CANTUS_FIRMI`) or broader combinations crash into `best_effort`. Always run **both** `npm run benchmark` (110 cases) **and** a matrix across all `PRESET_CANTUS_FIRMI` before and after solver or validator changes.
- **Keep Stage 1 (`skeleton.js`), Stage 2 (`solver.js` + `figures.js`), and Validator (`validator.js` + `nct.js`) 1-to-1 aligned on RED rules**:
  - Every time a validator RED rule is hardened (e.g., §69 Cambiata, §55C tritone resolution, §8 Fn. 6 `V7` 7th resolution, §53B unison approach, §25.3-4 leap compensation), update Stage 1 and Stage 2 in the **same** change so neither leaks RED violations nor forces dead ends.
  - Never hard-reject **YELLOW-only** rules inside `expanded` (`allowSoftFallback = true`) or `figures.js` (e.g., >2 consecutive leaps, 2 unidirectional leaps with span < 10 and ≠ 6, 4v low-2 beat-1 unison, §43 upbeat exceptions, boundary-touching §28A tritones) — soft-penalize them so `expanded` stays a true 0-RED rescue tier.
  - Check pairwise invariants (e.g., §53A beat-1 unison) across **all** voice pairs `(i, j)`, not just adjacent `(idx - 1, idx)` when voice crossing is enabled.
  - Model duration-sensitive rules (like §11 register disbalance ≤ 6 quarters) at actual beat granularity rather than assuming florid/SP4 voices hold extreme pitches for whole bars.
- **Guard against beam starvation & octave ping-pong**:
  - Maintain multi-bar harmonic prefix diversity in `pruneSkeletonBeam` and backfill deferred histories in `pruneFloridBeam` so one tight suspension chain or constrained Bass pitch cannot starve the entire beam.
  - Disable automatic octave re-transposition inside explicit alternate-octave retries (`allowOctaveSwitch = false`).
- **Verify preset data integrity**: Validate built-in `PRESET_CANTUS_FIRMI` directly (e.g., final tonic cadence, pitch lengths) alongside solver tests.
