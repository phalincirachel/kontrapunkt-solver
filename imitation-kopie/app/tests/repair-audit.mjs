import { appendFileSync } from 'node:fs';
import assert from 'node:assert/strict';

export function auditRepair(result) {
  const values = s=>[s.validation.redCount,s.validation.yellowCount,s.validation.yellowCost,s.texture.length,s.clashes];
  const before=values(result.before),after=values(result);
  assert.ok(after.every((x,i)=>x<=before[i]),'Repair regression '+JSON.stringify({before,after}));
  if (process.env.REPAIR_LOG) appendFileSync(process.env.REPAIR_LOG,
    JSON.stringify({before,after,tested:result.tested,changed:result.changed,
      yellow:result.validation.violations.filter(v=>v.severity==='yellow').map(v=>v.ruleId??v.code)})+'\n');
}

