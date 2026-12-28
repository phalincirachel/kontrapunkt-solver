import assert from 'node:assert/strict';
import { PROFILE_RULES } from '../src/validator/ruleProfile.js';
import { RULE_HELP_DE, TOPICS_DE } from '../src/ui/ruleHelpDe.js';

assert.deepEqual(Object.keys(RULE_HELP_DE).sort(), PROFILE_RULES.map(rule => rule.id).sort());
for (const { id } of PROFILE_RULES) {
  const { title, text } = RULE_HELP_DE[id];
  assert.ok(title.trim() && text.trim(), id);
  assert.notEqual(title, text, id);
  assert.doesNotMatch(title + text, /Artinfuser|\b(?:NCT|PDD|DNT)\b/i, id);
}
for (const [section, intro] of Object.entries(TOPICS_DE)) {
  assert.ok(intro.trim(), section);
  assert.doesNotMatch(intro, /Artinfuser/i, section);
}
console.log('PASS: German explanations for ' + PROFILE_RULES.length + ' rules');
