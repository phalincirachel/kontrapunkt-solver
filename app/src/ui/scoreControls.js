import { textureIssues } from '../solver/texture.js';
import { issuePosition } from './diagnostics.js';
import { formatSpelling, getLang, MODE_LABELS, TONIC_NAMES, voiceName, voiceRoleLabel } from './i18n.js';
import { buildKeyContext, mod12, spellPitch } from '../theory/key.js';
import { VOICE_IDS } from '../theory/constants.js';
import { barLabel, timeBounds } from '../theory/meter.js';
import { rebarScore, reviseScore, suggestChord } from '../theory/checkedScore.js';
import { lockSteps, intersects, lockWindow, toggleLock } from '../theory/locks.js';
import { changeHarmony, makeChord } from '../theory/harmonyEdit.js';

export function uiText(de,en) { return getLang()==='de' ? de : en; }
export function element(type, text, cls) {
  const node = document.createElement(type);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export function action(text, handler) {
  const button = element('button', text, 'btn-sm');
  button.type = 'button';
  button.onclick = handler;
  return button;
}
export function choice(parent, title, values, current) {
  const label = element('label', title);
  const select = element('select');
  for (const [value,name] of values) select.add(new Option(name,value));
  select.value = String(current);
  label.append(select);
  parent.append(label);
  return select;
}
const tr = uiText;

export function assignParts(result, parts, root, mode, pickup) {
  const p = pickup == null ? result.piece : rebarScore(result.piece,pickup);
  if (new Set(parts.map(x=>x.target)).size !== p.numVoices) throw new Error(tr('Jede Lage nur einmal wählen.', 'Use each voice slot once.'));
  if (parts.filter(x=>['melody','cantus'].includes(x.role)).length>1)
    throw new Error(tr('Höchstens eine Vorgabestimme wählen.', 'Select at most one given voice.'));
  const voices = Object.fromEntries(parts.map(({id,target,role})=>[target,{role,notes:p.voices[id].notes}]));
  const keyCtx = buildKeyContext(root,mode);
  // A new key changes the analysis of a chord, never its sounding pitches.
  const harmonies = p.harmonies.map(h=>{
    const c = h.chord;
    const deg = keyCtx.baseScalePcs.indexOf(c.rootPc);
    const closest = deg<0 ? keyCtx.baseScalePcs.findIndex(pc=>[1,11].includes(mod12(pc-c.rootPc))) : deg;
    return {...h,chord:makeChord(keyCtx,closest,c.quality,c.inversion,c.rootPc)};
  });
  const reanalyze = p.keyCtx.mode!==mode || p.keyCtx.root!==root || parts.some(c=>c.id!==c.target);
  const next = reviseScore(result,{...p,pickupSteps:p.pickupSteps,finalSteps:p.finalSteps,voices,activeVoiceIds:parts.map(x=>x.target),keyCtx,harmonies},undefined,reanalyze);
  next.uncertain = false;
  return next;
}

export function renderAssignments(result, apply) {
  const section = document.getElementById('scoreAssignments');
  const p = result.piece;
  const lang = getLang();
  const summary = element('summary', result.uncertain
    ? tr('Vorläufige Analyse · Stimmen, Tonart und Auftakt prüfen','Provisional analysis · Check parts, key and pickup')
    : tr('Stimmen, Spezies, Tonart und Auftakt prüfen','Check parts, species, key and pickup'));
  const box = element('div',null,'score-fields');
  const root = choice(box,tr('Grundton','Tonic'),TONIC_NAMES[lang].map((n,i)=>[i,n]),p.keyCtx.root);
  const mode = choice(box,tr('Modus','Mode'),Object.keys(MODE_LABELS).filter(m=>m!=='auto').map(m=>[m,MODE_LABELS[m][lang]]),p.keyCtx.mode);
  const eighths = 2/(p.stepsPerQuarter ?? 1);
  const pickup = choice(box,tr('Auftakt','Pickup'),
    Array.from({length:timeBounds(p).bar*eighths},(_,i)=>[i,i ? i+'/8' : tr('Keiner','None')]),
    (p.pickupSteps||0)*eighths);
  const roles = ['cantus','melody','sp1','sp2','sp3','sp4','sp5'];
  const controls = p.activeVoiceIds.map(id=>{
    const pair = element('div',null,'part-pair');
    const target = choice(pair,voiceName(id),VOICE_IDS.map(i=>[i,voiceName(i)]),id);
    const role = choice(pair,tr('Prüfrolle','Role'),roles.map(r=>[r,r==='melody'?tr('Freie Vorgabe','Given melody'):voiceRoleLabel(r,p.meter,lang)]),p.voices[id].role);
    box.append(pair);
    return {id,target,role};
  });
  const none = action(tr('Kein Cantus','No cantus'),()=>{
    for (const {role} of controls) {
      if (role.value==='cantus') role.value='sp1';
      if (role.value==='melody') role.value='sp5';
    }
  });
  const error = element('p','','status-error');
  const submit = action(tr('Zuordnung prüfen','Apply and check'),()=>{
    try {
      const parts = controls.map(c=>({id:c.id,target:Number(c.target.value),role:c.role.value}));
      apply(assignParts(result,parts,Number(root.value),mode.value,Number(pickup.value)));
    } catch (e) { error.textContent = e.message; }
  });
  const info = element('p',tr('Die Zuordnung gilt für die untere Partitur. Der Auftakt verschiebt hier nur die Taktstriche. Oben bleibt eine eigene Kopie für die nächste Berechnung.',
    'These settings apply to the lower score. Changing the pickup moves the barlines. The melody above remains a separate copy for the next search.'),'muted');
  section.replaceChildren(summary,info,box,none,submit,error);
  if (result.uncertain && !result.revision) section.open = true;
  if (!result.imported && !result.revision) section.open = false;
  for (const notice of result.notices) section.append(element('p',notice,'muted'));
  const sources = [...new Set(p.harmonies.map(h=>h.source || 'generated'))];
  const labels = {file:tr('aus Datei','from file'),estimated:tr('geschätzt','estimated'),manual:tr('manuell','manual'),generated:tr('berechnet','generated')};
  document.getElementById('chordHint').textContent = tr('Akkorde anklicken zum Bearbeiten','Click a chord to edit')+' · '+sources.map(x=>labels[x]).join(', ');
}

export function renderReview(result,focus,commit,play) {
  const {piece:p,reference,locks}=result;
  const q=p.stepsPerQuarter??1, {bar}=timeBounds(p);
  const position=step=>issuePosition(p,{step,measure:1+Math.floor(step/bar),beat:1+step%bar/q,
    location:'Takt '+(1+Math.floor(step/bar))+', Schlag '+(1+step%bar/q)});
  const review=document.getElementById('textureReview');
  const concerns=textureIssues(p,reference);
  review.hidden=!concerns.length;
  review.replaceChildren(element('summary',tr('Dissonanzen zusammen anhören','Review overlapping dissonances')+' · '+concerns.length),
    element('p',tr('Die Wiedergabe beginnt eine Zählzeit vor der markierten Stelle. Die Auswahl zeigt dissonierende harmoniefremde Töne mit Vorhalt oder unterschiedlichen Notenwerten. Sie zählt nicht als zusätzlicher Regelfehler.',
      'Playback begins one beat before the marked passage. These dissonant pairs involve non-chord notes with a suspension or mixed durations. They do not count as additional violations.'),'muted'));
  const names={
    suspension:tr('Vorhalt','suspension'),passing:tr('Durchgang','passing tone'),neighbor:tr('Wechselnote','neighbor'),
    pdd:tr('betonter Durchgang','accented passing tone'),invalid_nct:tr('ungeklärt','unclassified'),
  };
  for (const issue of concerns) {
    const labels=issue.voices.map(id=>{
      const st=p.voices[id].atStep[issue.step], info=reference.nctMap.get(id)[st.noteIndex];
      return voiceName(id)+' '+formatSpelling(st.span.spelling || spellPitch(st.pitch,p.keyCtx))+' ('+(names[info.type]??info.type)+')';
    });
    review.append(action('▶ '+position(issue.step)+' · '+labels.join(' / '),()=>{
      focus(issue);
      play(Math.max(timeBounds(p).start,issue.step-q));
    }));
  }
  const lockList=document.getElementById('scoreLocks');
  lockList.hidden=!locks.length;
  lockList.replaceChildren(element('summary',tr('Fixierungen','Locks')+' · '+locks.length));
  for (const lock of locks) {
    const [a,b]=lockSteps(p,lock);
    const label=lock.voice==='chord'?tr('Akkord','Chord'):voiceName(lock.voice);
    const row=element('div');
    row.append(action(label+' · '+position(a)+' – '+position(Math.max(a,b-1)),()=>focus({step:a})),
      action(tr('Lösen','Unlock'),()=>{
        const next=reviseScore(result,{});
        next.locks=locks.filter(l=>l!==lock);
        commit(next);
      }));
    lockList.append(row);
  }
}

export function openChordDialog(result, step, apply) {
  const p = result.piece;
  const h = p.harmonyAtStep[step];
  if (!h) return;
  const c = h.chord, q = p.stepsPerQuarter || 1;
  const {start,end,bar} = timeBounds(p);
  const dialog = document.getElementById('chordDialog');
  const title = element('h2',tr('Akkord bearbeiten','Edit chord')+' · '+c.label);
  const box = element('div',null,'score-fields');
  const degrees = ['I','II','III','IV','V','VI','VII'];
  const degree = choice(box,tr('Stufe','Degree'),degrees.map((v,i)=>[i,v]),c.rootDeg);
  const shift = choice(box,tr('Alteration','Alteration'),[[-1,'♭'],[0,'–'],[1,'♯']],mod12(c.rootPc-p.keyCtx.baseScalePcs[c.rootDeg]+1)-1);
  const quality = choice(box,tr('Klang','Quality'),[['major',tr('Dur','Major')],['minor',tr('Moll','Minor')],
    ['dim',tr('Vermindert','Diminished')],['aug',tr('Übermäßig','Augmented')],['dom7',tr('Dominantseptakkord','Dominant seventh')]],c.quality);
  const inversion = choice(box,tr('Umkehrung','Inversion'),[[0,tr('Grundstellung','Root')],[1,'1.'],[2,'2.'],[3,'3.']],c.inversion);
  quality.onchange = () => {
    inversion.options[3].disabled = quality.value!=='dom7';
    if (inversion.options[3].disabled && inversion.value==='3') inversion.value='0';
  };
  quality.onchange();
  const boundaries = Array.from({length:end-start+1},(_,i)=>{
    const at = i+start;
    const m = Math.floor(at/bar);
    const text = at===end ? tr('Ende','End') : barLabel(p,m,getLang())+' · '+(1+(at%bar)/q);
    return [at,text];
  });
  const from = choice(box,tr('Ab Takt · Schlag','From bar · beat'),boundaries.slice(0,-1),Math.max(start,h.startStep));
  const to = choice(box,tr('Bis vor','Until'),boundaries.slice(1),Math.min(end,h.endStep));
  const error = element('p','','status-error');
  function commit(auto) {
    try {
      const a = Number(from.value), b = Number(to.value);
      const deg = Number(degree.value);
      const chord = auto ? suggestChord(p,a,b) : makeChord(p.keyCtx,deg,quality.value,Number(inversion.value),mod12(p.keyCtx.baseScalePcs[deg]+Number(shift.value)));
      const harmonies = changeHarmony(p,a,b,chord,auto?'estimated':'manual');
      const next = reviseScore(result,{harmonies});
      apply(next);
      dialog.close();
    } catch (e) { error.textContent = e.message; }
  }
  const window=lockWindow(p,'chord',Math.max(start,h.startStep),Math.min(end,h.endStep));
  const locked=result.locks.some(l=>intersects(l,window));
  const toggle=action(locked?tr('Fixierung lösen','Unlock chord'):tr('Aktuellen Akkord fixieren','Lock current chord'),()=>{
    try {
      const next=reviseScore(result,{});
      next.locks=toggleLock(result.locks,window);
      apply(next);
      dialog.close();
    } catch (e) { error.textContent=e.message; }
  });
  dialog.replaceChildren(title,box,error,action(tr('Übernehmen','Apply'),()=>commit(false)),
    action(tr('Automatisch bestimmen','Estimate chord'),()=>commit(true)),toggle,action(tr('Abbrechen','Cancel'),()=>dialog.close()));
  dialog.showModal();
}
