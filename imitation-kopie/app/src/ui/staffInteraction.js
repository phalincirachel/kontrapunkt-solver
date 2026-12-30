/**
 * Shared staff marquee drag-selection, SVG hit conversion, and in-memory clipboard
 * used by the Cantus editor and later by interactive score editing.
 */

import { timeBounds } from '../theory/meter.js';

let clipboard = null;

// An explicitly picked note can span a full bar without selecting the bar itself.
export function selectsWholeBars(draft, from, to, picks) {
  if (picks.length || from == null || to == null || to <= from) return false;
  const { bar, start, end } = timeBounds(draft);
  return (from === start || from % bar === 0) && (to === end || to % bar === 0);
}

export function barSpan(first, last, bar) {
  return {
    startStep: Math.min(first, last) * bar,
    endStep: (Math.max(first, last) + 1) * bar,
    isWholeBars: true,
  };
}

// Keep the first clicked bar fixed when extending, shrinking or reversing a range.
function extendBars(draft, anchor, from, to, key) {
  const { bar, start, end } = timeBounds(draft);
  if (!draft.measures) return null;
  const last = draft.measures - 1;
  const origin = Math.min(last, Math.floor(anchor / bar));
  const left = Math.floor((from ?? anchor) / bar);
  const right = to == null ? origin : Math.floor((to - 1) / bar);
  const moving = left < origin ? left : right;
  const target = key === 'home' ? 0 : key === 'end' ? last
    : Math.max(0, Math.min(last, moving + (key === 'arrowleft' ? -1 : 1)));
  const range = barSpan(origin, target, bar);
  return {
    from: Math.max(start, range.startStep), to: Math.min(end, range.endStep),
    anchor: Math.max(start, origin * bar), step: Math.max(start, target * bar),
  };
}

export function keyboardBarRange(event, draft, step, anchor, from, to) {
  if (!event.shiftKey || event.altKey) return null;
  const key = event.key.toLowerCase();
  const arrow = key === 'arrowleft' || key === 'arrowright';
  if (arrow && !(event.ctrlKey || event.metaKey)) return null;
  if (!arrow && key !== 'home' && key !== 'end') return null;
  return extendBars(draft, anchor ?? step, from, to, key);
}

export function revealBarRange(element, range) {
  const marks = element.querySelectorAll('.editor-range-selection:not([data-secondary="true"])');
  const mark = range.step < range.anchor ? marks[0] : marks[marks.length - 1];
  mark?.scrollIntoView({block:'nearest', inline:'nearest'});
}

export function nearestMeasure(cells, x) {
  const distance = c => Math.max(0, c.left - x, x - c.right);
  return cells.reduce((best, c) => distance(c) < distance(best) ? c : best).measure;
}

// Shift+arrow moves the free edge, even after reversing direction.
export function extendByBeat(draft, anchor, from, to, delta) {
  const {start, end} = timeBounds(draft);
  const edge = from == null ? anchor : from < anchor ? from : to;
  return Math.max(start, Math.min(end, edge + delta * draft.stepsPerQuarter));
}

export function togglePick(items, item, additive) {
  if (!additive) return [item];
  const rest = items.filter(p => p.voice !== item.voice || p.start !== item.start);
  return rest.length === items.length ? [...items,item] : rest;
}

export function pickAt(draft, voice, at, event, scale = 1) {
  if (event.isRest) return {voice,start:at,end:at+event.dur*scale,rest:true};
  const note = draft.notes[event.noteIndex];
  return {voice,start:note.startStep,end:note.startStep+note.durationSteps,rest:false};
}

// Walk engraved events, including independent rest glyphs. A tie is one
// logical note even when it has heads in several measures.
export function adjacentPick(cells, draft, voice, bar, scale, at, direction) {
  let nearest = null;
  for (const cell of cells) {
    if (cell.measure >= draft.measures) continue;
    for (const anchor of cell.anchors) {
      if (!anchor.event || anchor.event.tieStop) continue;
      const start = cell.measure*bar + anchor.step*scale;
      if ((start-at)*direction <= 0) continue;
      if (!nearest || Math.abs(start-at)<Math.abs(nearest.start-at)) {
        nearest = pickAt(draft,voice,start,anchor.event,scale);
      }
    }
  }
  return nearest;
}

export function paintPicks(layer, anchors, picks, voice, barStart, scale) {
  for (const a of anchors) {
    if (!a.event) continue;
    const at = barStart + a.step*scale;
    if (!picks.some(p => p.voice === voice && p.rest === !!a.event.isRest && at >= p.start && at < p.end)) continue;
    const box = document.createElementNS(layer.namespaceURI,'rect');
    const height = a.event.isRest ? 28 : 18;
    for (const [key,val] of Object.entries({x:a.x-10,y:a.y-height/2,width:20,height,rx:5,class:'editor-picked'})) box.setAttribute(key,val);
    layer.append(box);
  }
}

export function hitAnchor(anchors, x, y) {
  let hit, distance = Infinity;
  for (const a of anchors) {
    if (!a.event) continue;
    const dx = a.x-x, dy = a.y-y;
    if (Math.abs(dx)>10 || Math.abs(dy)>(a.event.isRest ? 13 : 8)) continue;
    const d = dx*dx + dy*dy;
    if (d < distance) { hit = a; distance = d; }
  }
  return hit;
}

// Convert the score's native positions to the same eighth-note grid used
// by both editing surfaces, including scores stored at quarter resolution.
export function eighthGrid(cell, quarter) {
  if (quarter === 2) return cell.stepX;
  return cell.stepX.flatMap((x,i) => [x, (x+(cell.stepX[i+1] ?? cell.right-8))/2]);
}

