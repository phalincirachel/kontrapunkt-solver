import { getLang, severityInfo, translateDiagnosticDetail, translateLocation, translateRuleTitle, voiceName, formatSpelling } from './i18n.js';
import { timeBounds } from '../theory/meter.js';
import { spellPitch, analyzeInterval } from '../theory/key.js';

export function cleanDetail(detail, lang = getLang()) {
  return translateDiagnosticDetail(detail, lang)
    .replace(/Gerade Bewegung/g, 'Gleichgerichtete Bewegung').replace(/gerade Bewegung/g, 'gleichgerichtete Bewegung')
    .replace(/Schiefe Bewegung/g, 'Seitenbewegung').replace(/auf Takt-Eins/g, 'auf dem ersten Schlag')
    .replace(/Ganzton-PDD/g, 'Durchgangsdissonanz im Ganztonschritt').replace(/PDD/g, 'accented passing dissonance')
    .replace(/\s*\(§[^)]*\)/g, '').replace(/[, ]*§[\dA-Za-z./–-]+(?: Fn\. \d+)?/g, '')
    .replace(/^((Mezzo-?)?Sopran[o]?|Alto?|Bass|Tenor)(?:\s*\(SP[1-5]\))?\s*:\s*/i, '')
    .replace(/\s*\(\s*\)/g, '').trim();
}

export function issuePosition(piece, issue, lang = getLang()) {
  if (!piece.pickupSteps || issue.step == null || issue.step < 0) return translateLocation(issue, lang);
  const bar = Math.floor(issue.step / timeBounds(piece).bar);
  const label = bar ? (lang === 'de' ? 'Takt ' : 'Bar ') + bar : lang === 'de' ? 'Auftakt' : 'Pickup';
  return label + ' · ' + (lang === 'de' ? 'Schlag ' : 'Beat ') + issue.beat;
}

// A transition starts at the last sounding pair, even when one note began
// earlier than the other. Explicit endpoints take priority (especially §43).
export function issueOrigin(piece, issue) {
  if (!issue || issue.step == null) return null;
  if (issue.fromStep != null) return issue.fromStep;
  const {code, detail = '', voices, step} = issue;
  const pairMotion = ['G37_SIMILAR','Y39_ALL_SIM','Y40_PAR_3_6','Y46_DISS_MOTION',
    'R47_SIM_2ND','Y50_OVERLAP','R64_SUS_RES','R68_DNT_UNISON'].includes(code)
    || /Harmonischer Tritonuston|Bewegung in den Einklang|ohne Gegenbewegung|gleichgerichtete Sprünge|Vorzeitige Schlusswirkung/.test(detail);
  if (pairMotion && voices.length) {
    for (let s = step - 1; s >= 0; s--) {
      if (voices.every(id => piece.voices[id]?.atStep[s])) {
        return Math.max(...voices.map(id => piece.voices[id].atStep[s].span?.startStep ?? s));
      }
    }
  }
  if (code === 'R31_REPEAT_RED' && voices.length > 1) return step - 1;
  if (voices.length !== 1) return null;
  const voice = piece.voices[voices[0]];
  const index = voice?.atStep[step]?.noteIndex;
  if (index == null || !voice.notes) return null;
  if (code === 'R28_TRITONE' || code === 'Y28_TRITONE_LEN') {
    const start = [index-2,index-3].find(j => Math.abs(voice.notes[j]?.pitch - voice.notes[index].pitch) === 6);
    return voice.notes[start]?.startStep ?? null;
  }
  if (/^(R27_|R31_|Y26_|G26_|G25_|R25_|Y25_|Y24_)/.test(code)
      || /Tonwiederholung|löst sich nach Tonika|unmittelbar neben/.test(detail)) {
    if (/Sprungdichte/.test(detail)) return null;
    const count = /zwei (gleichgerichtete|aufeinanderfolgende)/i.test(detail) ? 2 : 1;
    return voice.notes[index-count]?.startStep ?? null;
  }
  return null;
}

