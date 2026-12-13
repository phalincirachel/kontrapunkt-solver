import { assembleImport } from './musicxmlImport.js';
import { barStepsFor } from '../theory/meter.js';
import { defaultKeySigAlter } from './musicxml.js';

function stream(rawStreams,id,name) {
  if (!rawStreams.has(id)) rawStreams.set(id,{partIdx:rawStreams.size, partName:name,
    staffNum:1,voiceNum:rawStreams.size+1,events:[]});
  return rawStreams.get(id);
}

export function importMidi(data, options={}) {
  const b = new Uint8Array(data);
  const bytes = new DataView(b.buffer);
  let pos=0, meterId=null, last=0, pickup=0;
  const rawStreams=new Map(), notices=new Set(), voiceHints=new Map();
  function take(n) {
    const start=pos;
    pos+=n;
    if (pos>b.length) throw new Error('Unvollständige MIDI-Datei.');
    return start;
  }
  const u8=()=>b[take(1)], u16=()=>bytes.getUint16(take(2)), u32=()=>bytes.getUint32(take(4));
  const text=n=>new TextDecoder().decode(b.subarray(take(n),pos));
  function variable() {
    let v=0;
    for (let i=0;i<4;i++) {
      const n=u8();
      v=v*128+(n&127);
      if (n<128) return v;
    }
    throw new Error('Ungültiger MIDI-Zeitwert.');
  }
  if (text(4)!=='MThd') throw new Error('MIDI · MThd fehlt.');
  const header=u32(), format=u16(), count=u16(), division=u16();
  if (header<6 || !division || division>=32768 || format>1) throw new Error('MIDI · Format 0/1 mit Viertelraster erforderlich.');
  take(header-6);
  for (let t=0;t<count;t++) {
    if (text(4)!=='MTrk') throw new Error('MIDI · MTrk fehlt.');
    const length=u32(), end=pos+length;
    if (end>b.length) throw new Error('MIDI · Spur '+(t+1)+' ist unvollständig.');
    let time=0, running=0, name='MIDI '+(t+1);
    const open=new Map();
    while (pos<end) {
      time+=variable();
      const status=b[pos]>=128?u8():running;
      if (!status) throw new Error('MIDI · Status fehlt.');
      if (status===255) {
        const type=u8(), len=variable();
        if (type===88 && len>=2) {
          const meter=b[pos]+'/'+(2**b[pos+1]);
          if (!['3/4','4/4'].includes(meter) || meterId && meterId!==meter)
            throw new Error('MIDI · Taktwechsel oder Taktart nicht unterstützt.');
          meterId=meter;
        }
        if (type===3) name=text(len);
        else if (type===1) {
          const tag=/^pickup-eighths=(\d+)$/.exec(text(len));
          if (tag) pickup=Number(tag[1]);
        } else take(len);
      } else if (status===240 || status===247) take(variable());
      else {
        running=status;
        const type=status>>4, channel=status&15, pitch=u8();
        const value=type===12 || type===13 ? 0 : u8();
        if (type!==8 && type!==9) continue;
        const key=channel*128+pitch;
        if (type===9 && value) {
          if (!open.has(key)) open.set(key,[]);
          open.get(key).push(time);
          continue;
        }
        const onset=open.get(key)?.shift();
        if (onset==null) continue;
        const tr=stream(rawStreams,t+'/'+channel,name+' · '+(channel+1));
        const start=Math.round(onset*2/division), stop=Math.round(time*2/division);
        if (start>=stop) throw new Error(tr.partName+' · MIDI-Note kürzer als das Achtelraster.');
        if (onset*2!==start*division || time*2!==stop*division) notices.add(tr.partName+' · MIDI-Zeiten auf Achtel gerundet.');
        last=Math.max(last,stop);
        tr.events.push({pitch,onsetQ:start/2,durQ:(stop-start)/2,seq:tr.events.length});
      }
    }
    if ([...open.values()].some(list=>list.length)) throw new Error(name+' · Fehlendes MIDI-Notenende.');
  }
  meterId ||= '4/4';
  const bar=barStepsFor(meterId,2);
  if (pickup>=bar) throw new Error('MIDI · Ungültiger Auftakt.');
  const pad=pickup ? bar-pickup : 0;
  const maxBarCount=Math.ceil((last+pad)/bar);
  const barLengths=Array(maxBarCount).fill(bar/2);
  if (pickup) {
    barLengths[0]=pickup/2;
    for (const tr of rawStreams.values()) for (const n of tr.events) if (n.onsetQ>=pickup/2) n.onsetQ+=pad/2;
  }
  if (maxBarCount>1 && (last+pad)%bar) barLengths[maxBarCount-1]=((last+pad)%bar)/2;
  return assembleImport({rawStreams, meterId, maxBarCount,barLengths,notices,voiceHints},options);
}

