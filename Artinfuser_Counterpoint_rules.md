# Artinfuser Counterpoint Rules (§§1–71)

Lossless, compact Markdown edition of `Artinfuser_Counterpoint_rules.pdf` (59 pages). Preserves every paragraph, severity color, exception, footnote (1–44), table, and visual musical diagram datum.

## Color Legend (Inline Tags)

| Tag | Original PDF Styling | Meaning |
| --- | --- | --- |
| `[RED]` | Red underline | High priority rule – should not be violated. |
| `[YELLOW]` | Amber/yellow underline | Medium priority rule – generally recommended not to violate, but special cases should be consulted with professor. |
| `[GREEN]` | Green underline | Low priority rule – sometimes following this rule can increase quality of exercise. |
| `[RED-BG]` | Red highlight | Prohibited. |
| `[YELLOW-BG]` | Yellow highlight | Not recommended. |
| `[GREEN-BG]` | Green highlight | Allowed, but avoiding this can increase quality of counterpoint (also used for allowed rules/exceptions). |
| `[GRAY]` | Gray highlight | Considered not important and not implemented in Artinfuser Counterpoint yet (or descriptive context). |

*(Rhythm/note shorthand used in transcribed tables: `W` = whole note, `H` = half note, `H.` = dotted half, `W.` = dotted whole, `Q` = quarter note, `E` = eighth/quaver, `rH` = half rest, `rH.` = dotted half rest, `rQ` = quarter rest, `~` = tie across beat/barline.)*

---

# Definitions, Principles and Limitations

## Definitions

### §1. Counterpoint
- [GRAY] Counterpoint is the science of melodic lines and their interactions. Counterpoint studies music in horizontal aspect.
- [GRAY] Harmony is science of chords and their combinations – studies music in vertical aspect. Harmony and counterpoint complement each other.

### §2. Strict counterpoint
- [GRAY] Strict or scholar counterpoint studies interaction of short vocal melodies without modulations^1. These melodies have to be written over cantus firmus (c.f.) while following strict rules.
- ^1 **Exception:** short-term modulations into adjacent mode (see §60).

### §3. Cantus firmus
- [GRAY] Cantus firmus is a given melody, which should be combined with a new melody during counterpoint exercise. *Cantus firmus* is written in whole notes in one of modes described below.

## Principles

### §4. Modes
Counterpoint is studied in classic major and minor scales, and also in ancient modes (except Locrian mode):
- *Major* (C–D–E–F–G–A–B–C; semitones `[0, 2, 4, 5, 7, 9, 11]`)
- *Melodic minor* (ascending A–B–C–D–E–F♯–G♯–A `[0, 2, 3, 5, 7, 9, 11]`, descending A–G–F–E–D–C–B–A `[0, 2, 3, 5, 7, 8, 10]`)
- *Dorian mode* (D–E–F–G–A–B–C–D; `[0, 2, 3, 5, 7, 9, 10]`)
- *Phrygian mode* (E–F–G–A–B–C–D–E; `[0, 1, 3, 5, 7, 8, 10]`)
- *Lydian mode* (F–G–A–B–C–D–E–F; `[0, 2, 4, 6, 7, 9, 11]`)
- *Mixolydian mode* (G–A–B–C–D–E–F–G; `[0, 2, 4, 5, 7, 9, 10]`)
- *Aeolian mode* (A–B–C–D–E–F–G–A; `[0, 2, 3, 5, 7, 8, 10]`)

Ancient modes, which are interesting due to their specific sound, are easier to use in counterpoint than melodic minor (because they do not have leading tone and do not contain altered variants of degrees VI and VII). Melodic minor rules can be found starting from §33.

### §5. Main principles of combining the voices
- Voices are combined with cantus firmus and with other voices so that [RED] in each voice there are chord tones on the first beat of each harmony^2.
- [GRAY] Each voice can move freely between these reference points. This freedom leads to unexpected combinations of notes, which constitute the main interest of counterpoint. These note combinations should be evaluated by ear.
- Even if the voice starts not on the first beat of the first measure, [RED] the first note of the voice should follow the same rules as each note on the first beat of the harmony.
- [RED] In case of suspension or PDD, the resolution of the suspension or PDD should be a chord tone.
- ^2 **Exceptions:**
  1. Suspension (§61).
  2. Passing downbeat dissonance (PDD) is described in §70.

### §6. Chord and non-chord tones
- [GRAY] Notes, which are required to be part of a chord, have both vertical and horizontal meaning. They can be called "chord tones" or "harmonic notes" shortly.
- [RED] Non-chord tones (melodic notes) should be surrounded by chord tones. They have only horizontal meaning. Each non-chord tone should be surrounded by stepwise movement^3, should not start on downbeat^4 [YELLOW] and should not be longer than a previous note, especially if previous note is also a non-chord tone. Chord tones do not have such limitations.
- [GRAY] In strict counterpoint we allow a small number of harmonic and melodic tones due to use of diatonic scale and triads.
- All notes of major mode and ancient modes can have harmonic or melodic meaning. It is not true for melodic minor (see §34 and §35).

**Leading tone:**
Leading tone is a VII chord tone in major or VII# chord tone in melodic minor, except when current chord is III and next chord is not I:

| First chord^5 \ Second chord | I | II | III | IV | V | VI | VII |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **III** | [YELLOW-BG] LT (res) | Not LT | Not LT | Not LT | Not LT | Not LT | Not LT |
| **V** | [YELLOW-BG] LT (res) | LT | LT | LT | LT | LT | LT |
| **VII** | [YELLOW-BG] LT (res) | LT | LT | LT | LT | LT | LT |

- **Not LT** – in this combination of chords, VII or VII# chord tone in the first chord is not a leading tone.
- **LT** – in this combination of chords, VII or VII# chord tone in the first chord is a leading tone and it can resolve stepwise in any direction or go by leap to any chord tone of the second chord (if allowed by other rules).
- **LT (res)** – [YELLOW] in this combination of chords, leading tone in the first chord should resolve up to the tonic degree of the second chord.
  - **Exception:** [GREEN-BG] Leading tone resolution is not needed if leading tone ends before the end of the current chord.
  - **Exception:** [GREEN-BG] Leading tone can go stepwise down to the chord tone of the second chord if first chord ends with two leading tones (leading tone doubling) and one of them resolves stepwise up and another goes stepwise down.
- [YELLOW] VII note in major and VII# note in melodic minor cannot be non-chord tone if it is the last note in penultimate measure.
- [GREEN-BG] In other modes (ancient modes) except major and melodic minor there is no leading tone. This means that VII note in ancient modes does not have to resolve to any particular note.

- ^3 **Exception:** the following melodic shapes can include leaps before or after a non-chord tone:
  - Double neighboring tones (§68),
  - Cambiata (§69 [PDF typo: §70]),
  - Suspension resolution ornament (§64),
  - Anticipation (§31).
- ^4 **Exception:** Passing downbeat dissonance (§70).
- ^5 Each of the first and the second chords in the table can be in root position or first inversion.

### §7. Harmonic intervals
- [GRAY] The following intervals (simple or compound) are considered consonances between voices:
  - *Unison, perfect octave*
  - *Perfect 5th*
  - *Major and minor 3rd*
  - *Major and minor 6th*
- Unison is prohibited in some cases (see §53).
- See §54 for harmonic 4th rules.

### §8. Chords
Only the following chords are allowed:
- [GREEN-BG] Major chord in root position and first inversion (6th chord).
- [GREEN-BG] Minor chord in root position and first inversion (6th chord).
- [GREEN-BG] First inversion of diminished chord (6th chord).
- [YELLOW] Diminished chord in root position is prohibited.
  - **Exception:** [GREEN-BG] Diminished chord in root position is allowed only when both notes of tritone with bass do not sound simultaneously (see §55).
- [YELLOW] Augmented chord III# (e.g. C–E–G♯ in A melodic minor) is prohibited (even if notes of augmented 5th interval do not sound simultaneously during this chord).
- [YELLOW] 7th chords should be avoided in scholar counterpoint^6.
- ^6 **Exception:** [GREEN-BG] Dominant 7th chord is allowed in penultimate measure in any species in 4 voices and above.
  - **Exception:** [GREEN-BG] Under a song (a supplied melody that is not a cantus firmus in whole measure notes) it is also allowed there in fewer voices if the song itself sings the 7th.

