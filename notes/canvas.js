/* canvas.js — paper renderer + pointer tools (pen / highlighter / eraser / hand) */
function Ink(canvas, hooks) {
  const ctx = canvas.getContext('2d');
  const H = hooks || {};
  const S = {
    page: null, scale: 1, tx: 0, ty: 0, dpr: 1,
    tool: 'pen', color: '#1b2a6b', size: 3, hlColor: '#ffe14d', shape: 'rect',
    active: null, pointers: new Map(), gesture: null, penSeen: false,
    sel: [], selRect: null, moveStart: null
  };
  const scene = document.createElement('canvas');
  const C = { stage: '#eef0f5', paper: '#ffffff', g1: '#dbe6f5', g2: '#c3d6ee' };
  function readColors() {
    try {
      const cs = getComputedStyle(document.documentElement);
      const g = k => (cs.getPropertyValue(k) || '').trim();
      C.stage = g('--stage') || C.stage; C.paper = g('--paper') || C.paper;
      C.g1 = g('--grid1') || C.g1; C.g2 = g('--grid2') || C.g2;
    } catch (e) { }
  }
  let dirty = true, raf = 0, lastPt = null;

  function resize() {
    readColors();
    const r = canvas.getBoundingClientRect();
    S.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.round(r.width * S.dpr));
    canvas.height = Math.max(1, Math.round(r.height * S.dpr));
    scene.width = canvas.width; scene.height = canvas.height;
    dirty = true; requestRender();
  }

  function fit() {
    if (!S.page) return;
    const r = canvas.getBoundingClientRect();
    const pad = 10;
    const s = Math.min((r.width - pad * 2) / S.page.w, (r.height - pad * 2) / S.page.h);
    let ss = s;
    if (r.width < 520) ss = Math.min(1, Math.max(s, 0.42));
    S.scale = ss;
    S.tx = (r.width - S.page.w * ss) / 2;
    S.ty = Math.max(8, (r.height - S.page.h * ss) / 2);
    dirty = true; requestRender(); if (H.onView) H.onView(S.scale);
  }
  function zoomAt(f, cx, cy) {
    if (!S.page) return;
    const ns = Math.min(8, Math.max(0.15, S.scale * f));
    const k = ns / S.scale;
    S.tx = cx - (cx - S.tx) * k; S.ty = cy - (cy - S.ty) * k; S.scale = ns;
    dirty = true; requestRender(); if (H.onView) H.onView(S.scale);
  }
  const toPage = (cx, cy, pr) => ({ x: (cx - S.tx) / S.scale, y: (cy - S.ty) / S.scale, p: pr });
  const press = e => (e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5);

  function drawGrid(g, p) {
    const step = 40;
    g.strokeStyle = C.g1; g.lineWidth = 1 / S.scale;
    g.beginPath();
    for (let x = step; x < p.w; x += step) { g.moveTo(x, 0); g.lineTo(x, p.h); }
    for (let y = step; y < p.h; y += step) { g.moveTo(0, y); g.lineTo(p.w, y); }
    g.stroke();
    g.strokeStyle = C.g2; g.lineWidth = 1.6 / S.scale;
    g.beginPath();
    for (let x = step * 5; x < p.w; x += step * 5) { g.moveTo(x, 0); g.lineTo(x, p.h); }
    for (let y = step * 5; y < p.h; y += step * 5) { g.moveTo(0, y); g.lineTo(p.w, y); }
    g.stroke();
  }

  function drawStroke(g, s) { InkRender.drawStroke(g, s); }

  function renderScene() {
    const g = scene.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, scene.width, scene.height);
    g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    g.fillStyle = C.stage;
    g.fillRect(0, 0, scene.width / S.dpr, scene.height / S.dpr);
    if (!S.page) return;
    g.save();
    g.translate(S.tx, S.ty); g.scale(S.scale, S.scale);
    g.fillStyle = C.paper; g.shadowColor = 'rgba(15,23,42,.18)'; g.shadowBlur = 18 / S.scale;
    g.fillRect(0, 0, S.page.w, S.page.h); g.shadowBlur = 0;
    if (S.page.bg && S.page.bg.type === 'image' && S.page.bg.el) {
      g.drawImage(S.page.bg.el, 0, 0, S.page.w, S.page.h);
    } else if (!S.page.bg || S.page.bg.type === 'grid') {
      if (S.page.grid !== false) drawGrid(g, S.page);
    }
    g.save();
    g.beginPath(); g.rect(0, 0, S.page.w, S.page.h); g.clip();
    (S.page.strokes || []).forEach(s => drawStroke(g, s));
    g.restore();
    if (S.sel && S.sel.length) {
      g.save(); g.strokeStyle = '#7c4dff'; g.setLineDash([6 / S.scale, 5 / S.scale]); g.lineWidth = 1.5 / S.scale;
      S.sel.forEach(s => {
        const b = bbox(s);
        g.strokeRect(b.x0 - 6, b.y0 - 6, b.x1 - b.x0 + 12, b.y1 - b.y0 + 12);
      });
      g.restore();
    }
    g.restore();
  }

  function bbox(s) {
    if (s.pts) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      s.pts.forEach(p => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
      return { x0, y0, x1, y1 };
    }
    if (s.tool === 'text') return { x0: s.x - 160, y0: s.y - 24, x1: s.x + 6, y1: s.y + 24 };
    return { x0: Math.min(s.x1, s.x2), y0: Math.min(s.y1, s.y2), x1: Math.max(s.x1, s.x2), y1: Math.max(s.y1, s.y2) };
  }

  function paint() {
    raf = 0;
    if (dirty) { renderScene(); dirty = false; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(scene, 0, 0);
    if (S.active) {
      ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      ctx.save(); ctx.translate(S.tx, S.ty); ctx.scale(S.scale, S.scale);
      drawStroke(ctx, S.active);
      ctx.restore();
    }
    if (S.laser && S.laser.length) {
      ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
      ctx.save(); ctx.translate(S.tx, S.ty); ctx.scale(S.scale, S.scale);
      ctx.strokeStyle = 'rgba(255,40,60,.85)'; ctx.lineWidth = 3 / S.scale; ctx.lineCap = 'round';
      ctx.beginPath();
      S.laser.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.stroke(); ctx.restore();
    }
  }
  function requestRender() { if (!raf) raf = requestAnimationFrame(paint); }
  function invalidate() { dirty = true; requestRender(); }

  /* ---------- hit testing ---------- */
  function distSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  function hits(s, p, r) {
    if (s.tool === 'image') { if (s.el) g.drawImage(s.el, s.x, s.y, s.w, s.h); return; }
    if (s.tool === 'text') { const b = bbox(s); return p.x > b.x0 - r && p.x < b.x1 + r && p.y > b.y0 - r && p.y < b.y1 + r; }
    if (s.pts) {
      if (s.pts.length === 1) return Math.hypot(s.pts[0].x - p.x, s.pts[0].y - p.y) < r + (s.size || 2);
      for (let i = 1; i < s.pts.length; i++) if (distSeg(p, s.pts[i - 1], s.pts[i]) < r + (s.size || 2) / 2) return true;
      return false;
    }
    const b = bbox(s);
    return p.x > b.x0 - r && p.x < b.x1 + r && p.y > b.y0 - r && p.y < b.y1 + r;
  }
  function strokesInRect(rect) {
    return (S.page.strokes || []).filter(s => {
      const b = bbox(s);
      return b.x0 >= rect.x0 && b.x1 <= rect.x1 && b.y0 >= rect.y0 && b.y1 <= rect.y1;
    });
  }

  /* ---------- pointer handling ---------- */
  const pos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  const sz = () => Math.max(0.6, S.size / Math.max(0.2, S.scale));
  function newStroke(tool, p) {
    return { id: DB.uid(), tool, color: tool === 'hl' ? S.hlColor : S.color, size: sz(), pts: [p] };
  }

  canvas.addEventListener('pointerdown', e => {
    if (!S.page) return;
    if (e.pointerType === 'pen') S.penSeen = true;
    const p = pos(e);
    canvas.setPointerCapture(e.pointerId);
    S.pointers.set(e.pointerId, { p, type: e.pointerType });

    if (S.pointers.size === 2) {
      // start pinch/pan; drop a not-yet-committed accidental finger stroke
      if (S.active && S.active.pts.length < 4) { S.active = null; }
      else if (S.active) { commitActive(); }
      const pts = [...S.pointers.values()].map(v => v.p);
      S.gesture = { d0: dist(pts[0], pts[1]), m0: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }, scale0: S.scale, tx0: S.tx, ty0: S.ty };
      invalidate(); return;
    }
    if (S.gesture) return;

    const pg = toPage(p.x, p.y, press(e));
    if (S.tool === 'hand') { S.gesture = { pan: true, start: p, tx0: S.tx, ty0: S.ty }; return; }
    if (S.tool === 'dropper') { pickColor(p); return; }
    if (S.tool === 'ruler') {
      S.active = { id: DB.uid(), tool: 'line', color: S.color, size: sz(), x1: pg.x, y1: pg.y, x2: pg.x, y2: pg.y };
      return;
    }
    if (S.tool === 'eraser') {
      S.active = { id: DB.uid(), tool: 'eraser', pts: [pg], removed: [] };
      eraseAt(pg); return;
    }
    if (S.tool === 'select') {
      S.selRect = { x0: pg.x, y0: pg.y, x1: pg.x, y1: pg.y, start: pg };
      S.sel = []; if (H.onSelect) H.onSelect(S.sel);
      return;
    }
    if (S.tool === 'text') {
      if (H.onTextPlace) H.onTextPlace(pg);
      return;
    }
    if (S.tool === 'shape') {
      S.active = { id: DB.uid(), tool: S.shape, color: S.color, size: sz(), x1: pg.x, y1: pg.y, x2: pg.x, y2: pg.y };
      return;
    }
    if (S.tool === 'laser') { S.laser = [pg]; laserTick(); return; }
    S.active = newStroke(S.tool, pg);
    lastPt = pg;
    invalidate();
  });

  function pickColor(p) {
    try {
      const x = Math.round(p.x * S.dpr), y = Math.round(p.y * S.dpr);
      const d = ctx.getImageData(x, y, 1, 1).data;
      const hex = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
      if (H.onPick) H.onPick(hex);
    } catch (e) { if (H.onPick) H.onPick(null); }
  }

  function eraseAt(pg) {
    const r = Math.max(10 / S.scale, S.size * 2);
    const kept = [], gone = [];
    (S.page.strokes || []).forEach(s => (hits(s, pg, r) ? gone : kept).push(s));
    if (gone.length) {
      S.page.strokes = kept;
      S.active.removed.push(...gone);
      if (H.onErase) H.onErase(gone);
      invalidate();
    }
  }

  canvas.addEventListener('pointermove', e => {
    const v = S.pointers.get(e.pointerId); if (v) v.p = pos(e);
    const raw = (S.active && S.active.pts && !S.gesture && !S.selRect && S.tool !== 'laser' && S.tool !== 'eraser')
      ? (e.getCoalescedEvents ? e.getCoalescedEvents() : []) : [];
    if (S.gesture) {
      const g = S.gesture;
      if (g.pan) { S.tx = g.tx0 + (v.p.x - g.start.x); S.ty = g.ty0 + (v.p.y - g.start.y); }
      else if (S.pointers.size >= 2) {
        const pts = [...S.pointers.values()].map(x => x.p);
        const d = dist(pts[0], pts[1]);
        const m = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const f = d / (g.d0 || 1);
        const ns = Math.min(8, Math.max(0.15, g.scale0 * f));
        const k = ns / g.scale0;
        S.tx = m.x - (g.m0.x - g.tx0) * k; S.ty = m.y - (g.m0.y - g.ty0) * k;
        S.scale = ns;
        if (H.onView) H.onView(S.scale);
      }
      invalidate(); return;
    }
    if (!S.pointers.has(e.pointerId)) return;
    const p = pos(e);
    const pg = toPage(p.x, p.y, press(e));
    if (S.active && S.active.tool === 'eraser') { eraseAt(pg); S.active.pts.push(pg); return; }
    if (S.selRect) {
      S.selRect.x1 = pg.x; S.selRect.y1 = pg.y;
      const r = { x0: Math.min(S.selRect.x0, pg.x), x1: Math.max(S.selRect.x0, pg.x), y0: Math.min(S.selRect.y0, pg.y), y1: Math.max(S.selRect.y0, pg.y) };
      S.sel = strokesInRect(r); if (H.onSelect) H.onSelect(S.sel);
      invalidate(); return;
    }
    if (S.tool === 'laser' && S.laser) { S.laser.push(pg); return; }
    if (S.active) {
      if (S.active.pts) {
        if (raw.length > 1) {
          const r = canvas.getBoundingClientRect();
          for (const ev of raw) {
            const q = toPage(ev.clientX - r.left, ev.clientY - r.top, press(ev));
            const lp = lastPt || q;
            if (dist(lp, q) * S.scale < 0.7) continue;
            const sm = { x: lp.x * 0.35 + q.x * 0.65, y: lp.y * 0.35 + q.y * 0.65, p: q.p };
            S.active.pts.push(sm); lastPt = sm;
          }
        } else {
          const lp = lastPt || pg;
          if (dist(lp, pg) * S.scale < 0.7) return;
          const sm = { x: lp.x * 0.45 + pg.x * 0.55, y: lp.y * 0.45 + pg.y * 0.55, p: pg.p };
          S.active.pts.push(sm); lastPt = sm;
        }
      } else { S.active.x2 = pg.x; S.active.y2 = pg.y; }
      requestRender(); return;
    }
  }, { passive: true });

  function commitActive() {
    const a = S.active; S.active = null;
    if (!a) return;
    if (a.tool === 'eraser') { if (a.removed && a.removed.length && H.onEraseCommit) H.onEraseCommit(a.removed); invalidate(); return; }
    if (a.pts && a.pts.length === 1) a.pts.push({ x: a.pts[0].x + 0.01, y: a.pts[0].y + 0.01, p: a.pts[0].p });
    S.page.strokes.push(a);
    if (H.onCommit) H.onCommit(a);
    invalidate();
  }

  function endPointer(e) {
    S.pointers.delete(e.pointerId);
    if (S.pointers.size === 0) { S.gesture = null; }
    if (S.selRect) { S.selRect = null; invalidate(); return; }
    if (S.active) commitActive();
    if (S.tool === 'laser') { setTimeout(() => { S.laser = null; invalidate(); }, 900); }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', e => { if (S.active && !S.pointers.has(e.pointerId)) return; });

  function laserTick() {
    if (!S.laser) return;
    invalidate();
    requestAnimationFrame(() => setTimeout(laserTick, 40));
  }

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const p = pos(e);
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, p.x, p.y);
  }, { passive: false });

  window.addEventListener('resize', resize);

  return {
    S, resize, fit, zoomAt, invalidate, requestRender,
    refresh() { readColors(); dirty = true; requestRender(); },
    setPage(page) { S.page = page; S.sel = []; S.active = null; fit(); },
    setTool(t) { S.tool = t; },
    setColor(c) { S.color = c; },
    setSize(z) { S.size = z; },
    setShape(sh) { S.shape = sh; },
    getView: () => ({ scale: S.scale, tx: S.tx, ty: S.ty }),
    deleteSelected() {
      if (!S.sel.length) return 0;
      const ids = new Set(S.sel.map(s => s.id));
      const gone = S.page.strokes.filter(s => ids.has(s.id));
      S.page.strokes = S.page.strokes.filter(s => !ids.has(s.id));
      S.sel = []; if (H.onSelect) H.onSelect([]);
      if (H.onEraseCommit) H.onEraseCommit(gone);
      invalidate(); return gone.length;
    },
    clearSelection() { S.sel = []; if (H.onSelect) H.onSelect([]); invalidate(); }
  };
}
