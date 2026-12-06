/**
 * Shared staff marquee drag-selection, SVG hit conversion, and in-memory clipboard
 * used by the Cantus editor and later by interactive score editing.
 */

let clipboard = null;

export function setStaffClipboard(clip) {
  clipboard = clip ? structuredClone(clip) : null;
}

export function getStaffClipboard() {
  return clipboard ? structuredClone(clipboard) : null;
}

export function clientToSvgPoint(svg, clientX, clientY) {
  if (!svg) return null;
  const matrix = svg.getScreenCTM?.();
  if (!matrix) return null;
  const pt = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x: pt.x, y: pt.y };
}

export function normalizeStepRange(a, b) {
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

function nearestStepInCell(cell, x, barSteps) {
  const idx = cell.stepX.reduce(
    (best, mark, i, all) => (Math.abs(mark - x) < Math.abs(all[best] - x) ? i : best),
    0,
  );
  return Math.max(0, Math.min(barSteps - 1, idx));
}

/**
 * Computes `[startStep, endStep)` from a marquee rectangle intersecting staff measure cells.
 */
export function selectStepRangeFromMarquee(cells, rect, barSteps, maxMeasures = null) {
  if (!cells?.length || !rect) return null;
  const x1 = Math.min(rect.x1, rect.x2);
  const x2 = Math.max(rect.x1, rect.x2);
  const y1 = Math.min(rect.y1, rect.y2);
  const y2 = Math.max(rect.y1, rect.y2);

  const usableCells = maxMeasures == null
    ? cells
    : cells.filter(c => c.measure < maxMeasures);

  const hitCells = usableCells.filter(cell =>
    x2 >= cell.left && x1 <= cell.right
    && y2 >= cell.rowTop && y1 <= cell.rowTop + cell.rowHeight
  );
  if (!hitCells.length) return null;

  hitCells.sort((a, b) => a.measure - b.measure);
  const firstCell = hitCells[0];
  const lastCell = hitCells[hitCells.length - 1];

  // Expand to full measures when spanning multiple bars or covering most of one bar
  if (hitCells.length > 1) {
    return {
      startStep: firstCell.measure * barSteps,
      endStep: (lastCell.measure + 1) * barSteps,
      isWholeBars: true,
    };
  }

  const cell = firstCell;
  const cellWidth = Math.max(1, cell.right - cell.left);
  const overlapWidth = Math.min(x2, cell.right) - Math.max(x1, cell.left);
  if (overlapWidth / cellWidth >= 0.65) {
    return {
      startStep: cell.measure * barSteps,
      endStep: (cell.measure + 1) * barSteps,
      isWholeBars: true,
    };
  }

  // Otherwise check intersected noteheads/events inside this measure
  const intersectedAnchors = (cell.anchors || []).filter(anchor =>
    anchor.event && anchor.x >= x1 - 8 && anchor.x <= x2 + 8
  );
  if (intersectedAnchors.length) {
    const startStep = cell.measure * barSteps + Math.min(...intersectedAnchors.map(a => a.step));
    const endStep = cell.measure * barSteps + Math.max(...intersectedAnchors.map(a => a.step + (a.event.dur || 1)));
    return {
      startStep,
      endStep,
      isWholeBars: startStep === cell.measure * barSteps && endStep === (cell.measure + 1) * barSteps,
    };
  }

  // Fallback: map horizontal bounds to nearest steps in the bar
  const s1 = nearestStepInCell(cell, x1, barSteps);
  const s2 = nearestStepInCell(cell, x2, barSteps);
  const lo = Math.min(s1, s2);
  const hi = Math.max(s1, s2) + 1;
  return {
    startStep: cell.measure * barSteps + lo,
    endStep: cell.measure * barSteps + hi,
    isWholeBars: lo === 0 && hi === barSteps,
  };
}

/**
 * Attaches marquee drag & click differentiation to an interactive staff container.
 */
export function createMarqueeDrag({ element, getSvg, shouldDrag, onClick, onDragSelect }) {
  let state = null;
  let dragging = false;

  function removeRect(rectEl) {
    rectEl?.remove();
  }

  function updateRectEl(rectEl, x1, y1, x2, y2) {
    rectEl.setAttribute('x', String(Math.min(x1, x2)));
    rectEl.setAttribute('y', String(Math.min(y1, y2)));
    rectEl.setAttribute('width', String(Math.max(1, Math.abs(x2 - x1))));
    rectEl.setAttribute('height', String(Math.max(1, Math.abs(y2 - y1))));
  }

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    const svg = getSvg();
    const pt = clientToSvgPoint(svg, event.clientX, event.clientY);
    if (!pt) return;
    state = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startSvg: pt,
      lastSvg: pt,
      svg,
      allowDrag: Boolean(shouldDrag?.(event)),
      moved: false,
      rectEl: null,
    };
    dragging = false;
    try { element.setPointerCapture?.(event.pointerId); } catch { /* ignore */ }
  };

  const onPointerMove = (event) => {
    if (!state || event.pointerId !== state.pointerId) return;
    const dx = event.clientX - state.startClientX;
    const dy = event.clientY - state.startClientY;
    const dist = Math.hypot(dx, dy);
    if (!state.moved && state.allowDrag && dist > 4) {
      state.moved = true;
      dragging = true;
      const rectEl = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rectEl.setAttribute('class', 'editor-marquee');
      rectEl.setAttribute('rx', '3');
      state.svg.append(rectEl);
      state.rectEl = rectEl;
    }
    if (state.moved && state.rectEl) {
      const pt = clientToSvgPoint(state.svg, event.clientX, event.clientY) || state.lastSvg;
      state.lastSvg = pt;
      updateRectEl(state.rectEl, state.startSvg.x, state.startSvg.y, pt.x, pt.y);
      onDragSelect?.({
        x1: state.startSvg.x,
        y1: state.startSvg.y,
        x2: pt.x,
        y2: pt.y,
      }, event, true);
    }
  };

  const finish = (event, canceled = false) => {
    if (!state || event.pointerId !== state.pointerId) return;
    const current = state;
    state = null;
    dragging = false;
    removeRect(current.rectEl);
    try { element.releasePointerCapture?.(event.pointerId); } catch { /* ignore */ }
    if (canceled) return;
    if (current.moved) {
      const pt = clientToSvgPoint(current.svg, event.clientX, event.clientY) || current.lastSvg;
      onDragSelect?.({
        x1: current.startSvg.x,
        y1: current.startSvg.y,
        x2: pt.x,
        y2: pt.y,
      }, event, false);
    } else {
      onClick?.(event);
    }
  };

  const onPointerUp = (event) => finish(event, false);
  const onPointerCancel = (event) => finish(event, true);

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerUp);
  element.addEventListener('pointercancel', onPointerCancel);

  return {
    isDragging: () => dragging,
    destroy() {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerCancel);
    },
  };
}
