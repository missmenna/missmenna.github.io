/* app.js — UI: sections library, editor, history, autosave, pages, import, export */
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const PALETTE = ['#1b1b1f', '#1b2a6b', '#1565d8', '#d92b3a', '#1f9d55', '#7c3aed', '#e8590c', '#c2255c', '#0b7285', '#8a5a2b'];
  const HL = ['#ffe14d', '#a8f0a0', '#ffb3c7', '#a5d8ff', '#e9d5ff', '#ffd8a8'];
  const SIZES = [1.5, 2.5, 3.5, 5, 8, 12];

  const state = {
    sections: [], docs: [], doc: null, pageIdx: 0, nameOn: false,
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
    const wrap = $('#sectionsWrap'); wrap.innerHTML = '';
    const q = state.filter.trim().toLowerCase();
    state.sections.forEach(sec => {
      const docs = state.docs.filter(d => d.sectionId === sec.id && (!q || (d.title || '').toLowerCase().includes(q)));
      const el = document.createElement('div'); el.className = 'sec';
      el.innerHTML = `<div class="sechead"><h2>${esc(sec.name)}</h2><span class="cnt">${docs.length} ملف</span>
        <button class="mini" data-act="rename">تسمية</button>
        <button class="mini danger" data-act="delsec">حذف</button></div>
        <div class="docs"></div>
        <div class="secfoot"><button class="mini" data-act="blank">+ ورقة بيضا</button><button class="mini" data-act="pdf">+ PDF</button></div>`;
      const docsEl = el.querySelector('.docs');
      if (!docs.length) docsEl.innerHTML = '<p class="empty">مفيش ملفات هنا لسه.</p>';
      docs.forEach(d => {
        const row = document.createElement('div'); row.className = 'docrow';
        row.innerHTML = `<div class="t"><b>${esc(d.title || 'بدون اسم')}</b><small>${d.pageCount} صفحة · ${fmtDate(d.updatedAt)}</small></div>
          <div class="acts"><button class="mini" data-act="open">فتح</button><button class="mini" data-act="renamedoc">✎</button>
          <button class="mini danger" data-act="deldoc">حذف</button></div>`;
        row.querySelector('[data-act="open"]').onclick = () => openDoc(d.id);
        row.querySelector('[data-act="renamedoc"]').onclick = async () => {
          const n = prompt('اسم الملف', d.title || ''); if (n === null) return;
          const full = await DB.getDoc(d.id); full.title = n.trim() || full.title; full.updatedAt = Date.now();
          await DB.putDoc(full); await loadLibrary();
        };
        row.querySelector('[data-act="deldoc"]').onclick = async () => {
          if (!confirm('تحذفي ' + (d.title || 'الملف') + '؟')) return;
          await DB.delDoc(d.id); await loadLibrary();
        };
        docsEl.appendChild(row);
      });
      el.querySelector('[data-act="rename"]').onclick = async () => {
        const n = prompt('اسم القسم', sec.name); if (n === null) return;
        sec.name = n.trim() || sec.name; await DB.putSection(sec); await loadLibrary();
      };
      el.querySelector('[data-act="delsec"]').onclick = async () => {
        if (!confirm('تحذفي القسم ' + sec.name + ' وكل ملفاته؟')) return;
        for (const d of state.docs.filter(d => d.sectionId === sec.id)) await DB.delDoc(d.id);
        await DB.delSection(sec.id); await loadLibrary();
      };
      el.querySelector('[data-act="blank"]').onclick = () => createBlank(sec.id);
      el.querySelector('[data-act="pdf"]').onclick = () => { state.importSection = sec.id; $('#pdfInput').click(); };
      wrap.appendChild(el);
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
      onSelect(sel) { $('#delSelBtn').disabled = !sel.length; },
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
  function buildPalette() {
    const sw = $('#swatches'); sw.innerHTML = '';
    PALETTE.forEach((c, i) => {
      const b = document.createElement('button'); b.className = 'sw' + (i === 0 ? ' on' : '');
      b.style.background = c; b.dataset.color = c;
      b.onclick = () => { ink.setColor(c); ink.setTool('pen'); setToolUI('pen'); markSwatch(b); if (ink.S.tool === 'hl') ink.setTool('pen'); };
      sw.appendChild(b);
    });
    const sz = $('#sizes'); sz.innerHTML = '';
    SIZES.forEach((v, i) => {
      const b = document.createElement('button'); b.className = 'sz' + (i === 1 ? ' on' : '');
      b.innerHTML = `<i style="width:${Math.min(v + 3, 14)}px;height:${Math.min(v + 3, 14)}px"></i>`;
      b.onclick = () => { ink.setSize(v); $('#sizeRange').value = v; markSize(b); };
      sz.appendChild(b);
    });
    $('#sizeRange').oninput = e => { ink.setSize(parseFloat(e.target.value)); $$('.sz').forEach(x => x.classList.remove('on')); };
  }
  const markSwatch = b => { $$('.sw').forEach(x => x.classList.remove('on')); b.classList.add('on'); };
  const markSize = b => { $$('.sz').forEach(x => x.classList.remove('on')); b.classList.add('on'); };
  function setToolUI(tool) {
    $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
    $('#penPanel').classList.toggle('hidden', !(tool === 'pen' || tool === 'hl' || tool === 'eraser' || tool === 'select'));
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
    Export.download(blob, safeName(state.doc.title) + '-صفحة-' + (state.pageIdx + 1) + '.png');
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
      Export.download(blob, safeName(state.doc.title) + '-' + (i + 1) + '.png');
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
      await DB.putSection({ id: DB.uid(), name: n.trim() || 'قسم', order: state.sections.length + 1 });
      await loadLibrary();
    };
    $('#blankBtn').onclick = () => createBlank(state.sections[0].id);
    $('#importBtn2').onclick = () => { state.importSection = state.sections[0].id; $('#pdfInput').click(); };
    $('#backBtn').onclick = async () => { await loadLibrary(); $('#editor').classList.add('hidden'); $('#library').classList.remove('hidden'); };
    $('#undoBtn').onclick = undo; $('#redoBtn').onclick = redo;
    $$('.tool').forEach(b => b.onclick = () => { ink.setTool(b.dataset.tool); setToolUI(b.dataset.tool); });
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
    $('#panelClose').onclick = () => $('#penPanel').classList.add('hidden');
    $('#delSelBtn').onclick = () => { const n = ink.deleteSelected(); if (n) toast('اتحذف ' + n); saveSoon(); };
    $('#shapeBtn').onclick = () => { const order = ['rect', 'ellipse', 'line', 'arrow']; const nx = order[(order.indexOf(ink.S.shape) + 1) % 4]; ink.setShape(nx); ink.setTool('shape'); setToolUI('shape'); $('#shapeBtn').textContent = ({ rect: '▭ مستطيل', ellipse: '◯ دايرة', line: '／ خط', arrow: '➔ سهم' })[nx]; };
    $('#hlColorBtn').onclick = () => { const i = HL.indexOf(ink.S.hlColor); ink.S.hlColor = HL[(i + 1) % HL.length]; $('#hlColorBtn').style.background = ink.S.hlColor; ink.setTool('hl'); setToolUI('hl'); };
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
    });
  }

  /* ---------- boot ---------- */
  async function boot() {
    await DB.ready();
    wire(); buildPalette();
    $('#gridBtn').classList.add('on');
    await loadLibrary();
    $('#sectionsWrap').addEventListener('click', () => { });
    window.__app = { state, ink: () => ink, openDoc, createBlank, importPdfs, exportPNG, exportPDF, exportPNGAll };
  }
  boot();
})();
