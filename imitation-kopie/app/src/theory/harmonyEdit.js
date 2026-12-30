import { mod12 } from './key.js';
import { timeBounds } from './meter.js';

export const CHORD_INTERVALS = Object.freeze({
  major: [0,4,7], minor: [0,3,7], dim: [0,3,6], aug: [0,4,8], dom7: [0,4,7,10],
});
export const XML_KINDS = Object.freeze({major:'major',minor:'minor',dim:'diminished',aug:'augmented',dom7:'dominant'});

// Editing must also represent chords that the generator would never offer.
export function makeChord(key, rootDeg, quality, inversion, rootPc = key.baseScalePcs[rootDeg]) {
  const match = key.chords.find(c=>c.rootPc===rootPc && c.rootDeg===rootDeg && c.quality===quality && c.inversion===inversion);
  if (match) return match;
  const intervals = CHORD_INTERVALS[quality];
  if (!Array.isArray(intervals) || !Number.isInteger(inversion) || inversion<0 || inversion>=intervals.length ||
      !Number.isInteger(rootDeg) || rootDeg<0 || rootDeg>6) throw new RangeError('Ungültiger Akkord.');
  const pcs = intervals.map(n=>mod12(rootPc+n));
  const pcsSet = new Set(pcs);
  const number = ['I','II','III','IV','V','VI','VII'][rootDeg];
  const degree = ['minor','dim'].includes(quality) ? number.toLowerCase() : number;
  const symbol = quality==='dim' ? '°' : quality==='aug' ? '+' : '';
  const position = (quality==='dom7' ? ['7','65','43','42'] : ['','6','64'])[inversion];
  const prefix = rootPc === key.baseScalePcs[rootDeg] ? '' : mod12(rootPc-key.baseScalePcs[rootDeg])===1 ? '♯' : '♭';
  return { id: 'edit-'+[rootDeg,rootPc,quality,inversion].join('-'), rootDeg, rootPc, thirdPc:pcs[1],
    fifthPc:pcs[2], seventhPc:pcs[3] ?? null, pcs, pcsSet, quality, inversion, bassPc:pcs[inversion],
    isSeventh:quality==='dom7', label: prefix+degree+symbol+position,
    usesRaised6: pcsSet.has(key.raised6Pc), usesRaised7: pcsSet.has(key.raised7Pc),
    usesNatural6:key.mode==='melodic_minor' && pcsSet.has(key.natural6Pc),
    usesNatural7:key.mode==='melodic_minor' && pcsSet.has(key.natural7Pc) };
}

export function changeHarmony(piece, startStep, endStep, chord, source = 'manual') {
  const {start,end} = timeBounds(piece);
  if (!Number.isInteger(startStep) || !Number.isInteger(endStep) || startStep < start || endStep > end || startStep >= endStep)
    throw new RangeError('Ungültiger Akkordbereich.');
  const spans = [];
  for (const h of piece.harmonies) {
    if (h.endStep <= startStep || h.startStep >= endStep) spans.push({...h});
    else {
      if (h.startStep < startStep) spans.push({...h,endStep:startStep});
      if (h.endStep > endStep) spans.push({...h,startStep:endStep});
    }
  }
  spans.push({startStep,endStep,chord,source});
  return spans.sort((a,b)=>a.startStep-b.startStep);
}