export function issueNoteKeys(piece, issue, validation) {
  const keys = new Set();
  if (issue.step == null) return keys;
  const origin = issueOrigin(piece, issue);
  const {code, detail = ''} = issue;
  const chordCheck = !issue.voices.length && /^(Y58_|G58_)/.test(code);
  for (const id of chordCheck ? piece.activeVoiceIds : issue.voices) {
    const voice = piece.voices[id];
    const mark = step => {
      const index = voice?.atStep[step]?.noteIndex;
      if (index != null) keys.add(id + ':' + index);
    };
    mark(issue.step);
    if (origin != null) mark(origin);
    if (code === 'Y40_PAR_3_6' && issue.voices.length === 2) {
      // Four successive intervals, including sustained notes only once.
      let changes = 0;
      for (let s = issue.step - 1; s >= 0 && changes < 3; s--) {
        if (issue.voices.some(v => !piece.voices[v].atStep[s])) break;
        if (issue.voices.some(v => piece.voices[v].atStep[s].pitch !== piece.voices[v].atStep[s+1].pitch)) {
          mark(s);
          changes++;
        }
      }
    }
    if (issue.voices.length === 1 && voice?.notes) {
      const i = voice.atStep[issue.step]?.noteIndex;
      if (i == null) continue;
      const markOffset = offset => {
        const note = voice.notes[i + offset];
        if (note) mark(note.startStep);
      };
      const markRange = (first, last) => {
        for (let j = first; j <= last; j++) markOffset(j);
      };
      if (origin != null && issue.fromStep == null && voice.atStep[origin]?.noteIndex != null) {
        markRange(voice.atStep[origin].noteIndex - i, -1);
      }
      const steps = detail.match(/mehr als (\d+) (?:Schritte|Stufenbewegungen)/);
      if (steps) markRange(-Number(steps[1])-1, 0);
      const window = detail.match(/Sprünge in (\d+) Noten|Stagnation – (\d+)/);
      if (window) markRange(1 - Number(window[1] || window[2]), 0);
      const leaps = detail.match(/(\d+) Sprünge in Folge/);
      if (leaps) markRange(-Number(leaps[1]), 0);
      if (detail.includes('2-Ton-Motivwiederholung')) markRange(-2,1);
      const repeat = detail.match(/Wiederholung einer (\d+)-Ton-Gruppe/);
      if (repeat) markRange(-2 * Number(repeat[1]), Number(repeat[1])-1);
      if (issue.ruleId === 'R06_NCT.unresolved' || code === 'Y66_SP5_DOWNBEAT' || code === 'Y70_PDD' || code === 'Y61_DISSONANCE') markRange(-1,1);
      if (code === 'Y68_SP5_LENGTH') markRange(-1,2);
      if (code === 'Y63_SP5_RES') {
        const labels = validation?.nctMap?.get?.(id) ?? validation?.nctByVoice?.[id];
        markRange(0, (labels?.[i]?.resSpanIndex ?? i+1) - i);
      }
      if (code === 'Y21_SP5_QUAVERS') {
        const {bar} = timeBounds(piece);
        for (const note of voice.notes) {
          if (Math.floor(note.startStep/bar) !== Math.floor(issue.step/bar) || note.durationSteps * 2 !== piece.stepsPerQuarter) continue;
          markRange(note.index-i-1, note.index-i+1);
        }
      }
      if (code === 'Y23_SP5_REPEAT') {
        const {bar} = timeBounds(piece);
        for (const note of voice.notes) if (note.startStep >= issue.step-bar && note.startStep < issue.step+bar) mark(note.startStep);
      }
      if (issue.ruleId === 'R25_LEAP_RED.preparation') markOffset(-2);
      if (issue.ruleId === 'R25_LEAP_RED.resolution' || /ohne unmittelbare Gegenbewegung/.test(issue.detail)) markOffset(1);
      if (issue.code === 'G32_CLIMAX') {
        for (const note of voice.notes) if (note.pitch === voice.notes[i].pitch) mark(note.startStep);
      }
    }
  }
  return keys;
}