// Strict ABC subset. Refuse ambiguous notation instead of discarding parts or durations.
export function importAbc(text,options={}) {
  const lines=text.replace(/%.*$/gm,'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const field=key=>lines.find(l=>l.startsWith(key+':'))?.slice(2).trim();
  const meterId=field('M')==='C'?'4/4':field('M')||'4/4';
  if (!['4/4','3/4'].includes(meterId)) throw new Error('ABC · Taktart nicht unterstützt.');
  const bar=barStepsFor(meterId,2);
  const [a,b]=(field('L')||'1/8').split('/').map(Number);
  const unit=8*a/b;
  const key=(field('K')||'C').split(/\s/)[0];
  const minor=/m(in)?$/i.test(key);
  const keys=(minor?'Ab Eb Bb F C G D A E B F# C# G# D# A#':'Cb Gb Db Ab Eb Bb F C G D A E B F# C#').split(' ');
  const fifths=keys.indexOf(key.replace(/m(in)?$/i,''))-7;
  if (fifths < -7) throw new Error('ABC · Tonart '+key+' nicht unterstützt.');
  const rawStreams=new Map(), names=new Map(), bodies=new Map(), barLengths=[];
  let id='1';
  for (const line of lines) {
    if (/^V:/.test(line)) {
      id=line.slice(2).trim().split(/\s/)[0];
      names.set(id,line.match(/(?:name|nm)="([^"]+)"/)?.[1]||id);
    } else if (!/^[a-zA-Z]:/.test(line)) {
      for (const part of line.split(/(\[V:[^\]]+\])/)) {
        if (part.startsWith('[V:')) id=part.slice(3,-1).trim();
        else if (part.trim()) bodies.set(id,(bodies.get(id)||'')+' '+part);
      }
    }
  }
  let maxBarCount=0;
  for (const [voice,body] of bodies) {
    const tr=stream(rawStreams,voice,names.get(voice)||voice);
    const bars=body.replace(/\|\]|\[\||\|\|/g,'|').trim().replace(/^\||\|$/g,'').split('|');
    maxBarCount=Math.max(maxBarCount,bars.length);
    let tied=false;
    for (const [m,source] of bars.entries()) {
      let rest=source.replace(/\s+/g,''), offset=0;
      const alters=new Map();
      const error=()=>new Error('ABC · '+tr.partName+' · Takt '+(m+1)+' · '+rest.slice(0,20)+' nicht darstellbar.');
      while (rest) {
        const match=/^([_=^]*)([A-Ga-gzx])([,']*)(\d*)(\/*)(\d*)(-?)/.exec(rest);
        if (!match) throw error();
        const [token,acc,letter,oct,num,slashes,den,tie]=match;
        const dur=unit*(Number(num)||1)/(Number(den)||2**slashes.length);
        if (!Number.isInteger(dur)||dur<=0||offset+dur>bar) throw error();
        if (!/[zx]/.test(letter)) {
          const step=letter.toUpperCase(),letterIdx='CDEFGAB'.indexOf(step);
          const octave=(letter===step?4:5)+[...oct].reduce((x,ch)=>x+(ch===','?-1:1),0);
          if (acc) alters.set(step+octave,acc==='='?0:acc.length*(acc[0]==='^'?1:-1));
          const alter=alters.get(step+octave)??defaultKeySigAlter(letterIdx,fifths);
          const pitch=(octave+1)*12+[0,2,4,5,7,9,11][letterIdx]+alter;
          if (pitch<0 || pitch>127 || tied && tr.events.at(-1)?.pitch!==pitch) throw error();
          tr.events.push({pitch,onsetQ:(m*bar+offset)/2,durQ:dur/2,seq:tr.events.length,
            spelling:{step,octave,alter,letterIdx},tieStart:!!tie,tieStop:tied});
        } else if (tied || tie) throw error();
        tied=!!tie;
        offset+=dur;
        rest=rest.slice(token.length);
      }
      barLengths[m]=Math.max(barLengths[m]||0,offset/2);
    }
    if (tied) throw new Error('ABC · Offene Bindung.');
  }
  return assembleImport({rawStreams,meterId,maxBarCount,barLengths,keyHint:{fifths,mode:minor?'minor':'major'}},options);
}