### §9. Non-harmonic tones
Non-harmonic tones can be used in the following cases, if they are resolved correctly:
1. [GREEN-BG] Passing and neighbor tones (§66).
2. [GREEN-BG] Suspensions (§61).
3. [GREEN-BG] Double neighbor tones (§68).
4. [GREEN-BG] Cambiata (§69).
5. [YELLOW] Passing downbeat dissonance is not recommended in strict counterpoint (§70).
6. [YELLOW] Anticipation is not recommended in strict counterpoint (§31).

## Limitations

### §10. Number of voices
School counterpoint is written for vocal ensemble of 2 to 8 voices (most often – of 2 to 4 voices).

### §11. Vocal ranges
- [YELLOW] Each voice should be limited within one of the following vocal ranges:
- [GRAY] Do not overuse notes that are close to the limits of these ranges (lower and higher).
- [GRAY] Each vocal range is evenly divided into three registers. Each voice sounds quiet in the lowest register and loud in the highest register:

| Voice | Full Range (MIDI) | Low Register (MIDI) | Middle Register (MIDI) | High Register (MIDI) |
| --- | --- | --- | --- | --- |
| **Soprano** | C4–A5 (60–81) | C4–F♯4 (60–66) | G4–D♯5 (67–75) | E5–A5 (76–81) |
| **Alto** | F3–D5 (53–74) | F3–B3 (53–59) | C4–G♯4 (60–68) | A4–D5 (69–74) |
| **Tenor** | C3–A4 (48–69) | C3–F♯3 (48–54) | G3–D♯4 (55–63) | E4–A4 (64–69) |
| **Bass** | F2–D4 (41–62) | F2–B2 (41–47) | C3–G♯3 (48–56) | A3–D4 (57–62) |

- [RED] Avoid imbalance between vocal ranges, when one of voices is in its lowest register, while another voice is in its highest register^7.
- ^7 [GREEN-BG] Disbalance is acceptable between vocal ranges if it is shorter than a whole note. [YELLOW-BG] In difficult cases disbalance is acceptable up to three half notes in a row (or equivalent time).

### §12. Counterpoint species
- Counterpoint is studied in five species. Each species is characterized by obligatory rhythm (see §17).
- [GRAY] Starting from 5 voices and above, we limit our study to only first species (whole notes) and 5th species (free rhythm counterpoint).
- [RED] There should always be no more than one full-measure note cantus firmus part in each exercise (in free counterpoint, there is no cantus firmus part). Other full-measure note parts are considered to be in species 1.

### §13. Mixed species
See §20.

### §14. Voice order
- [GRAY] When writing exercises, in each species or mixed species, *cantus firmus* is located successively in each voice, which gives more combinations.
- [GRAY] *Cantus firmus* can be transposed when it is being moved to another voice.

### §15. General counterpoint principles
- [GRAY] Counterpoint rules create limits, which contribute to development of music imagination of a student. Student should achieve flexibility, independence and variety of melodic lines.
- The strictness of the rules decreases with increase of number of parts. If additional parts are introduced during the course of the exercise, more rules can be ignored as soon as enough parts start to sound simultaneously.
- Imitations should be avoided in simple counterpoint, because they are studied in a separate exercise.

---

# Rhythm Rules

### §16. Time signature
- [GRAY] We usually study binary counterpoint (2 or 4 notes in measure). It is also useful to write counterpoint in other time signatures.
- [GRAY] In this book most examples are given in 2/2 or 4/4 time signature. Cantus firmus always consists of [RED] notes of the same length, which equals the length of one full measure in current time signature.
- [GRAY] Each measure has one downbeat (first beat) and multiple upbeats (second, third, fourth beats, etc.).

### §17. Rhythmic limitations of each counterpoint species
Allowed rhythm inside each measure per species & time signature (`[YELLOW-BG]` = not recommended):

| Time sig | Species 1 | Species 2 | Species 3 | Species 4 | Species 5 |
| --- | --- | --- | --- | --- | --- |
| **2/4** | `H` | `Q Q` | [YELLOW-BG] `Q Q`* | `~Q Q~` | [YELLOW-BG] free rhythm** |
| **3/4** | `H.` | `Q Q Q` | [YELLOW-BG] `Q Q Q`* | `~Q Q Q~` | [YELLOW-BG] free rhythm** |
| **2/2** | `W` | `H H` | [YELLOW-BG] `Q Q Q Q`* | `~H H~` | free rhythm |
| **4/4** | `W` | `H H` | `Q Q Q Q` | [YELLOW-BG] `~H H~`* | free rhythm |
| **5/4** | [YELLOW-BG] `H~H.`* | [YELLOW-BG] `H Q H`* (or `Q Q H.`*) | `Q Q Q Q Q` | `~H Q H~` | [YELLOW-BG] free rhythm** |
| **6/4** | `W.` | `H. H.` | `Q Q Q Q Q Q` | `~H. H.~` | [YELLOW-BG] free rhythm** |
| **3/2** | `W.` | `H H H` | [YELLOW-BG] `Q Q Q Q Q Q`* | `~H H H~` | [YELLOW-BG] free rhythm** |

- `*` [YELLOW] This time signature is not recommended for this species (use 4/4 instead of 2/2 for species 3; use 2/2 instead of 4/4 for species 4; use 6/4 instead of 3/2 for species 3; use species 2 instead of species 3 for time signatures 2/4 and 3/4).
- `**` [YELLOW] This combination of species with time signature is used rarely in scholar counterpoint.
- **Species 1.** [RED] One note against one note. Counterpoint is written using full measure notes (e.g. whole note in time signature 4/4).
  - **Exception:** [YELLOW] Under a song (a supplied melody that is not a cantus firmus in whole measure notes) the full measure note may divide at the start of a new chord, but only where the song needs two chords in this measure and no suitable tone belongs to both. Everywhere else it keeps its value.
- **Species 2.** [RED] Two or three notes against one note. In time signature 2/2 counterpoint is written using half notes and starts with half note rest. [GREEN-BG] For more counterpoint endings diversity, suspension is allowed in penultimate measure if it resolves to a leading tone.
- **Species 3.** [RED] Four or more notes against one note. Counterpoint in time signature 4/4 is written using quarter notes and starts with a quarter note rest.
- **Species 4.** [RED] Syncopations should be used in this counterpoint species. In time signature 4/4 counterpoint is written using tied half notes and starts with a half note rest. [GREEN-BG] In difficult cases, one syncopation can be interrupted per 10 consecutive measures. [YELLOW] More interruptions of syncopation per 10 consecutive measures is not allowed.
- **Species 5.** Counterpoint in free rhythm. This counterpoint can use all rhythms of previous species, and also some additional rhythms (see §§21–23). [YELLOW] Please pay attention that not any rhythm is allowed, but only rhythm described in these paragraphs.
- **Voices in the rhythm of the given line** ("like the cantus"). [RED] Every note begins together with a note of the given line and lasts until the next one begins.

- [GRAY] Starting from three parts and above, only one part must obey rhythmic rules of species 2, 3 or 4. Other parts should use only notes of full measure length.
- [GRAY] In species 5, on the contrary, only cantus firmus uses full-measure notes.

### §18. First measure
- [YELLOW] No rests are allowed in cantus firmus.
- [YELLOW] Counterpoint voice should always start with a rest, except for species 1. No more rests are allowed in counterpoint voices other than this starting rest.
- Allowed part start for each combination of species and time signature (`*` [YELLOW] = starting rhythm not recommended; `-` [YELLOW-BG] = not recommended combination):
  - **2/4**: SP2: `rQ Q`; SP3: [YELLOW-BG] `-`; SP4: `rQ Q~`; SP5: [YELLOW-BG] `-`
  - **3/4**: SP2: `rQ Q Q` or `rQ rQ Q`; SP3: [YELLOW-BG] `-`; SP4: `rQ Q Q~` or `rQ rQ Q~`; SP5: [YELLOW-BG] `-`
  - **2/2**: SP2: `rH H`; SP3: [YELLOW-BG] `-`; SP4: `rH H~`; SP5: [YELLOW-BG] `-`
  - **4/4**: SP2: [YELLOW-BG] `-` (uses 2/2 `rH H`); SP3: `rQ Q Q Q`, [YELLOW-BG] `rQ rQ Q Q`*, `rQ rQ rQ Q`; SP4: [YELLOW-BG] `-` (uses 2/2 `rH H~`); SP5: `rQ Q Q Q`, [YELLOW-BG] `rQ rQ Q Q`*, `rQ rQ rQ Q`, `rQ Q H~`, `rH H~`, `rH H`
  - **5/4**: SP2: [YELLOW-BG] `-`; SP3: `rQ Q Q Q Q`, [YELLOW-BG] `rQ rQ Q Q Q`*, `rQ rQ rQ Q Q`*, `rQ rQ rQ rQ Q`*; SP4: `rQ rQ Q H~`, [YELLOW-BG] `rQ rQ rQ H~`*; SP5: [YELLOW-BG] `-`
  - **6/4**: SP2: `rH. H.`; SP3: `rQ Q Q Q Q Q`, [YELLOW-BG] `rQ rQ Q Q Q Q`*, `rQ rQ rQ Q Q Q`, [YELLOW-BG] `rQ rQ rQ rQ Q Q`*, [YELLOW-BG] `rQ rQ rQ rQ rQ Q`*; SP4: `rH. H.~`; SP5: [YELLOW-BG] `-`
  - **3/2**: SP2: `rH H H` or `rH rH H`; SP3: [YELLOW-BG] `-`; SP4: `rH H H~` or `rH rH H~`; SP5: [YELLOW-BG] `-`
