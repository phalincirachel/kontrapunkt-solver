import { RULE_SOURCE } from './ruleSource.js';
import { getLang, translateRuleTitle } from './i18n.js';
import { action, choice, element, uiText } from './scoreControls.js';
import { PROFILE_RULES, normalizeProfile, profileRule } from '../validator/ruleProfile.js';

const tr = uiText;
const KEY = 'counterpoint.ruleProfile.1';
const chapters = [[1,'Grundlagen','Principles'],[16,'Rhythmus','Rhythm'],[24,'Melodik','Melody'],
  [37,'Zusammenklang','Voice interaction'],[56,'Harmonie','Harmony'],[61,'Harmoniefremde Töne','Non-chord tones']];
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
Seitenbewegung · Eine Stimme hält ihren Ton
Gerade Bewegung · Beide Stimmen gehen in dieselbe Richtung
Intervallketten · Terzen, Quarten und Sexten in Folge
Zielintervalle · Terz, Quarte oder Sexte in gerader Bewegung
Quint- und Oktavfolgen · C–G nach D–A ergibt zwei reine Quinten
Nachschlagende Quinten und Oktaven · Abstand und Taktposition
Verdeckte Quinten und Oktaven · Bewegung der Außenstimmen
Verdeckte Quinten und Oktaven · Beteiligung einer Innenstimme
Dissonanzfolgen · Sekunden, Septimen oder Nonen nacheinander
Gerade Bewegung · Ziel ist eine Sekunde, Septime oder None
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
const catalog = RULE_SOURCE.map((entry,i)=>({
  ...entry, de:summaries[i], chapter:chapters.filter(([first])=>first<=entry.number).at(-1),
  rules:PROFILE_RULES.filter(rule=>sections(rule.sec).has(entry.number)),
}));
// Explanations for the distinctions that are easy to miss in a single warning.
const examples = {
  25: ['C–G–F. Das F führt nach der Quinte sofort zurück. Der weitere schrittweise Ausgleich wird getrennt beurteilt.',
    'C–G–F reverses immediately after the fifth. Longer-term stepwise recovery is assessed separately.'],
  26: ['C | G im Bass. Ohne Vorgängerton fehlt die Vorbereitung. D–C | G hat die Gegenbewegung. Gleicher Akkordgrundton befreit vom Hinweis, außer bei I oder I⁶ nach I⁶₄. Zwischen I⁶₄ und V ist der Sprung erlaubt.',
    'C | G in the bass has no preceding preparation. D–C | G reverses direction. The same chord root exempts the leap except I or I⁶ to I⁶₄. A leap between I⁶₄ and V is allowed.'],
  32: ['C–E–D–E–C erreicht denselben Hochpunkt zweimal. Das zählt auch in der Oberstimme als grüner Hinweis. Ein Cantus ist davon ausgenommen.',
    'C–E–D–E–C reaches the same peak twice. This is green even in the top voice. A cantus is exempt.'],
  57: ['In C-Dur ist ein erstes E über der Tonika bei synkopiertem Einsatz möglich. Ohne Synkope ist es eine Ausnahme. Eine vorzeitige V–I-Kadenz wird unabhängig davon bewertet.',
    'In C major, an opening E over the tonic is allowed with syncopation. Without it this is an exception. Premature V–I cadences are assessed separately.'],
  67: ['Eine Halbe D ab Schlag 3 kann auf Schlag 4 mit einem neuen C eine Sekunde bilden. Entscheidend sind beide Stimmen, ihre Bewegung und die Art der Töne. Zwei gleichzeitig harmoniefremde Töne sind für sich kein pauschales Verbot.',
    'A half-note D from beat 3 can form a second with a new C on beat 4. Both voices, their motion and note types matter. Concurrent non-chord notes alone do not imply a violation.'],
};
function sourceText(body) {
  const box = element('div',null,'source-text');
  let table;
  for (const line of body.split('\n')) {
    if (!line || /^\|[- |]+$/.test(line)) continue;
    const clean = line.replace(/\*\*|`/g,'');
    if (line.startsWith('|')) {
      if (!table) { table=element('table',null,'rule-table'); box.append(table); }
      const row = table.insertRow();
      for (const cell of clean.split('|').slice(1,-1)) row.insertCell().textContent=cell.trim();
    } else {
      table=null;
      const p=element('p');
      p.style.marginLeft = (line.length-line.trimStart().length)*5+'px';
      for (const token of clean.replace(/^\s*- /,'').split(/(\[(?:RED|GREEN|YELLOW)[^\]]*\])/g)) {
        const color = /^\[(RED|GREEN|YELLOW)/.exec(token)?.[1];
        p.append(color?element('span',token.slice(1,-1),'sev-tag severity-'+color.toLowerCase()):token);
      }
      box.append(p);
    }
  }
  return box;
}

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
    search.placeholder=tr('Begriff oder §','Term or §');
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
    const color=choice(filters,tr('Stufe','Level'),[all,...colors,['changed',tr('Geändert','Changed')]],'');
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
    const info=element('p',tr('Nach Artinfuser Counterpoint Rules. Der Originaltext enthält Ausnahmen, Fußnoten und Tabellen. Regler gelten für die aufgeführten automatischen Prüfungen. Die Referenz bleibt erhalten.',
      'Based on Artinfuser Counterpoint Rules. The source includes exceptions, footnotes and tables. Controls apply to the listed automatic checks. The reference stays unchanged.'),'muted');
    dialog.replaceChildren(top,info,controls,filters,message,list);
    function control(rule) {
      const row=element('div',null,'score-fields weight-control');
      row.dataset.rule=rule.id;
      const name=lang==='de'?rule.title:rule.en || translateRuleTitle(rule.code,rule.title,lang);
      const caption=element('div',name);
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
        range.value=number.value=value.cost;
        if (count) impact.textContent=tr('Im Satz','In score')+' · '+count+' × '+value.cost+' = '+(count*value.cost)+' '+tr('Punkte','points');
        level.value=value.severity;
        row.className='score-fields weight-control severity-'+value.severity;
        row.dataset.changed=String(!!custom[rule.id]);
      }
      function set(cost) {
        const overrides=normalizeProfile({[rule.id]:{severity:level.value,cost}});
        if (overrides[rule.id]) custom[rule.id]=overrides[rule.id];
        else delete custom[rule.id];
        active=true;
        save();
        for (const other of list.querySelectorAll('[data-rule]')) other.sync();
      }
      level.onchange=()=>set(+range.value);
      range.oninput=()=>{ number.value=range.value; };
      range.onchange=()=>set(+range.value);
      number.oninput=()=>{ if (number.value && number.validity.valid) range.value=number.value; };
      number.onchange=()=>{if(number.value && number.validity.valid) set(+number.value); else sync();};
      row.append(action('↺',()=>{level.value=rule.severity;set(rule.cost);}));
      row.lastChild.title=tr('Regel zurücksetzen','Reset rule');
      row.sync=sync;
      sync();
      return row;
    }
    function render() {
      list.replaceChildren();
      let chapter;
      const query=search.value.toLowerCase().trim();
      const num=/^§?\d+$/.test(query) ? Number(query.replace('§','')) : 0;
      for (const section of catalog) {
        const {number,title,body,de,rules}=section;
        const text=[title,body,de,...(examples[number]??[]),...rules.flatMap(r=>[r.title,r.en??''])].join(' ').toLowerCase();
        if (num ? number!==num : !text.includes(query)) continue;
        if (species.value && !new RegExp('(?:species |sp|spezies )'+species.value+'\\b').test(text)) continue;
        const n=Number(voices.value);
        if (n && !new RegExp('(?:'+n+'|'+['','','two','three','four','five'][n]+')[- ](?:voices?|parts?|stimm)').test(text)) continue;
        const relevant = showHits.checked ? rules.filter(r=>counts.has(r.id)) : rules;
        const shown=relevant.filter(r=>!color.value || (color.value==='changed' ? custom[r.id] : (current()[r.id]||r).severity===color.value));
        if ((color.value || showHits.checked) && !shown.length) continue;
        if (chapter!==section.chapter) {
          chapter=section.chapter;
          list.append(element('h3',chapter[lang==='de'?1:2]));
        }
        const item=element('details');
        item.append(element('summary','§'+number+' · '+(lang==='de'?de:title)));
        if (examples[number]) item.append(element('p',examples[number][lang==='de'?0:1],'muted'));
        if (!rules.length) item.append(element('p',tr('Kein eigener Regler für diesen Abschnitt.','No separate control for this section.'),'muted'));
        for (const r of shown) item.append(control(r));
        const source=element('details',null,'source');
        source.append(element('summary',tr('Originaltext und Ausnahmen (Englisch)','Source and exceptions')));
        source.ontoggle=()=>{ if (source.open && source.children.length===1) source.append(sourceText(body)); };
        item.append(source);
        item.open=showHits.checked || !!query || !!color.value || !!target && shown.some(r=>r.id===target.id);
        list.append(item);
      }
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
