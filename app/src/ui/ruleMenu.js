import { getLang, translateRuleTitle } from './i18n.js';
import { RULE_HELP_DE, TOPICS_DE } from './ruleHelpDe.js';
import { action, element, uiText } from './dom.js';
import { choice } from './scoreControls.js';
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
Stimmen verbinden · Welche Töne passen beim Akkordwechsel?
Akkordtöne · Woran erkenne ich einen harmoniefremden Ton?
Intervalle · Die Funktion einer Quarte hängt vom Bass ab
Akkorde · Welche Dreiklänge und Umkehrungen darf ich verwenden?
Harmoniefremde Töne · Einordnung nach Bewegung und Auflösung
Stimmenzahl · Umfang der Satzaufgabe
Stimmumfang · Wann überdeckt eine Stimme die andere?
Spezies · Verhältnis der Notenwerte zum Cantus
Gemischter Satz · Verschiedene Spezies in einer Aufgabe
Stimmfolge · Lage des Cantus und Transposition
Satzaufgaben · Selbstständige Linien und Imitation
Taktart · Ein Cantuston füllt jeweils einen ganzen Takt
Notenwerte · Wie hängen Spezies und Taktart zusammen?
Einsatz · Wann beginnt jede Stimme zu singen?
Schlusstakt · Wie lange soll der letzte Ton klingen?
Gemischte Spezies · Welche Rhythmen kann ich kombinieren?
Fünfte Spezies · Welche Rhythmen passen in einen Takt?
Fünfte Spezies · Wie kann die Stimme im ersten Takt einsetzen?
Rhythmuswechsel · Wann klingen zwei Takte zu ähnlich?
Schrittbewegung · Wie lange darf eine Melodie in Schritten weitergehen?
Sprünge · Wie bereite ich sie vor und gleiche sie aus?
Taktstrich · Wann darf ich zum ersten Schlag springen?
Melodische Intervalle · Welche Abstände sind zwischen zwei Tönen möglich?
Intervallrahmen · Was höre ich über mehrere Melodietöne hinweg?
Vorbereitung · Anschluss an Vorhalte und Verzierungen
Auflösung · Wann muss der Leitton zum Grundton gehen?
Tonwiederholung · Wann darf ich denselben Ton erneut anschlagen?
Melodiebogen · Wie vermeide ich Wiederholungen und Stillstand?
Melodisch Moll · In a-Moll aufwärts Fis–Gis–A, abwärts A–G–F
Melodisch Moll · Welche Stufen passen als Durchgang oder Wechselnote?
Melodisch Moll · Wie führe ich die sechste und siebte Stufe als Akkordtöne?
Querstand · Wie weit müssen zwei Formen derselben Tonstufe auseinanderliegen?
Gegenbewegung · Was bewirkt es, wenn eine Stimme steigt und die andere fällt?
Seitenbewegung · Wann kann eine Stimme ihren Ton halten?
Gleichgerichtete Bewegung · Dürfen alle Stimmen gemeinsam steigen oder fallen?
Intervallketten · Wie viele Terzen, Quarten oder Sexten dürfen aufeinanderfolgen?
Zielintervalle · Terz, Quarte oder Sexte bei gleichgerichteter Bewegung
Quinten und Oktaven · Welche direkten Folgen muss ich vermeiden?
Nachschlagende Quinten und Oktaven · Wann reicht der Abstand trotz Zwischentönen nicht aus?
Verdeckte Quinten und Oktaven · Wie erreichen die Außenstimmen das Zielintervall?
Verdeckte Quinten und Oktaven · Was ändert sich bei einer Innenstimme?
Dissonanzfolgen · Wann dürfen Sekunden, Septimen oder Nonen aufeinanderfolgen?
Annäherung an eine Dissonanz · Dürfen beide Stimmen in dieselbe Richtung gehen?
Einsatzdissonanz · Welche Abstände zu den klingenden Stimmen sind möglich?
Abstand · Entfernung der Stimmen voneinander
Stimmenlage · Was unterscheidet eine Kreuzung von einer Überlappung?
Stimmkreuzung · Wie können die Stimmen ihre Lage tauschen?
Verdopplung · Welche Töne sollte nur eine Stimme singen?
Einklang · Wann dürfen zwei Stimmen dieselbe Tonhöhe erreichen?
Quarte · Warum spielt die Lage des Basses eine Rolle?
Harmonischer Tritonus · Wann darf er erklingen und wie löst er sich auf?
Quartsextakkord · Wann darf die Quinte im Bass liegen?
Kadenz · Welche Akkorde geben Anfang und Schluss Halt?
Vollständigkeit · Welche Töne brauche ich am Akkordbeginn?
Harmonischer Rhythmus · Wie oft sollte der Akkord wechseln?
Modulation · Vorübergehender Wechsel in eine verwandte Tonart
Vorhalt · Wie entsteht die Spannung und wohin führt sie?
Vorhalt aufwärts · Bedingungen für den aufsteigenden Schritt
Vorbereitung · Wie lange muss der Ton vor dem Vorhalt klingen?
Auflösung · Wie gelangt der Vorhalt zum Zielton?
Vorhalt und Zielton · Wann dürfen beide gleichzeitig erklingen?
Durchgang und Wechselnote · Woran erkenne ich den Unterschied?
Zusammenklang · Was geschieht, wenn mehrere Stimmen gleichzeitig fremde Töne singen?
Doppelwechselnote · Wie umspiele ich einen Ton von beiden Seiten?
Cambiata · Wo liegt der Terzsprung in dieser Figur?
Betonter Durchgang · Wann ist eine Dissonanz auf dem ersten Schlag möglich?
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
  25: 'C–G–F reverses immediately after the fifth. Longer-term stepwise recovery is assessed separately.',
  26: 'C | G in the bass has no preceding preparation. D–C | G reverses direction. The same chord root exempts the leap except I or I⁶ to I⁶₄. A leap between I⁶₄ and V is allowed.',
  32: 'C–E–D–E–C reaches the same peak twice. This is green even in the top voice. A cantus is exempt.',
  37: 'If the bass moves from E to F and the soprano from G to A, both rise to a third above F. In contrary motion one voice rises while the other falls.',
  38: 'When the bass holds C while the upper voice moves from E to F, only one voice moves. This is oblique motion.',
  42: 'C–G followed by D–A gives two perfect fifths. Both voices rise by a whole step and keep the same spacing.',
  43: 'Two fifths or octaves can be too close even with intervening notes. Check how far apart the intervals fall and which beats they occupy.',
  44: 'When the bass rises from C to D and the soprano from E to A, a third opens into a perfect fifth. This is a hidden fifth because both voices approach it in the same direction. It is especially exposed on the downbeat at a chord change.',
  45: 'When an inner voice is involved, one voice may approach the fifth or octave by step. If both leap, it helps if one target note belongs to the preceding chord.',
  50: 'In a crossing the alto sounds above the soprano. In an overlap the alto can stay below the soprano while reaching or passing the soprano’s previous pitch.',
  53: 'Two voices in unison sound the very same pitch. The approach matters too. Both voices may move, or one may hold its note.',
  57: 'In C major, an opening E over the tonic is allowed with syncopation. Without it this is an exception. Premature V–I cadences are assessed separately.',
  67: 'A half-note D from beat 3 can form a second with a new C on beat 4. Both voices, their motion and note types matter. Concurrent non-chord notes alone do not imply a violation.',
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
    dialog.replaceChildren(top,controls,filters,message,list);
    function control(rule, sectionNumber) {
      const row=element('div',null,'score-fields weight-control');
      row.dataset.rule=rule.id;
      const help = lang === 'de' ? RULE_HELP_DE[rule.id] : null;
      const name = lang === 'de' ? help?.title ?? rule.title : rule.en || translateRuleTitle(rule.code,rule.title,lang);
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
      const resetRuleBtn = action('', () => { level.value = rule.severity; set(rule.severity, rule.cost); });
      resetRuleBtn.classList.add('icon-action-btn');
      resetRuleBtn.innerHTML = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
      resetRuleBtn.title = tr('Regel zurücksetzen', 'Reset rule');
      resetRuleBtn.setAttribute('aria-label', resetRuleBtn.title);
      row.append(resetRuleBtn);
      if (help) {
        const explanation = element('p', help.text, 'rule-explanation');
        explanation.id = 'rule-help-' + rule.id + '-' + sectionNumber;
        toggle.setAttribute('aria-describedby', explanation.id);
        row.append(explanation);
      }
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
        const intro = lang === 'de' ? TOPICS_DE[number] : examples[number];
        const text=[...section.chapter.slice(0,2),title,de,intro,...rules.flatMap(r=>[r.title,r.en??''])].join(' ').toLowerCase();
        const matches = text.includes(query) ? rules : rules.filter(r => {
          const help = RULE_HELP_DE[r.id];
          return lang === 'de' && help && (help.title+' '+help.text).toLowerCase().includes(query);
        });
        if (!matches.length) continue;
        if (species.value && !speciesTopics[species.value].includes(number) && !new RegExp('(?:species |sp|spezies )'+species.value+'\\b').test(text)) continue;
        const n=Number(voices.value);
        if (n && !voiceTopics[n].includes(number) && !new RegExp('(?:'+n+'|'+['','','two','three','four','five'][n]+')[- ](?:voices?|parts?|stimm)').test(text)) continue;
        const relevant = showHits.checked ? matches.filter(r=>counts.has(r.id)) : matches;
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
        if (intro) item.append(element('p',intro,'rule-intro'));
        for (const r of shown) item.append(control(r,number));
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
