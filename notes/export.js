/* export.js — PDF import (pdf.js) + PNG/PDF export with no watermark */
const Export = (() => {
  const NAME_TEXT = 'ميس منة الله عماد · العماد × الرياضيات';

  function path(g, pts, size, color, hl, alpha) {
    if (!pts || !pts.length) return;
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = color; g.lineWidth = hl ? Math.max(size * 2.6, 8) : size;
    g.globalAlpha = hl ? 0.38 : (alpha || 1); if (hl) g.globalCompositeOperation = 'multiply';
    if (pts.length === 1) { g.beginPath(); g.arc(pts[0].x, pts[0].y, g.lineWidth / 2, 0, 7); g.fillStyle = color; g.fill(); }
    else {
      g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
      g.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y); g.stroke();
    }
    g.restore();
  }
  function drawStroke(g, s) {
    if (s.tool === 'image') { if (s.el) g.drawImage(s.el, s.x, s.y, s.w, s.h); return; }
    if (s.tool === 'text') {
      g.save(); g.fillStyle = s.color; g.direction = 'rtl'; g.textAlign = 'right';
      g.font = `600 ${s.size * 5 + 14}px Cairo, Segoe UI, sans-serif`;
      (s.text || '').split('\n').forEach((ln, i) => g.fillText(ln, s.x, s.y + i * (s.size * 5 + 20)));
      g.restore(); return;
    }
    if (['rect', 'ellipse', 'line', 'arrow'].includes(s.tool)) {
      g.save(); g.strokeStyle = s.color; g.lineWidth = s.size; g.lineCap = 'round'; g.beginPath();
      const { x1, y1, x2, y2 } = s;
      if (s.tool === 'rect') g.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      else if (s.tool === 'ellipse') g.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, 7);
      else { g.moveTo(x1, y1); g.lineTo(x2, y2); }
      g.stroke();
      if (s.tool === 'arrow') {
        const a = Math.atan2(y2 - y1, x2 - x1), L = 10 + s.size * 2;
        g.beginPath(); g.moveTo(x2, y2);
        g.lineTo(x2 - L * Math.cos(a - .4), y2 - L * Math.sin(a - .4));
        g.moveTo(x2, y2); g.lineTo(x2 - L * Math.cos(a + .4), y2 - L * Math.sin(a + .4)); g.stroke();
      }
      g.restore(); return;
    }
    path(g, s.pts, s.size, s.color, s.tool === 'hl', s.alpha);
  }

  function renderPage(page, scale, opts) {
    opts = opts || {};
    const cv = document.createElement('canvas');
    cv.width = Math.round(page.w * scale); cv.height = Math.round(page.h * scale);
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    if (page.bg && page.bg.type === 'image' && page.bg.el) g.drawImage(page.bg.el, 0, 0, cv.width, cv.height);
    else if (!page.bg || page.bg.type === 'grid') {
      if (page.grid !== false) {
        const step = 40 * scale;
        g.strokeStyle = '#cfe0f5'; g.lineWidth = Math.max(1, scale);
        g.beginPath();
        for (let x = step; x < cv.width; x += step) { g.moveTo(x, 0); g.lineTo(x, cv.height); }
        for (let y = step; y < cv.height; y += step) { g.moveTo(0, y); g.lineTo(cv.width, y); }
        g.stroke();
        g.strokeStyle = '#b7cdea'; g.lineWidth = Math.max(1.4, scale * 1.6);
        g.beginPath();
        for (let x = step * 5; x < cv.width; x += step * 5) { g.moveTo(x, 0); g.lineTo(x, cv.height); }
        for (let y = step * 5; y < cv.height; y += step * 5) { g.moveTo(0, y); g.lineTo(cv.width, y); }
        g.stroke();
      }
    }
    g.save(); g.scale(scale, scale);
    (page.strokes || []).forEach(s => drawStroke(g, s));
    g.restore();
    if (opts.name) {
      const fs = Math.max(11, cv.width * 0.016);
      g.save(); g.fillStyle = 'rgba(60,45,90,.75)'; g.font = `600 ${fs}px Cairo, Segoe UI, sans-serif`;
      g.textAlign = 'right'; g.direction = 'rtl';
      g.fillText(NAME_TEXT, cv.width - fs, cv.height - fs * 0.8);
      g.restore();
    }
    return cv;
  }

  function canvasBlob(cv, type, q) {
    return new Promise(res => cv.toBlob(res, type || 'image/png', q));
  }

  async function pageBlob(page, opts) {
    const scale = (opts && opts.scale) || 2;
    const cv = renderPage(page, scale, opts);
    return { blob: await canvasBlob(cv, 'image/png'), canvas: cv };
  }

  /* ---- minimal PDF writer: one JPEG image per page, no branding ---- */
  async function pdfBlob(pages, opts) {
    const scale = (opts && opts.scale) || 2;
    const imgs = [];
    for (const p of pages) {
      const cv = renderPage(p, scale, opts);
      const blob = await canvasBlob(cv, 'image/jpeg', 0.92);
      const buf = new Uint8Array(await blob.arrayBuffer());
      imgs.push({ buf, w: cv.width, h: cv.height });
    }
    const enc = new TextEncoder();
    const chunks = []; let len = 0;
    const push = s => { const b = typeof s === 'string' ? enc.encode(s) : s; chunks.push(b); len += b.length; return b.length; };
    const offsets = [];
    push('%PDF-1.4\n');
    const objs = []; // functions writing object bodies
    const n = imgs.length;
    const objCount = 2 + n * 3;
    let next = 3;
    const pageObjNums = [], imgObjNums = [], contObjNums = [];
    for (let i = 0; i < n; i++) { pageObjNums.push(next++); imgObjNums.push(next++); contObjNums.push(next++); }
    const writeObj = (num, body) => {
      offsets[num] = len;
      push(`${num} 0 obj\n`);
      if (typeof body === 'string') push(body);
      else { body.parts.forEach(p => push(p)); }
      push('\nendobj\n');
    };
    writeObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    writeObj(2, `<< /Type /Pages /Count ${n} /Kids [${pageObjNums.map(x => x + ' 0 R').join(' ')}] >>`);
    for (let i = 0; i < n; i++) {
      const im = imgs[i];
      const pw = 595.28, ph = Math.round(595.28 * im.h / im.w * 100) / 100;
      writeObj(pageObjNums[i], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${imgObjNums[i]} 0 R >> >> /Contents ${contObjNums[i]} 0 R >>`);
      const header = enc.encode(`${imgObjNums[i]} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.buf.length} >>\nstream\n`);
      const footer = enc.encode('\nendstream\nendobj\n');
      offsets[imgObjNums[i]] = len;
      push(header); push(im.buf); push(footer);
      const content = `q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`;
      writeObj(contObjNums[i], `<< /Length ${content.length} >>\nstream\n${content}endstream`);
    }
    const xrefPos = len;
    let xref = `xref\n0 ${objCount + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objCount; i++) xref += String(offsets[i] || 0).padStart(10, '0') + ' 00000 n \n';
    push(xref);
    push(`trailer\n<< /Size ${objCount + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  /* ---- PDF import ---- */
  let workerReady = false;
  async function prepWorker() {
    if (workerReady || typeof pdfjsLib === 'undefined') return;
    workerReady = true;
    const url = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    try {
      const t = await (await fetch(url)).text();
      pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
    } catch (e) { pdfjsLib.GlobalWorkerOptions.workerSrc = url; }
  }

  async function loadImage(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  }

  async function importPdf(file, onPage) {
    await prepWorker();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf, useSystemFonts: true }).promise;
    const out = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i);
      const v0 = p.getViewport({ scale: 1 });
      const targetW = 1240;
      const scale = targetW / v0.width;
      const vp = p.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      await p.render({ canvasContext: g, viewport: vp }).promise;
      const src = cv.toDataURL('image/jpeg', 0.88);
      const el = await loadImage(src);
      out.push({
        id: DB.uid(), w: cv.width, h: cv.height, strokes: [], grid: false,
        bg: { type: 'image', src, el }
      });
      if (onPage) onPage(i, pdf.numPages);
    }
    return { pages: out, numPages: pdf.numPages, name: file.name.replace(/\.pdf$/i, '') };
  }

  return { renderPage, pageBlob, pdfBlob, download, importPdf, loadImage, NAME_TEXT };
})();
