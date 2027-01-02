import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decodeContactEmail,
  initLegalDialog,
  PAYPAL_PRIVACY_URL,
  SUPPORT_URL,
} from '../src/ui/legalDialog.js';
import { setLang } from '../src/ui/i18n.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');

// 1. Email obfuscation & absence of plaintext address in source and built HTML
const email = decodeContactEmail();
assert.equal(email, ['stephan', '-', 'pfalzgraf', '@', 'web', '.', 'de'].join(''));

for (const rel of ['index.html', 'standalone.html', 'src/ui/legalDialog.js', 'src/ui/main.js']) {
  const text = fs.readFileSync(path.join(appRoot, rel), 'utf8');
  assert.equal(text.toLowerCase().includes(email.toLowerCase()), false, `${rel} must not contain plaintext email`);
  assert.equal(/\b(spende[ns]?|donate|donation)\b/i.test(text), false, `${rel} must not contain Spende/Donate`);
  assert.equal(/paypal\.com\/sdk|paypalobjects\.com/i.test(text), false, `${rel} must not include PayPal SDK/embeds`);
}

// 2. Static HTML check for support link and legal controls
const indexHtml = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
assert.ok(indexHtml.includes(`href="${SUPPORT_URL}"`), 'index.html must link directly to the PayPal.me URL');
assert.ok(indexHtml.includes('id="coffeeLink"') && indexHtml.includes('target="_blank"') && indexHtml.includes('rel="noopener noreferrer"'));
assert.ok(indexHtml.includes('id="solveToast"') && indexHtml.includes('id="solveToastLink"') && indexHtml.includes('id="solveToastClose"'));
assert.ok(indexHtml.includes('id="imprintBtn"') && indexHtml.includes('id="privacyBtn"') && indexHtml.includes('id="legalDialog"'));
// Cross-browser icon guard: never rely on SMP Unicode musical symbols (U+1D100-U+1D1FF) or emoji-prone transport chars in HTML buttons.
assert.equal(/[\u{1D100}-\u{1D1FF}]/u.test(indexHtml), false, 'index.html must not rely on SMP Musical Symbols (use inline SVGs)');
assert.equal(/[▶⏸▷■⇄⟋▣]/u.test(indexHtml), false, 'index.html must use inline SVGs instead of font/emoji-dependent transport or symbol glyphs');
assert.ok(indexHtml.includes('class="tool-glyph"'), 'index.html must render notation toolbar icons as inline SVGs');

// 3. Minimal DOM test harness for initLegalDialog() in both German and English
class MockNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.className = '';
    this.textContent = '';
    this.open = false;
    this.scrollTop = 0;
  }
  append(...nodes) {
    for (const n of nodes) this.children.push(typeof n === 'string' ? { textContent: n, children: [] } : n);
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, event = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ target: this, ...event });
  }
  showModal() { this.open = true; }
  close() {
    this.open = false;
    this.dispatch('close');
  }
}

function collectText(node) {
  let out = node.textContent || '';
  for (const ch of node.children || []) out += collectText(ch);
  return out;
}

function findAll(node, pred, acc = []) {
  if (pred(node)) acc.push(node);
  for (const ch of node.children || []) findAll(ch, pred, acc);
  return acc;
}

const byId = new Map([
  ['legalDialog', new MockNode('dialog')],
  ['legalFooter', new MockNode('nav')],
  ['imprintBtn', new MockNode('button')],
  ['privacyBtn', new MockNode('button')],
  ['coffeeLink', new MockNode('a')],
  ['coffeeLinkLabel', new MockNode('span')],
  ['solveToastLink', new MockNode('a')],
  ['solveToastLinkLabel', new MockNode('span')],
]);

const prevDoc = globalThis.document;
globalThis.document = {
  getElementById: (id) => byId.get(id) ?? null,
  createElement: (tag) => new MockNode(tag),
  createTextNode: (text) => ({ textContent: String(text), children: [] }),
};

try {
  const legal = initLegalDialog();
  const dialog = byId.get('legalDialog');
  const coffee = byId.get('coffeeLink');
  const toastCoffee = byId.get('solveToastLink');

  // German checks
  setLang('de');
  legal.localize();
  assert.equal(byId.get('imprintBtn').textContent, 'Impressum');
  assert.equal(byId.get('privacyBtn').textContent, 'Datenschutz');
  for (const link of [coffee, toastCoffee]) {
    assert.equal(link.href, SUPPORT_URL);
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
  }
  assert.ok(byId.get('coffeeLinkLabel').textContent.includes('Kaffee ausgeben'));
  assert.ok(byId.get('solveToastLinkLabel').textContent.includes('Kaffee ausgeben'));

  // Open Imprint (DE)
  byId.get('imprintBtn').dispatch('click');
  assert.equal(dialog.open, true);
  const imprintDe = collectText(dialog);
  assert.ok(imprintDe.includes('§ 5 DDG'));
  assert.ok(imprintDe.includes('Stephan Pfalzgraf'));
  assert.ok(imprintDe.includes('Eichendorffstraße 25-27'));
  assert.ok(imprintDe.includes('68167 Mannheim'));
  assert.ok(imprintDe.includes(email));
  const mailLinks = findAll(dialog, n => n.tagName === 'A' && n.href === `mailto:${email}`);
  assert.equal(mailLinks.length, 1);

  // Switch to Privacy (DE)
  byId.get('privacyBtn').dispatch('click');
  const privacyDe = collectText(dialog);
  for (const required of [
    'counterpoint_lang',
    'counterpoint_pane_layout_v1',
    'counterpoint.ruleProfile.1',
    'PayPal (Europe) S.à r.l. et Cie, S.C.A.',
    'Auskunft',
    'Berichtigung',
    'Löschung',
    'Einschränkung',
    'Widerspruch',
    'Beschwerderecht',
    'Impressum',
  ]) {
    assert.ok(privacyDe.includes(required), `DE privacy policy missing: ${required}`);
  }
  const paypalPrivacyLinks = findAll(dialog, n => n.tagName === 'A' && n.href === PAYPAL_PRIVACY_URL);
  assert.equal(paypalPrivacyLinks.length, 1);
  assert.equal(paypalPrivacyLinks[0].target, '_blank');
  assert.equal(paypalPrivacyLinks[0].rel, 'noopener noreferrer');

  // Switch language to English while dialog is open
  setLang('en');
  legal.localize();
  const privacyEn = collectText(dialog);
  for (const required of [
    'Privacy Policy',
    'Imprint',
    'localStorage',
    'PayPal (Europe) S.à r.l. et Cie, S.C.A.',
    'Access',
    'Rectification',
    'Erasure',
    'Restriction',
    'Objection',
    'Complaint',
  ]) {
    assert.ok(privacyEn.includes(required), `EN privacy policy missing: ${required}`);
  }

  // Inline Imprint button switches to English Imprint
  const inlineImprintBtn = findAll(dialog, n => n.tagName === 'BUTTON' && n.className === 'legal-inline-btn')[0];
  assert.ok(inlineImprintBtn);
  inlineImprintBtn.onclick();
  const imprintEn = collectText(dialog);
  assert.ok(imprintEn.includes('Imprint'));
  assert.ok(imprintEn.includes('§ 5 DDG'));
  assert.ok(imprintEn.includes(email));

  // Closing removes email from DOM
  dialog.close();
  assert.equal(dialog.open, false);
  assert.equal(collectText(dialog), '');
} finally {
  globalThis.document = prevDoc;
  setLang('en');
}

console.log('PASS: test-legal.mjs (Imprint, GDPR Privacy Policy, email obfuscation & PayPal support link)');
