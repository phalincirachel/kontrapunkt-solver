/**
 * The checker says what the rule text says, neither less nor more. Each case quotes the sentence it stands on.
 *
 * Songs once came out in rhythms nobody had chosen because rule text, checker and search had been loosened together and
 * no test could notice. So if a quotation is no longer found, do not adapt it here: a change of the rule text needs the
 * consent of the user first.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece, replaceVoiceInPiece } from '../src/theory/score.js';
import { SPARED, SUBRULE_OVERRIDES, validatePiece } from '../src/validator/validator.js';

const text = readFileSync(new URL('../../Artinfuser_Counterpoint_rules.md', import.meta.url), 'utf8').replace(/\[(?:RED|YELLOW|GREEN|GRAY)(?:-BG)?\] /g, '').replace(/\*\*/g, '');
const says = (paragraph, sentence) => {
  const from = text.indexOf(`### §${paragraph}.`), to = text.indexOf('\n### ', from + 1);
  assert.ok(from >= 0 && text.slice(from, to < 0 ? undefined : to).includes(sentence), `§${paragraph} no longer says: ${sentence}`);
};

const major = buildKeyContext(0, 'major'), minor = buildKeyContext(9, 'melodic_minor');
/** Chord names, one per bar, and for every voice its role and its notes one after the other as [pitch, quarters]. */
const score = (chords, voices, keyCtx = major) => buildPiece({ measures: chords.length, keyCtx,
  harmonies: chords.map((label, bar) => {
    const chord = keyCtx.chords.find(entry => entry.label === label);
    assert.ok(chord, label);
    return { chord, startStep: bar * 4, endStep: bar * 4 + 4 };
  }),
  voices: Object.fromEntries(Object.entries(voices).map(([id, [role, notes]]) => {
    let step = 0;
    return [id, { role, notes: notes.map(([pitch, durationSteps]) => ({ pitch, durationSteps, startStep: (step += durationSteps) - durationSteps })) }];
  })) });
const whole = (...pitches) => pitches.map(pitch => [pitch, 4]);
/** The findings of a rule as "bar severity", in the plain view and as a sparing search sees them. */
const found = (piece, code, sparing = false) => [...new Set(validatePiece(piece, { sparing }).violations.filter(issue => issue.code === code).map(issue => `${issue.measure} ${issue.severity}`))];

// Preface to the harmonic rules (it follows §36): every note of the given line belongs to its chord as well
says(36, 'All tones that cannot be considered to be non-chord tones due to being surrounded by stepwise movement or other conditions (see §6) have to be part of current chord.');
{
  // D, a whole note between C and E, over F–A–C: nobody else is dissonant with it, and still it is foreign.
  const foreign = score(['i', 'VI', 'i', 'i'], { 0: ['cantus', whole(72, 74, 76, 76)], 3: ['sp1', whole(57, 53, 57, 57)] }, minor);
  assert.deepEqual(found(foreign, 'R06_NCT'), ['2 red']);
}

// §18 A rest within a voice: yellow where the user has asked for it, and no excuse for any other gap
says(18, 'No more rests are allowed in counterpoint voices other than this starting rest.');
{
  const bars = ['I', 'IV', 'I', 'V', 'I', 'V', 'I'], bass = ['cantus', whole(48, 53, 52, 55, 48, 55, 48)];
  const piece = score(bars, { 0: ['sp2', [[72, 2], [76, 2], [77, 2], [81, 2], [79, 2], [76, 2], [74, 2], [71, 2], [72, 2], [76, 2], [74, 2], [71, 2], [72, 4]]], 3: bass });
  const gap = replaceVoiceInPiece(piece, 0, piece.voices[0].notes.filter(note => note.startStep !== 10)), rest = { voice: 0, startStep: 10, endStep: 12 };
  const judged = plannedRest => ['Y18_REST', 'R17_RHYTHM'].map(code => found({ ...gap, plannedRest }, code).filter(entry => entry.startsWith('3')));
  assert.deepEqual(judged(rest), [['3 yellow'], []]);
  for (const other of [null, { ...rest, voice: 3 }, { ...rest, endStep: 13 }]) assert.deepEqual(judged(other), [[], ['3 red']]);
}

