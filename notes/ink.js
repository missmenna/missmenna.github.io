/* ink.js — stroke + shape rendering shared by screen and export (8 pen types) */
const InkRender = (() => {
  const fract = v => { const x = Math.sin(v * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const P = { pen: 1, fine: 0.38, fountain: 1, pencil: 0.8, brush: 1.7, marker: 2.3, hl: 3.2, calligraphy: 1.15 };

  function fillVar(g, pts, wAt, color, alpha, comp) {
    g.save();
    g.globalAlpha = alpha == null ? 1 : alpha;
    if (comp) g.globalCompositeOperation = comp;
    g.fillStyle = color;
    if (!pts.length) { g.restore(); return; }
    if (pts.length === 1) {
      g.beginPath(); g.arc(pts[0].x, pts[0].y, Math.max(0.4, wAt(0, 1, 0) / 2), 0, 7); g.fill(); g.restore(); return;
    }
    const L = [], R = [], n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let dx = b.x - a.x, dy = b.y - a.y; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const w = Math.max(0.35, wAt(i, dx, dy));
      L.push({ x: p.x - dy * w / 2, y: p.y + dx * w / 2 });
      R.push({ x: p.x + dy * w / 2, y: p.y - dx * w / 2 });
    }
    g.beginPath(); g.moveTo(L[0].x, L[0].y);
    for (let i = 1; i < n; i++) g.lineTo(L[i].x, L[i].y);
    for (let i = n - 1; i >= 0; i--) g.lineTo(R[i].x, R[i].y);
    g.closePath(); g.fill();
    g.beginPath(); g.arc(pts[0].x, pts[0].y, Math.max(0.35, wAt(0, 1, 0) / 2), 0, 7); g.fill();
    g.beginPath(); g.arc(pts[n - 1].x, pts[n - 1].y, Math.max(0.35, wAt(n - 1, 1, 0) / 2), 0, 7); g.fill();
    g.restore();
  }

  function ink(g, s) {
    const pts = s.pts || [];
    const base = s.size || 2;
    const n = pts.length;
    const pr = i => (pts[i].p == null ? 0.5 : Math.max(0.05, pts[i].p));
    const t = i => (n < 2 ? 0.5 : i / (n - 1));
    const taper = (i, k) => { const x = t(i); return Math.min(1, k * x, k * (1 - x)); };
    const type = s.tool;

    if (type === 'marker') return fillVar(g, pts, () => base * P.marker, s.color, 0.5);
    if (type === 'hl') return fillVar(g, pts, () => base * P.hl, s.color, 0.33, 'multiply');
    if (type === 'fine') return fillVar(g, pts, () => Math.max(0.5, base * P.fine), s.color, 1);
    if (type === 'pen') return fillVar(g, pts, i => base * (0.85 + 0.3 * pr(i)), s.color, 1);
    if (type === 'fountain') return fillVar(g, pts, (i) => base * (0.22 + 1.5 * pr(i)) * (0.45 + 0.55 * Math.min(1, 5 * taper(i, 5) + 0.35)), s.color, 1);
    if (type === 'brush') return fillVar(g, pts, (i) => base * (0.15 + 2.1 * pr(i)) * Math.min(1, 6 * taper(i, 4) + 0.12), s.color, 0.97);
    if (type === 'calligraphy') return fillVar(g, pts, (i, dx, dy) => base * 1.25 * Math.max(0.1, Math.abs(Math.sin(Math.atan2(dy, dx) - Math.PI / 4))), s.color, 1);
    if (type === 'pencil') {
      fillVar(g, pts, i => base * P.pencil * (0.7 + 0.5 * pr(i)), s.color, 0.55);
      g.save(); g.fillStyle = s.color;
      for (let i = 0; i < n; i++) {
        const w = base * P.pencil * (0.7 + 0.5 * pr(i));
        for (let k = 0; k < 3; k++) {
          const r1 = fract(i * 3 + k), r2 = fract(i * 7 + k * 13);
          g.globalAlpha = 0.10 + 0.12 * r1;
          g.beginPath();
          g.arc(pts[i].x + (r1 - .5) * w, pts[i].y + (r2 - .5) * w, Math.max(0.25, w * 0.14), 0, 7);
          g.fill();
        }
      }
      g.restore();
      return;
    }
    fillVar(g, pts, i => base * (0.85 + 0.3 * pr(i)), s.color, 1);
  }

  function shape(g, s) {
    const { x1, y1, x2, y2 } = s;
    const x0 = Math.min(x1, x2), y0 = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    g.save(); g.strokeStyle = s.color; g.lineWidth = s.size; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath();
    if (s.tool === 'rect') g.rect(x0, y0, w, h);
    else if (s.tool === 'ellipse') g.ellipse(x0 + w / 2, y0 + h / 2, w / 2, h / 2, 0, 0, 7);
    else if (s.tool === 'line') { g.moveTo(x1, y1); g.lineTo(x2, y2); }
    else if (s.tool === 'arrow') { g.moveTo(x1, y1); g.lineTo(x2, y2); }
    else if (s.tool === 'triangle') { g.moveTo(x0 + w / 2, y0); g.lineTo(x0 + w, y0 + h); g.lineTo(x0, y0 + h); g.closePath(); }
    else if (s.tool === 'star') {
      const cx = x0 + w / 2, cy = y0 + h / 2, R = Math.max(w, h) / 2, r = R * 0.42;
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R;
        const px = cx + Math.cos(ang) * rad, py = cy + Math.sin(ang) * rad;
        i ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath();
    }
    g.stroke();
    if (s.tool === 'arrow') {
      const a = Math.atan2(y2 - y1, x2 - x1), L = 8 + s.size * 2.4;
      g.beginPath(); g.moveTo(x2, y2);
      g.lineTo(x2 - L * Math.cos(a - 0.42), y2 - L * Math.sin(a - 0.42));
      g.moveTo(x2, y2); g.lineTo(x2 - L * Math.cos(a + 0.42), y2 - L * Math.sin(a + 0.42));
      g.stroke();
    }
    g.restore();
  }

  function drawStroke(g, s) {
    if (!s) return;
    if (s.tool === 'image') { if (s.el) g.drawImage(s.el, s.x, s.y, s.w, s.h); return; }
    if (s.tool === 'text') {
      g.save(); g.fillStyle = s.color; g.direction = 'rtl'; g.textAlign = 'right';
      g.font = `600 ${(s.size || 2) * 5 + 14}px Cairo, Segoe UI, sans-serif`;
      (s.text || '').split('\n').forEach((ln, i) => g.fillText(ln, s.x, s.y + i * ((s.size || 2) * 5 + 20)));
      g.restore(); return;
    }
    if (['rect', 'ellipse', 'line', 'arrow', 'triangle', 'star'].includes(s.tool)) return shape(g, s);
    return ink(g, s);
  }

  return { drawStroke, PEN_WIDTHS: P };
})();
