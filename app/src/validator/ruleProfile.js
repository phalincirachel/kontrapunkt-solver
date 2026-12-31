import { ARTINFUSER_RULES, SUBRULE_OVERRIDES } from './validator.js';

// A subrule may share the legacy diagnostic code without sharing the user's weight.
const variants = {
  R42_PAR_5_8: [
    ['fifths','42','Aufeinanderfolgende reine Quinten','Consecutive perfect fifths'],
    ['octaves','42','Folge von Oktaven oder Einklängen','Consecutive octaves or unisons'],
    ['unequal','42','Verminderte und reine Quinte','Unequal fifths'],
  ],
  R53_UNISON_RED: [
    ['downbeat','53A','Einklang auf dem ersten Schlag','Downbeat unison'],
    ['approach','53B','Bewegung in den Einklang','Motion to a unison'],
  ],
  R57_CADENCE: [
    ['first','57A','Anfangsharmonie','Opening chord'],
    ['last','57A','Schlussakkord','Final chord'],
    ['penult','57B','Vorletzter Akkord und Leitton','Penultimate harmony and leading tone'],
    ['split','57','Zeitpunkt des zweiten Akkords','Timing of the second chord'],
  ],
  Y31_SP1_REPEAT: [
    ['single','31','Ganztaktiger Ton einmal in zehn Tönen wiederholt','Full-bar note repeated once within ten notes'],
    ['other','31','Weitere Wiederholung in der ersten Spezies','Further repetition in species 1'],
    ['anticipation','31','Vorweggenommener Schlusston','Anticipation of the final note'],
  ],
  Y35_MEL_MINOR: [
    ['chordTone','35','Akkordton VI# oder VII♮ außerhalb der Stufenbewegung','Chord tone VI# or VII♮ outside stepwise motion'],
    ['relation','34/§36','VI# neben VII♮ oder zwei Formen einer Stufe dicht beieinander','VI# beside VII♮ or two forms of one degree close together'],
  ],
  Y44_UPBEAT_OUT: [
    ['outer','44','Verdeckte Quinte/Oktave der Außenstimmen auf leichter Zeit','Hidden fifth/octave of the outer voices on a weak beat'],
    ['inner','45','Sprung beider Stimmen in eine Quinte/Oktave mit einer Innenstimme','Both voices leaping into a fifth/octave with an inner voice'],
  ],
  Y53_UNISON_4V: [
    ['downbeat','53A','Einklang von Nachbarstimmen auf dem ersten Schlag','Downbeat unison of neighbouring voices'],
    ['allowed','53A','Einklang der zwei tiefsten von vier Stimmen oder ab fünf Stimmen','Unison of the two lowest of four voices, or from five voices on'],
    ['similar','53B','Gleichgerichtete Bewegung in den Einklang auf leichter Zeit','Similar motion into a unison on a weak beat'],
    ['oblique','53B','Schritt aus einer großen Sekunde in den Einklang','Step from a major second into the unison'],
  ],
  Y32_MELODY: [
    ['repeat','32A','Wiederholung einer Tongruppe','Repeated group of notes'],
    ['frequency','32B','Fünf gleiche Töne unter neun','Five occurrences in nine notes'],
    ['tonic','32C','Häufung des Grundtons in einer Außenstimme','Frequent tonic in an outer voice'],
    ['stagnation','32D','Lange Folge im Terz- oder Quartrahmen','Extended passage within a third or fourth'],
    ],
  G32_CLIMAX: [
    ['top','32','Mehrfacher Hochpunkt der Oberstimme','Repeated climax in the upper voice'],
    ['other','32','Mehrfacher Hochpunkt der übrigen Stimmen','Repeated climax in other voices'],
  ],
  R32_MOTIF_RED: [
    ['repeat','32A','Unmittelbare Wiederholung zweier Töne','Immediate two-note repeat'],
    ['stagnation','32D','Fünf Töne im Sekundrahmen','Five notes within a second'],
  ],
  R25_LEAP_RED: [
    ['span','25','Dissonanter oder zu weiter Rahmen zweier Sprünge','Dissonant or excessive span of two leaps'],
    ['preparation','25','Vorbereitung der Sexte oder Oktave (Oberstimmen)','Preparation of a sixth or octave (upper voices)'],
    ['resolution','25','Unmittelbare Gegenrichtung nach Sexte oder Oktave (Oberstimmen)','Immediate opposite motion after a sixth or octave (upper voices)'],
    ['compensation','25','Schrittweiser Ausgleich oder Bass-Sext-/Oktavsprung','Stepwise compensation window or bass sixth/octave leap'],
  ],
  R28_TRITONE: [
    ['outer','28','Unaufgelöster melodischer Tritonusrahmen (Außenstimmen / 2-st.)','Unresolved melodic tritone outline (outer voices / 2v)'],
    ['inner','28','Unaufgelöster melodischer Tritonusrahmen (Innenstimmen)','Unresolved melodic tritone outline (inner voices)'],
  ],
  R31_REPEAT_RED: [
    ['all','31','Gleichzeitige Tonwiederholung aller Stimmen oder 3× derselbe Ton','Simultaneous pitch repeat in all voices or 3× hammering'],
    ['voice','31','Einzelne Tonwiederholung im mehrstimmigen Satz','Single pitch repeat in 3+ voice texture'],
  ],
  R43_BATTUTA: [
    ['outer','43','Nachschlagende Quinten/Oktaven der Außenstimmen (≤ 2 Viertel)','Close after-beat fifths/octaves in outer voices (≤ 2 quarters)'],
    ['inner','43','Nachschlagende Quinten/Oktaven in Innenstimmen oder Gegenbewegung','After-beat fifths/octaves in inner voices or contrary motion'],
  ],
  R44_HIDDEN_OUT: [
    ['leap','44','Verdeckte Quinte/Oktave der Außenstimmen mit Sprung im Sopran','Hidden fifth/octave between outer voices with upper-voice leap'],
    ['step','44','Verdeckte Quinte/Oktave der Außenstimmen mit Schritt im Sopran','Hidden fifth/octave between outer voices with upper-voice step'],
  ],
  R67_VERT_DISS: [
    ['chord','67','Unzulässige vertikale Dissonanz zweier Akkordtöne / NCTs ohne Gegenbewegung','Prohibited vertical dissonance between chord tones or non-contrary NCTs'],
    ['harsh_m2','67','Scharfe unvorbereitete kleine Sekunde (Halbe / Sprung) oder Bass-None','Harsh unprepared minor second (half note / leap) or bass minor ninth'],
    ['bass_nct','67','Scharfer halber Bass-NCT (M7/m9/m2) oder unverankerter Bass-NCT','Harsh half-note bass NCT (M7/m9/m2) or unanchored bass NCT'],
    ['cluster','67','Gleichzeitige harmoniefremde Töne mit harter Reibung (m2/M7/m9/Bass-TT)','Simultaneous non-chord tones creating harsh clash (m2/M7/m9/bass TT)'],
  ],
  R68_DNT_UNISON: [
    ['duet','68','Doppelwechselnote mündet im 2-stimmigen Satz in Einklang','Double neighbor resolves to unison in 2 voices'],
    ['multi','68','Doppelwechselnote mündet im mehrstimmigen Satz in Einklang','Double neighbor resolves to unison in 3+ voices'],
  ],
  Y26_BAR_LEAP: [
    ['large','26','Unvorbereiteter großer Sprung (≥ Quinte) über den Taktstrich','Unprepared large leap (≥ 5th) across the barline'],
    ['small','26','Unvorbereiteter kleiner Sprung (Terz/Quarte oder Bass) über den Taktstrich','Unprepared small leap (3rd/4th or bass) across the barline'],
  ],
  Y57_MOD_CAD: [
    ['mod','57A','Modulierende Folge IV → bVII in Melodisch Moll','Modulating IV → bVII progression in melodic minor'],
    ['cadence','57','Vorzeitige Binnenkadenz V → I mit Oktave der Außenstimmen','Interior V → I cadence with outer-voice octave'],
  ],
  Y59_HARM_RHYTHM: [
    ['repeat','59','Gleicher Akkord über den Taktstrich wiederholt (CF)','Same chord repeated across barline (CF)'],
    ['soft','59','Gleiche Harmonie bei Vorgabemelodie oder Umkehrungswechsel','Repeated harmony with fixed melody or inversion change'],
  ],
  Y25_LEAPS: [
    ['density','25','Zu viele Sprünge in zehn oder fünfzehn Tönen','Leap density in ten or fifteen notes'],
    ['series','25','Sprünge in Folge oder in gleicher Richtung','Successive or unidirectional leaps'],
    ['large','27','Häufige große Sprünge','Frequent large leaps'],
    ['sixths','28D','Sexten oder Oktaven in Folge','Successive sixths or octaves'],
    ['fifth','25','Ausgleich eines Quintsprungs','Compensation of a fifth'],
  ],
  R06_NCT: [
    ['unresolved','6/§66–70','Harmoniefremder Ton ohne zulässige Figur','Non-chord tone outside an allowed figure'],
    ['pdd','70','Aufsteigender Ganzton als betonter Durchgang','Accented passing tone ascending by a whole step'],
  ],
  Y58_INCOMPLETE: [
    ['inner','58','Fehlende Terz oder fehlender zweiter Akkordton','Missing third or second chord tone'],
    ['penult','58','Unvollständiger vorletzter Akkord','Incomplete penultimate chord'],
  ],
  G58_FULL_TRIAD: [
    ['root','58','Dreiklang ohne Grundton','Triad without its root'],
    ['fifth','58','Dreiklang ohne Quinte','Triad without its fifth'],
    ['duet','58','Vorletzter Akkord zweistimmig mit nur einem Akkordton','Two-part penultimate chord with a single chord tone'],
  ],
  R52_DOUBLING: [
    ['leading','52','Verdopplung des Leittons','Doubled leading tone'],
    ['suspension','52','Verdopplung eines Vorhaltstons','Doubled suspension tone'],
    ['nct','52','Verdopplung eines harmoniefremden Tons','Doubled non-chord tone'],
    ['upper','52','Leitton in zwei Oberstimmen ab fünf Stimmen','Leading tone in two upper voices from five voices on'],
  ],
  R64_SUS_RES: [
    ['similar','64','Vorhaltsauflösung durch gerade Bewegung verdoppelt','Suspension resolution doubled by similar motion'],
    ['disturbed','64','Vorhaltsauflösung durch harmoniefremden Ton gestört','Suspension resolution disturbed by non-chord tone'],
  ],
  Y61_DISSONANCE: [
    ['parallel','61','Dissonanzen in gerader Bewegung nacheinander','Successive dissonances in similar motion'],
    ['leap','61','Dissonanz im Sprung erreicht','Dissonance reached by leap'],
    ['attack','61','Dissonanz von zwei Stimmen gleichzeitig angeschlagen','Dissonance struck by two voices together'],
    ['loose','61','Dissonanz weder Durchgang noch vorbereiteter Vorhalt','Dissonance neither passing nor prepared suspension'],
    ['harsh','63','Vorhalt als kleine Sekunde oder None','Suspension sounding a minor second or ninth'],
  ],
  Y67_NCT_CLASH: [
    ['cluster','67','Gleichzeitige harmoniefremde Töne (Schlag 3 / Dissonanzballung)','Simultaneous non-chord tones (beat 3 / dissonant cluster)'],
    ['bass','67','Scharfer oder unverankerter harmoniefremder Basston','Harsh or unanchored bass non-chord tone'],
    ['harsh','67','Harmoniefremder Ton in kleiner Sekunde oder kleiner None','Non-chord tone forming a minor second or minor ninth'],
  ],
};