export function nearestGrid(points, x, lo, hi) {
  let closest = lo;
  for (let i=lo+1; i<hi; i++) {
    if (Math.abs(points[i]-x)<Math.abs(points[closest]-x)) closest = i;
  }
  return closest;
}

export function createBeatGuide() {
  let layer, active, label, previous;
  function hide() {
    layer?.remove();
    layer = previous = null;
  }
  function show(svg, points, baseline, offset, lo, hi, pitchY = null) {
    const el = (tag, attrs) => {
      const node = document.createElementNS(svg.namespaceURI,tag);
      for (const [name,val] of Object.entries(attrs)) node.setAttribute(name,val);
      layer.append(node);
      return node;
    };
    if (previous !== points || layer?.ownerSVGElement !== svg || layer?.dataset.y !== String(baseline)) {
      hide();
      previous = points;
      layer = document.createElementNS(svg.namespaceURI,'g');
      layer.setAttribute('class','beat-guide');
      layer.dataset.y = baseline;
      svg.append(layer);
      for (let i=lo;i<hi;i++) {
        el('line',{x1:points[i],x2:points[i],y1:baseline-44,y2:baseline+4,
          class:i%2 ? 'subbeat' : 'beat'});
      }
      active = el('g',{class:'beat-target'});
      const line = el('line',{x1:0,x2:0,y1:baseline-48,y2:baseline+6});
      const box = el('rect',{x:-11,y:baseline-65,width:22,height:15,rx:4});
      label = el('text',{x:0,y:baseline-54,'text-anchor':'middle'});
      active.append(line,box,label);
      el('ellipse',{rx:5.7,ry:4,class:'beat-pitch'});
    }
    active.setAttribute('transform','translate('+points[offset]+' 0)');
    label.textContent = String(Math.floor(offset/2)+1)+(offset%2 ? '+' : '');
    const head = layer.lastElementChild;
    head.setAttribute('cx',points[offset]);
    head.setAttribute('cy',pitchY ?? baseline);
    head.setAttribute('visibility',pitchY == null ? 'hidden' : 'visible');
  }
  return {show,hide};
}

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
  if (!usableCells.length) return null;

  // On wrapped staves, follow musical order from the two endpoints. A bounding
  // rectangle would include unrelated bars to the left and right of the break.
  if (cells[0].rowTop !== cells.at(-1).rowTop) {
    const rowAt = y => cells.find(c => y < c.rowTop + c.rowHeight)?.rowTop ?? cells.at(-1).rowTop;
    const a = rowAt(rect.y1);
    const b = rowAt(rect.y2);
    if (a !== b) {
      // The trailing "+" may occupy an entire row on its own.
      const measureAt = (row, x) => Math.min(usableCells.at(-1).measure,
        nearestMeasure(cells.filter(c => c.rowTop === row), x));
      return barSpan(measureAt(a, rect.x1), measureAt(b, rect.x2), barSteps);
    }
  }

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
    return barSpan(firstCell.measure, lastCell.measure, barSteps);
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
  let scrollFrame = 0;

  function scrollAtEdge() {
    scrollFrame = 0;
    if (!state?.moved) return;
    const { pointer } = state;
    const pane = element.closest('.pane-scroll');
    const bounds = pane?.getBoundingClientRect();
    const edgeSpeed = (top, bottom) => {
      const y = pointer.clientY;
      if (y < top + 32) return -Math.min(14, Math.ceil((top + 32 - y) / 3));
      if (y > bottom - 32) return Math.min(14, Math.ceil((y - bottom + 32) / 3));
      return 0;
    };
    const {top:before, bottom} = element.getBoundingClientRect();
    // At the edge of the score, scroll its music before moving the outer pane.
    if (element.scrollHeight > element.clientHeight) {
      const speed = edgeSpeed(before, bottom);
      if (speed) {
        const previous = element.scrollTop;
        element.scrollTop += speed;
        if (previous !== element.scrollTop) onPointerMove(pointer);
        return;
      }
    }
    const limit = speed => speed > 0 ? Math.min(speed, Math.max(0, bottom - pointer.clientY))
      : Math.max(speed, Math.min(0, before - pointer.clientY));
    if (pane && pane.scrollHeight > pane.clientHeight) {
      pane.scrollTop += limit(edgeSpeed(Math.max(0, bounds.top), Math.min(innerHeight, bounds.bottom)));
    }
    if (before === element.getBoundingClientRect().top) {
      const speed = limit(edgeSpeed(0, innerHeight));
      if (!speed) return;
      window.scrollBy(0, speed);
    }
    if (before !== element.getBoundingClientRect().top) onPointerMove(pointer);
  }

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
    if (event.button !== 0 || state) return;
    const svg = getSvg(event);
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
      const whole = onDragSelect?.({
        x1: state.startSvg.x,
        y1: state.startSvg.y,
        x2: pt.x,
        y2: pt.y,
      }, event, true, state.svg);
      state.rectEl.style.display = whole ? 'none' : '';
      state.pointer = event;
      if (!scrollFrame) scrollFrame = requestAnimationFrame(scrollAtEdge);
    }
  };

  const finish = (event, canceled = false) => {
    if (!state || event.pointerId !== state.pointerId) return;
    const current = state;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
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
      }, event, false, current.svg);
      element.focus({preventScroll:true});
    } else {
      onClick?.(event, current.svg);
    }
  };

  const onPointerUp = (event) => finish(event, false);
  const onPointerCancel = (event) => finish(event, true);

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerUp);
  element.addEventListener('pointercancel', onPointerCancel);
  element.addEventListener('lostpointercapture', onPointerCancel);

  return {
    isDragging: () => dragging,
    destroy() {
      cancelAnimationFrame(scrollFrame);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerCancel);
      element.removeEventListener('lostpointercapture', onPointerCancel);
    },
  };
}