function describeIssue(piece, issue, origin, lang) {
  const de = lang === 'de';
  const tr = (german, english) => de ? german : english;
  const {code, detail = '', step, voices} = issue;
  if (code === 'G37_SIMILAR' && origin != null && voices.length === 2) {
    const [upper, lower] = voices.map(id => piece.voices[id].atStep);
    const rising = upper[step].pitch > upper[origin].pitch;
    const interval = s => analyzeInterval(lower[s].pitch, upper[s].pitch, {
      ...piece.keyCtx, pcToDegreeInfo: new Map(piece.keyCtx.pcToDegreeInfo),
    });
    const target = interval(step);
    const previous = interval(origin);
    const fifth = target.simpleGeneric === 5 && target.semiAbs % 12 === 7;
    const octave = target.semiAbs > 0 && target.semiAbs % 12 === 0;
    const hidden = fifth ? previous.simpleGeneric !== 5 : octave && previous.semiAbs % 12 !== 0;
    const name = target.semiAbs === 0 ? tr('Einklang','unison') : octave ? tr('Oktave','octave')
      : (de ? ['','Prime','Sekunde','Terz','Quarte','Quinte','Sexte','Septime']
            : ['','unison','second','third','fourth','fifth','sixth','seventh'])[target.simpleGeneric];
    const label = hidden ? (fifth ? tr('Verdeckte Quinte','Hidden fifth') : tr('Verdeckte Oktave','Hidden octave')) : name;
    return tr('Beide Außenstimmen ' + (rising ? 'steigen' : 'fallen') + ' zum ersten Schlag (' + label + '). Gegenbewegung würde die Stimmen deutlicher voneinander abheben',
      'Both outer voices ' + (rising ? 'rise' : 'fall') + ' into the downbeat (' + label + '). Contrary motion would make the two lines more distinct');
  }
  if (code === 'R44_HIDDEN_OUT' || code === 'Y44_UPBEAT_OUT') {
    const fifth = detail.includes('Quinte');
    const label = fifth ? tr('Verdeckte Quinte','Hidden fifth') : tr('Verdeckte Oktave','Hidden octave');
    if (detail.includes('Sprungbewegung')) return label + tr(
      ' – beide Stimmen springen in dieselbe Richtung. Keiner der Zieltöne gehört zum vorigen Akkord',
      ' – both voices leap in the same direction. Neither target note belongs to the previous chord');
    return label + tr(' – die Außenstimmen gehen beim Akkordwechsel in dieselbe Richtung',
      ' – the outer voices move in the same direction as the chord changes') +
      (code === 'R44_HIDDEN_OUT' ? tr(' und erreichen das Intervall auf dem ersten Schlag',' and reach the interval on the downbeat')
        : tr(' und erreichen das Intervall auf einer leichten Zählzeit',' and reach the interval on a weak beat'));
  }
  if (code === 'R47_SIM_2ND' || detail.includes('in eine vorbereitete große Sekunde')) {
    if (detail.includes('kleine Sekunde')) return tr(
      'Beide Stimmen bewegen sich in dieselbe Richtung und erreichen eine kleine Sekunde. Dieser Halbtonabstand ist bei gleichgerichteter Bewegung verboten',
      'Both voices move in the same direction into a minor second. Approaching this semitone clash by similar motion is prohibited');
    const prepared = code !== 'R47_SIM_2ND';
    return tr('Beide Stimmen erreichen die große Sekunde in derselben Bewegungsrichtung. ',
      'Both voices approach a major second in the same direction. ') + (prepared
      ? tr('Einer der Zieltöne klang bereits unmittelbar davor','One target pitch was already sounding immediately before')
      : tr('Keiner der beiden Zieltöne klang unmittelbar davor','Neither target pitch was sounding immediately before'));
  }
  if (code.includes('11_DISBAL')) {
    const length = detail.match(/über ([\d.]+) Viertel/);
    if (length) return tr('Eine Stimme liegt sehr hoch, eine andere gleichzeitig sehr tief. Diese weite Lage dauert ' + length[1] + ' Viertelschläge',
      'One voice lies very high while another lies very low. This wide spacing lasts ' + length[1] + ' quarter-note beats');
  }
  if (code === 'G11_EXTREME') return tr('Der Ton liegt am Rand des Stimmumfangs. In mittlerer Lage wäre er leichter zu singen',
    'This pitch is near the limit of the vocal range. A pitch in the middle register would be easier to sing');
  if (code === 'Y39_ALL_SIM') return tr('Beim Akkordwechsel steigen oder fallen alle Stimmen gemeinsam. Eine Gegenstimme könnte in die andere Richtung gehen',
    'All voices rise or fall together at the chord change. Try moving one voice in the opposite direction');
  if (code === 'Y50_OVERLAP' && detail.includes('Stimmkreuzung')) return tr(
    'Die Stimmen kreuzen sich, weil beide in dieselbe Richtung springen. Günstiger wäre ein Schritt in einer der Stimmen',
    'The voices cross as both leap in the same direction. Try moving one of them by step');
  if (code === 'Y50_OVERLAP') return tr('Stimmüberlappung – eine Stimme erreicht oder überschreitet die vorige Tonhöhe der anderen',
    'Voice overlap – one voice reaches or passes the previous pitch of the other');
  if (code === 'G50_CROSSING') return tr('Kurze Stimmkreuzung – die tiefere Stimme liegt vorübergehend über der höheren',
    'Brief voice crossing – the lower voice temporarily sounds above the higher voice');
  if (code === 'G32_CLIMAX') return tr('Die Stimme erreicht ihren höchsten Ton mehrfach. Ein einzelner Höhepunkt würde den Melodiebogen klarer gliedern',
    'The voice reaches its highest pitch more than once. A single high point would give the phrase a clearer shape');
  if (code === 'Y23_SP5_REPEAT') return tr('Zwei benachbarte Takte haben denselben Rhythmus. Andere Notenwerte im zweiten Takt würden die Linie beleben',
    'Two adjacent bars have the same rhythm. Varying the note lengths in the second bar would give the line more variety');
  if (code === 'R54_FOURTH') return tr('Die Quarte über dem Bass ist hier dissonant. Sie muss als harmoniefremder Ton regelgerecht geführt werden',
    'The fourth above the bass is dissonant here. It requires proper treatment as a non-chord tone');
  if (code === 'R65_SUS_CLASH') return tr('Während der Vorhalt noch klingt, nimmt eine andere Stimme seinen Auflösungston vorweg',
    'Another voice sounds the resolution note while the suspension is still sounding');
  if (code === 'Y06_LT_RES' && detail.includes('nach Tonika')) return tr('Der Leitton erreicht den Grundton der Tonika nicht im aufsteigenden Schritt',
    'The leading tone does not resolve up by step to the tonic');
  if (code === 'Y21_SP5_QUAVERS') return tr(
    'Achtel sollen paarweise auf einer leichten Zählzeit stehen. Auch der Schritt zum ersten und vom zweiten Achtel gehört zur Figur',
    'Eighth notes should come in pairs on a weak beat. Move by step into, through and out of the pair');
  if (code === 'R68_DNT_UNISON') return tr(
    'Nach der Doppelwechselnote kehrt die Stimme zum Ausgangston zurück und trifft dort eine andere Stimme im Einklang',
    'The double neighbor figure returns to its starting pitch in unison with another voice');
  if (code === 'Y68_SP5_LENGTH') return tr('Die Notenwerte der Doppelwechselnote oder Cambiata sind ungewöhnlich. Die beiden inneren Töne sollten höchstens eine Viertelnote dauern und nicht länger als die Rahmentöne sein',
    'The double neighbor or cambiata has unusual note lengths. Each inner note should last at most a quarter note and be no longer than either outer note');
  if (code === 'Y63_SP5_RES') return tr('Der Vorhalt löst sich auf einem kurzen oder mit Achteln verzierten Ton auf. Ein längerer Zielton würde die Auflösung deutlicher machen',
    'The suspension resolves to a short note or one decorated with eighth notes. A longer note would make the resolution clearer');
  if (code === 'R64_SUS_RES') {
    if (issue.ruleId === 'R64_SUS_RES.disturbed' || detail.includes('dissonant gestört')) {
      return tr('Bei der Vorhaltsauflösung setzt eine andere Stimme einen dissonanten harmoniefremden Ton dagegen und stört die Auflösung',
        'Another voice sounds a dissonant non-chord tone against the suspension resolution, preventing a clean release of tension');
    }
    return tr('Bei der Vorhaltsauflösung bewegen sich beide Stimmen in dieselbe Richtung und treffen sich im Einklang oder in der Oktave',
      'Both voices move in the same direction into a unison or octave as the suspension resolves');
  }
  if (code === 'R52_DOUBLING' && (issue.ruleId === 'R52_DOUBLING.nct' || detail.includes('harmoniefremden Tons'))) return tr(
    'Zwei Stimmen verdoppeln gleichzeitig denselben harmoniefremden Ton',
    'Two voices simultaneously double the same non-chord tone');
  if (code === 'Y66_HALF_NEIGHBOR') return tr(
    'Eine Halbe als Wechselnote: So lange darf ein harmoniefremder Ton nur im Durchgang klingen, also wenn die Stimme im Schritt in derselben Richtung weitergeht',
    'A half note as neighbor tone: a non-chord tone this long is only allowed in passing, when the line goes on by step in the same direction');
  if (code === 'Y17_DIVIDED') return tr(
    'Die Ganze teilt sich hier mit dem Akkordwechsel. Gewählt waren ganze Noten; kein passender Ton gehört zu beiden Akkorden',
    'The whole note divides here with the change of chord. Whole notes were chosen; no suitable tone belongs to both chords');
  if (issue.ruleId === 'Y31_SP1_REPEAT.single') return tr(
    'Der ganztaktige Ton wird wiederholt. Einmal in zehn Tönen ist das erlaubt',
    'This full-bar note is repeated. Once within ten notes is allowed');
  if (issue.ruleId === 'Y53_UNISON_4V.allowed') return tr(
    'Zwei Stimmen treffen sich am Taktanfang im Einklang. Hier ist das erlaubt, der Satz klingt für einen Moment aber dünner',
    'Two voices meet in a unison on the downbeat. That is allowed here, though the texture is thinner for a moment');
  if (issue.ruleId === 'Y53_UNISON_4V.oblique') return tr(
    'Die Stimme tritt im Schritt aus einer großen Sekunde in den Einklang. In schwierigen Fällen ist das erlaubt',
    'The voice steps from a major second into the unison. This is allowed in difficult cases');
  if (issue.ruleId === 'R52_DOUBLING.upper') return tr(
    'Zwei Oberstimmen singen den Leitton. Ab fünf Stimmen ist das erlaubt, solange er nicht im Bass liegt',
    'Two upper voices sound the leading tone. From five voices on this is allowed as long as it is not in the bass');
  if (code === 'R67_VERT_DISS') {
    if (issue.ruleId === 'R67_VERT_DISS.harsh_m2') return tr(
      'Ein harmoniefremder Ton bildet eine harte unvorbereitete kleine Sekunde (als Halbe oder durch Sprung erreicht) bzw. kleine Bass-None gegen einen Akkordton',
      'A non-chord tone creates a harsh unprepared minor second (half note or approached by leap) or minor ninth above the bass against a chord tone');
    if (issue.ruleId === 'R67_VERT_DISS.bass_nct') return tr(
      'Der harmoniefremde Basston dissoniert scharf (M7/m9/m2 als Halbe) oder ohne jeden konsonanten Halt gegen alle Oberstimmen',
      'The non-chord tone in the bass clashes harshly (half-note M7/m9/m2) or lacks consonant support against all upper voices');
    if (issue.ruleId === 'R67_VERT_DISS.cluster') return tr(
      'Mehrere gleichzeitige harmoniefremde Töne erzeugen eine harte Dissonanz (kleine Sekunde, große Septime, kleine None oder Bass-Tritonus)',
      'Simultaneous non-chord tones create a harsh clash (minor second, major seventh, minor ninth, or bass tritone)');
  }
  if (code === 'Y61_DISSONANCE') {
    if (issue.ruleId === 'Y61_DISSONANCE.parallel') return tr(
      'Auf eine Dissonanz folgt in gerader Bewegung gleich die nächste. Dissonanzen sollten von Konsonanzen umgeben sein',
      'One dissonance moves straight on to another in similar motion. Dissonances should be surrounded by consonances');
    if (issue.ruleId === 'Y61_DISSONANCE.leap') return tr(
      'Die Dissonanz wird im Sprung erreicht. Im Vokalsatz der Renaissance kommt sie schrittweise (Durchgang) oder liegt vorbereitet (Vorhalt)',
      'The dissonance is reached by leap. In Renaissance vocal style it arrives by step (passing tone) or is prepared (suspension)');
    if (issue.ruleId === 'Y61_DISSONANCE.attack') return tr(
      'Zwei Stimmen setzen gleichzeitig neu an und bilden eine Dissonanz. Eine der beiden sollte liegen oder konsonant einsetzen',
      'Two voices strike a new dissonance together. One of them should be held or enter on a consonance');
    if (issue.ruleId === 'Y61_DISSONANCE.harsh') return tr(
      'Der Vorhalt liegt nur eine kleine Sekunde oder None von der anderen Stimme entfernt und klingt scharf',
      'The suspension lies only a minor second or ninth from the other voice and sounds harsh');
    return tr(
      'Die Dissonanz wird weder stufenweise als Durchgang oder Wechselnote weitergeführt noch als vorbereiteter Vorhalt stufenweise abwärts aufgelöst',
      'The dissonance neither moves on by step as a passing or neighbour tone nor resolves downward as a prepared suspension');
  }
  if (code === 'Y67_NCT_CLASH') {
    if (issue.ruleId === 'Y67_NCT_CLASH.bass') return tr(
      'Der harmoniefremde Basston dissoniert scharf oder ohne konsonanten Halt gegen die Oberstimmen',
      'The non-chord tone in the bass clashes harshly or lacks consonant support against the upper voices');
    if (issue.ruleId === 'Y67_NCT_CLASH.harsh') return tr(
      'Der harmoniefremde Ton reibt sich in einer scharfen kleinen Sekunde oder kleinen None an einem Akkordton',
      'The non-chord tone rubs against a chord tone in a harsh minor second or minor ninth');
    return tr(
      'Mehrere Stimmen bringen gleichzeitig harmoniefremde Töne und trüben die Harmonie',
      'Multiple voices sound non-chord tones at the same time, blurring the harmony');
  }
  if (code === 'R52_DOUBLING' && detail.includes('Leittonverdopplung')) return tr(
    'Beim Einsatz des Akkords singen mehrere Stimmen den Leitton. Er soll hier nur in einer Stimme erklingen',
    'More than one voice sounds the leading tone at the start of the chord. Only one voice should sing it here');
  if (code === 'G57_ENTRY') return tr('Die Stimme setzt mit der Terz des Anfangsakkords ein. Ohne Synkope sind Grundton oder Quinte üblicher',
    'This voice enters on the third of the opening chord. Without syncopation, the root or fifth is more usual');
  if (code === 'Y66_SP5_DOWNBEAT') return tr('Der Durchgangs- oder Wechselton fällt auf eine betonte Zählzeit. Auf einer unbetonten Zählzeit träte die Dissonanz weniger hervor',
    'The passing or neighbor tone falls on a strong beat. A weak beat would draw less attention to the dissonance');
  if (issue.ruleId === 'G58_FULL_TRIAD.fifth') return tr('Dem Dreiklang fehlt die Quinte. Das ist die unauffälligste Lücke; voller klänge er mit ihr',
    'The triad lacks its fifth. That is the least noticeable gap; it would sound fuller with it');
  if (code === 'G58_FULL_TRIAD' && detail.includes('ohne alle')) return tr('Der Dreiklang ist unvollständig. Grundton, Terz und Quinte zusammen würden die Harmonie deutlicher machen',
    'The triad is incomplete. Sounding the root, third and fifth together would make the harmony clearer');
  if (code === 'S_SOGGETTO') {
    const [de, en] = issue.suspended.startsWith('Y21') ? ['Der Rhythmus weicht von §21 ab', 'The rhythm departs from §21']
      : issue.suspended.startsWith('Y63') ? ['Die Vorhaltsauflösung ist kurz oder verziert (§63/§64)', 'The suspension resolves to a short or ornamented note (§63/§64)']
      : issue.suspended.startsWith('R32') ? ['Die Linie kreist auf wenigen Tönen (§32)', 'The line circles on a few notes (§32)'] : ['Der Ton wird wiederholt (§31)', 'The note is repeated (§31)'];
    return tr(`${de}. Für das Soggetto ist die Regel ausgesetzt: Alle Stimmen singen es Note für Note, und Josquin nimmt sich in seinen Soggetti dieselbe Freiheit`,
      `${en}. The rule is suspended for the soggetto: all voices sing it note for note, and Josquin takes the same liberty in his own`);
  }
  if (code === 'S_FICTA_LT') return tr(
    'Musica Ficta (erhöhter Kadenz-Leitton): historisch authentische Renaissance-Praxis, im streng diatonischen Modus (§4/§27) nicht vorgesehen',
    'Musica Ficta (raised cadential leading tone): authentic Renaissance practice, outside strictly diatonic church modes (§4/§27)');
  if (code === 'S_FICTA_PICARDY') return tr(
    'Picardische Terz im Schlussakkord: klangvoller Renaissance-/Barock-Schluss, im streng diatonischen Modus nicht vorgesehen',
    'Picardy third in the final chord: resonant Renaissance/Baroque close, outside strictly diatonic church modes');
  if (code === 'S_V7_CADENCE') return tr(
    'Dominantseptakkord (V7) in der Kadenz: harmonische Erweiterung (Barock / Artinfuser §8), im strengen 16.-Jh.-Palestrinastil nicht zulässig',
    'Dominant seventh chord (V7) at cadence: expanded Baroque/Artinfuser harmony (§8), not permitted in strict 16th-century Palestrina style');
  if (code === 'S_BROKEN_TRIAD') return tr(
    'Gleichgerichtete Dreiklangsbrechung: tonal/instrumental gut möglich, im strengen Vokalstil (Palestrina/Jeppesen) gemieden',
    'Unidirectional broken triad: idiomatic in later tonal writing, avoided in strict 16th-century vocal counterpoint (Jeppesen)');
  if (code === 'S_JEPP_Q_UPLEAP') return tr(
    'Aufwärtssprung aus betonter Viertelnote: im freien/späteren Satz möglich, nach Jeppesens strengem Viertelnotengesetz gemieden',
    'Upward leap from an accented quarter note: allowed in freer/later styles, avoided under Jeppesen\'s strict Palestrina quarter-note law');
  if (code === 'S_DIATONIC_CROSS') return tr(
    'Diatonischer Querstand (Mi contra Fa) zwischen den Außenstimmen: harmonisch farbig, im strengen Palestrinasatz (Morley/Zarlino) gemieden',
    'Diatonic cross-relation (mi contra fa) between outer voices: harmonically expressive, avoided in strict Palestrina style (Morley/Zarlino)');
  if (code === 'R06_NCT' && detail.includes('nicht regelkonform')) return tr(
    'Der Ton gehört nicht zum Akkord. Seine Vorbereitung oder Auflösung entspricht keiner zulässigen Figur',
    'This note lies outside the chord. Its approach or resolution does not fit an allowed non-chord figure');
  const text = cleanDetail(detail, lang) || translateRuleTitle(code, issue.title, lang);
  const expanded = {
    Y24_STEPS: ['Ein Richtungswechsel oder Sprung kann die Schrittfolge gliedern','A change of direction or a leap can break up the run'],
    Y40_PAR_3_6: ['Gegenbewegung oder ein liegen bleibender Ton unterbricht die Folge','Contrary motion or a held note can break the sequence'],
    Y26_BAR_LEAP: ['Vor dem Sprung sollte die Linie in die Gegenrichtung führen','Approach the leap from the opposite direction'],
    G26_OPEN_LEAP: ['Ein Schritt oder kleiner Sprung (Terz/Quarte) eröffnet die Linie ruhiger','A step or smaller leap (3rd/4th) opens the line more smoothly'],
    Y52_TRITONE_DBL: ['Verdopple möglichst einen anderen Akkordton','Try doubling a different chord tone'],
    Y17_SYNC_BREAK: ['Die Überbindung über den Taktstrich entfällt','The tie across the barline is missing'],
    R28_TRITONE: ['Anfangs- und Zielton liegen sechs Halbtöne auseinander','The first and last pitches are six semitones apart'],
  }[code];
  return expanded ? text.replace(/\.$/, '') + '. ' + tr(...expanded) : text;
}

