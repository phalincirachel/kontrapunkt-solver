/**
 * Resizable 3-pane desktop layout controller (Cantus top-left, Score bottom-left, Ensemble right).
 * Keeps mobile (<= 925px) and touch-only devices in a fixed, non-resizable layout.
 */

const STORAGE_KEY = 'counterpoint_pane_layout_v1';
const MOBILE_LAYOUT_QUERY = '(max-width: 925px), (hover: none) and (pointer: coarse)';
const DEFAULT_ENSEMBLE_W = 326;
const MIN_ENSEMBLE_W = 204;
const COLLAPSE_THRESHOLD_W = 152;
const COLLAPSED_RAIL_W = 44;
const MIN_MAIN_W = 360;
const MIN_CANTUS_H = 132;
const MAX_CANTUS_H = 700;
const MIN_ENSEMBLE_H = 176;
const MAX_ENSEMBLE_H = 980;
const MIN_SCORE_H = 240;
const MAX_SCORE_H = 1800;
const MIN_PAPER_H = 132;

function readSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSaved(state) {
  try {
    const clean = {};
    if (typeof state.ensembleW === 'number' && state.ensembleW !== DEFAULT_ENSEMBLE_W) clean.ensembleW = Math.round(state.ensembleW);
    if (state.ensembleCollapsed) clean.ensembleCollapsed = true;
    if (typeof state.cantusH === 'number') clean.cantusH = Math.round(state.cantusH);
    if (typeof state.ensembleH === 'number') clean.ensembleH = Math.round(state.ensembleH);
    if (typeof state.scoreH === 'number') clean.scoreH = Math.round(state.scoreH);
    if (typeof state.paperH === 'number') clean.paperH = Math.round(state.paperH);
    if (Object.keys(clean).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* ignore storage restrictions */ }
}

export function initPaneLayout({ onResize } = {}) {
  const workspace = document.getElementById('workspace');
  const cantusPane = document.getElementById('cantusPane');
  const ensemblePane = document.getElementById('ensemblePane');
  const scorePane = document.getElementById('resultSection');
  const splitV = document.getElementById('splitMainEnsemble');
  const splitH = document.getElementById('splitCantusScore');
  const resizeEnsBottom = document.getElementById('resizeEnsembleBottom');
  const resizeScoreBottom = document.getElementById('resizeScoreBottom');
  const paper = document.getElementById('scoreContainer');
  const splitScoreRules = document.getElementById('splitScoreRules');
  const collapseBtn = document.getElementById('ensembleCollapseBtn');
  const railTab = document.getElementById('ensembleRailTab');
  if (!workspace || !cantusPane || !ensemblePane || !scorePane) {
    return { refreshLocale() {} };
  }

  const saved = readSaved();
  let lastTFn = null;
  const state = {
    ensembleW: typeof saved.ensembleW === 'number' ? saved.ensembleW : DEFAULT_ENSEMBLE_W,
    ensembleCollapsed: Boolean(saved.ensembleCollapsed),
    cantusH: typeof saved.cantusH === 'number' ? saved.cantusH : null,
    ensembleH: typeof saved.ensembleH === 'number' ? saved.ensembleH : null,
    scoreH: typeof saved.scoreH === 'number' ? saved.scoreH : null,
    paperH: typeof saved.paperH === 'number' ? saved.paperH : null,
  };

  function isMobileLayout() {
    return window.matchMedia ? window.matchMedia(MOBILE_LAYOUT_QUERY).matches : window.innerWidth <= 925;
  }

  function maxEnsembleWidth() {
    // In mobile/touch layout the workspace width says nothing about the saved desktop split.
    if (isMobileLayout()) return 540;
    const wsW = workspace.clientWidth || 1200;
    return Math.max(MIN_ENSEMBLE_W, Math.min(540, wsW - MIN_MAIN_W - (splitV?.offsetWidth ?? 0)));
  }

  function clampEnsembleWidth(w) {
    return Math.round(Math.max(MIN_ENSEMBLE_W, Math.min(maxEnsembleWidth(), w)));
  }

  function apply() {
    state.ensembleW = clampEnsembleWidth(state.ensembleW);
    const activeW = state.ensembleCollapsed ? COLLAPSED_RAIL_W : state.ensembleW;
    workspace.style.setProperty('--ensemble-w', `${activeW}px`);
    workspace.dataset.ensembleCollapsed = String(state.ensembleCollapsed);
    ensemblePane.dataset.collapsed = String(state.ensembleCollapsed);
    if (railTab) railTab.hidden = !state.ensembleCollapsed;
    if (collapseBtn) {
      collapseBtn.setAttribute('aria-expanded', String(!state.ensembleCollapsed));
      if (lastTFn) {
        const lbl = lastTFn(state.ensembleCollapsed ? 'paneExpandEnsemble' : 'paneCollapseEnsemble');
        collapseBtn.setAttribute('aria-label', lbl);
        collapseBtn.setAttribute('title', lbl);
      }
    }

    if (state.cantusH != null) {
      const h = Math.round(Math.max(MIN_CANTUS_H, Math.min(MAX_CANTUS_H, state.cantusH)));
      state.cantusH = h;
      workspace.style.setProperty('--cantus-h', `${h}px`);
      cantusPane.dataset.sized = 'true';
    } else {
      workspace.style.removeProperty('--cantus-h');
      delete cantusPane.dataset.sized;
    }

    if (state.ensembleH != null && !state.ensembleCollapsed) {
      const h = Math.round(Math.max(MIN_ENSEMBLE_H, Math.min(MAX_ENSEMBLE_H, state.ensembleH)));
      state.ensembleH = h;
      ensemblePane.style.setProperty('--pane-h', `${h}px`);
      ensemblePane.dataset.sized = 'true';
    } else {
      ensemblePane.style.removeProperty('--pane-h');
      delete ensemblePane.dataset.sized;
    }

    if (state.scoreH != null) {
      const h = Math.round(Math.max(MIN_SCORE_H, Math.min(MAX_SCORE_H, state.scoreH)));
      state.scoreH = h;
      scorePane.style.setProperty('--pane-h', `${h}px`);
      scorePane.dataset.sized = 'true';
    } else {
      scorePane.style.removeProperty('--pane-h');
      delete scorePane.dataset.sized;
    }

    scorePane.toggleAttribute('data-paper-sized', state.paperH != null);
    if (state.paperH == null) {
      scorePane.style.removeProperty('--paper-height');
    } else {
      state.paperH = Math.round(Math.max(MIN_PAPER_H, Math.min(MAX_SCORE_H, state.paperH)));
      scorePane.style.setProperty('--paper-height', state.paperH + 'px');
    }
    writeSaved(state);
    if (onResize) onResize();
  }

  function startDrag(handle, mode, onStart, onMove) {
    if (!handle) return;
    handle.addEventListener('pointerdown', (event) => {
      if (isMobileLayout() || event.button !== 0 || event.target.closest('button')) return;
      event.preventDefault();
      try { handle.setPointerCapture(event.pointerId); } catch { /* synthetic events */ }
      handle.dataset.dragging = 'true';
      document.body.dataset.resizing = mode;
      const ctx = onStart(event);

      const move = (e) => {
        onMove(e, ctx);
        apply();
      };
      const end = () => {
        delete handle.dataset.dragging;
        delete document.body.dataset.resizing;
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }

  // 1. Vertical splitter: Left (Cantus + Score) <-> Right (Ensemble)
  startDrag(
    splitV,
    'col',
    (e) => ({ startX: e.clientX, startW: ensemblePane.getBoundingClientRect().width }),
    (e, ctx) => {
      const rawW = ctx.startW - (e.clientX - ctx.startX);
      if (rawW < COLLAPSE_THRESHOLD_W) {
        state.ensembleCollapsed = true;
      } else {
        state.ensembleCollapsed = false;
        state.ensembleW = clampEnsembleWidth(rawW);
      }
    },
  );
  splitV?.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    state.ensembleCollapsed = false;
    state.ensembleW = DEFAULT_ENSEMBLE_W;
    apply();
  });
  splitV?.addEventListener('keydown', (e) => {
    if (e.target !== splitV) return;
    const step = e.shiftKey ? 56 : 24;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      state.ensembleCollapsed = false;
      state.ensembleW = clampEnsembleWidth(state.ensembleW + step);
      apply();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = state.ensembleW - step;
      if (next < COLLAPSE_THRESHOLD_W) state.ensembleCollapsed = true;
      else state.ensembleW = clampEnsembleWidth(next);
      apply();
    } else if (e.key === 'Enter' || e.key === '0') {
      e.preventDefault();
      state.ensembleCollapsed = false;
      state.ensembleW = DEFAULT_ENSEMBLE_W;
      apply();
    }
  });

  // Collapse / expand Ensemble button & rail tab
  collapseBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.ensembleCollapsed = !state.ensembleCollapsed;
    apply();
  });
  railTab?.addEventListener('click', () => {
    state.ensembleCollapsed = false;
    apply();
    collapseBtn?.focus({ preventScroll: true });
  });

  // 2. Horizontal splitter: Cantus <-> Score
  startDrag(
    splitH,
    'row',
    (e) => ({ startY: e.clientY, startH: cantusPane.getBoundingClientRect().height }),
    (e, ctx) => {
      state.cantusH = Math.max(MIN_CANTUS_H, Math.min(MAX_CANTUS_H, ctx.startH + (e.clientY - ctx.startY)));
    },
  );
  splitH?.addEventListener('dblclick', () => {
    state.cantusH = null;
    apply();
  });
  splitH?.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 56 : 24;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const base = state.cantusH ?? cantusPane.getBoundingClientRect().height;
      state.cantusH = Math.max(MIN_CANTUS_H, Math.min(MAX_CANTUS_H, base + (e.key === 'ArrowDown' ? step : -step)));
      apply();
    } else if (e.key === 'Enter' || e.key === '0') {
      e.preventDefault();
      state.cantusH = null;
      apply();
    }
  });

  // 3. Bottom edge of Ensemble pane
  startDrag(
    resizeEnsBottom,
    'row',
    (e) => ({ startY: e.clientY, startH: ensemblePane.getBoundingClientRect().height }),
    (e, ctx) => {
      state.ensembleH = Math.max(MIN_ENSEMBLE_H, Math.min(MAX_ENSEMBLE_H, ctx.startH + (e.clientY - ctx.startY)));
    },
  );
  resizeEnsBottom?.addEventListener('dblclick', () => {
    state.ensembleH = null;
    apply();
  });
  resizeEnsBottom?.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 56 : 24;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const base = state.ensembleH ?? ensemblePane.getBoundingClientRect().height;
      state.ensembleH = Math.max(MIN_ENSEMBLE_H, Math.min(MAX_ENSEMBLE_H, base + (e.key === 'ArrowDown' ? step : -step)));
      apply();
    } else if (e.key === 'Enter' || e.key === '0') {
      e.preventDefault();
      state.ensembleH = null;
      apply();
    }
  });

  // The music and the whole score pane have independent lower edges.
  function bindScoreHeight(handle, target, key) {
    if (!handle || !target) return;
    const height = () => target.getBoundingClientRect().height;
    startDrag(handle, 'row',
      e => ({ startY: e.clientY, startH: height() }),
      (e, ctx) => { state[key] = ctx.startH + e.clientY - ctx.startY; });
    handle.addEventListener('dblclick', () => {
      state[key] = null;
      apply();
    });
    handle.addEventListener('keydown', e => {
      const step = e.shiftKey ? 56 : 24;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        state[key] = height() + (e.key === 'ArrowDown' ? step : -step);
      } else if (e.key === 'Enter' || e.key === '0') {
        state[key] = null;
      } else return;
      e.preventDefault();
      apply();
    });
  }
  bindScoreHeight(resizeScoreBottom, scorePane, 'scoreH');
  bindScoreHeight(splitScoreRules, paper, 'paperH');
  if (splitScoreRules && paper) {
    splitScoreRules.setAttribute('aria-valuemin', MIN_PAPER_H);
    splitScoreRules.setAttribute('aria-valuemax', MAX_SCORE_H);
    new ResizeObserver(() => {
      splitScoreRules.setAttribute('aria-valuenow', paper.offsetHeight);
    }).observe(paper);
  }

  // A taller panel must scroll with the page so its last controls stay reachable.
  function updateEnsembleStickiness() {
    const fits = !isMobileLayout() && ensemblePane.offsetHeight + 24 <= window.innerHeight;
    ensemblePane.toggleAttribute('data-fits-viewport', fits);
  }
  new ResizeObserver(updateEnsembleStickiness).observe(ensemblePane, { box: 'border-box' });

  window.addEventListener('resize', () => {
    updateEnsembleStickiness();
    if (!isMobileLayout() && !state.ensembleCollapsed) {
      const clamped = clampEnsembleWidth(state.ensembleW);
      if (clamped !== state.ensembleW) {
        state.ensembleW = clamped;
        apply();
      }
    }
  });

  apply();

  return {
    refreshLocale(tFn) {
      lastTFn = tFn;
      const hint = tFn('paneResizeHint');
      if (splitV) {
        splitV.setAttribute('aria-label', tFn('paneResizeEnsembleW'));
        splitV.setAttribute('title', hint);
      }
      if (splitH) {
        splitH.setAttribute('aria-label', tFn('paneResizeCantusH'));
        splitH.setAttribute('title', hint);
      }
      if (resizeEnsBottom) {
        resizeEnsBottom.setAttribute('aria-label', tFn('paneResizeEnsembleH'));
        resizeEnsBottom.setAttribute('title', hint);
      }
      if (resizeScoreBottom) {
        resizeScoreBottom.setAttribute('aria-label', tFn('paneResizeScoreH'));
        resizeScoreBottom.setAttribute('title', hint);
      }
      if (splitScoreRules) {
        splitScoreRules.setAttribute('aria-label', tFn('paneResizePaperH'));
        splitScoreRules.setAttribute('title', hint);
      }
      if (collapseBtn) {
        const lbl = tFn(state.ensembleCollapsed ? 'paneExpandEnsemble' : 'paneCollapseEnsemble');
        collapseBtn.setAttribute('aria-label', lbl);
        collapseBtn.setAttribute('title', lbl);
      }
      if (railTab) {
        railTab.setAttribute('aria-label', tFn('paneExpandEnsemble'));
        railTab.setAttribute('title', tFn('paneExpandEnsemble'));
        const railLabel = document.getElementById('ensembleRailLabel');
        if (railLabel) railLabel.textContent = tFn('settingsTitle');
      }
    },
  };
}