- [GREEN-BG] If there is no cantus firmus or species 1 voice in the exercise, one species 5 part can start without rest. In this case first measure can have any allowed species 5 rhythm (see §21).
- [YELLOW] Two voices (except for voices containing only whole notes) should not start simultaneously in the same measure on the same beat^8.
- [GRAY] In each of first measures at least two counterpoint voices should be introduced (one voice can be introduced, if it is the last voice to be introduced)^9.
- **Exception:** [GREEN-BG] Any starting rest or no starting rest is allowed if there is no cantus firmus in the exercise.
- ^8 **Exception:** Two voices of species 2 or 4 can start simultaneously (but not more than 2 voices).
- ^9 [GRAY] In difficult cases only one voice can be introduced in measure, even if it is not the last voice to be introduced.

### §19. Last measure
- [YELLOW] Counterpoint in any species in any number of voices should always end with a note of full measure length.
  - **Exception:** [YELLOW-BG] In species 4 or 5 other rhythms can be allowed in the last measure in difficult situations.

### §20. Mixed species
- [GREEN-BG] In 3 and 4 parts we can mix different species of counterpoint in the same exercise. [RED] In this case each voice must belong to one particular species.
- **In three voices:** *cantus firmus* [GREEN-BG] is combined with half notes (species 2), quarter notes (species 3), or syncopations (species 4). [YELLOW] Voices should be introduced as close to each other as possible, but not simultaneously^10. [GRAY] Such a mixed species is called *mélange*.
- **In four voices:** *cantus firmus* [GREEN-BG] is combined with half notes (species 2), quarter notes (species 3), or syncopations (species 4). [GRAY] Such a mixed species is called *grand mélange*.
- [GREEN] 5th species usually should not be combined with species 2, 3, or 4, but this is acceptable.
- ^10 [GREEN-BG] Fifth species rhythm also can be introduced in one of the voices.

## Fifth Species Counterpoint

### §21. Allowed rhythms
The following rhythms are allowed in fifth species scholar counterpoint:
- [GREEN-BG] The rhythms of previous counterpoint species, [YELLOW] except for whole notes: `H H`, `Q Q Q Q`, `H H~|H`, `~H|H H`.
- [GREEN-BG] New rhythms: `H Q Q`, `H~|H Q Q Q`, `Q Q H~|H`, `~H|H Q Q`.
- [GREEN-BG] Quavers in these rhythms: `H Q EE`, `Q EE H~`, `~H|H Q EE`.
- [GREEN-BG] Half note with a dot in these rhythms: `H. Q`, `H. EE`.
- [YELLOW] Quavers should be used in pairs; they should be surrounded by stepwise movement. Quavers should never appear on downbeat. One measure should not contain more than two quavers.
- [YELLOW] There should not be more than four notes in one measure^11.
- **Exception:** Exceptions for `Q Q H` or `Q EE H` without syncopations:
  1. [GREEN-BG] Allowed in penultimate measure, irrespective of number of voices.
  2. [GREEN-BG] Allowed if in any other voice note starts on third quarter [GRAY] (thus evening the aggregate rhythm).
- **Exception:** [GREEN-BG] A note of full measure length is allowed [YELLOW] if not all voices contain such a note in the same measure.
- ^11 **Exception:** [GREEN-BG] Five notes in measure are allowed if first note in measure is tied with the previous measure.

### §22. First measure
See §18.

### §23. Rhythms distribution
- A. [YELLOW] In a single voice adjacent measures should not have the same rhythm.
- B. [GRAY] All voices should not have same rhythm in the same measure.
  - **Exception:** [GRAY] Starting from 5 voices and above half notes and quarter notes can be imposed over each other in any rhythm.

---

# Melodic Rules

### §24. Stepwise movement
- [GRAY] Stepwise movement should generally be used as much as possible. Stepwise movement in conjunction with contrary movement comprises the essence of the counterpoint.
- Yet, avoid excessive use of stepwise movement:
  1. Unidirectional stepwise movement:
     - a. [YELLOW] In species 1, 2, 4, 5 do not use more than 7 stepwise movements in one direction.
     - b. [YELLOW] In species 3 do not use more than 9 stepwise movements in one direction.
  2. Stepwise movement (any direction):
     - a. [YELLOW] In species 1, 4 do not use more than 10 stepwise movements in any direction.
     - b. [YELLOW] In species 2 do not use more than 14 stepwise movements in any direction.

### §25. Leaps
- [GRAY] Excessive leaps should be avoided if possible, especially between shorter notes:
  1. In species 1, 4, 5 and cantus firmus do not use:
     - a. [YELLOW] more than 8 leaps within 10 consecutive notes;
     - b. [YELLOW] more than 10 leaps within 15 consecutive notes.
  2. In species 2, 3 do not use:
     - a. [YELLOW] more than 6 leaps within 10 consecutive notes;
     - b. [YELLOW] more than 8 leaps within 15 consecutive notes.
- [YELLOW] Leaps from a quaver or to a quaver are prohibited.
- [YELLOW] Consecutive leaps:
  1. [YELLOW] Do not use more than 2 consecutive leaps in species 1–4.
     - a. [YELLOW] In species 2 or 3, one 3rd leap can be ignored and does not count.
     - b. [YELLOW] In species 1 or 4, two 3rd leaps can be ignored and does not count.
  2. [YELLOW] Do not use more than 3 consecutive leaps in species 5.
     - a. [YELLOW] In species 5, one 3rd leap can be ignored and does not count.
- [YELLOW] Do not use 2 or more unidirectional leaps in any species ([GREEN] except 2 unidirectional 3rds in species 1, 4 or 5).
- [GREEN-BG] 2 consecutive leaps are allowed if they are not unidirectional in species 1–4.
- [GREEN-BG] 3 consecutive leaps are allowed if they are not unidirectional in species 5.
- [GREEN-BG] 3 consecutive leaps are allowed if they are not unidirectional and one of leaps is a 3rd leap in species 1, 2, 3, 4 or cantus firmus.
- [GREEN-BG] 4 consecutive leaps are allowed if they are not unidirectional and two of leaps are 3rd leaps in species 1 or 4.
- [GREEN-BG] 4 consecutive leaps are allowed if they are not unidirectional and one of leaps is a 3rd leap in species 5.
- **Exception:** [GREEN-BG] In a chorale setting of a song (see §31) the bass carries the harmony: its movement from the root of one chord to the root of the next does not count as a leap when leaps are counted. Everything said here about single and unidirectional leaps still applies.
- [RED] 5th, 6th and 8ve leaps should be prepared and left by opposite voice movement immediately:
  - **Exception:** Allowed in species 4.
  - **Exception:** 5th leap can have opposite voice movement after one note on one side if on the other side it has opposite voice movement immediately.
  - **Exception:** 5th leap can have no opposite voice movement before it, if it has opposite voice movement immediately after it.
  - **Exception:** Any leap can have a neighbor tone immediately before, after or on both sides – but this tone should not be longer than a quarter note.

**Leaps compensation:**
- 5th leaps and above should be compensated by stepwise opposite movement from the last to the first note of the leap.
  - **Exception:** If a leap is immediately followed or preceded by a greater leap, then only this greater leap has to be compensated.
