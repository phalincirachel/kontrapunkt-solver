/**
 * Zero-dependency bundler that packs `app/index.html` + `app/src/**` (including the Web Worker!)
 * into a single self-contained `app/standalone.html` file that works even via `file://` double-click!
 *
 * Uses isolated per-module closures (eliminating any variable collisions) and validates syntax via `node:vm`.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');

const ALL_MODULES = [
  'src/theory/constants.js',
  'src/theory/meter.js',
  'src/theory/key.js',
  'src/theory/score.js',
  'src/theory/barLeap.js',
  'src/theory/phrase.js',
  'src/theory/locks.js',
  'src/theory/checkedScore.js',
  'src/theory/harmonyEdit.js',
  'src/theory/floridRhythm.js',
  'src/theory/dissonance.js',
  'src/io/parsers.js',
  'src/io/musicxml.js',
  'src/io/musicxmlImport.js',
  'src/io/timedImport.js',
  'src/theory/soggetto.js',
  'src/validator/nct.js',
  'src/validator/validator.js',
  'src/solver/judge.js',
  'src/solver/entryPlan.js',
  'src/solver/ear.js',
  'src/solver/figures.js',
  'src/solver/musicality.js',
  'src/solver/texture.js',
  'src/solver/preview.js',
  'src/solver/repair.js',
  'src/solver/variants.js',
  'src/solver/skeleton.js',
  'src/solver/melodyHarmony.js',
  'src/solver/fixedMelody.js',
  'src/solver/speciesFive.js',
  'src/solver/profileSearch.js',
  'src/solver/refine.js',
  'src/solver/undecided.js',
  'src/solver/writer.js',
  'src/solver/rewrite.js',
  'src/solver/rest.js',
  'src/solver/imitation.js',
  'src/solver/solver.js',
  'src/solver/composeAround.js',
  'src/solver/recompose.js',
  'src/worker/solverPool.js',
  'src/worker/solver.worker.js',
  'src/ui/i18n.js',
  'src/ui/dom.js',
  'src/ui/audioPlayer.js',
  'src/ui/notation.js',
  'src/ui/staffInteraction.js',
  'src/ui/melodyDraft.js',
  'src/ui/melodyEditor.js',
  'src/ui/diagnostics.js',
  'src/ui/scoreRenderer.js',
  'src/ui/resultEditor.js',
  'src/ui/scoreControls.js',
  'src/ui/paneLayout.js',
  'src/ui/legalDialog.js',
  'src/ui/ruleHelpDe.js',
  'src/ui/ruleMenu.js',
  'src/validator/ruleProfile.js',
  'src/ui/main.js',
];

function normalizeRel(fromModule, spec) {
  const dir = path.posix.dirname(fromModule);
  return path.posix.normalize(path.posix.join(dir, spec));
}

function transformModuleToCommonFactory(relPath, code) {
  let out = code.replace(/import\.meta\.url/g, '"https://localhost/"');

  // Lazy imports must also resolve from the bundle when opened via file://.
  out = out.replace(/\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g, (_, spec) => {
    const target = normalizeRel(relPath, spec);
    if (!moduleSet.has(target)) missingImports.push(`${relPath} -> ${target}`);
    return `Promise.resolve().then(() => __require(${JSON.stringify(target)}))`;
  });

  // Transform `import { a, b as c } from './foo.js';` (single or multi-line)
  out = out.replace(/^\s*import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?\s*$/gm, (_, importsList, spec) => {
    const target = normalizeRel(relPath, spec);
    const bindings = importsList
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => s.replace(/\s+as\s+/g, ': '))
      .join(', ');
    return `const { ${bindings} } = __require(${JSON.stringify(target)});`;
  });

  // Transform `import './foo.js';`
  out = out.replace(/^\s*import\s*['"]([^'"]+)['"];?\s*$/gm, (_, spec) => {
    const target = normalizeRel(relPath, spec);
    return `__require(${JSON.stringify(target)});`;
  });

  const exportedNames = [];

  // Named declarations include both regular and async generator functions.
  out = out.replace(/^\s*export\s+((?:async\s+)?function(?:\s*\*)?|class|const|let)\s+([A-Za-z0-9_$]+)/gm, (_, kw, name) => {
    exportedNames.push(name);
    return `${kw} ${name}`;
  });

  // Transform `export { a, b };`
  out = out.replace(/^\s*export\s*\{([^}]*)\};?\s*$/gm, (_, list) => {
    for (const item of list.split(',').map(s => s.trim()).filter(Boolean)) {
      exportedNames.push(item);
    }
    return '';
  });

  const exportAssigns = exportedNames.map(n => `__exports.${n} = ${n};`).join('\n');
  return `${out}\n${exportAssigns}`;
}

const moduleSet = new Set(ALL_MODULES);
const missingImports = [];
const registryEntries = ALL_MODULES.map((rel) => {
  const raw = fs.readFileSync(path.join(appRoot, rel), 'utf8');
  for (const [, spec] of raw.matchAll(/^\s*import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"];?\s*$/gm)) {
    const target = normalizeRel(rel, spec);
    if (!moduleSet.has(target)) missingImports.push(`${rel} -> ${target}`);
  }
  const body = transformModuleToCommonFactory(rel, raw);
  return `${JSON.stringify(rel)}: function(__exports, __require) {\n${body}\n}`;
});
if (missingImports.length) {
  throw new Error(`Missing modules in ALL_MODULES:\n  ${missingImports.join('\n  ')}`);
}

const runtimeCore = `function __createRuntime(factories) {
  const cache = {};
  return function __require(id) {
    if (cache[id]) return cache[id];
    const exportsObj = {};
    cache[id] = exportsObj;
    factories[id](exportsObj, __require);
    return exportsObj;
  };
}`;

const bundleScript = `(function() {
  "use strict";
  const __FACTORIES = {\n${registryEntries.join(',\n')}\n  };
  ${runtimeCore}

  // Serialize the worker code only on the first search, then reuse it for helpers.
  let workerUrl;
  window.__getSolverWorkerUrl = () => {
    if (workerUrl) return workerUrl;
    const fnEntries = Object.keys(__FACTORIES).map(k => JSON.stringify(k) + ": " + __FACTORIES[k].toString()).join(",\\n");
    const workerCode = '"use strict";\\nconst __FACTORIES = {' + fnEntries + '};\\n' + ${JSON.stringify(runtimeCore)} + '\\nconst req = __createRuntime(__FACTORIES); req("src/worker/solver.worker.js");';
    const blob = new Blob([workerCode], { type: 'application/javascript' });
    workerUrl = URL.createObjectURL(blob);
    return workerUrl;
  };

  const __req = __createRuntime(__FACTORIES);
  __req("src/ui/main.js").initApp();
})();`;

// Validate generated JS syntax using Node's VM compiler before writing!
new vm.Script(bundleScript);

const indexHtml = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
const safeScript = `<script>\n${bundleScript.replace(/<\/script/gi, '<\\/script')}\n</script>`;
const vendorPath = './vendor/vexflow-bravura.js';
const vendorTag = `<script defer src="${vendorPath}"></script>`;
if (!indexHtml.includes(vendorTag)) throw new Error('VexFlow script tag missing from index.html.');
const vendorCode = fs.readFileSync(path.join(appRoot, vendorPath), 'utf8').replace(/\n\/\/# sourceMappingURL=.*$/, '');
const notices = ['vexflow-LICENSE.txt', 'bravura-LICENSE.txt']
  .map(filename => fs.readFileSync(path.join(appRoot, 'vendor', filename), 'utf8')).join('\n');
new vm.Script(vendorCode);
const standaloneHtml = indexHtml
  .replace(/^.*<!-- (?:Browsers refuse modules|Fetch everything the two).*-->\r?\n/gm, '')
  .replace(/^\s*<script data-source-only>.*<\/script>\r?\n/gm, '')
  .replace(/^\s*<link data-source-only [^>]*>\r?\n/gm, '')
  .replace(vendorTag, () => `<!--\n${notices}\n-->\n<script>\n${vendorCode.replace(/<\/script/gi, '<\\/script')}\n</script>`)
  .replace(/<script type="module">[\s\S]*?<\/script>/, () => safeScript);

if (standaloneHtml.includes('data-source-only')) throw new Error('Source-only tags left in the standalone page.');

const outPath = path.join(appRoot, 'standalone.html');
fs.writeFileSync(outPath, standaloneHtml, 'utf8');
console.log(`Built & VM-verified standalone bundle: ${outPath} (${Math.round(standaloneHtml.length / 1024)} KB)`);