export function issueText(piece, issue, lang = getLang()) {
  const pitchAt = (id, step) => {
    const active = piece.voices[id]?.atStep[step];
    return active ? formatSpelling(active.span.spelling || spellPitch(active.pitch, {
      ...piece.keyCtx, pcToDegreeInfo: new Map(piece.keyCtx.pcToDegreeInfo),
    }), lang) : '';
  };
  const names = step => issue.voices.map(id=>pitchAt(id,step)).filter(Boolean).join('–');
  const origin = issueOrigin(piece, issue);
  const before = origin != null && names(origin);
  const now = names(issue.step);
  const detail = describeIssue(piece, issue, origin, lang).replace(/\.$/, '');
  if (before && now && before !== now && !/\([^)]*→/.test(detail)) {
    if (issue.code === 'R42_PAR_5_8' && /parallelen/i.test(issue.detail)) {
      const fifth = issue.detail.includes('Quint');
      const kind = lang === 'de' ? (fifth ? 'Zwei reine Quinten in Folge' : 'Aufeinanderfolgende Oktaven oder Einklänge')
        : (fifth ? 'Consecutive perfect fifths' : 'Consecutive octaves or unisons');
      const [a,b] = issue.voices.map(id => piece.voices[id].atStep[issue.step].pitch - piece.voices[id].atStep[origin].pitch);
      const motion = a*b > 0 ? (lang === 'de' ? 'bei gleichgerichteter Bewegung' : 'in similar motion')
        : a*b < 0 ? (lang === 'de' ? 'bei Gegenbewegung' : 'in contrary motion') : '';
      return kind + (motion ? ' ' + motion : '') + ' · ' + before + ' → ' + now;
    }
    return detail + ' · ' + before + ' → ' + now;
  }
  return now && !detail.includes(now) ? detail + ' · ' + now : detail;
}