1. 3rd or 4th leaps do not necessarily need compensation (especially 3rd), especially if they are preceded by stepwise opposite movement (precompensated). During 4th leap compensation one pitch can be omitted.
2. [YELLOW] 5th leap compensation should be accomplished within 8 or less following notes. During 5th leap compensation one or two pitches can be omitted.
   - [YELLOW] Two successive 3rd leaps in one direction need the same compensation as a 5th leap.
3. [RED] 6th leap compensation should be accomplished within 10 or less following notes. During 6th leap compensation one or two pitches can be omitted.
4. [RED] 8ve leap compensation should be accomplished within 14 or less following notes. During 8ve leap compensation up to three pitches can be omitted.
- **Exception:** The leap between the two last notes (or two penultimate notes) in the exercise does not necessarily need compensation if it is precompensated. Precompensation follows the same rules as compensation, depending on the leap size.
- **Exception:** The leap longer than 5th within the last 8 notes (last 4 measures) can have compensation to 5th if it is precompensated. Precompensation follows the same rules as compensation, depending on the leap size.
- **Exception:** Leap in species 4 does not need compensation if it is precompensated.

### §26. Leaps between measures
- Leaps of 3rd, 4th, 5th and above between measures should be particularly avoided.
  - **Exception:** Leaps are allowed between measures, if melody moves in an opposite direction before the leap^12.
  - **Exception:** Leaps are allowed between harmonies with the same root (except I or I6 → I64) and between I64 and V harmonies.
  - **Exception:** [GREEN-BG] In a chorale setting of a song (see §31) the bass may leap between measures.
- ^12 [YELLOW-BG] Leaps of a 3rd or 4th are allowed between measures in difficult cases, even if they are prepared by movement in the same direction.

### §27. Melodic intervals between two consecutive notes
- **A. Allowed:**
  - a. [GREEN-BG] Minor, major and perfect intervals less or equal to major 6th (minor 3rd, major 3rd, perfect 4th, perfect 5th, minor 6th, major 6th);
  - b. [GREEN-BG] Perfect octave (except octave leap from or to a leading tone).