// §58 Agreed with the user on 2027-01-01: where imitation was asked for, the given line may tie a note over the barline as
// long as it sings alone, for then there is no chord yet.
says(58, 'Any chord should have at least one chord tone starting on the first beat of this chord (not tied with the previous chord and not passing downbeat dissonance)^41. If not, this chord is considered ambiguous.');
{
  // The line holds E over the second barline and G over the fourth.
  const piece = score(['I', 'I', 'IV', 'I', 'V', 'I'], { 0: ['iso', whole(72, 72, 72, 72, 71, 72)], 3: ['melody', [[60, 2], [64, 4], [62, 2], [65, 2], [67, 4], [69, 2], [67, 4], [60, 4]]] });
  const above = (...notes) => replaceVoiceInPiece(piece, 0, notes.map(([pitch, startStep, durationSteps]) => ({ pitch, startStep, durationSteps })));
  const ambiguous = (piece, planned) => found(planned ? { ...piece, plannedEntries: [{ voice: 0, startStep: null }] } : piece, 'R58_AMBIGUOUS');
  const late = above([72, 14, 2], [71, 16, 4], [72, 20, 4]), early = above([72, 10, 2], [72, 14, 2], [71, 16, 4], [72, 20, 4]), held = above([72, 10, 4], [72, 14, 2], [71, 16, 4], [72, 20, 4]);
  assert.deepEqual(ambiguous(late), ['2 red', '4 red'], 'without imitation the rule stands');
  assert.deepEqual(ambiguous(late, true), [], 'the line alone is no chord');
  for (const begun of [early, held]) assert.deepEqual(ambiguous(begun, true), ['4 red'], 'once another voice has begun it holds, silent or not');
}

// §21, §31, §32, §63 Agreed with the user on 2027-01-02: what Josquin does in his own subjects is allowed in the notes of a
// soggetto that several voices sing note for note, where imitation was asked for. It is told in blue, and holds nowhere else.
says(21, 'Quavers should never appear on downbeat.');
says(31, 'Note should not be immediately followed by note of the same pitch in any voice in any counterpoint species (especially in cantus firmus).');
says(32, '5 consecutive notes taking no more than a 2nd interval;');
{
  // Both voices sing G C C D E in halves, the upper one two bars later. Afterwards the upper one repeats a tone of its own.
  const head = [[55, 2], [60, 2], [60, 2], [62, 2], [64, 4]];
  const lower = score(Array(9).fill('I'), { 0: ['sp5', whole(...Array(9).fill(79))], 3: ['melody', [...head, [60, 2], [62, 2], ...whole(64, 55, 60, 55, 48)]] });
  let step = 8;
  const piece = replaceVoiceInPiece(lower, 0, [...head.map(([pitch, length]) => [pitch + 12, length]), ...whole(79, 79, 76, 72)].map(([pitch, durationSteps]) => ({ pitch, durationSteps, startStep: (step += durationSteps) - durationSteps })));
  const planned = { ...piece, plannedEntries: [{ voice: 3, startStep: 0, endStep: 12 }, { voice: 0, startStep: 8, endStep: 20 }] };
  const blue = score => validatePiece(score).strictNotes.filter(({ code }) => code === 'S_SOGGETTO').map(({ suspended, measure, voices }) => `${suspended} ${measure} ${voices}`);
  assert.deepEqual(found(piece, 'R31_REPEAT_RED'), ['4 red', '7 red'], 'without imitation the rule stands');
  assert.deepEqual(blue(piece), []);
  assert.deepEqual(found(planned, 'R31_REPEAT_RED'), ['7 red'], 'only the notes of the soggetto are free');
  assert.deepEqual(blue(planned), ['Y21_SP5_RHYTHM 5 0', 'R31_REPEAT_RED.all 4 0']);
  // One note otherwise, and it is no soggetto any more.
  const altered = { ...replaceVoiceInPiece(planned, 0, planned.voices[0].notes.map((note, i) => i === 3 ? { ...note, pitch: 77 } : note)), plannedEntries: planned.plannedEntries };
  assert.deepEqual(found(altered, 'R31_REPEAT_RED'), ['4 red', '7 red']);
  // What two voices do against one another stays as it is: these octaves are parallel all the same.
  assert.deepEqual(found(planned, 'R42_PAR_5_8'), found(piece, 'R42_PAR_5_8'));
  assert.ok(found(planned, 'R42_PAR_5_8').length);
}

