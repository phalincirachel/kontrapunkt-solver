import { getLang, translateRuleTitle } from './i18n.js';
import { action, choice, element, uiText } from './scoreControls.js';
import { PROFILE_RULES, normalizeProfile, profileRule } from '../validator/ruleProfile.js';

const tr = uiText;
const KEY = 'counterpoint.ruleProfile.1';
const chapters = [
  ['Einsatz, Rhythmus und Schluss','Entries, rhythm and endings',[18,22,17,20,21,23,19]],
  ['Melodiebogen und Sprünge','Melodic shape and leaps',[32,31,24,27,25,26,28]],
  ['Tonart und Stufen','Key and scale degrees',[35,34,36]],
  ['Stimmumfang und Lage','Vocal range and placement',[11,53,50,51]],
  ['Bewegung der Stimmen','Motion between parts',[37,39,38,42,44,45,43,40]],
  ['Intervalle und Dissonanzen','Intervals and dissonance',[54,55,48,46,47]],
  ['Akkordwechsel und Kadenz','Chord changes and cadences',[6,8,5,59,58,52,56,57]],
  ['Vorhalte und Auflösung','Suspensions and resolutions',[63,61,65,64,30]],
  ['Melodische Figuren','Melodic figures',[66,70,68,69,67]],
];
const english = `Counterpoint · How independent lines fit together
Strict writing · Vocal phrases and limits on changes of key
Cantus firmus · One sustained pitch per bar
Tonal setting · Major, melodic minor and modal scales
Joining voices · Chord tones at entries and changes of harmony
Chord membership · C, E and G belong to the C major triad
Intervals · The bass determines how a fourth functions
Triads and inversions · Special treatment of the dominant seventh
Non-chord tones · Identify them by their approach and resolution
Ensemble size · How many lines take part
Vocal range · Individual limits and extremes in different parts
Species · Note values relative to the cantus
Mixed writing · Giving each part its own species
Voice order · Placement and transposition of the cantus
Texture · Independent lines and imitation
Meter · Each cantus note fills a bar
Note values · Two half notes per bar in second species in 4/4
Entries · Initial rests and simultaneous attacks
Final note · Sustain it through the last bar
Combining species · Which rhythms fit together
Florid writing · Rhythmic patterns within a bar
Florid entries · Rests and ties in the opening bar
Variety · Avoid repeating the same rhythm bar after bar
Scales · Length and direction of stepwise passages
Leaps · Frequency, preparation and recovery
Across the barline · Preparing a leap into the next bar
Melodic intervals · Size and quality between successive notes
Wider spans · Tritones across several notes and large leaps
Preparation · Approaching suspensions and ornaments
Resolution · Where leading tones and dissonances move
Repeated pitches · A fresh attack or a tie
Contour · Motifs, repeated pitches and the melodic peak
Melodic minor · F♯–G♯–A ascending and A–G–F descending in A minor
Non-chord tones in minor · Raised sixth and natural seventh
Minor harmony · Variable scale degrees within chords
Cross relations · Two forms of a scale degree in close succession
Contrary motion · One part rises while the other falls
Oblique motion · One part holds while another moves
Similar motion · Both parts rise or both fall
Parallel intervals · Chains of thirds, fourths or sixths
Approaching a third, fourth or sixth in similar motion
Parallel fifths and octaves · C–G to D–A gives two perfect fifths
Intervening notes · Timing between fifths or octaves
Hidden fifths and octaves · Both outer parts move in the same direction
Hidden fifths and octaves involving an inner part
Successive dissonances · Seconds, sevenths and ninths
Approaching a second, seventh or ninth in similar motion
Dissonant entries · Intervals against sustained notes
Spacing · How far apart the voices lie
Crossing and overlap · When voices exchange registers
Crossing · How the voices enter and leave a crossing
Doubling · Leading tones, suspensions and notes of a tritone
Unisons · Beat placement and approach
Fourths · Above the bass or between upper parts
Tritones · Preparing and resolving both notes
Second inversion · The fifth of the triad lies in the bass
Cadential plan · Opening chord and final progression
Chord completeness · Which tones sound as the harmony changes
Harmonic rhythm · Holding or changing chords within a bar
Modulation · A temporary shift to a related key
Suspension · A tied note resolves downwards
Retardation · When the tied note may resolve upwards
Before the tie · Duration and consonance of the preparation
Resolving a suspension · Timing, embellishment and doubling
Anticipated resolution · When another part may sound the target pitch
Passing and neighbour notes · C–D–E or C–D–C over C major
Overlapping figures · Non-chord tones in different voices
Double neighbour · C–B–D–C around the chord tone C
Cambiata · C–B–G–A over A minor
Accented passing tone · Resolve within the same bar
Combined figures · Interpret the notes against the harmony`.split('\n');
const summaries = `Kontrapunkt · Wie sich eigenständige Linien zueinander bewegen
Strenger Satz · Kurze Vokallinien und Grenzen der Modulation
Cantus firmus · Ein vorgegebener Ton pro ganzem Takt
Tonarten · Dur, melodisch Moll und die fünf Kirchentonarten
Stimmen verbinden · Akkordtöne bei Einsatz und Harmoniewechsel
Akkordtöne · Im C-Dur-Dreiklang gehören C, E und G zum Akkord
Intervalle · Die Funktion einer Quarte hängt vom Bass ab
Akkorde · Dreiklänge, Umkehrungen und der besondere Fall V7
Harmoniefremde Töne · Einordnung nach Bewegung und Auflösung
Stimmenzahl · Umfang der Satzaufgabe
Stimmumfang · Grenztöne und gleichzeitig hohe und tiefe Register
Spezies · Verhältnis der Notenwerte zum Cantus
Gemischter Satz · Verschiedene Spezies in einer Aufgabe
Stimmfolge · Lage des Cantus und Transposition
Satzaufgaben · Selbstständige Linien und Imitation
Taktart · Ein Cantuston füllt jeweils einen ganzen Takt
Notenwerte · In 4/4 etwa zwei Halbe in Spezies 2
Einsatz · Anfangspause und gleichzeitiger Beginn mehrerer Stimmen
Schluss · Der letzte Ton soll den Takt ausfüllen
Mischung · Welche Spezies zusammenpassen
Floride Rhythmen · Zulässige Notenfolgen je Takt
Florider Einsatz · Mögliche Pausen und Bindungen im ersten Takt
Rhythmuswechsel · Gleichförmige Taktfolgen vermeiden
Schrittbewegung · Länge und Richtung zusammenhängender Schritte
Sprünge · Häufigkeit, Vorbereitung und Ausgleich
Taktstrich · Wie ein Sprung über die Taktgrenze vorbereitet wird
Melodische Intervalle · Größe und Qualität zweier aufeinanderfolgender Töne
Intervallrahmen · Tritonus über mehrere Töne und große Sprünge
Vorbereitung · Anschluss an Vorhalte und Verzierungen
Auflösung · Wohin Leittöne und Dissonanzen führen
Tonwiederholung · Unterschied zwischen neuem Einsatz und Bindung
Melodieverlauf · Motiv, Tonhäufung, Stagnation und Hochpunkt
Melodisch Moll · In a-Moll aufwärts Fis–Gis–A, abwärts A–G–F
Harmoniefremde Stufen · Erhöhte VI und natürliche VII
Akkorde in Moll · Führung der veränderlichen Stufen
Querstand · Verschiedene Formen derselben Stufe in enger Folge
Gegenbewegung · Eine Stimme steigt, die andere fällt
Seitenbewegung · Eine Stimme hält ihren Ton, während die andere steigt oder fällt
Gleichgerichtete Bewegung · Beide Stimmen steigen oder beide fallen
Intervallketten · Terzen, Quarten und Sexten in Folge
Zielintervalle · Terz, Quarte oder Sexte bei gleichgerichteter Bewegung
Quint- und Oktavfolgen · C–G nach D–A ergibt zwei reine Quinten
Nachschlagende Quinten und Oktaven · Abstand und Taktposition
Verdeckte Quinten und Oktaven · Beide Außenstimmen steigen oder fallen zum Zielintervall
Verdeckte Quinten und Oktaven · Beteiligung einer Innenstimme
Dissonanzfolgen · Sekunden, Septimen oder Nonen nacheinander
Gleichgerichtete Bewegung · Ziel ist eine Sekunde, Septime oder None
Einsatzdissonanz · Abstand zu bereits klingenden Stimmen
Abstand · Entfernung der Stimmen voneinander
Kreuzung und Überlappung · Stimmen vertauschen ihre Lage
Stimmkreuzung · Vorbereitung und Fortsetzung
Verdopplung · Leitton, Vorhalt und Tritonustöne
Einklang · Taktposition und Art der Annäherung
Quarte · Unterschied zwischen Oberstimmen und Bass
Harmonischer Tritonus · Vorbereitung und Auflösung der beteiligten Töne
Quartsextakkord · Die Quinte des Dreiklangs liegt im Bass
Pflichtharmonien · Anfang, vorletzter Akkord und Schluss
Vollständigkeit · Welche Akkordtöne beim Wechsel erklingen
Harmonischer Rhythmus · Wiederholung und Wechsel innerhalb eines Takts
Modulation · Vorübergehender Wechsel in eine verwandte Tonart
Vorhalt abwärts · Ein gebundener Ton löst sich nach unten auf
Vorhalt aufwärts · Bedingungen für den aufsteigenden Schritt
Vorhaltsvorbereitung · Klang und Dauer vor der Bindung
Vorhaltsauflösung · Zeitpunkt, Verzierung und Verdopplung
Vorhalt und Zielton · Wann beide gleichzeitig erklingen dürfen
Durchgang und Wechselnote · C–D–E oder C–D–C über C-Dur
Zusammenklang · Harmoniefremde Töne in mehreren Stimmen
Doppelwechselnote · C–H–D–C um den Akkordton C
Cambiata · C–H–G–A über a-Moll
Betonter Durchgang · Sofortige Auflösung im selben Takt
Mehrere Figuren · Die Harmonie entscheidet über die Deutung`.split('\n');

