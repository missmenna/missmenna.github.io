/* store.js — IndexedDB: sections + docs (pages, strokes, pdf images) */
const DB = (() => {
  const NAME = 'waraqi', VER = 1;
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const req = indexedDB.open(NAME, VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('sections')) db.createObjectStore('sections', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('docs')) {
          const s = db.createObjectStore('docs', { keyPath: 'id' });
          s.createIndex('sectionId', 'sectionId');
        }
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      const r = fn(s);
      if (r && r.onsuccess !== undefined) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return {
    uid,
    ready: open,
    async sections() { return (await tx('sections', 'readonly', s => s.getAll())) || []; },
    putSection(sec) { return tx('sections', 'readwrite', s => s.put(sec)); },
    delSection(id) { return tx('sections', 'readwrite', s => s.delete(id)); },
    async docs(sectionId) {
      const all = (await tx('docs', 'readonly', s => s.getAll())) || [];
      return all.filter(d => !sectionId || d.sectionId === sectionId)
        .map(d => ({ id: d.id, sectionId: d.sectionId, title: d.title, updatedAt: d.updatedAt, pageCount: (d.pages || []).length }))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
    getDoc(id) { return tx('docs', 'readonly', s => s.get(id)); },
    putDoc(doc) { return tx('docs', 'readwrite', s => s.put(doc)); },
    delDoc(id) { return tx('docs', 'readwrite', s => s.delete(id)); },
    getMeta(k) { return tx('meta', 'readonly', s => s.get(k)); },
    setMeta(k, v) { return tx('meta', 'readwrite', s => s.put(v, k)); },
    async estimate() {
      try { const e = await navigator.storage.estimate(); return e; } catch (_) { return null; }
    }
  };
})();