export const PROFILE_RULES = Object.freeze(Object.entries(ARTINFUSER_RULES).flatMap(([code,def])=>
  variants[code]?.map(([key,sec,title,en])=>{
    const id = code + '.' + key;
    const sub = SUBRULE_OVERRIDES[id];
    return {...def, ...(sub ? {severity: sub.severity, cost: sub.cost} : {}), code, id, sec:'§'+sec, title, en};
  }) ?? [{...def,code,id:code}]));
const index = new Map(PROFILE_RULES.map(rule=>[rule.id,rule]));
export function profileRule(issue) {
  return index.get(issue.ruleId || issue.code) || PROFILE_RULES.find(r=>r.code===issue.code);
}
export function normalizeProfile(raw) {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw new TypeError('Invalid profile');
  const profile = {};
  // Preserve settings exported before the upper-voice climax correction.
  const settings = {...raw};
  for (const [legacy,updated] of [
    ['Y32_MELODY.climax','G32_CLIMAX.top'],
    ['G32_CLIMAX','G32_CLIMAX.other'],
    ['Y26_BASS_ENTRY','G26_OPEN_LEAP'],
    ['R31_REPEAT_RED','R31_REPEAT_RED.all'],
    ['R43_BATTUTA','R43_BATTUTA.outer'],
    ['R44_HIDDEN_OUT','R44_HIDDEN_OUT.leap'],
    ['R28_TRITONE','R28_TRITONE.outer'],
    ['R67_VERT_DISS','R67_VERT_DISS.chord'],
    ['R68_DNT_UNISON','R68_DNT_UNISON.duet'],
    ['Y26_BAR_LEAP','Y26_BAR_LEAP.large'],
    ['Y57_MOD_CAD','Y57_MOD_CAD.mod'],
    ['Y59_HARM_RHYTHM','Y59_HARM_RHYTHM.repeat'],
    ['G58_FULL_TRIAD','G58_FULL_TRIAD.root'],
    ['Y31_SP1_REPEAT','Y31_SP1_REPEAT.other'],
    ['Y35_MEL_MINOR','Y35_MEL_MINOR.relation'],
    ['Y44_UPBEAT_OUT','Y44_UPBEAT_OUT.outer'],
    ['Y53_UNISON_4V','Y53_UNISON_4V.downbeat'],
  ]) {
    if (Object.hasOwn(settings,legacy)) {
      if (!Object.hasOwn(settings,updated)) settings[updated]=settings[legacy];
      delete settings[legacy];
    }
  }
  for (const [id,value] of Object.entries(settings)) {
    const rule = index.get(id);
    const isOff = value?.severity === 'off';
    const validCost = isOff
      ? (value.cost == null || value.cost === 0)
      : (Number.isInteger(value?.cost) && value.cost >= 1 && value.cost <= 20000);
    if (!rule || !['red','yellow','green','off'].includes(value?.severity) || !validCost)
      throw new TypeError('Invalid rule setting · '+id);
    if (isOff) profile[id] = {severity:'off',cost:0};
    else if (value.severity!==rule.severity || value.cost!==rule.cost) profile[id] = {severity:value.severity,cost:value.cost};
  }
  return profile;
}

export function evaluateProfile(reference, overrides) {
  if (!overrides || !Object.keys(overrides).length) return reference;
  const result = {...reference,redCount:0,yellowCount:0,greenCount:0,redCost:0,yellowCost:0,greenCost:0};
  result.violations = [];
  for (const v of reference.violations) {
    const change = overrides[v.ruleId || v.code];
    if (change?.severity === 'off') continue;
    const issue = change ? {...v,...change} : v;
    result[issue.severity+'Count']++;
    result[issue.severity+'Cost'] += issue.cost;
    result.violations.push(issue);
  }
  result.totalCost = result.redCost+result.yellowCost+result.greenCost;
  result.validStrict = !result.redCount && !result.styleExceptions?.length;
  if (reference.strictNotes) {
    result.strictNotes = reference.strictNotes;
    result.strictNoteCount = reference.strictNotes.length;
  }
  if ('solverRedCount' in result) {
    result.solverRedCount=result.redCount;
    result.solverYellowCost=result.yellowCost;
  }
  return result;
}