export function issueAbbr(issue, lang = getLang()) {
  if (issue.code === 'S_FICTA_LT' || issue.code === 'S_FICTA_PICARDY') return '♯';
  if (issue.code === 'S_V7_CADENCE') return 'V7';
  if (issue.code === 'S_BROKEN_TRIAD') return '/';
  if (issue.code === 'S_JEPP_Q_UPLEAP') return '↗\uFE0E♩';
  if (issue.code === 'S_DIATONIC_CROSS') return 'm/f';
  if (issue.code === 'S_SOGGETTO') return '§';
  if (issue.code === 'R42_PAR_5_8') return /Quint/i.test(issue.detail) ? '5∥' : '8∥';
  const n = Number(issue.code.slice(1,3));
  if (n === 11) return '↕\uFE0E';
  if (n >= 17 && n <= 23) return '♩';
  if (n >= 24 && n <= 28) return '↗\uFE0E';
  if (n === 31 || n === 32) return '↻';
  if (n >= 37 && n <= 45) return '↑↑';
  if (n === 50) return '×';
  if (n === 53) return '1';
  if (n === 54) return '4';
  if (n === 55) return 'TT';
  if (n >= 56 && n <= 60 || n === 8) return lang === 'de' ? 'Akk' : 'Ch';
  if (n >= 61 && n <= 65) return lang === 'de' ? 'Vh' : 'Sus';
  return '!';
}