// §31 One repeated whole note
says(31, 'Full measure length notes can be repeated or tied in first species, but it should be used as seldom as possible (one repeat within 10 consecutive notes is allowed).');
{
  const once = score(['I', 'vi', 'IV', 'V', 'I'], { 0: ['sp1', whole(76, 76, 77, 74, 72)], 2: ['sp1', whole(67, 64, 65, 67, 67)], 3: ['cantus', whole(48, 57, 53, 55, 48)] });
  assert.deepEqual(found(once, 'Y31_SP1_REPEAT'), ['2 green', '5 green']);
  assert.deepEqual(found(once, 'Y31_SP1_REPEAT', true), ['2 yellow', '5 yellow']);
  const twice = score(['I', 'vi', 'IV', 'ii', 'I'], { 0: ['sp1', whole(76, 76, 77, 77, 76)], 3: ['cantus', whole(48, 57, 53, 50, 48)] });
  assert.deepEqual(found(twice, 'Y31_SP1_REPEAT'), ['2 green']);
  assert.deepEqual(found(twice, 'R31_REPEAT_RED'), ['4 red'], 'a second repeat within ten notes is one too many');
}

// §35 The raised sixth and the natural seventh as chord tones
says(35, 'VI# (e.g. F♯ in A minor) should be inside an ascending stepwise movement if it is a chord tone.');
says(35, 'VII natural note (e.g. G♮ in A minor) should be inside a descending stepwise movement if it is a chord tone.');
{
  const leaping = score(['i', 'VII', 'i', 'i'], { 0: ['sp1', whole(76, 79, 76, 76)], 3: ['cantus', whole(57, 55, 57, 57)] }, minor);
  assert.deepEqual(found(leaping, 'Y35_MEL_MINOR').filter(entry => entry.startsWith('2')), ['2 green']);
  const falling = score(['i', 'VII', 'VI', 'i'], { 0: ['sp1', whole(81, 79, 77, 76)], 3: ['cantus', whole(57, 59, 53, 57)] }, minor);
  assert.deepEqual(found(falling, 'Y35_MEL_MINOR'), []);
}

// §45 Hidden fifths and octaves with an inner voice
says(45, 'Similar motion to 5th or 8ve between two voices is allowed when at least one of voices is not outer');
{
  // Soprano and alto leap up into an octave on A, which was not in the chord before. Then the same for the outer voices.
  const inner = score(['I', 'ii', 'I', 'I'], { 0: ['sp1', whole(76, 81, 79, 76)], 1: ['sp1', whole(60, 69, 67, 67)], 3: ['cantus', whole(48, 50, 48, 48)] });
  assert.deepEqual(found(inner, 'Y44_UPBEAT_OUT'), ['2 green']);
  assert.deepEqual(found(inner, 'Y44_UPBEAT_OUT', true), ['2 yellow']);
  const outer = score(['I', 'vi', 'I', 'I'], { 0: ['sp1', whole(67, 76, 79, 76)], 3: ['cantus', whole(48, 57, 48, 48)] });
  assert.deepEqual(found(outer, 'R44_HIDDEN_OUT'), ['2 red']);
}

// §50 Crossed voices
says(50, 'Starting from 3 voices and above, short voice crossings between adjacent voices (up to one and a half measures) are allowed between adjacent voices, except the first and the last measure.');
says(50, 'Starting from 5 voices and above, longer voice crossings between adjacent voices (up to two and a half measures) are allowed (including the first and the last measure).');
{
  const chords = ['I', 'I', 'IV', 'I'], crossed = [['sp1', whole(64, 64, 65, 67)], ['sp1', whole(67, 67, 69, 72)]];
  const four = score(chords, { 0: ['sp1', whole(76, 79, 77, 76)], 1: crossed[0], 2: crossed[1], 3: ['cantus', whole(48, 48, 53, 48)] });
  const five = score(chords, { 0: ['sp1', whole(76, 79, 77, 76)], 4: ['sp1', whole(72, 72, 72, 72)], 1: crossed[0], 2: crossed[1], 3: ['cantus', whole(48, 48, 53, 48)] });
  assert.ok(found(four, 'R50_CROSS_RED').includes('1 red'));
  assert.equal(found(five, 'R50_CROSS_RED').filter(entry => entry.startsWith('1')).length, 0);
  assert.ok(found(five, 'R50_CROSS_RED', true).includes('1 red'), 'a sparing search keeps the first bar free of crossings');
}

