import { textureIssues } from '../solver/texture.js';
import { issueOrigin, issuePosition } from './diagnostics.js';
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

// Keep both auditions on the same musical time axis, including pickups and
// scores lifted to a finer grid by the editor or fifth species.
export function scoreStep(step, from, to) {
  if (step < 0 || from === to) return step;
  return timeBounds(to).start + Math.floor((step-timeBounds(from).start) *
    (to.stepsPerQuarter ?? 1) / (from.stepsPerQuarter ?? 1));
}

export function comparisonWindow(a,b,motif) {
  const {start,end,bar} = timeBounds(a);
  const ids = new Set([...a.activeVoiceIds,...b.activeVoiceIds]);
  // Compare attacks as well as sounding pitches. A note tied across a
  // barline and a second attack at that pitch sound different.
  const differs = (first,second,id,step) => {
    const x = first.voices[id]?.atStep[step], y = second.voices[id]?.atStep[scoreStep(step,first,second)];
    return x?.pitch !== y?.pitch || (!!x && x.isOnset !== (y.isOnset && scoreStep(y.span.startStep,second,first) === step));
  };
  let at, voice;
  if (motif) {
    for (let s=motif.startStep;s<motif.endStep;s++) {
      if (differs(a,b,motif.voice,s)) { at=motif.startStep; voice=motif.voice; break; }
    }
  }
  const answer = at != null;
  if (!answer) {
    // Sample on the finer grid to catch a changed eighth between two quarters.
    const [fine,other] = (b.stepsPerQuarter ?? 1) > (a.stepsPerQuarter ?? 1) ? [b,a] : [a,b];
    const bounds = timeBounds(fine);
    first: for (let s=bounds.start; s<bounds.end; s++) {
      for (const id of ids) {
        if (differs(fine,other,id,s)) {
          at=scoreStep(s,fine,a); voice=id; break first;
        }
      }
    }
  }
  const measure = Math.floor((at ?? start)/bar);
  const from = Math.max(start,(measure-1)*bar);
  const until = Math.min(end,Math.max((measure+2)*bar,answer ? motif.endStep+(a.stepsPerQuarter ?? 1) : 0));
  return {voice,measure,answer,from,until};
}

export function renderComparison(state, play, decide) {
  const root = document.getElementById('scoreComparison');
  root.replaceChildren();
  root.hidden = !state;
  if (!state) return;
  const {base,next,window:w,kind} = state;
  const title = element('strong',kind === 'solve'
    ? uiText('Zwei Fassungen mit gleichen Regelkosten','Two versions with identical rule costs')
    : kind === 'repair' ? uiText('Punktuelle Änderung','Local revision')
      : uiText('Neuer Satz mit Fixierungen','Recomposition with locks'));
  title.id='comparisonTitle';
  const copy = element('p');
  copy.append(title);
  const where = (w.voice == null ? '' : voiceName(w.voice)+' · ') +
    (base.piece.pickupSteps && !w.measure ? '' : uiText('Takt ','Bar ')) + barLabel(base.piece,w.measure,getLang());
  if (w.answer) {
    const pitches=(id,step)=>{
      const track=base.piece.voices[id], first=track.atStep[step].noteIndex;
      return track.notes.slice(first,first+4).map(n=>
        formatSpelling(n.spelling || spellPitch(n.pitch,base.piece.keyCtx),getLang(),false)).join('–');
    };
    const m=state.motif, source=pitches(m.sourceVoice,m.sourceStep), reply=pitches(m.voice,m.startStep);
    copy.append(element('small',uiText('Motiv in A','Motif in A')+' · '+voiceName(m.sourceVoice)+' '+source+
      ' → '+where+' · '+reply));
  } else {
    copy.append(element('small',uiText('A ist die Partitur','A is the current score')+' · '+where));
  }
  const full = element('label'), check = element('input');
  check.type='checkbox';
  check.checked=!!state.full;
  check.onchange=()=>{state.full=check.checked;};
  full.append(check,uiText('Ganzes Stück','Whole piece'));
  const listen = (letter,piece) => {
    const button = action(uiText(letter+' hören','Play '+letter),()=>play(state,piece));
    button.setAttribute('aria-pressed',String(state.playing === piece));
    return button;
  };
  state.buttons = [listen('A',base.piece),listen('B',next.piece)];
  root.append(copy,...state.buttons,full,
    action(uiText('A behalten','Keep A'),()=>decide(state,false)),
    action(uiText('B übernehmen','Use B'),()=>decide(state,true)));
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
  const keyCtx = buildKeyContext(root, mode, { musicaFicta: Boolean(p.keyCtx?.musicaFicta) });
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
  const roles = ['cantus','melody','sp1','sp2','sp3','sp4','sp5','iso'];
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
  section.replaceChildren(summary,box,none,submit,error);
  if (result.uncertain && !result.revision) section.open = true;
  if (!result.imported && !result.revision) section.open = false;
  for (const notice of result.notices) section.append(element('p',notice,'muted'));
}

// Include both sides of a marked progression. A suspension needs the
// preparation, the actual dissonance and the end of the resolving note.
export function issueWindow(piece,reference,issue) {
  const {start,end}=timeBounds(piece), q=piece.stepsPerQuarter ?? 1;
  const origin=issueOrigin(piece,{...issue,voices:issue.voices ?? []}) ?? issue.step;
  let from=Math.min(origin,issue.step)-q, until=issue.step+2*q;
  for (const id of issue.voices ?? []) {
    const track=piece.voices[id], held=track?.atStep[issue.step];
    if (!held) continue;
    const info=reference.nctMap.get(id)?.[held.noteIndex];
    if (info?.type!=='suspension') continue;
    from=Math.min(from,held.span.startStep-q);
    const res=track.notes[info.resSpanIndex];
    if (res) until=Math.max(until,res.endStep+q);
  }
  return [Math.max(start,from),Math.min(end,until)];
}

export function renderReview(result,focus,commit,play) {
  const {piece:p,reference,locks}=result;
  const q=p.stepsPerQuarter??1, {bar}=timeBounds(p);
  const position=step=>issuePosition(p,{step,measure:1+Math.floor(step/bar),beat:1+step%bar/q,
    location:'Takt '+(1+Math.floor(step/bar))+', Schlag '+(1+step%bar/q)});
  const review=document.getElementById('textureReview');
  const concerns=textureIssues(p,reference);
  review.hidden=!concerns.length;
  review.replaceChildren(element('summary',tr('Dissonanzen zusammen anhören','Review overlapping dissonances')+' · '+concerns.length));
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
      play(...issueWindow(p,reference,issue));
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
