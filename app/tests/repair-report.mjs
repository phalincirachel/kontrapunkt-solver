// Usage: node tests/repair-report.mjs .checks/round2 190
// e.g. REPAIR_LOG=.checks/round2/bench.jsonl npm run benchmark
import { readFileSync,readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [dir,expected]=process.argv.slice(2);
const files=readdirSync(dir).filter(x=>x.endsWith('.jsonl'));
const cases=files.flatMap(f=>readFileSync(join(dir,f),'utf8').trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)));
const total=field=>cases.reduce((a,r)=>r[field].map((x,i)=>x+(a[i]||0)),[]);
const before=total('before'),after=total('after');
const regression=cases.filter(r=>r.after.some((n,i)=>n>r.before[i]));
const counts=new Map();
for (const c of cases) for(const id of c.yellow) counts.set(id,(counts.get(id)||0)+1);
console.log(cases.length+' Fälle · '+cases.filter(c=>c.changed).length+' geändert · '+regression.length+' Verschlechterungen');
console.log(['Rot','Gelb','Gelbpunkte','Überlagerungen','Klangpunkte'].map((name,i)=>name+' '+before[i]+' → '+after[i]).join(' · '));
console.log([...counts].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([id,count])=>id+' '+count).join(' · '));
assert.ok(cases.length>0);
if (expected) assert.equal(cases.length,Number(expected));
assert.equal(regression.length,0);
assert.equal(after[0],0);

