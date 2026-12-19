# Agent Instructions

## Token & Context Hygiene
- **NEVER read or grep** generated/vendor/legacy/scratch paths: `*.pdf`, `app/standalone.html`, `app/vendor/`, `app/.checks/`, `neuer 3er.html`, `kontrapunkt/`.
- **Lookup, don't dump**: Search `Artinfuser_Counterpoint_rules.md` (63 KB) by `§` number and read only the matching section. Only read root planning docs (`UMSETZUNGSPLAN.md`, `PRODUCT.md`, etc.) when the task explicitly needs them.
- **Targeted reads**: Grep for symbols/patterns first, then read only the needed line range. Avoid re-reading files already in context.
- **Scoped testing**: Iterate with the narrowest test file (`node tests/test-*.mjs`) before running full suites. Filter verbose command output to summary or failing lines.
- **Delegate broad exploration**: Use a read-only subagent for wide multi-file searches so raw outputs stay out of the main context.

## Counterpoint Rules & Source of Truth
- Sole rule reference: `Artinfuser_Counterpoint_rules.md` (§§1–71, severities, exceptions, footnotes).
- Keep `app/src/validator/` faithful to the rules — never weaken validator checks to hide solver bugs.

## Commands (run from `app/`)
- `npm test` — full unit/integration suite
- `npm run test:rules` — Artinfuser rule validator tests
- `npm run test:presets` — `PRESET_CANTUS_FIRMI` matrix
- `npm run benchmark` — 110-case multi-mode/species benchmark
- `npm run quality` — extended quality & musicality matrix
- `npm run loop` — 20-case quick diagnostic (`tests/smart-loop.mjs`)
- `npm run bundle` — rebuild `app/standalone.html` once at the end whenever `app/src/` or `app/index.html` changed

## Solver & Validator Guardrails
- **Validation gate**: Never optimize against `smart-loop.mjs` alone; run both `npm run benchmark` and `npm run test:presets` before/after solver or validator changes, and verify `PRESET_CANTUS_FIRMI` data integrity.
- **RED rule 1-to-1 alignment**: When hardening a validator RED rule (`validator.js`, `nct.js`), update Stage 1 (`skeleton.js`) and Stage 2 (`solver.js`, `figures.js`) in the same change.
- **YELLOW rules stay soft**: Never hard-reject YELLOW-only rules in `expanded` (`allowSoftFallback = true`) or `figures.js` — soft-penalize them so `expanded` remains a 0-RED rescue tier.
- **Invariants & granularity**: Check pairwise invariants (e.g., §53A beat-1 unison) across all `(i, j)` voice pairs when crossing is enabled; model duration-sensitive rules (e.g., §11) at beat granularity.
- **Beam & octave stability**: Preserve harmonic prefix diversity in `pruneSkeletonBeam` and backfill deferred histories in `pruneFloridBeam`; keep `allowOctaveSwitch = false` in explicit alternate-octave retries.
