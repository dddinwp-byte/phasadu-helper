// ฐานข้อมูลจำลองสำหรับทดสอบ ทำงานตามสัญญาของ db บน claude.ai เท่าที่แอปใช้
(function (root) {
  function server() {
    const docs = new Map(), subs = new Set(), S = { docs, fail: null, writes: 0 };
    const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(o[k] || {}, b[k]) : b[k]; return o; };
    const wait = () => new Promise(r => setTimeout(r, 5));
    const snap = p => ({ metadata: { fromCache: false }, docs: [...docs].filter(([k]) => k.slice(0, k.lastIndexOf('/')) === p).map(([k, v]) => ({ id: k.slice(p.length + 1), exists: true, data: () => JSON.parse(v) })) });
    const change = async f => { await wait(); if (S.fail) throw { code: S.fail }; S.writes++; f(); S.persist?.(); subs.forEach(s => setTimeout(() => s.next(snap(s.p)), 3)); };
    const odd = (p, want) => { if (p.split('/').length % 2 !== want) throw new TypeError(p); return p; };
    const doc = p => (odd(p, 0), {
      set: d => change(() => docs.set(p, JSON.stringify(d))), delete: () => change(() => docs.delete(p)),
      update: d => change(() => { if (!docs.has(p)) throw { code: 'invalid_argument' }; docs.set(p, JSON.stringify(merge(JSON.parse(docs.get(p)), d))); }),
      collection: c => col(p + '/' + c),
    });
    const col = p => (odd(p, 1), { doc: id => doc(p + '/' + id), onSnapshot: next => { const s = { p, next }; subs.add(s); setTimeout(() => next(snap(p)), 5); return () => subs.delete(s); } });
    S.saves = [];
    S.client = id => ({ use: async n => ({ db: { doc, collection: col }, user: { id: async () => id }, downloads: { save: async r => { S.saves.push(r); return { status: 'saved' }; } } }[n] ?? null) });
    return S;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = server; else root.fakeServer = server;
})(this);
