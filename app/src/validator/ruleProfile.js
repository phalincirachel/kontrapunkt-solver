import { ARTINFUSER_RULES } from './validator.js';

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
    ['preparation','25','Vorbereitung der Sexte oder Oktave','Preparation of a sixth or octave'],
    ['resolution','25','Ausgleich der Sexte oder Oktave','Compensation of a sixth or octave'],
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
  R52_DOUBLING: [
    ['leading','52','Verdopplung des Leittons','Doubled leading tone'],
    ['suspension','52','Verdopplung eines Vorhaltstons','Doubled suspension tone'],
    ['nct','52','Verdopplung eines harmoniefremden Tons','Doubled non-chord tone'],
  ],
  R64_SUS_RES: [
    ['similar','64','Vorhaltsauflösung durch gerade Bewegung verdoppelt','Suspension resolution doubled by similar motion'],
    ['disturbed','64','Vorhaltsauflösung durch harmoniefremden Ton gestört','Suspension resolution disturbed by non-chord tone'],
  ],
  Y67_NCT_CLASH: [
    ['cluster','67','Gleichzeitige harmoniefremde Töne (Schlag 3 / Dissonanzballung)','Simultaneous non-chord tones (beat 3 / dissonant cluster)'],
    ['bass','67','Scharfer oder unverankerter harmoniefremder Basston','Harsh or unanchored bass non-chord tone'],
    ['harsh','67','Harmoniefremder Ton in kleiner Sekunde oder kleiner None','Non-chord tone forming a minor second or minor ninth'],
  ],
};

export const PROFILE_RULES = Object.freeze(Object.entries(ARTINFUSER_RULES).flatMap(([code,def])=>
  variants[code]?.map(([key,sec,title,en])=>({...def,code,id:code+'.'+key,sec:'§'+sec,title,en}))
    ?? [{...def,code,id:code}]));
const index = new Map(PROFILE_RULES.map(rule=>[rule.id,rule]));
export function profileRule(issue) {
  return index.get(issue.ruleId || issue.code) || PROFILE_RULES.find(r=>r.code===issue.code);
}
export function normalizeProfile(raw) {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw new TypeError('Invalid profile');
  const profile = {};
  // Preserve settings exported before the upper-voice climax correction.
  const settings = {...raw};
  for (const [legacy,updated] of [['Y32_MELODY.climax','G32_CLIMAX.top'],['G32_CLIMAX','G32_CLIMAX.other'],['Y26_BASS_ENTRY','G26_OPEN_LEAP']]) {
    if (Object.hasOwn(settings,legacy)) {
      if (!Object.hasOwn(settings,updated)) settings[updated]=settings[legacy];
      delete settings[legacy];
    }
  }
  for (const [id,value] of Object.entries(settings)) {
    const rule = index.get(id);
    if (!rule || !['red','yellow','green'].includes(value?.severity) || !Number.isInteger(value.cost) || value.cost<1 || value.cost>20000)
      throw new TypeError('Invalid rule setting · '+id);
    if (value.severity!==rule.severity || value.cost!==rule.cost) profile[id] = {severity:value.severity,cost:value.cost};
  }
  return profile;
}

export function evaluateProfile(reference, overrides) {
  if (!overrides || !Object.keys(overrides).length) return reference;
  const result = {...reference,redCount:0,yellowCount:0,greenCount:0,redCost:0,yellowCost:0,greenCost:0};
  result.violations = reference.violations.map(v=>{
    const change = overrides[v.ruleId || v.code];
    const issue = change ? {...v,...change} : v;
    result[issue.severity+'Count']++;
    result[issue.severity+'Cost'] += issue.cost;
    return issue;
  });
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