let popup, anchor, pinned, timer, events;
export function closeIssuePopup() {
  clearTimeout(timer);
  events?.abort();
  popup?.remove();
  anchor?.setAttribute('aria-expanded','false');
  anchor = popup = null;
  pinned = false;
}

export function bindIssueMarker(node, piece, issues, select, openRule, highlight) {
  const lang = getLang(), de = lang === 'de';
  const heading = issue => [severityInfo(issue.severity,lang).label, issuePosition(piece,issue,lang),
    issue.voices.map(id=>voiceName(id,lang)).join(' / ')].filter(Boolean).join(' · ');
  const leave = () => {
    if (!pinned && anchor === node) timer = setTimeout(closeIssuePopup, 220);
  };
  const show = () => {
    clearTimeout(timer);
    if (anchor === node) return;
    closeIssuePopup();
    events = new AbortController();
    anchor = node;
    highlight?.(issues[0]);
    events.signal.addEventListener('abort', () => highlight?.(null), {once:true});
    node.setAttribute('aria-expanded','true');
    popup = document.createElement('aside');
    popup.className = 'issue-popover';
    popup.setAttribute('aria-label', de ? 'Regelhinweise' : 'Rule details');
    for (const issue of issues) {
      const article = document.createElement('article');
      article.onpointerenter = article.onfocusin = () => highlight?.(issue);
      const head = document.createElement('strong');
      head.className = 'severity-' + issue.severity;
      head.textContent = heading(issue);
      const detail = document.createElement('p');
      detail.textContent = issueText(piece,issue,lang);
      article.append(head, detail);
      for (const [label,action] of [[de?'Zur Liste':'Show in list',select],[de?'Zur Regel':'Show rule',issue.severity === 'strict' ? null : openRule]]) {
        if (!action) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-sm';
        button.textContent = label;
        button.onclick = () => { closeIssuePopup(); action(issue); };
        article.append(button);
      }
      popup.append(article);
    }
    document.body.append(popup);
    popup.onpointerenter = () => clearTimeout(timer);
    popup.onpointerleave = leave;
    const rect = node.getBoundingClientRect();
    const h = popup.offsetHeight;
    popup.style.left = Math.max(8,Math.min(innerWidth-popup.offsetWidth-8,rect.left-16))+'px';
    popup.style.top = Math.max(8,Math.min(innerHeight-h-8,rect.bottom+h+12<innerHeight?rect.bottom+6:rect.top-h-6))+'px';
    const outside = e => { if (!popup.contains(e.target) && !node.contains(e.target)) closeIssuePopup(); };
    const opts = {signal:events.signal, capture:true};
    document.addEventListener('pointerdown',outside,opts);
    document.addEventListener('focusin',outside,opts);
    document.addEventListener('keydown',e=>{
      if (e.key==='Escape') {
        if (popup.contains(document.activeElement)) node.focus({preventScroll:true});
        closeIssuePopup();
      }
    },opts);
    window.addEventListener('resize',closeIssuePopup,opts);
    window.addEventListener('scroll',e=>{ if (!(e.target instanceof Node) || !popup.contains(e.target)) closeIssuePopup(); },opts);
  };
  node.setAttribute('role','button');
  node.setAttribute('tabindex','0');
  node.setAttribute('aria-expanded','false');
  node.setAttribute('aria-label',issues.map(issue=>heading(issue)+' · '+issueText(piece,issue,lang)).join('. '));
  node.addEventListener('pointerdown',e=>e.stopPropagation());
  node.addEventListener('pointerenter',e=>{ if (e.pointerType === 'mouse') show(); });
  node.addEventListener('pointerleave',leave);
  node.addEventListener('focus',show);
  node.addEventListener('keydown',e=>{
    e.stopPropagation();
    if (e.key==='Enter'||e.key===' '||(e.key==='Tab'&&!e.shiftKey&&anchor===node)) {
      e.preventDefault();
      show();
      pinned = true;
      popup.querySelector('button')?.focus({preventScroll:true});
    }
  });
  node.addEventListener('click',e=>{
    e.stopPropagation();
    if (anchor===node && pinned) closeIssuePopup();
    else { show(); pinned = true; }
  });
}