// §52 Two leading tones
says(52, 'Doubling of a leading tone in major or melodic minor key is prohibited on the first beat of chord');
says(52, 'Starting from 5 voices and above, doubling of a leading tone is allowed if neither of the doubled leading tones is in bass.');
{
  const upper = { 0: ['sp1', whole(84, 83, 84)], 1: ['sp1', whole(72, 71, 72)], 3: ['cantus', whole(48, 55, 48)] };
  const three = score(['I', 'V', 'I'], { ...upper, 2: ['sp2', [[55, 2], [57, 2], [59, 2], [62, 2], [64, 4]]] });
  const five = score(['I', 'V', 'I'], { ...upper, 4: ['sp1', whole(76, 74, 76)], 2: ['sp2', [[64, 2], [65, 2], [67, 2], [62, 2], [64, 4]]] });
  assert.ok(found(three, 'R52_DOUBLING').some(entry => entry !== '2 green'));
  assert.deepEqual(found(five, 'R52_DOUBLING'), ['2 green']);
}

// §53 Unisons
says(53, 'Unison can be used on upbeat. Unison is allowed on downbeat only in the first and the last measure.');
says(53, 'Starting from 5 voices and above, unison is acceptable on downbeat in any measure');
says(53, 'In 4 voices unison can be used between two lowest voices on downbeat if this is needed for melodic development.');
says(53, 'In difficult cases you can use oblique motion to unison from major 2nd (but not from minor 2nd).');
{
  const low = whole(48, 53, 48, 48), chords = ['I', 'IV', 'I', 'I'];
  const lowest = score(chords, { 0: ['sp1', whole(76, 77, 79, 76)], 1: ['sp1', whole(67, 69, 67, 67)], 2: ['sp1', whole(55, 53, 60, 60)], 3: ['cantus', low] });
  const upper = score(chords, { 0: ['sp1', whole(76, 69, 72, 76)], 1: ['sp1', whole(67, 69, 67, 67)], 2: ['sp1', whole(55, 60, 60, 60)], 3: ['cantus', low] });
  const two = score(chords, { 2: ['sp1', whole(55, 53, 60, 60)], 3: ['cantus', low] });
  assert.deepEqual(found(lowest, 'Y53_UNISON_4V'), ['2 green']);
  assert.deepEqual(found(lowest, 'Y53_UNISON_4V', true), ['2 yellow']);
  assert.ok(found(upper, 'Y53_UNISON_4V').includes('2 yellow'));
  assert.ok(found(two, 'R53_UNISON_RED').includes('2 red'));
  // The alto steps down into the tenor, which stays: from D to C, a major second, and from C to B, a minor one.
  const into = (second, line, tenor, bass) => score(['I', second, 'I', 'I'], { 0: ['sp1', whole(76, 79, 76, 76)], 1: ['sp3', [[67, 4], ...line.map(pitch => [pitch, 1]), [64, 4], [64, 4]]],
    2: ['sp1', whole(60, tenor, 60, 60)], 3: ['cantus', whole(48, bass, 48, 48)] });
  const majorSecond = into('I', [65, 64, 62, 60], 60, 48), minorSecond = into('V', [67, 62, 60, 59], 59, 43);
  assert.deepEqual(found(majorSecond, 'Y53_UNISON_4V'), ['2 green']);
  assert.deepEqual(found(majorSecond, 'Y53_UNISON_4V', true), ['2 yellow']);
  assert.deepEqual(found(minorSecond, 'R53_UNISON_RED'), ['2 red']);
}

// §57 The leading tone before the end
says(57, 'Leading tone is required in chord V');
says(57, 'Leading tone can be omitted if note V in bass in penultimate chord resolves into note I in bass in the last chord. In melodic minor the added voices do not sing VII natural in its place.');
{
  const ending = (chord, alto) => score(['i', 'iv', chord, 'i'], { 0: ['cantus', whole(76, 77, 76, 76)], 1: ['sp1', whole(72, 74, alto, 72)], 3: ['sp1', whole(57, 50, 52, 45)] }, minor);
  assert.deepEqual(found(ending('V', 68), 'R57_CADENCE'), []);
  assert.deepEqual(found(ending('V', 71), 'R57_CADENCE'), [], 'without it the fifth in the bass has to do');
  assert.deepEqual(found(ending('v', 67), 'R57_CADENCE'), ['3 red'], 'G instead of G sharp is no leading tone left out');
}

// Everything a sparing search does without is granted in green, and nothing else is hidden there.
for (const id of SPARED) {
  const own = SUBRULE_OVERRIDES[id];
  if (id.includes('.')) assert.equal(own?.severity, 'green', id);
}
console.log('PASS: the checker keeps to the words of the rules');