function sections(sec) {
  const values = new Set();
  for (const [,a,b] of sec.matchAll(/§(\d+)(?:[-–]§?(\d+))?/g)) {
    for (let i=Number(a);i<=Number(b || a);i++) values.add(i);
  }
  return values;
}
const speciesTopics = {
  1:[17,18,24,25,32,52,70], 2:[17,18,20,24,25,27,32,61,70],
  3:[17,20,24,32], 4:[17,19,20,25,32,61,63,64,65],
  5:[17,18,21,22,23,25,32],
};
const voiceTopics = {
  2:[18,31,40,45,50,54,55,58,65], 3:[17,20,31,36,39,42,44,47,50,55,58,65],
  4:[8,20,43,50,53,57,65], 5:[18,23,32,43,45,50,52,53],
};
const catalog = chapters.flatMap(chapter=>chapter[2].map(number=>({
  number, chapter, de:summaries[number-1], title:english[number-1],
  rules:PROFILE_RULES.filter(rule=>sections(rule.sec).has(number)),
}))).filter(entry=>entry.rules.length>0);
// Explanations for the distinctions that are easy to miss in a single warning.
const examples = {
  25: ['C–G–F. Das F führt nach der Quinte sofort zurück. Der weitere schrittweise Ausgleich wird getrennt beurteilt.',
    'C–G–F reverses immediately after the fifth. Longer-term stepwise recovery is assessed separately.'],
  26: ['C | G im Bass. Ohne Vorgängerton fehlt die Vorbereitung. D–C | G hat die Gegenbewegung. Gleicher Akkordgrundton befreit vom Hinweis, außer bei I oder I⁶ nach I⁶₄. Zwischen I⁶₄ und V ist der Sprung erlaubt.',
    'C | G in the bass has no preceding preparation. D–C | G reverses direction. The same chord root exempts the leap except I or I⁶ to I⁶₄. A leap between I⁶₄ and V is allowed.'],
  32: ['C–E–D–E–C erreicht denselben Hochpunkt zweimal. Das zählt auch in der Oberstimme als grüner Hinweis. Ein Cantus ist davon ausgenommen.',
    'C–E–D–E–C reaches the same peak twice. This is green even in the top voice. A cantus is exempt.'],
  37: ['Geht der Bass von E nach F und der Sopran von G nach A, steigen beide Stimmen. Das Ziel ist eine Terz über F. Bei Gegenbewegung würde eine Stimme steigen und die andere fallen.',
    'If the bass moves from E to F and the soprano from G to A, both rise to a third above F. In contrary motion one voice rises while the other falls.'],
  38: ['Bleibt der Bass auf C, während die Oberstimme von E nach F geht, bewegt sich nur eine Stimme. Das nennt man Seitenbewegung.',
    'When the bass holds C while the upper voice moves from E to F, only one voice moves. This is oblique motion.'],
  42: ['C–G und danach D–A ergeben zwei reine Quinten. Beide Stimmen steigen um einen Ganzton und behalten dabei ihren Abstand.',
    'C–G followed by D–A gives two perfect fifths. Both voices rise by a whole step and keep the same spacing.'],
  43: ['Auch mit Zwischentönen können zwei Quinten oder Oktaven zu dicht aufeinanderfolgen. Entscheidend sind der zeitliche Abstand und die Zählzeiten der beiden Intervalle.',
    'Two fifths or octaves can be too close even with intervening notes. Check how far apart the intervals fall and which beats they occupy.'],
  44: ['Steigt der Bass von C nach D und der Sopran von E nach A, wird aus einer Terz eine reine Quinte. Diese Quinte heißt verdeckt, weil beide Stimmen sie aus derselben Richtung erreichen. Beim Akkordwechsel wiegt sie auf dem ersten Schlag besonders schwer.',
    'When the bass rises from C to D and the soprano from E to A, a third opens into a perfect fifth. This is a hidden fifth because both voices approach it in the same direction. It is especially exposed on the downbeat at a chord change.'],
  45: ['Ist eine Innenstimme beteiligt, darf eine Stimme die Quinte oder Oktave schrittweise erreichen. Springen beide, ist es günstig, wenn einer der Zieltöne schon zum vorigen Akkord gehört.',
    'When an inner voice is involved, one voice may approach the fifth or octave by step. If both leap, it helps if one target note belongs to the preceding chord.'],
  50: ['Bei einer Kreuzung klingt der Alt über dem Sopran. Bei einer Überlappung kann der Alt unter dem Sopran bleiben und dennoch dessen vorigen Ton erreichen oder überschreiten.',
    'In a crossing the alto sounds above the soprano. In an overlap the alto can stay below the soprano while reaching or passing the soprano’s previous pitch.'],
  53: ['Beim Einklang treffen sich zwei Stimmen auf genau derselben Tonhöhe. Für die Beurteilung zählt auch, ob beide Stimmen dorthin gehen oder eine ihren Ton hält.',
    'Two voices in unison sound the very same pitch. The approach matters too. Both voices may move, or one may hold its note.'],
  57: ['In C-Dur ist ein erstes E über der Tonika bei synkopiertem Einsatz möglich. Ohne Synkope ist es eine Ausnahme. Eine vorzeitige V–I-Kadenz wird unabhängig davon bewertet.',
    'In C major, an opening E over the tonic is allowed with syncopation. Without it this is an exception. Premature V–I cadences are assessed separately.'],
  67: ['Eine Halbe D ab Schlag 3 kann auf Schlag 4 mit einem neuen C eine Sekunde bilden. Entscheidend sind beide Stimmen, ihre Bewegung und die Art der Töne. Zwei gleichzeitig harmoniefremde Töne sind für sich kein pauschales Verbot.',
    'A half-note D from beat 3 can form a second with a new C on beat 4. Both voices, their motion and note types matter. Concurrent non-chord notes alone do not imply a violation.'],
};
export function initRuleMenu(onChange, saveFile, getReference = () => null) {
  const dialog=document.getElementById('ruleDialog');
  let custom={}, active=false;
  try {
    const saved=JSON.parse(localStorage.getItem(KEY));
    if (saved) {custom=normalizeProfile(saved.rules); active=Boolean(saved.active);}
  } catch { /* Local storage may be unavailable for file URLs. */ }
  const button=document.getElementById('ruleMenuBtn');
  const current=()=>active?custom:{};
  const label=()=>active?tr('Persönlich','Custom'):tr('Standard','Default');
  const localize=()=>{ button.textContent=tr('Regeln','Rules')+(active?' · '+label():''); };
  function open(issue) {
    const lang=getLang();
    const target=issue && profileRule(issue);
    const top=element('div',null,'rule-menu-head');
    const title=element('h2',tr('Regeln','Rules'));
    const controls=element('div',null,'score-fields');
    const filters=element('div',null,'score-fields');
    const list=element('section',null,'catalog');
    const message=element('p','','muted');
    const search=element('input');
    search.type='search';
    search.placeholder=tr('Regeln durchsuchen','Search rules');
    search.setAttribute('aria-label',search.placeholder);
    filters.append(search);
    const colors=[['red',tr('Rot','Red')],['yellow',tr('Gelb','Yellow')],['green',tr('Grün','Green')]];
    const all=['',tr('Alle','All')];
    const counts = new Map();
    for (const v of getReference()?.violations || []) {
      const id = v.ruleId || v.code;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    const showHits = element('input');
    showHits.type = 'checkbox';
    const onlyHits = element('label');
    onlyHits.append(showHits,tr(' Nur Befunde im Satz',' Only issues in score'));
    const color=choice(filters,tr('Stufe','Level'),[all,...colors,['off',tr('Ausgeschaltet','Disabled')],['changed',tr('Geändert','Changed')]],'');
    const species=choice(filters,tr('Spezies','Species'),[all,...[1,2,3,4,5].map(n=>[n,n])],'');
    const voices=choice(filters,tr('Stimmen','Voices'),[all,...[2,3,4,5].map(n=>[n,n])],'');
    if (getReference()) {
      filters.append(onlyHits);
      showHits.onchange=render;
    }
    const profile=choice(controls,tr('Profil','Profile'),[['0',tr('Standard','Default')],['1',tr('Persönlich','Custom')]],Number(active));
    const input=element('input');
    input.type='file'; input.accept='.json'; input.hidden=true;
    function save() {
      if (!Object.keys(custom).length) active=false;
      profile.value=String(Number(active));
      localize();
      try {localStorage.setItem(KEY,JSON.stringify({active,rules:custom}));}
      catch { message.textContent=tr('Profil nur für diese Sitzung aktiv.','Profile active for this session only.'); }
      onChange();
    }
    profile.onchange=()=>{active=profile.value==='1';save();render();};
    const reset=action(tr('Alles zurücksetzen','Reset all'),()=>{custom={};save();render();});
    input.onchange=async()=>{
      try {
        const file=JSON.parse(await input.files[0].text());
        if (file.version!==1) throw new Error(tr('Unbekannte Profilversion','Unknown profile version'));
        custom=normalizeProfile(file.rules);active=true;save();render();
      } catch(e) {message.textContent=e.message;}
      input.value='';
    };
    controls.append(reset,action(tr('Sichern','Save file'),()=>saveFile(JSON.stringify({version:1,rules:custom},null,2),'counterpoint-rules.json','application/json')),
      action(tr('Laden','Load file'),()=>input.click()),input);
    top.append(title,action(tr('Schließen','Close'),()=>dialog.close()));
    const info=element('footer',tr('Als fachliche Grundlage dienen unter anderem die Artinfuser Counterpoint Rules.',
      'References include Artinfuser Counterpoint Rules.'),'muted');
    dialog.replaceChildren(top,controls,filters,message,list,info);
    function control(rule) {
      const row=element('div',null,'score-fields weight-control');
      row.dataset.rule=rule.id;
      const germanTitle = {
        G37_SIMILAR:'Beide Außenstimmen steigen oder fallen gemeinsam zum ersten Schlag',
        Y44_UPBEAT_OUT:'Verdeckte Quinte oder Oktave auf leichter Zählzeit oder durch Sprünge mit Beteiligung einer Innenstimme',
        Y46_DISS_MOTION:'Sekunden, Septimen oder Nonen in Folge oder als Ziel gleichgerichteter Bewegung',
        R64_SUS_RES:'Beide Stimmen erreichen bei der Vorhaltsauflösung gleichgerichtet eine Oktave oder einen Einklang',
      }[rule.code] ?? rule.title;
      const name=lang==='de'?germanTitle.replace(/Gerade Bewegung/g,'Gleichgerichtete Bewegung')
        .replace(/gerade Bewegung/g,'gleichgerichtete Bewegung').replace(/gerader Bewegung/g,'gleichgerichteter Bewegung')
        .replace(/schiefe Annäherung/g,'Annäherung durch Seitenbewegung').replace(/auf Takt-Eins/g,'auf dem ersten Schlag'):rule.en || translateRuleTitle(rule.code,rule.title,lang);
      const cleanName=name.replace(/\s*\(§[^)]*\)/g,'');
      const toggleLabel=element('label',null,'rule-enable-toggle');
      const toggle=element('input');
      toggle.type='checkbox';
      toggle.setAttribute('aria-label',tr('Regel aktivieren · ','Enable rule · ')+cleanName);
      toggleLabel.title=tr('Regel ein- oder ausschalten','Enable or disable rule');
      toggleLabel.append(toggle);
      row.append(toggleLabel);
      const caption=element('div',cleanName);
      const original=element('small',tr('Standard','Default')+' · '+colors.find(([c])=>c===rule.severity)[1]+' · '+rule.cost);
      caption.append(original);
      const impact = element('small');
      const count = counts.get(rule.id);
      if (count) caption.append(impact);
      row.append(caption);
      const level=choice(row,tr('Stufe','Level'),colors,rule.severity);
      const range=element('input'),number=element('input');
      for (const [field,type] of [[range,'range'],[number,'number']]) {
        field.type=type; field.min=1; field.max=20000; field.step=1;
        field.setAttribute('aria-label',tr('Gewicht','Weight')+' · '+name);
        row.append(field);
      }
      function sync() {
        const value=current()[rule.id] || rule;
        const isOff=value.severity==='off';
        toggle.checked=!isOff;
        if (!isOff) {
          range.value=number.value=value.cost;
          level.value=value.severity;
        } else {
          range.value=number.value=rule.cost;
          level.value=rule.severity;
        }
        level.disabled=isOff;
        range.disabled=isOff;
        number.disabled=isOff;
        if (count) impact.textContent=isOff
          ? tr('Im Satz','In score')+' · '+count+' × ('+tr('ausgeschaltet','disabled')+')'
          : tr('Im Satz','In score')+' · '+count+' × '+value.cost+' = '+(count*value.cost)+' '+tr('Punkte','points');
        row.className='score-fields weight-control'+(isOff ? ' severity-off' : ' severity-'+value.severity);
        row.dataset.off=String(isOff);
        row.dataset.changed=String(!!custom[rule.id]);
      }
      function set(severity, cost) {
        const overrides=normalizeProfile({[rule.id]:severity==='off' ? {severity:'off',cost:0} : {severity,cost}});
        if (overrides[rule.id]) custom[rule.id]=overrides[rule.id];
        else delete custom[rule.id];
        active=true;
        save();
        for (const other of list.querySelectorAll('[data-rule]')) other.sync();
        syncSectionBadges();
      }
      toggle.onchange=()=>set(toggle.checked ? level.value : 'off', +range.value || rule.cost);
      level.onchange=()=>set(level.value, +range.value);
      range.oninput=()=>{ number.value=range.value; };
      range.onchange=()=>set(level.value, +range.value);
      number.oninput=()=>{ if (number.value && number.validity.valid) range.value=number.value; };
      number.onchange=()=>{if(number.value && number.validity.valid) set(level.value, +number.value); else sync();};
      row.append(action('↺',()=>{level.value=rule.severity;set(rule.severity,rule.cost);}));
      row.lastChild.title=tr('Regel zurücksetzen','Reset rule');
      row.sync=sync;
      sync();
      return row;
    }
    const sectionBadges = [];
    function syncSectionBadges() {
      const activeRules = current();
      for (const { badge, rules } of sectionBadges) {
        const offCount = rules.filter(r => activeRules[r.id]?.severity === 'off').length;
        badge.textContent = offCount ? ` · ${offCount} ${tr('aus','off')}` : '';
      }
    }
    function render() {
      list.replaceChildren();
      sectionBadges.length = 0;
      let chapter;
      const query=search.value.toLowerCase().trim();
      for (const section of catalog) {
        const {number,title,de,rules}=section;
        const text=[...section.chapter.slice(0,2),title,de,...(examples[number]??[]),...rules.flatMap(r=>[r.title,r.en??''])].join(' ').toLowerCase();
        if (!text.includes(query)) continue;
        if (species.value && !speciesTopics[species.value].includes(number) && !new RegExp('(?:species |sp|spezies )'+species.value+'\\b').test(text)) continue;
        const n=Number(voices.value);
        if (n && !voiceTopics[n].includes(number) && !new RegExp('(?:'+n+'|'+['','','two','three','four','five'][n]+')[- ](?:voices?|parts?|stimm)').test(text)) continue;
        const relevant = showHits.checked ? rules.filter(r=>counts.has(r.id)) : rules;
        const shown=relevant.filter(r=>!color.value || (color.value==='changed' ? custom[r.id] : (current()[r.id]||r).severity===color.value));
        if ((color.value || showHits.checked) && !shown.length) continue;
        if (chapter!==section.chapter) {
          chapter=section.chapter;
          list.append(element('h3',chapter[lang==='de'?0:1]));
        }
        const item=element('details');
        const summaryEl=element('summary',(lang==='de'?de:title));
        const offBadge=element('span','','rule-section-off');
        summaryEl.append(offBadge);
        sectionBadges.push({ badge: offBadge, rules });
        item.append(summaryEl);
        if (examples[number]) item.append(element('p',examples[number][lang==='de'?0:1],'muted'));
        for (const r of shown) item.append(control(r));
        item.open=showHits.checked || !!query || !!color.value || !!target && shown.some(r=>r.id===target.id);
        list.append(item);
      }
      syncSectionBadges();
      if (!list.childElementCount) list.append(element('p',tr('Keine Treffer','No matches')));
    }
    search.oninput=render;
    for (const select of [color,species,voices]) select.onchange=render;
    render();
    dialog.showModal();
    dialog.scrollTop=0;
    if (target) list.querySelector('[data-rule="'+target.id+'"]')?.scrollIntoView({block:'center'});
  }
  button.onclick=()=>open();
  localize();
  return {current,label,localize,open};
}
