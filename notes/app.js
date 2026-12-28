/* app.js — UI: sections library, editor, history, autosave, pages, import, export */
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const PALETTE = ['#000000', '#3b3b3b', '#6b6b6b', '#9e9e9e', '#d92b3a', '#e8590c', '#f2a100', '#f2c200',
    '#8bc34a', '#1f9d55', '#0b7285', '#1565d8', '#3b5bdb', '#7048e8', '#7c3aed', '#e64980',
    '#c2255c', '#8a5a2b', '#5d4037', '#00bcd4', '#ffffff', '#f8e1e7', '#e3f2fd', '#e8f5e9'];
  const PENS = [
    { id: 'pen', label: 'قلم', icon: 'pen' },
    { id: 'fine', label: 'رفيع', icon: 'fine' },
    { id: 'fountain', label: 'حبر', icon: 'fountain' },
    { id: 'pencil', label: 'رصاص', icon: 'pencil' },
    { id: 'brush', label: 'فرشاة', icon: 'brush' },
    { id: 'marker', label: 'ماركر', icon: 'marker' },
    { id: 'hl', label: 'هايلايتر', icon: 'hl' },
    { id: 'calligraphy', label: 'كاليجرافي', icon: 'calligraphy' },
    { id: 'ruler', label: 'مسطرة', icon: 'ruler' },
    { id: 'dropper', label: 'عدسة لون', icon: 'dropper' }
  ];
  const SHAPES = [
    { id: 'line', label: 'خط', icon: 'line' }, { id: 'rect', label: 'مستطيل', icon: 'rect' },
    { id: 'ellipse', label: 'دايرة', icon: 'circle' }, { id: 'arrow', label: 'سهم', icon: 'arrow' },
    { id: 'triangle', label: 'مثلث', icon: 'triangle' }, { id: 'star', label: 'نجمة', icon: 'star' }
  ];
  const svg = id => '<svg class="ic"><use href="#i-' + id + '"/></svg>';
  const HL = ['#ffe14d', '#a8f0a0', '#ffb3c7', '#a5d8ff', '#e9d5ff', '#ffd8a8'];
  const SIZES = [1.5, 2.5, 3.5, 5, 8, 12];

  const state = {
    sections: [], docs: [], doc: null, pageIdx: 0, nameOn: false, curSection: null,
    undo: [], redo: [], filter: ''
  };
  let ink = null, saveTimer = 0, pendingText = null;

  /* ---------- helpers ---------- */
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms || 2200);
  }
  const fmtDate = ts => { try { return new Date(ts).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }); } catch (e) { return ''; } };

  /* ---------- library ---------- */
  async function loadLibrary() {
    state.sections = (await DB.sections()).sort((a, b) => a.order - b.order);
    if (!state.sections.length) {
      const s = { id: DB.uid(), name: 'عام', order: 1 };
      await DB.putSection(s); state.sections = [s];
    }
    state.docs = await DB.docs();
    renderLibrary();
  }

  function renderLibrary() {
    if (!state.curSection || !state.sections.some(s => s.id === state.curSection)) {
      state.curSection = (state.sections[0] || {}).id;
    }
    const sec = state.sections.find(s => s.id === state.curSection) || state.sections[0];
    $('#curSectionName').textContent = sec ? sec.name : '';
    const list = $('#sectionList'); list.innerHTML = '';
    state.sections.forEach(s => {
      const n = state.docs.filter(d => d.sectionId === s.id).length;
      const row = document.createElement('div');
      row.className = 'secrow' + (sec && s.id === sec.id ? ' on' : '');
      row.innerHTML = `<span class="nm">${esc(s.name)}</span><span class="cnt">${n}</span>` +
        `<button class="del" title="تسمية">✎</button><button class="del" title="حذف">✕</button>`;
      row.onclick = e => { if (e.target.tagName === 'BUTTON') return; state.curSection = s.id; renderLibrary(); };
      const btns = row.querySelectorAll('.del');
      btns[0].onclick = async () => {
        const n2 = prompt('اسم القسم', s.name); if (n2 === null) return;
        s.name = n2.trim() || s.name; await DB.putSection(s); await loadLibrary();
      };
      btns[1].onclick = async () => {
        if (!confirm('تحذفي القسم ' + s.name + ' وكل ملفاته؟')) return;
        for (const d of state.docs.filter(d => d.sectionId === s.id)) await DB.delDoc(d.id);
        await DB.delSection(s.id); await loadLibrary();
      };
      list.appendChild(row);
    });

    const wrap = $('#docList'); wrap.innerHTML = '';
    const q = state.filter.trim().toLowerCase();
    const docs = state.docs.filter(d => d.sectionId === (sec && sec.id) && (!q || (d.title || '').toLowerCase().includes(q)));
    if (!docs.length) { wrap.innerHTML = '<p class="empty">مفيش ملفات هنا لسه — اضغطي "+ ورقة" أو "PDF +".</p>'; return; }
    docs.forEach(d => {
      const row = document.createElement('div'); row.className = 'docrow';
      row.innerHTML = `<div class="nm">${esc(d.title || 'بدون اسم')}</div>
        <div class="meta">${d.pageCount} صفحة · ${fmtDate(d.updatedAt)}</div>
        <div class="acts"><button class="iconbtn" data-act="ren">✎</button><button class="iconbtn" data-act="del">✕</button></div>`;
      row.onclick = e => { if (e.target.dataset.act) return; openDoc(d.id); };
      row.querySelector('[data-act="ren"]').onclick = async () => {
        const n = prompt('اسم الملف', d.title || ''); if (n === null) return;
        const full = await DB.getDoc(d.id); full.title = n.trim() || full.title; full.updatedAt = Date.now();
        await DB.putDoc(full); await loadLibrary();
      };
      row.querySelector('[data-act="del"]').onclick = async () => {
        if (!confirm('تحذفي ' + (d.title || 'الملف') + '؟')) return;
        await DB.delDoc(d.id); await loadLibrary();
      };
      wrap.appendChild(row);
    });
  }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- docs & pages ---------- */
  function blankPage(withGrid) {
    return { id: DB.uid(), w: 1240, h: 1754, strokes: [], grid: withGrid !== false, bg: { type: 'grid' } };
  }
  async function createBlank(sectionId) {
    const doc = {
      id: DB.uid(), sectionId: sectionId || state.sections[0].id,
      title: 'ورقة ' + new Date().toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }),
      pages: [blankPage(true)], createdAt: Date.now(), updatedAt: Date.now()
    };
    await DB.putDoc(doc); await openDoc(doc.id);
  }
  async function openDoc(id) {
    const doc = await DB.getDoc(id);
    if (!doc) return toast('الملف مش موجود');
    doc.pages = doc.pages || [blankPage(true)];
    for (const p of doc.pages) {
      if (p.bg && p.bg.type === 'image' && p.bg.src && !p.bg.el) {
        try { p.bg.el = await Export.loadImage(p.bg.src); } catch (e) { }
      }
    }
    state.doc = doc; state.pageIdx = 0; state.undo = []; state.redo = [];
    $('#library').classList.add('hidden'); $('#editor').classList.remove('hidden');
    if (!ink) initInk();
    ink.resize(); ink.setPage(doc.pages[0]);
    renderPages(); updateHistBtns(); saveSoon();
    await DB.setMeta('lastDoc', id);
  }
  const stripPages = pages => pages.map(p => ({ ...p, bg: p.bg && p.bg.type === 'image' ? { type: 'image', src: p.bg.src } : p.bg }));
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const doc = state.doc; if (!doc) return;
      doc.updatedAt = Date.now();
      const clean = { ...doc, pages: stripPages(doc.pages) };
      await DB.putDoc(clean);
    }, 500);
  }
  function renderPages() {
    const doc = state.doc;
    $('#pageList').innerHTML = '';
    doc.pages.forEach((p, i) => {
      const b = document.createElement('button'); b.className = 'pg' + (i === state.pageIdx ? ' on' : '');
      b.textContent = i + 1; b.onclick = () => gotoPage(i); $('#pageList').appendChild(b);
    });
    $('#pageList').scrollLeft = 9999;
  }
  function gotoPage(i) {
    const doc = state.doc; if (!doc || i < 0 || i >= doc.pages.length) return;
    state.pageIdx = i; ink.setPage(doc.pages[i]); renderPages();
    if (!$('#pagesSheet').classList.contains('hidden')) renderThumbs();
  }
  function addPage(withGrid) {
    const doc = state.doc; const p = blankPage(withGrid !== false);
    doc.pages.splice(state.pageIdx + 1, 0, p); gotoPage(state.pageIdx + 1); saveSoon();
    toast('صفحة جديدة');
  }
  function delPage() {
    const doc = state.doc; if (doc.pages.length < 2) return toast('لازم تفضل صفحة واحدة');
    if (!confirm('تحذفي الصفحة ' + (state.pageIdx + 1) + '؟')) return;
    doc.pages.splice(state.pageIdx, 1);
    gotoPage(Math.max(0, state.pageIdx - 1)); saveSoon();
  }

  /* ---------- history ---------- */
  function snapshot() { return (state.doc.pages[state.pageIdx].strokes || []).slice(); }
  function pushHistory(before) {
    state.undo.push({ pageIdx: state.pageIdx, before, after: snapshot() });
    if (state.undo.length > 60) state.undo.shift();
    state.redo = []; updateHistBtns(); saveSoon();
  }
  function undo() {
    const h = state.undo.pop(); if (!h) return;
    const page = state.doc.pages[h.pageIdx];
    page.strokes = h.before.slice();
    state.redo.push(h); if (state.pageIdx !== h.pageIdx) gotoPage(h.pageIdx);
    ink.invalidate(); updateHistBtns(); saveSoon();
  }
  function redo() {
    const h = state.redo.pop(); if (!h) return;
    const page = state.doc.pages[h.pageIdx];
    page.strokes = h.after.slice();
    state.undo.push(h); if (state.pageIdx !== h.pageIdx) gotoPage(h.pageIdx);
    ink.invalidate(); updateHistBtns(); saveSoon();
  }
  function updateHistBtns() {
    $('#undoBtn').style.opacity = state.undo.length ? 1 : .35;
    $('#redoBtn').style.opacity = state.redo.length ? 1 : .35;
  }

  /* ---------- ink engine ---------- */
  function initInk() {
    ink = Ink($('#paper'), {
      onCommit() {
        const page = state.doc.pages[state.pageIdx];
        pushHistory(page.strokes.slice(0, -1));
      },
      onEraseCommit(gone) {
        const page = state.doc.pages[state.pageIdx];
        pushHistory(page.strokes.concat(gone));
      },
      onSelect(sel) { const d = $('#delSelBtn'); if (d) d.disabled = !sel.length; },
      onPick(hex) {
        if (hex) { ink.setColor(hex); markSwatch(null, hex); toast('اللون ' + hex); }
        ink.setTool('pen'); setToolUI('pen'); if (narrow()) togglePanel(false);
      },
      onTextPlace(p) { placeText(p); },
      onView(scale) { $('#zoomLabel').textContent = Math.round(scale * 100) + '%'; }
    });
    ink.resize();
  }

  /* ---------- text tool ---------- */
  function placeText(p) {
    const box = $('#textEditor'), input = $('#textInput');
    const r = $('#paper').getBoundingClientRect();
    const v = ink.getView();
    box.style.left = (r.left + p.x * v.scale + v.tx) + 'px';
    box.style.top = (r.top + p.y * v.scale + v.ty - 22) + 'px';
    box.classList.remove('hidden'); input.value = ''; input.focus();
    pendingText = p;
  }
  function commitText() {
    if (!pendingText) return;
    const val = $('#textInput').value.trim();
    const p = pendingText; pendingText = null;
    $('#textEditor').classList.add('hidden');
    if (!val) return;
    const page = state.doc.pages[state.pageIdx];
    const before = page.strokes.slice();
    page.strokes.push({ id: DB.uid(), tool: 'text', x: p.x, y: p.y, text: val, color: ink.S.color, size: ink.S.size });
    pushHistory(before); ink.invalidate();
  }

  /* ---------- tools UI ---------- */
  function buildPenList() {
    const wrap = $('#penList'); if (!wrap) return;
    wrap.innerHTML = '';
    PENS.forEach(p => {
      const b = document.createElement('button');
      b.className = 'pbtn' + (p.id === 'pen' ? ' on' : ''); b.dataset.pen = p.id; b.title = p.label;
      b.title = p.label;
      const cv = document.createElement('canvas'); cv.className = 'pv';
      b.appendChild(cv);
      b.onclick = () => { ink.setTool(p.id); setToolUI(p.id); if (innerWidth < 700) togglePanel(false); };
      wrap.appendChild(b);
    });
  }
  function drawPreviews() {
    const color = ink ? ink.S.color : '#111827';
    $$('#penList .pbtn').forEach(btn => {
      const id = btn.dataset.pen; const cv = btn.querySelector('canvas'); if (!cv) return;
      const w = 74, h = 26, dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      if (id === 'dropper') {
        g.fillStyle = color; g.beginPath(); g.arc(w / 2, h / 2, 7, 0, 7); g.fill();
        g.strokeStyle = 'rgba(120,120,140,.5)'; g.lineWidth = 1; g.stroke(); return;
      }
      const pts = [];
      if (id === 'ruler') { pts.push({ x: 5, y: h - 7, p: .5 }, { x: w - 5, y: 7, p: .5 }); }
      else for (let i = 0; i <= 26; i++) { const t = i / 26; pts.push({ x: 5 + (w - 10) * t, y: h / 2 + Math.sin(t * Math.PI * 2) * 5.5, p: 0.45 + 0.25 * Math.sin(t * 3) }); }
      InkRender.drawStroke(g, { tool: id === 'ruler' ? 'pen' : id, color, size: 2.1, pts });
    });
  }

  function buildShapeList() {
    const wrap = $('#shapeList'); if (!wrap) return;
    wrap.innerHTML = '';
    SHAPES.forEach(s => {
      const b = document.createElement('button');
      b.className = 'pbtn'; b.dataset.shape = s.id; b.title = s.label;
      b.innerHTML = svg(s.icon) + '<span>' + s.label + '</span>';
      b.onclick = () => { ink.setShape(s.id); ink.setTool('shape'); setToolUI('shape'); if (innerWidth < 700) togglePanel(false); };
      wrap.appendChild(b);
    });
  }

  function buildPalette() {
    const tb = $('#tbColors'); if (tb) {
      tb.innerHTML = '';
      PALETTE.forEach((c, i) => {
        const d = document.createElement('button');
        d.className = 'tbdot' + (i === 0 ? ' on' : ''); d.style.background = c; d.title = c;
        d.onclick = () => { ink.setColor(c); markSwatch(null, c); refreshPreviews(); };
        tb.appendChild(d);
      });
    }
    const sw = $('#colorGrid') || $('#swatches'); sw.innerHTML = '';
    PALETTE.forEach((c, i) => {
      const b = document.createElement('button'); b.className = 'sw' + (i === 0 ? ' on' : '');
      b.style.background = c; b.dataset.color = c;
      b.onclick = () => { ink.setColor(c); markSwatch(b); refreshPreviews(); };
      sw.appendChild(b);
    });
    const sz = $('#sizes') || $('#sizeList'); sz.innerHTML = '';
    SIZES.forEach((v, i) => {
      const b = document.createElement('button'); b.className = 'sz' + (i === 1 ? ' on' : '');
      b.innerHTML = `<i style="width:${Math.min(v + 3, 14)}px;height:${Math.min(v + 3, 14)}px"></i>`;
      b.onclick = () => { ink.setSize(v); $('#sizeRange').value = v; markSize(b); };
      sz.appendChild(b);
    });
    $('#sizeRange').oninput = e => { ink.setSize(parseFloat(e.target.value)); $$('.sz').forEach(x => x.classList.remove('on')); };
  }
  const markSwatch = (b, color) => {
    $$('.sw').forEach(x => x.classList.remove('on'));
    if (b) b.classList.add('on');
    else $$('.sw').forEach(x => { if (x.dataset.color === color) x.classList.add('on'); });
    $$('.tbdot').forEach(x => x.classList.toggle('on', x.style.background && color && x.title === color));
  };
  const markSize = b => { $$('.sz').forEach(x => x.classList.remove('on')); b.classList.add('on'); };
  const narrow = () => innerWidth < 700;
  let dock = 'right', idleTimer = 0;
  function applyDock() {
    const p = $('#penPanel'), ed = $('#editor');
    if (!p) return;
    p.classList.remove('dock-right', 'dock-left', 'dock-bottom');
    p.classList.add('dock-' + dock);
    p.style.left = p.style.top = p.style.right = p.style.bottom = '';
    ed.classList.remove('panel-right', 'panel-left', 'panel-bottom');
    const stage = $('#stage');
    if (stage) { stage.style.marginRight = ''; stage.style.marginLeft = ''; stage.style.marginBottom = ''; }
    if (!p.classList.contains('hidden')) {
      ed.classList.add('panel-' + dock);
      if (stage) {
        if (dock === 'bottom') stage.style.marginBottom = Math.min(p.offsetHeight + 16, innerHeight * 0.5) + 'px';
        else if (dock === 'right') stage.style.marginRight = (p.offsetWidth + 18) + 'px';
        else stage.style.marginLeft = (p.offsetWidth + 18) + 'px';
      }
    }
    if (ink) setTimeout(() => ink.resize(), 240);
  }
  function togglePanel(force) {
    const p = $('#penPanel');
    const show = force === undefined ? p.classList.contains('hidden') : force;
    p.classList.toggle('hidden', !show);
    $('#panelToggle').classList.toggle('on', show);
    applyDock();
    if (show) { refreshPreviews(); wakePanel(); }
    else {
      $('#editor').classList.remove('panel-right', 'panel-left', 'panel-bottom');
      const st = $('#stage'); if (st) { st.style.marginRight = ''; st.style.marginLeft = ''; st.style.marginBottom = ''; }
      if (ink) setTimeout(() => ink.resize(), 240);
    }
  }
  function wakePanel() {
    const p = $('#penPanel'); if (!p) return;
    p.classList.remove('dim');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!$('#penPanel').classList.contains('hidden')) $('#penPanel').classList.add('dim'); }, 2600);
  }
  function makeDraggable() {
    const p = $('#penPanel'), tabs = p.querySelector('.ptabs'), handle = p.querySelector('#panelHandle');
    let st = null;
    const dragStart = e => {
      if (e.target.tagName === 'BUTTON') return;
      const r = p.getBoundingClientRect();
      st = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
      p.classList.add('dragging');
      p.style.left = r.left + 'px'; p.style.top = r.top + 'px'; p.style.right = 'auto'; p.style.bottom = 'auto';
      tabs.setPointerCapture(e.pointerId);
    };
    handle.addEventListener('pointerdown', dragStart);
    tabs.addEventListener('pointerdown', dragStart);
    tabs.addEventListener('pointermove', e => {
      if (!st) return;
      const x = Math.max(4, Math.min(innerWidth - st.w - 4, e.clientX - st.dx));
      const y = Math.max(48, Math.min(innerHeight - st.h - 8, e.clientY - st.dy));
      p.style.left = x + 'px'; p.style.top = y + 'px';
    });
    const end = () => {
      if (!st) return;
      st = null; p.classList.remove('dragging');
      const r = p.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      dock = cy > innerHeight * 0.62 ? 'bottom' : (cx > innerWidth / 2 ? 'right' : 'left');
      try { localStorage.setItem('wq-dock', dock); } catch (err) { }
      applyDock();
    };
    tabs.addEventListener('pointerup', end);
    tabs.addEventListener('pointercancel', end);
    p.addEventListener('pointerenter', wakePanel);
    p.addEventListener('pointerdown', () => { if (p.classList.contains('dim')) wakePanel(); });
    document.addEventListener('pointerdown', e => { if (!p.contains(e.target)) wakePanel(); }, true);
  }

  function refreshPreviews() { try { drawPreviews(); } catch (e) { } }

  function setToolUI(tool) {
    $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
    $$('.shapebtn').forEach(b => b.classList.toggle('on', tool === 'shape' && b.dataset.shape === ink.S.shape));
    $$('.pbtn').forEach(b => b.classList.toggle('on', b.dataset.pen === tool || (tool === 'shape' && b.dataset.shape === ink.S.shape)));
  }

  /* ---------- import / export ---------- */
  async function importPdfs(files, sectionId, intoDoc) {
    if (typeof pdfjsLib === 'undefined') return toast('قارئ PDF مش محمّل — جرّبي نت تاني', 4000);
    for (const f of files) {
      toast('بستورد ' + f.name + ' …', 60000);
      try {
        const res = await Export.importPdf(f, (i, n) => toast(`بستورد ${f.name}: صفحة ${i}/${n}`, 60000));
        if (intoDoc && state.doc) {
          state.doc.pages.push(...res.pages);
          state.doc.pages = state.doc.pages.filter(p => p);
          gotoPage(state.doc.pages.length - res.pages.length); saveSoon();
        } else {
          const doc = {
            id: DB.uid(), sectionId: sectionId || state.sections[0].id, title: res.name || f.name,
            pages: stripPages(res.pages), createdAt: Date.now(), updatedAt: Date.now()
          };
          await DB.putDoc(doc);
          toast('تم استيراد ' + res.numPages + ' صفحة');
          await loadLibrary(); await openDoc(doc.id); return;
        }
        toast('تم استيراد ' + res.numPages + ' صفحة');
      } catch (e) {
        console.error(e); toast('مش قادرة أقرا ' + f.name + ' — يمكن الملف مش PDF', 4000);
      }
    }
  }

  async function exportPNG() {
    const page = state.doc.pages[state.pageIdx];
    const { blob } = await Export.pageBlob(page, { scale: 2, name: state.nameOn });
    Export.download(blob, safeName(state.doc.title) + '-p' + (state.pageIdx + 1) + '.png');
    toast('الصورة اتنزلت');
  }
  async function exportPDF() {
    toast('بجهز الـPDF …', 60000);
    const blob = await Export.pdfBlob(state.doc.pages, { scale: 2, name: state.nameOn });
    Export.download(blob, safeName(state.doc.title) + '.pdf');
    toast('الـPDF اتنزل — من غير أي لوجو');
  }
  async function exportPNGAll() {
    toast('بجهز الصفحات …', 60000);
    for (let i = 0; i < state.doc.pages.length; i++) {
      const { blob } = await Export.pageBlob(state.doc.pages[i], { scale: 2, name: state.nameOn });
      Export.download(blob, safeName(state.doc.title) + '-p' + (i + 1) + '.png');
      await new Promise(r => setTimeout(r, 350));
    }
    toast('كل الصفحات اتنزلت');
  }
  const safeName = s => {
    const base = String(s || 'waraq').replace(/[\\/:*?"<>|]+/g, '-').trim();
    const ascii = /^[\x20-\x7E]+$/.test(base);
    const stamp = new Date().toISOString().slice(0, 10);
    return ascii ? base.slice(0, 60) : 'waraq-' + stamp;
  };

  function renderThumbs() {
    const wrap = $('#thumbs'); wrap.innerHTML = '';
    state.doc.pages.forEach((p, i) => {
      const d = document.createElement('div'); d.className = 'thumb' + (i === state.pageIdx ? ' on' : '');
      const cv = Export.renderPage(p, 0.18, {});
      d.appendChild(cv); const sp = document.createElement('span'); sp.textContent = i + 1; d.appendChild(sp);
      d.onclick = () => { gotoPage(i); $('#pagesSheet').classList.add('hidden'); };
      wrap.appendChild(d);
    });
  }

  /* ---------- wiring ---------- */
  function wire() {
    $('#searchBox').oninput = e => { state.filter = e.target.value; renderLibrary(); };
    $('#addSectionBtn').onclick = async () => {
      const n = prompt('اسم القسم الجديد', 'ماث'); if (n === null) return;
      const sec = { id: DB.uid(), name: n.trim() || 'قسم', order: state.sections.length + 1 };
      await DB.putSection(sec); state.curSection = sec.id; await loadLibrary();
    };
    $('#blankBtn').onclick = () => createBlank(state.curSection || state.sections[0].id);
    $('#importBtn2').onclick = () => { state.importSection = state.curSection || state.sections[0].id; $('#pdfInput').click(); };
    $('#backBtn').onclick = async () => { await loadLibrary(); $('#editor').classList.add('hidden'); $('#library').classList.remove('hidden'); };
    $('#undoBtn').onclick = undo; $('#redoBtn').onclick = redo;
    $$('.tool').forEach(b => b.onclick = () => { ink.setTool(b.dataset.tool); setToolUI(b.dataset.tool); });
    $$('.shapebtn').forEach(b => b.onclick = () => { ink.setShape(b.dataset.shape); ink.setTool('shape'); setToolUI('shape'); });
    $('#searchBtn').onclick = () => {
      const q = prompt('دوّري على إيه؟'); if (!q) return;
      const needle = q.trim();
      const pages = state.doc.pages;
      for (let i = 0; i < pages.length; i++) {
        const hit = (pages[i].strokes || []).some(s => s.tool === 'text' && (s.text || '').includes(needle));
        if (hit) { gotoPage(i); toast('لقيتها في صفحة ' + (i + 1)); return; }
      }
      toast('مفيش نص فيه "' + needle + '"');
    };
    $('#zoomIn').onclick = () => ink.zoomAt(1.25, innerWidth / 2, innerHeight / 2);
    $('#zoomOut').onclick = () => ink.zoomAt(1 / 1.25, innerWidth / 2, innerHeight / 2);
    $('#fitBtn').onclick = () => ink.fit();
    $('#gridBtn').onclick = () => {
      const p = state.doc.pages[state.pageIdx];
      p.grid = !p.grid; $('#gridBtn').classList.toggle('on', p.grid !== false);
      ink.invalidate(); saveSoon();
    };
    $('#nameBtn').onclick = () => { state.nameOn = !state.nameOn; $('#nameBtn').classList.toggle('on', state.nameOn); $('#expName').checked = state.nameOn; toast(state.nameOn ? 'الاسم هيظهر في التصدير' : 'التصدير من غير اسم'); };
    $('#prevPage').onclick = () => gotoPage(state.pageIdx - 1);
    $('#nextPage').onclick = () => gotoPage(state.pageIdx + 1);
    $('#addPage').onclick = () => addPage(true);
    $('#addPage2').onclick = () => { addPage(true); $('#pagesSheet').classList.add('hidden'); };
    $('#delPage').onclick = delPage;
    $('#pagesBtn').onclick = () => { renderThumbs(); $('#pagesSheet').classList.remove('hidden'); };
    $('#pagesClose').onclick = () => $('#pagesSheet').classList.add('hidden');
    $('#importPdfHere').onclick = () => { state.importSection = state.doc.sectionId; state.intoDoc = true; $('#pdfInput').click(); };
    $('#exportBtn').onclick = () => $('#exportSheet').classList.remove('hidden');
    $('#exportClose').onclick = () => $('#exportSheet').classList.add('hidden');
    $('#expPng').onclick = exportPNG; $('#expPdfAll').onclick = exportPDF; $('#expPngAll').onclick = exportPNGAll;
    $('#expName').onchange = e => { state.nameOn = e.target.checked; $('#nameBtn').classList.toggle('on', state.nameOn); };
    $('#imgBtn').onclick = () => $('#imgInput').click();
    try { dock = localStorage.getItem('wq-dock') || (narrow() ? 'bottom' : 'right'); } catch (e) { }
    makeDraggable(); applyDock();
    $('#panelToggle').onclick = () => togglePanel();
    $('#panelClose').onclick = () => togglePanel(false);
    $$('.ptab').forEach(t => t.onclick = () => {
      $$('.ptab').forEach(x => x.classList.remove('on')); t.classList.add('on');
      const k = t.dataset.ptab;
      if (!k) return;
      $('#penList').classList.toggle('hidden', k !== 'pens');
      $('#sizeList').classList.toggle('hidden', k !== 'pens');
      $('#sizeRange').classList.toggle('hidden', k !== 'pens');
      $('#colorGrid').classList.toggle('hidden', k !== 'colors');
      $('#customColor').classList.toggle('hidden', k !== 'colors');
      $('#shapeList').classList.toggle('hidden', k !== 'shapes');
    });
    $$('.tab').forEach(t => t.onclick = () => {
      $$('.tab').forEach(x => x.classList.remove('on')); t.classList.add('on');
      const grp = t.dataset.tab;
      const el = document.querySelector('.group[data-grp="' + grp + '"]');
      if (el) el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });
    $('#customColor').oninput = e => { ink.setColor(e.target.value); refreshPreviews(); };
    initTheme();
    [$('#themeBtn'), $('#themeBtnLib')].forEach(b => { if (b) b.onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true); });
    const fsBtn = btn => btn && (btn.onclick = async () => {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        else await document.exitFullscreen();
      } catch (err) { toast('المتصفح مش سامح بملء الشاشة'); }
    });
    fsBtn($('#fsLib')); fsBtn($('#fsEd'));
    document.addEventListener('fullscreenchange', () => {
      const on = !!document.fullscreenElement;
      [$('#fsLib'), $('#fsEd')].forEach(b => { if (b) b.classList.toggle('on', on); });
    });
    if ($('#delSelBtn')) $('#delSelBtn').onclick = () => { const n = ink.deleteSelected(); if (n) toast('اتحذف ' + n); saveSoon(); };


    $('#textInput').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commitText(); } if (e.key === 'Escape') { pendingText = null; $('#textEditor').classList.add('hidden'); } };
    $('#textInput').onblur = commitText;
    $('#pdfInput').onchange = async e => {
      const files = [...e.target.files]; e.target.value = '';
      if (!files.length) return;
      const intoDoc = state.intoDoc; state.intoDoc = false;
      await importPdfs(files, state.importSection, intoDoc);
    };
    $('#imgInput').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const src = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      const el = await Export.loadImage(src);
      const page = state.doc.pages[state.pageIdx];
      const before = page.strokes.slice();
      const scale = Math.min(500 / el.width, 500 / el.height, 1);
      page.strokes.push({ id: DB.uid(), tool: 'image', x: 200, y: 200, w: el.width * scale, h: el.height * scale, src, el, color: '#000', size: 1 });
      pushHistory(before); ink.invalidate(); toast('الصورة اتحطت');
    };
    window.addEventListener('keydown', e => {
      if (!state.doc) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      if (e.target && e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      const map = { p: 'pen', b: 'brush', f: 'fountain', m: 'marker', e: 'eraser', h: 'hand', t: 'text', s: 'select', l: 'laser', v: 'hand' };
      if (map[k]) { ink.setTool(map[k]); setToolUI(map[k]); }
      if (k === 'g') { $('#gridBtn').click(); }
      if (k === '+' || k === '=') ink.zoomAt(1.25, innerWidth / 2, innerHeight / 2);
      if (k === '-') ink.zoomAt(1 / 1.25, innerWidth / 2, innerHeight / 2);
      if (k === 'delete' || k === 'backspace') { if (ink.S.sel.length) { ink.deleteSelected(); saveSoon(); } }
    });
  }

  /* ---------- theme ---------- */
  function applyTheme(t) {
    setTimeout(() => { if (typeof drawPreviews === 'function') { try { drawPreviews(); } catch (e) { } } }, 60);
    document.documentElement.dataset.theme = t;
    const icon = t === 'dark' ? 'sun' : 'moon';
    [$('#themeBtn'), $('#themeBtnLib')].forEach(b => { const u = b && b.querySelector('use'); if (u) u.setAttribute('href', '#i-' + icon); });
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0d0f13' : '#f5f6fa');
    if (ink) ink.refresh();
  }
  function setTheme(t, save) {
    applyTheme(t);
    if (save) { try { localStorage.setItem('wq-theme', t); } catch (e) { } }
  }
  function initTheme() {
    let t = null;
    try { t = localStorage.getItem('wq-theme'); } catch (e) { }
    if (!t) t = (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    applyTheme(t);
  }

  /* ---------- boot ---------- */
  async function boot() {
    await DB.ready();
    wire(); buildPalette(); buildPenList(); buildShapeList(); drawPreviews();
    $('#gridBtn').classList.add('on');
    await loadLibrary();
    window.__app = { state, ink: () => ink, openDoc, createBlank, importPdfs, exportPNG, exportPDF, exportPNGAll };
  }
  boot();
})();
