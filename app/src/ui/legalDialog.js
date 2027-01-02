/**
 * Bilingual Imprint (§ 5 DDG) and GDPR Privacy Policy dialog + external support link helper.
 * Zero external dependencies; contact email is stored reversed in Base64 and assembled only when displayed.
 */
import { getLang } from './i18n.js';
import { action, element } from './dom.js';

export const SUPPORT_URL = 'https://paypal.me/pfalzgrafstephan/2.50EUR';
export const PAYPAL_PRIVACY_URL = 'https://www.paypal.com/de/legalhub/privacy-full';

// Reversed contact address encoded in Base64 so simple HTML scrapers cannot harvest it in plain text.
const CONTACT_REVERSED_B64 = 'ZWQuYmV3QGZhcmd6bGFmcC1uYWhwZXRz';

export function decodeContactEmail() {
  const decoded = typeof atob === 'function'
    ? atob(CONTACT_REVERSED_B64)
    : Buffer.from(CONTACT_REVERSED_B64, 'base64').toString('utf8');
  return decoded.split('').reverse().join('');
}

function externalLink(href, label) {
  const link = element('a', label);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function listFromEntries(entries) {
  const ul = element('ul');
  for (const entry of entries) {
    const li = element('li');
    if (typeof entry === 'string') {
      li.textContent = entry;
    } else {
      const strong = element(entry.code ? 'code' : 'strong', entry.lead);
      li.append(strong, entry.rest);
    }
    ul.append(li);
  }
  return ul;
}

function buildImprintBody(lang, switchToPrivacy) {
  const body = element('div', null, 'legal-dialog-body');
  const de = lang === 'de';

  body.append(element('p', de
    ? 'Angaben gemäß § 5 DDG (Digitale-Dienste-Gesetz):'
    : 'Information pursuant to § 5 DDG (German Digital Services Act):', 'muted'));

  const address = element('address', null, 'legal-address');
  address.append(
    element('strong', 'Stephan Pfalzgraf'),
    document.createElement('br'),
    document.createTextNode('Eichendorffstraße 25-27'),
    document.createElement('br'),
    document.createTextNode('68167 Mannheim'),
    document.createElement('br'),
    document.createTextNode(de ? 'Deutschland' : 'Germany'),
  );
  body.append(address);

  body.append(element('h3', de ? 'Kontakt' : 'Contact'));
  const email = decodeContactEmail();
  const mailLink = element('a', email);
  mailLink.href = `mailto:${email}`;
  const contactP = element('p');
  contactP.append(document.createTextNode(de ? 'E-Mail: ' : 'Email: '), mailLink);
  body.append(contactP);

  body.append(element('h3', de ? 'Hinweis zum Angebot' : 'About this application'));
  body.append(element('p', de
    ? 'Diese Anwendung wird privat und kostenlos bereitgestellt.'
    : 'This application is provided privately and free of charge.'));

  const privacyNote = element('p', null, 'legal-cross-link');
  const privacyJump = element('button', de ? 'Datenschutzerklärung öffnen' : 'Open Privacy Policy', 'legal-inline-btn');
  privacyJump.type = 'button';
  privacyJump.onclick = switchToPrivacy;
  privacyNote.append(
    document.createTextNode(de ? 'Informationen zur Datenverarbeitung: ' : 'Information on data processing: '),
    privacyJump,
  );
  body.append(privacyNote);

  return body;
}

function buildPrivacyBody(lang, switchToImprint) {
  const body = element('div', null, 'legal-dialog-body');
  const de = lang === 'de';

  body.append(element('h3', de ? '1. Verantwortliche Person' : '1. Data Controller'));
  const controllerP = element('p');
  const imprintJump = element('button', de ? 'Impressum' : 'Imprint', 'legal-inline-btn');
  imprintJump.type = 'button';
  imprintJump.onclick = switchToImprint;
  if (de) {
    controllerP.append(
      document.createTextNode('Verantwortlich im Sinne der Datenschutz-Grundverordnung (DSGVO) ist die im '),
      imprintJump,
      document.createTextNode(' genannte Person.'),
    );
  } else {
    controllerP.append(
      document.createTextNode('The data controller within the meaning of the GDPR is the person named in the '),
      imprintJump,
      document.createTextNode('.'),
    );
  }
  body.append(controllerP);

  body.append(element('h3', de ? '2. Lokale Verarbeitung im Browser' : '2. Local Processing in Your Browser'));
  body.append(element('p', de
    ? 'Alle Berechnungen der Anwendung (einschließlich Browser-Web-Worker), die Notendarstellung (lokal eingebettetes VexFlow mit der Notenschrift Bravura), die Audiowiedergabe über die Web Audio API sowie Datei-Importe und -Exporte (MusicXML, MXL, MIDI, ABC, Text, Regelprofil-JSON) laufen ausschließlich lokal in deinem Browser. Eingegebene Melodien und geöffnete Dateien werden nicht an einen Server übertragen.'
    : 'All calculations in this application (including browser Web Workers), music engraving (locally bundled VexFlow with the Bravura music font), audio synthesis via the Web Audio API, and file imports/exports (MusicXML, MXL, MIDI, ABC, text, rule-profile JSON) run exclusively locally in your browser. Entered melodies and opened files are never uploaded to any server.'));
  body.append(element('p', de
    ? 'Die Anwendung greift weder auf Mikrofon, Kamera noch Standort zu. Es werden keine Cookies gesetzt, keine Tracking- oder Analyse-Skripte eingebunden und keine externen Schriftarten oder CDNs geladen. Wenn die Offline-Einzeldatei (standalone.html) lokal geöffnet wird, findet überhaupt keine Verbindung zu einem Webserver statt.'
    : 'This application does not access your microphone, camera, or location. It sets no cookies, includes no tracking or analytics scripts, and loads no external fonts or CDN resources. When opened locally as the offline single-file version (standalone.html), no web server is contacted at all.'));

  body.append(element('h3', de ? '3. Bereitstellung über einen Webhost (z. B. GitHub Pages)' : '3. Web Hosting (e.g. GitHub Pages)'));
  body.append(element('p', de
    ? 'Beim Online-Abruf über einen Webhost (wie z. B. GitHub Pages) verarbeitet der Hosting-Anbieter automatisch technisch erforderliche Verbindungsdaten in Server-Logfiles (etwa IP-Adresse, Zeitpunkt des Abrufs, angeforderte Datei sowie Browser- und Betriebssysteminformationen), um die Seite auszuliefern (Art. 6 Abs. 1 lit. f DSGVO). Der Betreiber dieser Anwendung erstellt keine Nutzungsprofile und setzt keine eigene Webanalyse ein.'
    : 'When accessed online via a web host (such as GitHub Pages), the hosting provider automatically processes technically necessary connection data in server log files (such as IP address, date and time of access, requested file, and browser/operating-system information) to deliver the page (Art. 6(1)(f) GDPR). The operator of this application does not create user profiles and runs no web analytics.'));

  body.append(element('h3', de ? '4. Lokaler Browserspeicher (localStorage)' : '4. Local Browser Storage (localStorage)'));
  body.append(element('p', de
    ? 'Zur Speicherung deiner Bedieneinstellungen nutzt die App ausschließlich den lokalen Speicher deines Browsers (localStorage). Diese Daten verlassen dein Gerät nicht; Cookies, sessionStorage oder IndexedDB werden nicht verwendet:'
    : 'To remember your interface preferences between sessions, the app uses your browser’s localStorage only. These values never leave your device; cookies, sessionStorage, and IndexedDB are not used:'));
  body.append(listFromEntries(de ? [
    { code: true, lead: 'counterpoint_lang', rest: ' – gewählte Oberflächensprache (Deutsch oder Englisch)' },
    { code: true, lead: 'counterpoint_pane_layout_v1', rest: ' – individuell angepasste Fenstergrößen und Zustand der Seitenleiste' },
    { code: true, lead: 'counterpoint.ruleProfile.1', rest: ' – optional im Regelmenü angepasste Regelgewichtungen und -stufen' },
  ] : [
    { code: true, lead: 'counterpoint_lang', rest: ' — selected interface language (English or German)' },
    { code: true, lead: 'counterpoint_pane_layout_v1', rest: ' — custom desktop pane sizes and sidebar collapse state' },
    { code: true, lead: 'counterpoint.ruleProfile.1', rest: ' — optional custom rule weights and levels changed in the Rules dialog' },
  ]));
  body.append(element('p', de
    ? 'Du kannst diese Einträge jederzeit über die Website-Daten deines Browsers löschen oder das Layout und Regelprofil direkt in der App zurücksetzen.'
    : 'You can delete these entries at any time via your browser’s site data settings, or reset the layout and rule profile directly inside the app.'));

  body.append(element('h3', de ? '5. Externer Link zu PayPal' : '5. External Link to PayPal'));
  const paypalP = element('p');
  if (de) {
    paypalP.append(
      document.createTextNode('Beim normalen Nutzen der App fließen keine Daten an PayPal — es sind kein PayPal-SDK, kein Embed und keine externen Skripte oder Cookies eingebunden. Erst beim Klick auf den freiwilligen Unterstützungslink („Kaffee ausgeben“) öffnet sich PayPal in einem neuen Tab. Ab dort verarbeitet PayPal (PayPal (Europe) S.à r.l. et Cie, S.C.A., 22-24 Boulevard Royal, L-2449 Luxemburg) deine Daten in eigener Verantwortung. Weitere Informationen findest du in der '),
      externalLink(PAYPAL_PRIVACY_URL, 'Datenschutzerklärung von PayPal'),
      document.createTextNode('.'),
    );
  } else {
    paypalP.append(
      document.createTextNode('During normal use of this app, no data is sent to PayPal — no PayPal SDK, no embedded widgets, and no external scripts or cookies are loaded. Only when you click the voluntary support link (“Buy a coffee”) does PayPal open in a new tab. From that point onward, PayPal (PayPal (Europe) S.à r.l. et Cie, S.C.A., 22-24 Boulevard Royal, L-2449 Luxembourg) processes your data under its own responsibility. For details, see '),
      externalLink(PAYPAL_PRIVACY_URL, 'PayPal’s Privacy Statement'),
      document.createTextNode('.'),
    );
  }
  body.append(paypalP);

  body.append(element('h3', de ? '6. Kontaktaufnahme per E-Mail' : '6. Contact by Email'));
  body.append(element('p', de
    ? 'Wenn du per E-Mail Kontakt aufnimmst, werden deine E-Mail-Adresse und deine Nachricht ausschließlich zur Bearbeitung deiner Anfrage verarbeitet (Art. 6 Abs. 1 lit. b bzw. lit. f DSGVO) und gelöscht, sobald sie für diesen Zweck nicht mehr erforderlich sind und keine gesetzlichen Aufbewahrungspflichten entgegenstehen.'
    : 'If you contact the operator by email, your email address and message are processed solely to handle your inquiry (Art. 6(1)(b) or (f) GDPR) and deleted once they are no longer needed for that purpose, unless statutory retention obligations apply.'));

  body.append(element('h3', de ? '7. Rechte der betroffenen Personen' : '7. Your Rights under the GDPR'));
  body.append(element('p', de
    ? 'Soweit personenbezogene Daten verarbeitet werden, stehen dir nach der DSGVO folgende Rechte zu:'
    : 'Where personal data is processed, you have the following rights under the GDPR:'));
  body.append(listFromEntries(de ? [
    { lead: 'Auskunft', rest: ' über die zu deiner Person gespeicherten Daten (Art. 15 DSGVO)' },
    { lead: 'Berichtigung', rest: ' unrichtiger oder unvollständiger Daten (Art. 16 DSGVO)' },
    { lead: 'Löschung', rest: ' gespeicherter Daten (Art. 17 DSGVO)' },
    { lead: 'Einschränkung der Verarbeitung', rest: ' (Art. 18 DSGVO)' },
    { lead: 'Datenübertragbarkeit', rest: ' (Art. 20 DSGVO)' },
    { lead: 'Widerspruch', rest: ' gegen die Verarbeitung (Art. 21 DSGVO)' },
    { lead: 'Beschwerderecht', rest: ' bei einer Datenschutz-Aufsichtsbehörde (Art. 77 DSGVO)' },
  ] : [
    { lead: 'Access', rest: ' to personal data stored about you (Art. 15 GDPR)' },
    { lead: 'Rectification', rest: ' of inaccurate or incomplete data (Art. 16 GDPR)' },
    { lead: 'Erasure', rest: ' of stored data (Art. 17 GDPR)' },
    { lead: 'Restriction of processing', rest: ' (Art. 18 GDPR)' },
    { lead: 'Data portability', rest: ' (Art. 20 GDPR)' },
    { lead: 'Objection', rest: ' to processing (Art. 21 GDPR)' },
    { lead: 'Complaint', rest: ' to a data protection supervisory authority (Art. 77 GDPR)' },
  ]));

  return body;
}

export function initLegalDialog() {
  const dialog = document.getElementById('legalDialog');
  const footerNav = document.getElementById('legalFooter');
  const imprintBtn = document.getElementById('imprintBtn');
  const privacyBtn = document.getElementById('privacyBtn');
  const coffeeLink = document.getElementById('coffeeLink');
  const coffeeLinkLabel = document.getElementById('coffeeLinkLabel');
  const solveToastLink = document.getElementById('solveToastLink');
  const solveToastLinkLabel = document.getElementById('solveToastLinkLabel');
  let activeSection = null;

  function render() {
    if (!dialog || !activeSection) return;
    const lang = getLang();
    const de = lang === 'de';
    const isImprint = activeSection === 'imprint';
    const titleText = isImprint
      ? (de ? 'Impressum' : 'Imprint')
      : (de ? 'Datenschutzerklärung' : 'Privacy Policy');

    dialog.setAttribute('aria-label', titleText);

    const head = element('div', null, 'legal-dialog-head');
    const title = element('h2', titleText);
    const actions = element('div', null, 'legal-dialog-actions');
    const otherSection = isImprint ? 'privacy' : 'imprint';
    const otherLabel = isImprint
      ? (de ? 'Datenschutz' : 'Privacy')
      : (de ? 'Impressum' : 'Imprint');
    const switchBtn = action(otherLabel, () => open(otherSection));
    const closeBtn = action(de ? 'Schließen' : 'Close', () => dialog.close());
    actions.append(switchBtn, closeBtn);
    head.append(title, actions);

    const body = isImprint
      ? buildImprintBody(lang, () => open('privacy'))
      : buildPrivacyBody(lang, () => open('imprint'));

    dialog.replaceChildren(head, body);
    dialog.scrollTop = 0;
  }

  function open(section) {
    if (!dialog) return;
    activeSection = section === 'privacy' ? 'privacy' : 'imprint';
    render();
    if (!dialog.open) dialog.showModal();
  }

  function localize() {
    const de = getLang() === 'de';
    if (footerNav) footerNav.setAttribute('aria-label', de ? 'Rechtliches' : 'Legal');
    if (imprintBtn) imprintBtn.textContent = de ? 'Impressum' : 'Imprint';
    if (privacyBtn) privacyBtn.textContent = de ? 'Datenschutz' : 'Privacy';
    const externalHint = de
      ? 'Kaffee ausgeben über PayPal (öffnet neuen Tab)'
      : 'Buy a coffee via PayPal (opens in a new tab)';
    const buttonText = de ? 'Kaffee ausgeben · PayPal' : 'Buy a coffee · PayPal';
    for (const link of [coffeeLink, solveToastLink]) {
      if (!link) continue;
      link.href = SUPPORT_URL;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = externalHint;
      link.setAttribute('aria-label', externalHint);
    }
    for (const label of [coffeeLinkLabel, solveToastLinkLabel]) {
      if (label) label.textContent = buttonText;
    }
    if (dialog?.open && activeSection) render();
  }

  if (imprintBtn) imprintBtn.addEventListener('click', () => open('imprint'));
  if (privacyBtn) privacyBtn.addEventListener('click', () => open('privacy'));
  if (dialog) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      activeSection = null;
      dialog.replaceChildren();
    });
  }

  return { open, localize };
}
