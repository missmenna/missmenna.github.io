/* ink.js — stroke + shape rendering shared by screen and export (8 pen types) */
const InkRender = (() => {
  const fract = v => { const x = Math.sin(v * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const P = { pen: 1, fine: 0.38, fountain: 1, pencil: 0.8, brush: 1.7, marker: 2.3, hl: 3.2, calligraphy: 1.15 };

  function smooth(pts, k) {
    if (pts.length < 3) return pts;
    const out = [pts[0]], n = pts.length;
    const pr = i => (pts[i].p == null ? 0.5 : pts[i].p);
    for (let i = 0; i < n - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
      for (let j = 1; j <= k; j++) {
        const t = j / k, t2 = t * t, t3 = t2 * t;
        const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
        out.push({ x, y, p: pr(i) + (pr(i + 1) - pr(i)) * t });
      }
    }
    return out;
  }

  function strokeQuad(g, pts, width, color, alpha, comp) {
    if (!pts.length) return;
    g.save();
    g.globalAlpha = alpha == null ? 1 : alpha;
    if (comp) g.globalCompositeOperation = comp;
    g.strokeStyle = color; g.fillStyle = color;
    g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
    if (pts.length < 3) {
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      g.lineTo(pts[pts.length - 1].x + 0.01, pts[pts.length - 1].y + 0.01);
      g.stroke();
      g.restore(); return;
    }
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
      g.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    g.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    g.stroke();
    g.restore();
  }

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
    if (!n) return;
    const type = s.tool;
    const sm = smooth(pts, n < 40 ? 6 : 3);
    const M = sm.length;
    const pr = i => { const q = sm[i] || sm[M - 1]; return q && q.p != null ? Math.max(0.05, q.p) : 0.5; };
    const t = i => (M < 2 ? 0.5 : i / (M - 1));
    const taper = (i, k) => { const x = t(i); return Math.min(1, k * x, k * (1 - x)); };

    if (type === 'marker') return strokeQuad(g, sm, base * P.marker, s.color, 0.5);
    if (type === 'hl') return strokeQuad(g, sm, base * P.hl, s.color, 0.33, 'multiply');
    if (type === 'fine') return strokeQuad(g, sm, Math.max(0.5, base * P.fine), s.color, 1);
    if (type === 'pen') return strokeQuad(g, sm, base * 1.05, s.color, 1);
    if (type === 'fountain') return fillVar(g, sm, i => base * (0.22 + 1.5 * pr(i)) * (0.45 + 0.55 * Math.min(1, 5 * taper(i, 5) + 0.35)), s.color, 1);
    if (type === 'brush') return fillVar(g, sm, i => base * (0.15 + 2.1 * pr(i)) * Math.min(1, 6 * taper(i, 4) + 0.12), s.color, 0.97);
    if (type === 'calligraphy') return fillVar(g, sm, (i, dx, dy) => base * 1.25 * Math.max(0.1, Math.abs(Math.sin(Math.atan2(dy, dx) - Math.PI / 4))), s.color, 1);
    if (type === 'pencil') {
      fillVar(g, sm, i => base * P.pencil * (0.7 + 0.5 * pr(i)), s.color, 0.55);
      g.save(); g.fillStyle = s.color;
      for (let i = 0; i < M; i += 1) {
        const w = base * P.pencil * (0.7 + 0.5 * pr(i));
        for (let k = 0; k < 2; k++) {
          const r1 = fract(i * 3 + k), r2 = fract(i * 7 + k * 13);
          g.globalAlpha = 0.08 + 0.10 * r1;
          g.beginPath();
          g.arc(sm[i].x + (r1 - .5) * w, sm[i].y + (r2 - .5) * w, Math.max(0.25, w * 0.13), 0, 7);
          g.fill();
        }
      }
      g.restore();
      return;
    }
    fillVar(g, sm, i => base * (0.85 + 0.3 * pr(i)), s.color, 1);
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
