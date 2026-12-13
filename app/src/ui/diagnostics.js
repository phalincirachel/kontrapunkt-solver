import { getLang, severityInfo, translateDiagnosticDetail, translateLocation, translateRuleTitle, voiceName, formatSpelling } from './i18n.js';
import { timeBounds } from '../theory/meter.js';
import { spellPitch } from '../theory/key.js';

export function cleanDetail(detail, lang = getLang()) {
  return translateDiagnosticDetail(detail, lang)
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

export function issueText(piece, issue, lang = getLang()) {
  const pitchAt = (id, step) => {
    const active = piece.voices[id]?.atStep[step];
    return active ? formatSpelling(active.span.spelling || spellPitch(active.pitch, {
      ...piece.keyCtx, pcToDegreeInfo: new Map(piece.keyCtx.pcToDegreeInfo),
    }), lang) : '';
  };
  const names = step => issue.voices.map(id=>pitchAt(id,step)).filter(Boolean).join('–');
  const before = issue.fromStep != null && names(issue.fromStep);
  const now = names(issue.step);
  const detail = cleanDetail(issue.detail, lang) || translateRuleTitle(issue.code, issue.title, lang);
  if (before && now) {
    if (issue.code === 'R42_PAR_5_8' && /parallelen/i.test(issue.detail)) {
      const fifth = issue.detail.includes('Quint');
      const kind = lang === 'de' ? (fifth ? 'Zwei reine Quinten in Folge' : 'Aufeinanderfolgende Oktaven oder Einklänge')
        : (fifth ? 'Consecutive perfect fifths' : 'Consecutive octaves or unisons');
      return kind + ' · ' + before + ' → ' + now;
    }
    return detail + ' · ' + before + ' → ' + now;
  }
  return now && !detail.includes(now) ? detail + ' · ' + now : detail;
}

export function issueAbbr(issue, lang = getLang()) {
  if (issue.code === 'R42_PAR_5_8') return /Quint/i.test(issue.detail) ? '5∥' : '8∥';
  const n = Number(issue.code.slice(1,3));
  if (n === 11) return '↕';
  if (n >= 17 && n <= 23) return '♩';
  if (n >= 24 && n <= 28) return '↗';
  if (n === 31 || n === 32) return '↻';
  if (n >= 37 && n <= 45) return '⇈';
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

export function bindIssueMarker(node, piece, issues, select, openRule) {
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
    node.setAttribute('aria-expanded','true');
    popup = document.createElement('aside');
    popup.className = 'issue-popover';
    popup.setAttribute('aria-label', de ? 'Regelhinweise' : 'Rule details');
    for (const issue of issues) {
      const article = document.createElement('article');
      const head = document.createElement('strong');
      head.className = 'severity-' + issue.severity;
      head.textContent = heading(issue);
      const detail = document.createElement('p');
      detail.textContent = issueText(piece,issue,lang);
      article.append(head, detail);
      for (const [label,action] of [[de?'Zur Liste':'Show in list',select],[de?'Zur Regel':'Show rule',openRule]]) {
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