- **B. Prohibited:**
  - a. Chromatic intervals:
    - i. [RED] intervals formed by non-diatonic notes;
    - ii. [RED] intervals between altered and non-altered forms of the same degree.
  - b. Diminished and augmented intervals (VI–VII#, VII#–VI, VI#–III, III–VI#, VII#–III, III–VII#^13), [RED] tritone^14;
  - c. [YELLOW] Minor 7th interval;
  - d. [RED] Major 7th interval;
  - e. [RED] Intervals greater than octave;
  - f. [YELLOW] Perfect octave leap from or to a leading tone in major or melodic minor key.
- [YELLOW] Leaps of an octave should not be abused. In general, the longer the leaps, the less leaps should be used in close proximity (especially in species 2 and 3).
- ^13 **Exception:** [GREEN-BG] Except III–VII#–I (III–VII# downward notes, then note I).
- ^14 **Exception:** [YELLOW-BG] Adjacent tritone can be allowed in difficult cases if it is correctly resolved on both sides (see §28).

### §28. Melodic intervals between more than two consecutive notes
- **A.** [RED] Tritone within 3 or 4 consecutive notes should be prepared or left by stepwise movement in the same direction, because in this case tritone is made inaudible.
- **B.** [GREEN-BG] Tritone within 3 or 4 consecutive notes can be surrounded by movement in opposite direction on both sides, if both tritone notes are prepared or resolved correctly:

| Mode | Tritone note | Should resolve to |
| --- | --- | --- |
| **Major** | IV | III |
| **Major** | VII | I |
| **Minor** | II | III |
| **Minor** | III | II |
| **Minor** | IV | III |
| **Minor** | VI | V |
| **Minor** | VI# | VII |
| **Minor** | VII# | I |

- **C.** [YELLOW] Even if tritone within 3 or 4 consecutive notes is prepared or left by stepwise movement in the same direction, both tritone notes should be resolved correctly if last tritone note is repeated inside measure or if last tritone note is longer than previous.
- **D.** [GRAY] Two consecutive octaves or 6th leaps are allowed in difficult cases.

### §29. Obligatory note preparation
- Suspension should be prepared obligatory (see §63).
- Neighbor tone should be surrounded by chord tones (see §66).
- Passing downbeat dissonance (§70), cambiata (§69) and double neighbor tones (§68) should be prepared as described in respective paragraphs.
- Melodic tritone preparation is described in §28.

### §30. Obligatory resolution of chord tones
- Leading tone has to resolve stepwise up or down in particular cases (see §6).
- Neighbor tone should be resolved to chord tone (see §66).
- Passing downbeat dissonance (§70), cambiata (§69) and double neighbor tones (§68) should be resolved as described in respective paragraphs.
- Melodic tritone resolution is described in §28.
- Harmonic tritone resolution is described in §55.

### §31. Notes repeat
- [YELLOW] Note should not be immediately followed by note of the same pitch in any voice in any counterpoint species [RED] (especially in cantus firmus).
- **Exception:** [GREEN-BG] Full measure length notes can be repeated or tied in first species, [YELLOW] but it should be used as seldom as possible (one repeat within 10 consecutive notes is allowed). Notes should not be simultaneously repeated in all parts.
- **Exception:** [YELLOW-BG] Starting from three voices, a half note or quarter note can be repeated between penultimate and last measure^15. First note is called "anticipation" and can be non-harmonic even if it is approached by a leap. Second note (repeated note) is called "anticipation resolution". Anticipation should not be longer than half note and should not be longer than note before anticipation.
- ^15 [YELLOW-BG] Anticipation can be allowed in two voices, but this is not recommended to make educational process more gradual.
- **Exception (chorale setting of a song):** [GREEN-BG] A chorale setting of a song is a supplied melody (not a cantus firmus in whole measure notes) accompanied by at least two voices that are all in species 2 or in the rhythm of the song. These chord parts may repeat a common tone, as long as the same pitch does not last longer than one measure [YELLOW]. The tone is struck again and not held: every voice keeps the note values of its species (§17). All parts may repeat together while the melody repeats its note over the same chord.

### §32. Melody organization
Melody should develop permanently without symmetry or repeats. The following should be avoided:
- **A. Repeat of melodic fragments:**
  - a. [YELLOW] Immediate repeat of 2 notes is prohibited if length of the first note is the same in original and repeated fragments^16. The length of the second note does not matter.
  - b. [YELLOW] Immediate repeat of 3 or 4 notes 3 times is prohibited if length of each note is the same in original and repeated fragments, except the last note. The length of the last note does not matter.
  - c. [YELLOW] Non-adjacent repeat of 3 or 4 notes 3 times is prohibited if all fragments start on the same beat.
- **B.** [YELLOW] Same note is repeated 5 or more times within 9 adjacent notes.
- **C. Many tonic notes in either the highest or the lowest part:**
  - a. [YELLOW] 3 or more tonic notes within 6 adjacent notes (except last note);
  - b. [YELLOW] 4 or more tonic notes within 12 adjacent notes (except last note) in species 1, 2, 3, 5. 5 or more tonic notes within 12 adjacent notes (except last note) in species 4.
- **D. Stagnation:**
  - a. [RED] 5 consecutive notes taking no more than a 2nd interval;
  - b. [YELLOW] 7 consecutive notes taking no more than a 3rd interval in species 1 or 4 (8 notes for species 2; 9 notes for species 3 or 5);
  - c. [YELLOW] 11 consecutive notes taking no more than a 4th interval in species 1, 2 or 4 (12 notes for species 3; 14 notes for species 5).
- [GREEN] Melodic climax should not be repeated in a single part, especially in the highest part or in any species 5 part [GREEN-BG] (exception: allowed in cantus firmus).
- ^16 **Exceptions:**
  1. [GREEN-BG] Allowed in species 3.
  2. [GREEN-BG] Allowed in species 5 if second note does not have same length as first note in the original fragment.
  3. [RED] Strictly prohibited in cantus firmus and species 1, 4.
- **Exception:** [GREEN-BG] §32B, §32C and §32D do not apply to the chord parts of a chorale setting of a song (see §31): chord parts stay in a narrow range and the bass returns to the tonic often. For the same reason its bass may repeat two notes (§32A.a) if they are the roots of alternating chords.

## Melodic Minor

### §33. Two forms of melodic minor
- [GREEN-BG] Melodic minor can be presented in one of two forms, depending on melody direction:
  - Ascending form: I–II–III–IV–V–VI#–VII#–I
  - Descending form: I–VII–VI–V–IV–III–II–I

### §34. Use of non-chord tones VI# or VII
- [GREEN-BG] Tones VI# (F♯) or VII (G♮ in A minor) are used as non-chord tones (e.g. passing tone V–VI#–VII# or I–VII–VI, or neighbor tone V–VI#–V / VII#–VI#–VII# / I–VII–I / VI–VII–VI).
- [YELLOW] VI# tone (e.g. F♯ in A minor) should not go immediately before or after VII tone (e.g. G♮ in A minor), even if one or both tones are non-chord tones.

### §35. Use of chord tones VI# or VII
- **A.** [GREEN] VI# (e.g. F♯ in A minor) should be inside an ascending stepwise movement if it is a chord tone.
- **B.** [GREEN] VII natural note (e.g. G♮ in A minor) should be inside a descending stepwise movement if it is a chord tone.

### §36. Close positioning of two forms of VI or VII degree in melodic minor
- **A.** [RED] Altered and unaltered forms of the same note (VI or VII degrees in melodic minor) should not be used in the same voice close to each other. [GREEN-BG] At least 2 other notes or another chord should be placed between them.
  - [GREEN-BG] In difficult cases it is acceptable that these notes can become closer, especially if at least one of them is not a chord tone – but at least one other note should be placed between them.
- **B.** [YELLOW] False chromatic relation is a chromatic contradiction between the altered and the unaltered forms of the same note sounding simultaneously (or in close proximity) in two different voices. It is allowed in close proximity only when there is another harmony between related notes or when at least one of the related notes is not a chord tone.
  - [GREEN-BG] False chromatic relation is allowed if notes are separated at least by a distance equal to one measure length.
  - [YELLOW-BG] Starting from 3 voices and above, false chromatic relation of chord tones is allowed if not between outer voices, [GRAY] especially when related notes are separated in time by other notes.
  - [GREEN-BG] Simultaneous false chromatic relation is acceptable only when at least one of the related notes is not a chord tone.

---

# Harmonic Rules

- [GRAY] To get best sound from counterpoint ensemble, voices movement should be strictly controlled^17.
- [RED] Each measure should contain only one chord except penultimate measure (see §57). All tones that cannot be considered to be non-chord tones due to being surrounded by stepwise movement or other conditions (see §6) have to be part of current chord.
- ^17 Voice pairs by voice count: 2→1, 3→3, 4→6, 5→10, 6→15, 7→21, 8→28.

### §37. Contrary motion of voices
- [GRAY] Contrary motion of voices should be used as much as possible, especially between outer voices. Contrary stepwise motion sounds great and comprises the essence of the counterpoint.

### §38. Oblique motion
- [GRAY] Oblique motion also sounds great.
- Oblique motion to unison is prohibited in some cases (see §53).
- Oblique motion to non-chord tone suspension on first beat of harmony should be resolved (see §64).
- Oblique motion to harmonic tritone should be resolved (see §55).
- Oblique motion to parallel perfect consonance is prohibited in some cases (see §43).

### §39. Similar motion
- During similar or contrary motion both notes of first interval end simultaneously, at the same moment both notes of second interval start simultaneously in the same voices.
- [GRAY] Similar motion is generally undesired and should be used as seldom as possible. Its usage is regulated by rules described below.
- If intervals before and after similar motion are the same, this is called "consecutive (parallel) intervals". If one interval is minor and another is major, they are still considered consecutive intervals (e.g. consecutive 3rds).
- [YELLOW] Starting from 3 voices, all voices should not move in the same direction to the first beat of the next harmony. At least one voice should move in the opposite direction^18.
- ^18 **Exceptions:**
  1. [GREEN-BG] Allowed if second chord is a 6th chord.
  2. [GREEN-BG] Allowed between penultimate and ultimate harmonies (final cadence).

### §40. Consecutive 3rds, 4ths and 6ths
- [YELLOW] Do not use more than 3 consecutive 3rds, 4ths or 6ths of the same duration (parallel motion) in two parts^19.
- [YELLOW] Do not move all voices with the same interval (parallel motion) more than once sequentially when all voices use whole notes (e.g. three consecutive 6th chords)^20.
- ^19 Compound intervals follow the same rules as simple intervals (e.g. 10th follows 3rd). Only unison and octave, 2nd and 9th have different rules.
- ^20 [GREEN-BG] You can write three or more consecutive 6th chords, if at least two voices have contrary motion.

### §41. Similar motion to 3rd, 4th or 6th
Allowed.

### §42. Consecutive 5ths or 8ves
- [RED] Two consecutive perfect 5ths, 8ves or unisons are prohibited in all species, even in contrary motion.
- [RED] It is prohibited to use octave after unison (or unison after octave).
- **Exception:** [GREEN-BG] Starting from 6 voices and above, consecutive perfect 5ths or 8ves (and unisons) are allowed in contrary motion between inner voices.
- **Exception:** [GREEN-BG] Starting from 7 voices and above, consecutive perfect 5ths or 8ves are allowed in contrary motion between any voices.
- **Exception:** [GREEN-BG] Starting from 3 voices and above, tritone (diminished 5th) is allowed immediately after perfect 5th (when harmonic tritone is not prohibited by §55). [YELLOW] Perfect 5th is always prohibited immediately after tritone (diminished 5th) when harmonic tritone has to be resolved (see §55)^21.
- ^21 These two exceptions refer only to diminished 5th, not augmented 4th – because augmented 4th is not prohibited near perfect 5th by this rule (yet harmonic augmented 4th may need resolution per §55).

### §43. 5ths or 8ves, separated by one or multiple notes
- [GREEN-BG] Two 5ths or two 8ves are allowed only when they are separated by at least a measure length^22 or its equivalent (e.g. two half notes or four quarter notes in 4/4), or when these intervals are in non-adjacent harmonies.
- **Exception:** [GREEN-BG] Two 5ths or two 8ves, separated by less than a measure length, are allowed in the following cases if the second interval is not on the first beat of measure:
  - **A.** [GREEN-BG] In contrary movement between the two intervals if both notes of second interval do not start simultaneously.
  - **B.** [GREEN-BG] Even in similar movement between the two intervals, if at least one of the intervals is formed by at least one non-harmonic tone (or harmonic tone surrounded by stepwise motion).
  - **C.** [GREEN-BG] Even in similar movement between the two intervals, if the second interval starts on a different beat compared to the start of the first interval (asymmetric).
- [GREEN-BG] Two 5ths or two 8ves, separated by less than a measure length, are allowed in the cadence (if the second interval is on the first beat of the last measure in exercise, and movement between the two intervals is contrary).
- [GREEN-BG] Double oblique movement between the two 5ths or two 8ves is allowed (if both intervals start in different voices on upbeat).
- [GREEN-BG] Starting from 5 voices and above, 5ths or 8ves separated by less than a measure length are allowed if second interval is on upbeat, without any additional conditions^23.
- ^22 Separation by a whole note equivalent is enough for time signatures where measure length is longer than whole note.
- ^23 [YELLOW-BG] In difficult cases this exception can also be used in 4 voices.

### §44. Similar motion to 5th or 8ve between outer voices
- [YELLOW] Similar motion to 5th or 8ve between outer voices is prohibited between different chords, [RED] especially when second interval is on downbeat.
- **Exception:** [GREEN-BG] Starting from 3 voices and above similar motion to 5th between outer voices is allowed, if second interval is formed by first and third degrees of V chord after I64 chord.
- **Exception:** [GREEN-BG] Similar motion to 8ve between outer voices is allowed, if second interval is on downbeat of the last measure (especially if higher voice is moving stepwise to the second interval).
- **Exception:** [GRAY] Starting from 6 voices and above, similar motion only to 5th or 8ve on main degrees (I, IV, V) is allowed between outer voices, if higher voice is moving stepwise.
- See similar motion to unison rules in §53.

### §45. Similar motion to 5th or 8ve except between outer voices
- [GREEN-BG] Similar motion to 5th or 8ve between two voices is allowed when at least one of voices is not outer^24, [GRAY] especially when the following conditions are met:
  - **A.** [GRAY] If one of voices is moving stepwise^25.
  - **B.** [GRAY] Even when both voices have leaps, if one of notes forming interval is part of a previous harmony (common note).
- [GREEN-BG] See similar motion to unison rules in §53. Similar motion to harmonic tritone is allowed when tritone is allowed (see §55).
- **Exception:** [GRAY] Starting from 6 voices and above, similar leaping motion to 8ve is allowed even without a common note, except when both voices are outer.
- ^24 Between two internal voices or between one internal voice and one external voice.
- ^25 If only lower voice is moving stepwise, then similar motion to 5th on secondary degrees (II, III, VI) should be avoided in 5 voices. Also, similar motion to 8ve down should be avoided.

### §46. Consecutive 2nds, 7ths, 9ths
- **A.** [GRAY] Consecutive 2nds should be avoided^26.
- **B.** [GRAY] Consecutive 7ths or 9ths are allowed only in non-outer voices, especially if second interval is minor 7th or major 9th.
  - [GRAY] Major 7th and minor 9th sound harsh without another voice. They are allowed if they are accompanied by the third voice, which forms harmonic consonance interval with one of notes of major 7th or minor 9th.
- ^26 **Exception:** [GRAY] two consecutive 2nds are allowed in difficult cases if second interval is a major 2nd (and never if it is minor 2nd).

### §47. Similar motion to 2nd, 7th and 9th
- **A.** [RED] Similar motion to major or minor second should be avoided^27.
- **B.** [GREEN-BG] Similar motion to 7th or 9th is acceptable if one or both voices are not outer, especially if it is minor 7th or major 9th.
  - [YELLOW] Similar motion to 7th or 9th is prohibited between outer voices.
  - [GREEN-BG] Major 7th and minor 9th between non-outer voices can be additionally alleviated with a common note when there are at least three voices.
- ^27 [YELLOW-BG] Similar motion to major second is acceptable in difficult cases, if one of notes of this interval sounded immediately before this second.

### §48. 2nd, 7th or 9th at the beginning of the voice
- [GREEN-BG] It is allowed to start the voice with vertical major 2nd, minor 7th or major 9th.
- [YELLOW] It is prohibited to start voice with vertical minor 2nd, major 7th or minor 9th, especially if the other voice does not form consonance interval with one of notes which form a dissonance interval.

### §49. Distance between voices
- [GREEN-BG] The distance between voices is not limited if each voice is in range and there is no range disbalance (see §11).

### §50. Voice crossing and overlapping
**Voice crossing:**
- Voice crossing is the intersection of voices leaving a lower voice on a higher pitch than a higher voice (and vice versa). [GRAY] Voice crossings are often justified by melodic development of the voices.
- [GREEN] Yet, because this can cause registral confusion and reduce the independence of the voices, it should be avoided for good polyphonic balance. Voice crossing between non-adjacent voices is always prohibited.
- **Exception:** [GREEN-BG] Starting from 3 voices and above, short voice crossings between adjacent voices (up to one and a half measures) are allowed between adjacent voices, except the first and the last measure.
- **Exception:** [GREEN-BG] Starting from 5 voices and above, longer voice crossings between adjacent voices (up to two and a half measures) are allowed (including the first and the last measure).

**Voice overlapping:**
- Voice overlapping happens when two voices move together, and the lower voice passes where the upper voice was (or vice versa), e.g., G–B moving up to C–E (C > B).
- [YELLOW] Voice overlapping leads to ambiguity, as the ear interprets the step from B to C in one voice, and is fairly consistently avoided in contrapuntal writing.
- **Exception:** [GREEN-BG] Voice overlapping is allowed between adjacent voices starting from 4 voices and above if there is no gap between voice pairs (lower voice of one of the note pairs has the same pitch as higher voice of another note pair).
- **Exception:** [GREEN-BG] Voice overlapping is allowed between adjacent voices starting from 5 voices and above.

### §51. Voice crossing arrangement
- [GREEN-BG] Voice crossing can happen during contrary or oblique motion of the voices, [YELLOW] but should not happen during similar motion of the voices^28.
- **A.** [GREEN-BG] Contrary motion of the voices:
  - a. [GREEN-BG] Through unison – good.
  - b. [GREEN-BG] Through second – possible. [RED] Yet, two consecutive seconds should be avoided, because this degrades sound quality.
- **B.** During oblique motion unison is possible if §53 rules are not violated.
- ^28 [GREEN-BG] Voice crossing is acceptable during similar motion of the voices, if at least one voice moves stepwise.

### §52. Doubling
- Doubling of a suspension tone is prohibited.
- [YELLOW] Doubling of a leading tone in major or melodic minor key is prohibited on the first beat of chord^29.
- [YELLOW] Doubling of a leading tone in major or melodic minor key is prohibited if both leading tones touch end of chord and do not resolve stepwise in opposite directions (one resolves stepwise up, another goes stepwise down)^30.
- [YELLOW] Doubling of any note of harmonic tritone is prohibited if both notes of tritone are chord tones^31.
- **Exception:** [GREEN-BG] In species 1, doubling of a leading tone on the first beat of chord is allowed.
- **Exception:** [GREEN-BG] Starting from 5 voices and above, doubling of a leading tone is allowed if neither of the doubled leading tones is in bass.
- **Exception:** [GRAY] Doubling of a leading tone or of any chord tone of harmonic tritone is allowed if two doubled notes are resolved stepwise in opposite directions, while the note which resolves downwards is also prepared by stepwise motion.
- If allowed, note doubling should be accomplished across octave or two octaves. Unison doubling is allowed only when §53 rules are not violated.
- ^29 ^30 Doubled notes do not have to begin or end together, but have to sound simultaneously to be prohibited.
- ^31 Both tritone notes and the doubled note do not necessarily need to begin or end together, but all three of these notes have to sound simultaneously to be prohibited.

### §53. Unison
- **A.** [GREEN-BG] Unison can be used on upbeat. Unison is allowed on downbeat only in the first and the last measure.
  - **Exception:** [GREEN-BG] Starting from 5 voices and above, unison is acceptable on downbeat in any measure^32.
  - [GRAY] Unison should be used on downbeat as seldom as possible, because it impoverishes polyphony.
- **B.** [GREEN-BG] The approach of the unison should be with contrary motion (stepwise or by leap) or with oblique motion (by leap only).
  - [GREEN-BG] In difficult cases you can use oblique motion to unison from major 2nd (but not from minor 2nd).
  - [YELLOW] Similar motion to unison is prohibited, especially when unison is on downbeat^33.
  - **Exception:** [GREEN-BG] Similar motion to unison on first beat of the last measure is allowed, if higher voice is moving stepwise to unison.
- **C.** [GREEN-BG] Unison can be left by any movement (similar, oblique, contrary), stepwise (to major or minor 2nd) or by a leap.
- ^32 [GREEN-BG] In 4 voices unison can be used between two lowest voices on downbeat if this is needed for melodic development.
- ^33 **Exception:** [GREEN-BG] Direct approach of the unison with stepwise motion in higher voice is allowed when unison is on downbeat of last measure.

### §54. Harmonic 4th
- The 5th degree of a minor or major triad suggests a 6/4 chord (second inversion chord) when placed in the bass in any of the following cases, and is prohibited when it forms a harmonic 4th interval:
  - **A.** [YELLOW] When placed on the first beat.
  - **B.** [YELLOW] When it is longer than other notes in the bar.
  - **C.** [YELLOW] When it is the lowest note in the bar.
- [YELLOW] Harmonic 4th with bass is prohibited as a suspension preparation in 2 parts (because it is a weak preparation due to the dissonance of the harmonic 4th).
- **Exception:** [GREEN-BG] If 5th degree is surrounded by stepwise motion, then it is allowed.
- [GREEN-BG] Harmonic 4th interval in 7th chord is allowed when 7th chord is allowed.

### §55. Harmonic tritone
- Harmonic tritone is a vertical interval formed between two chord tones^34. Notes of harmonic tritone do not have to start or end together, but they have to sound simultaneously at some point in time to be considered a harmonic tritone.
- **A.** [YELLOW] Harmonic tritone is prohibited between bass and any other voice.
  - **Exception:** [GREEN-BG] Starting from 3 voices and above, harmonic tritone (diminished 5th) is allowed with bass only in penultimate harmony, when suspension resolves to leading tone in bass, which then resolves to last tonic chord in root position.
- **B.** [YELLOW] Harmonic tritone is prohibited between any voices of ancient modes (not major or melodic minor key).
- **C.** [YELLOW] Harmonic tritone is allowed between any two voices except bass in major and melodic minor, but each of its notes requires correct resolution in the same voice to chord tone in the next chord^35:
  - **Major:** IV → III, VII → I.
  - **Minor:** II → III, III → II, IV → III, VI → V, VI# → VII, VII# → I.
  - **Exception:** [GREEN-BG] Each tritone note which does not continue until the end of current harmony will not require resolution.
  - **Exception:** [GREEN-BG] If next chord does not contain notes that resolve tritone, then tritone resolution is not required.
- **D.** [GREEN-BG] Harmonic (vertical) tritone is allowed if at least one of notes is not a chord tone.
- ^34 **Exception:** [GREEN-BG] Harmonic tritone between chord tones is allowed if at least one of chord tones is part of non-harmonic melodic shape (passing tone, neighbor tone, double neighbor tone, passing downbeat dissonance).
- ^35 [GREEN-BG] Resolution note should follow immediately the note of the tritone, except when one of tritone notes continues onto the next harmony (in this case this note does not have to be resolved).

### §56. Second inversion chords
- [RED] Second inversion chords are prohibited^36.
- **Exception:** [YELLOW-BG] Temporary second inversion chord is allowed on upbeat if bass immediately returns to tonic (chord root) and 5th note in bass is not repeated.
- ^36 Examples without a 6/4 chord (e.g. 5–6 motion in a suspension/passing context where bass holds and upper voices move from 5th to 6th) are allowed.

### §57. Obligatory harmonies
- **A.** [YELLOW] The first and the last measures have to be harmonized with tonic chord in root position^37.
  - a. [GREEN] If voice starts without syncopation, first note has to be degree I or V. If first note is a syncopation, it can be degree III^38.
  - b. [GREEN] Outer voices (the lowest and the highest) should end with degree I^39. Inner voices can end with degree I or III or V.
- **B.** [YELLOW] Penultimate chord should be either V (in root position or first inversion) or VII (in first inversion only):
  - a. [YELLOW] Leading tone is required in chord V^40.
  - b. [YELLOW] Leading tone is required in chord VII.
  - **Exception:** [GREEN-BG] Starting from 4 voices and above, chord VII is allowed in root position if suspension resolves to leading tone in bass (see §55).
- [RED] There should be only one chord in any single measure except penultimate measure. [GREEN-BG] Penultimate measure can contain two chords, in this case the second chord is penultimate.
- [RED] Second chord in penultimate measure should not be longer than first chord in this measure – second chord can start only on particular beats:
  - **2/4:** 2nd quarter
  - **3/4:** 2nd or 3rd quarter
  - **2/2:** 2nd half
  - **4/4:** 3rd or 4th quarter
  - **5/4:** 3rd or 4th quarter
  - **6/4:** 4th quarter
  - **3/2:** 2nd or 3rd half
- Prohibited chord sequences (can create modulations):
  - **A.** [YELLOW] In melodic minor IV major chord (D–F♯–A in Am) in root position followed by ♭VII major chord (G–B–D in Am) in root position is prohibited.
  - **B.** [GREEN] In melodic minor ♭VII major chord (G–B–D in Am) in root position followed by III major chord (C–E–G in Am) in root position is not recommended.
  - **C.** [GREEN] In melodic minor and aeolian mode ♭5II (II°) diminished chord (B–D–F in Am) followed by III major chord (C–E–G in Am) in root position is not recommended.
- [YELLOW] V–I cadential progression with bass melody going from note V in chord V (or V7) to note I in chord I on downbeat is allowed only between penultimate and last measure if note I also starts in the highest voice at the same moment when it starts in bass (because this pattern creates the sense of exercise finish in the wrong place).
  - **Exception:** [GREEN-BG] In a song (a supplied melody that is not a cantus firmus in whole measure notes) this cadence is also allowed where a melodic phrase ends: on a melody note of at least a half note which is followed by a rest, is at least a dotted half note, or ends on a barline and is longer than the note before it.
- ^37 **Exception:** [GREEN-BG] The first measure can be harmonized with any chord if there is no cantus firmus.
- ^38 **Exception:** [GREEN-BG] Even if voice starts without syncopation, first note can be degree III in difficult cases. The chord parts of a chorale setting of a song (see §31) may begin on degree III.
- ^39 **Exception:** [GREEN-BG] Even outer voices can end with degree III or V in difficult cases.
- ^40 **Exception:** [GREEN-BG] Leading tone can be omitted if note V in bass in penultimate chord resolves into note I in bass in the last chord. In melodic minor the added voices do not sing VII natural in its place.

### §58. Incomplete chords
- [RED] Any chord should have at least one chord tone starting on the first beat of this chord (not tied with the previous chord and not passing downbeat dissonance)^41. If not, this chord is considered ambiguous.
- [YELLOW] Starting from 3 voices and above, chord 3rd tone and at least one other tone (root note or 5th tone) are required on the first beat of any chord^42. If not, this chord is considered incomplete. [GREEN] All three chord tones (root, 3rd, 5th) are recommended on the first beat of any chord for rich sound, if possible.
  - The gaps are graded by what the ear misses: without the 3rd [YELLOW], without the root [GREEN], without the 5th a lighter [GREEN]. The 5th is the first tone to give up, the 3rd the last.
  - **Exception:** [GREEN-BG] Chords in the first and the last measure can be incomplete (3rd and/or 5th chord tones can be missing) in any counterpoint species (including mixed species) in any number of voices.
- [YELLOW] Starting from 3 voices and above, any chord in penultimate measure should have all three chord tones on the first beat of the chord. [GREEN] In two voices any chord in penultimate measure should have at least two chord tones on its first beat (including sus resolution and PDD resolution).
- ^41 At least one voice should not have PDD or non-chord suspension on the first beat of the chord.
- ^42 If chord starts with suspension or PDD, then their resolution to the needed chord tone can be counted for this rule.

### §59. Harmonic rhythm
- [YELLOW] Same chord should not repeat in the next measure.
  - **Exception:** [GREEN] Chord can repeat once, if its inversion changes – but not twice.
  - **Exception:** [GREEN-BG] Under a song (a supplied melody that is not a cantus firmus in whole measure notes) a chord may be held over the barline into the next measure, in any inversion. Only holding it into a third measure is [YELLOW]; a pickup measure does not count.
- [YELLOW] There should not be more than one harmony in a single measure.
  - **Exception:** [GREEN-BG] Penultimate measure can include two harmonies if penultimate harmony follows §58 rules.
  - **Exception:** [GREEN-BG] If a song ties a note over the barline (the note not being longer than one measure), a chord may begin together with this note, last over the barline and end with it.

### §60. Modulation
- [GRAY] If all other counterpoint rules are followed, modulation will not occur.
- [GRAY] Counterpoint usually does not modulate. Yet, short temporary modulation is possible into closely related key (dominant, subdominant or relative minor scale) – but not more than once per exercise. Note characterizing new key should be a chord tone; return to main key should also happen with a chord tone. Exercises in minor key should not modulate to relative major scale via chord III. Chromatic intervals are always prohibited.

---

# Non-Chord Tones

## Suspensions

- [YELLOW] Suspension is only allowed in species 4 and 5.
  - **Exception:** [GREEN-BG] In species 2 suspension is allowed when it resolves to leading tone in penultimate measure (only in major or melodic minor key, because leading tone does not exist in ancient modes).
- [RED] A note should not be tied with previous and next measure at the same time.

### §61. Suspensions, which resolve downwards
- [GREEN-BG] Suspension of any degree can resolve stepwise down.

### §62. Suspensions, which resolve up
- [RED] Suspension resolution stepwise up can be used only in the following cases:
  - **A.** [GREEN-BG] Leading tone resolution into tonic note of a major or melodic minor key (not ancient modes).
  - **B.** [GREEN-BG] Chord tone suspension. [GREEN-BG] In the latter case, a perfect 5th can be considered a chord tone – in this case there would be two harmonies in a measure, which is allowed in case of suspension resolution.

### §63. Suspension preparation
- [RED] Suspension should be prepared with a chord tone.
- **A.** [RED] Suspension preparation should not be shorter than the suspension.
- [RED] Only the following length of suspension preparation and suspension is allowed:

| Time sig | Suspension preparation | Suspension | Suspension resolution position |
| --- | --- | --- | --- |
| **2/4** | `Q` or `H`* | `Q` | Second quarter |
| **3/4** | `Q` or `H.`* | `Q` or `H` | Second or third quarter |
| **2/2** | `H` or `W`* | `H` or `H.` | Second half |
| **4/4** | `H` or `W`* | `Q` or `H` or `H.` | Second, third, or fourth** quarter |
| **6/4** | `H.` or `W.`* | `H` or `H.` or `W` | Fourth or sixth quarter |
| **3/2** | `H` or `W.`* | `H` or `W` | Second or third half note |

  - `*` [RED] This note length is allowed only when other voices move during it.
  - `**` [RED] Allowed only when both suspension and suspension resolution occur in the same measure (possible only when there is more than one harmony in measure).
- [RED] In time signature 4/4 suspension between two chords in the same measure is allowed if suspension length is not longer than a quarter note.
- [RED] Only if suspension is a chord tone, it can last up to the end of harmony.
- [YELLOW] Suspension resolution should not be shorter than a quarter note in all time signatures [GRAY] except 3/2 (in 3/2 not shorter than a half note).
- **B.** [YELLOW] If suspension resolves to 5th interval, this suspension should not be prepared by 5th interval (same for 8ve).
  - **Exception:** [GREEN-BG] This is acceptable if second voice moves during the suspension resolution.

### §64. Suspension resolution
- [RED] If suspension is a non-chord tone, it should resolve to a chord tone with a stepwise motion (see §§61–62)^43.
  - A dissonant tone that is merely held to the end of its measure and moves only in the next one is not a suspension.
- [YELLOW] In time signature 4/4 suspension should resolve on second, third or fourth quarter of the measure (resolution to a note shorter than a quarter is prohibited) – see §63 for other time signatures.
- [GREEN-BG] One ornament non-chord quarter tone can be added between suspension and suspension resolution surrounded by a leap of 3rd and stepwise motion (e.g. down: `sus → step down (or 3rd down) → 3rd/step → res`; specifically 4 forms shown: `C–A–B` [3rd down, step up], `C–D–B` [step up, 3rd down], `B–D–C` [3rd up, step down], `B–A–C` [step down, 3rd up]).
- [GREEN-BG] Two non-chord quaver ornament tones can be added in stepwise motion between suspension and suspension resolution [YELLOW] (use upper neighbor tone for resolution up, lower neighbor tone for resolution down; e.g. down: `sus → res → lower-neighbor → res`; up: `sus → res → upper-neighbor → res`).
- [GREEN-BG] If suspension is a chord tone, it also can have one or two non-chord resolution ornament tones, if suspension is resolved stepwise upwards or downwards according to the rules.
- [RED] If suspension resolution doubles, avoid similar motion to 8ve.
- ^43 [GREEN-BG] Suspension can go through multiple harmonies without resolution until it becomes a non-chord tone, [RED] but never through more than two measures.

### §65. Suspension and suspension resolution
- [RED] Suspension should not sound simultaneously^44 with suspension resolution, especially if suspension resolution is above suspension when they sound together.
- **Exceptions (only when suspension resolution sounds below suspension):**
  1. [GREEN-BG] Suspension resolution can sound simultaneously with suspension, when suspension resolution is in bass and the interval between suspension and suspension resolution is greater than 2nd.
  2. [GREEN-BG] Starting from 4 voices and above, suspension can sound simultaneously with suspension resolution if resolution is in inner voice, there is a chord tone between voice with suspension and voice with suspension resolution, and the interval between suspension and suspension resolution is greater than 2nd, [GRAY] especially when voices have stepwise contrary motion.
  3. [GRAY] In 2 voices without cantus firmus or starting from 3 voices with cantus firmus, the interval between suspension and suspension resolution can be a major 2nd in some cases.
- ^44 If the sounding interval between suspension and suspension resolution is on first beat of chord, this is especially bad. But this is prohibited on any beat as long as two notes sound simultaneously.

## Passing and Neighbor Tones

### §66. Passing and neighbor tones
**Passing tone:**
- [GREEN-BG] Usually passing and neighbor tones appear on upbeat (descending and ascending passing tones; upper and lower neighbor tones).
- [GREEN-BG] Multiple passing tones can go one after the other if melody direction does not change. [YELLOW] Such a series of passing tones has to be surrounded by chord tones on both sides.
- [YELLOW-BG] As an exception, passing tone is acceptable on first beat of harmony simultaneously with suspension, especially with contrary stepwise motion (not recommended in strict counterpoint exercises).
- [YELLOW-BG] When harmony does not change during two measures, passing tone can occur on downbeat of the second measure.

**Neighbor tone:**
- [YELLOW] Each neighbor tone has to be surrounded by chord tones on both sides.
- [YELLOW-BG] When harmony does not change during two measures, neighbor tone can occur on downbeat of the second measure.

### §67. Simultaneous sounding of melodic and harmonic notes
- Passing and neighbor tones can sound simultaneously with chord and non-chord tones in case of contrary motion.
- **Exception:** [GREEN-BG] Starting from 3 voices, passing and neighbor tones that begin together, are not longer than a half note and form 3rds, 6ths or 10ths with each other are one motion, not a cluster. Each of them is judged like a single passing tone (double passing tones are the third most common dissonance figure in Palestrina and Victoria).
- **Exception:** [GREEN-BG] Two voices may strike a dissonance together if one of them only joins a tone that a third voice already sounds and holds at least as long, and the other one is a correct passing or neighbor tone.
- **Exception:** [GREEN-BG] On a light quarter, two notes not longer than a quarter may be dissonant with each other if each of them is consonant, passing or neighboring with respect to the same held third voice.
- In case of similar motion these intervals obey rules §44, §45.
- See §53 concerning oblique motion to unison.
- See §34 concerning the use of passing and neighbor tones in melodic minor.

## Double Neighbor Tones, Passing Downbeat Dissonance and Cambiata

### §68. Double neighbor tones
- [GREEN-BG] Double neighbor tones (changing tones or DNT) consist of two consecutive non-chord tones. First melody moves in one direction by a step from a chord tone (first chord tone) to the first non-chord tone, then skips by a third in the opposite direction to another non-chord tone, and then finally resolves back to the original chord tone (second chord tone) (e.g. `C–B–D–C` or `C–D–B–C`).
- [YELLOW] The first and the last chord tones of DNT should not be shorter than a quarter note. The double neighbor tones should not be longer than a quarter note and should not be longer than the first and the last chord tones of DNT.
- [GRAY] DNT sound better if before the first chord tone there is no leap, especially if there is stepwise motion in the same direction as after the first chord tone.
- [GRAY] DNT sound better if after the second chord tone there is no leap, especially if there is stepwise motion in the same direction as before the second chord tone.
- [GREEN-BG] Multiple DNTs and their chord tone can sound simultaneously (resolution to octave). [RED] DNT should not be followed by unison.

### §69. Cambiata
- [GREEN-BG] Cambiata is a melodic pattern of 4 consecutive notes (`chord tone, non-chord tone, non-chord tone, chord tone`) where melody steps from CT to NCT1, then skips by a 3rd in the same direction to NCT2, followed by stepwise motion in the opposite direction to CT2 (descending: e.g. `C–B–G–A` over Am; ascending: e.g. `C–D–F–E` over Am).
- [YELLOW] The first and the last chord tones of cambiata should not be shorter than a quarter note. Non-chord tones should not be longer than a quarter note and should not be longer than the first and the last chord tones of cambiata.
- **Exception:** [GREEN-BG] In species 5 and in a supplied melody the third note may also be a chord tone (the cambiata of Renaissance polyphony, e.g. `C–B–G` over C–E–G, then `A` over F–A–C): NCT1 is then not on a downbeat, not longer than a quarter note and not longer than the notes around it.

### §70. Passing downbeat dissonance
- Passing downbeat dissonance (PDD) is a passing tone on the first beat of any harmony. [YELLOW-BG] It is allowed in species 1, 3, 5. In species 2, 4 PDD is allowed in difficult cases (usually not used in strict counterpoint exercises).
- [YELLOW / YELLOW-BG] PDD is not allowed in ascending stepwise motion, except ascending motion by a semitone or PDD between same harmonies.
- [YELLOW] PDD cannot be longer than next note. Also, PDD cannot be longer than half note.
- [YELLOW] Unlike a usual passing tone, PDD has to immediately resolve to a chord tone inside the same measure.

### §71. Combining multiple melodic patterns
- [GREEN-BG] Depending on harmony in measure, any melodic pattern (PDD, DNT, cambiata) may be analysed as not a melodic pattern (if the interior notes are actually chord tones).
- [GREEN-BG] Multiple melodic patterns can be combined in one measure. Some of patterns may be analysed as not melodic patterns (e.g. PDD followed by DNT in the same measure).
