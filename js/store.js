// ที่เก็บข้อมูล: ออนไลน์เมื่อเปิดเป็นหน้าเว็บบน claude.ai หรือในเบราว์เซอร์เมื่อเปิดจากไฟล์
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.Core;
  // เรียงชื่อฟิลด์ก่อนเทียบ เพราะเซิร์ฟเวอร์อาจคืนฟิลด์มาคนละลำดับ
  const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
  const LISTS = ['jobs', 'reminders', 'logs', 'holidays', 'letters', 'people'];
  const dayOf = l => (l.createdAt || l.at).slice(0, 10);

  // แตกข้อมูลเป็นหน่วยเล็ก: งานและเตือนความจำ 1 เอกสารต่อรายการ ส่วนบันทึกรวมเป็น 1 เอกสารต่อวัน
  function toUnits(db) {
    const m = new Map();
    for (const j of db.jobs) m.set('jobs/' + j.id, canon(j));
    for (const r of db.reminders) m.set('reminders/' + r.id, canon(r));
    for (const k of ['holidays', 'letters', 'people']) for (const x of db[k]) m.set(`${k}/${x.id}`, canon(x));
    for (const l of db.logs) m.set(`logs/${dayOf(l)}/${l.id}`, canon(l));
    return m;
  }
  function fromUnits(m) {
    const db = C.empty();
    for (const k of [...m.keys()].sort()) db[k.split('/')[0]].push(JSON.parse(m.get(k)));
    return db;
  }
  const valid = (list, x) => { try { C.checkBackup(Object.assign(C.empty(), { [list]: [x] })); return true; } catch (e) { return false; } };

  function cloud(claude, { onData, onState, slowMs = 10000, retryMs = 1000 }) {
    const remote = new Map(), pending = new Map(), busy = new Set(), ready = new Set();
    let status = 'loading', failed = false, base = null, shown = '', waiters = [];
    const state = () => onState({ status, saving: pending.size > 0 && !failed, failed: failed ? pending.size : 0 });
    const view = () => { const m = new Map(remote); for (const [k, v] of pending) v === null ? m.delete(k) : m.set(k, v); return m; };
    const sig = m => canon([...m].sort((a, b) => a[0] < b[0] ? -1 : 1));
    function emit() { const v = view(), s = sig(v); if (s !== shown) { shown = s; onData(fromUnits(v)); } }

    function receive(list, snap) {
      if (status !== 'ready' && snap.metadata.fromCache) return; // รอข้อมูลจริงก่อนให้แก้ไข
      for (const k of [...remote.keys()]) if (k.startsWith(list + '/')) remote.delete(k);
      for (const d of snap.docs) {
        const body = d.data();
        const items = list === 'logs' ? Object.values(body.items || {}).filter(Boolean) : [body];
        for (const x of items) if (valid(list, x)) remote.set(list === 'logs' ? `logs/${d.id}/${x.id}` : `${list}/${d.id}`, canon(x));
      }
      if (!snap.metadata.fromCache) ready.add(list);
      if (status !== 'lost' && ready.size === LISTS.length && status !== 'ready') { status = 'ready'; state(); }
      if (status === 'ready') emit();
    }
    const docKey = k => k.split('/').slice(0, 2).join('/');
    async function put(key, units) {
      const [list, id] = key.split('/'), ref = base.collection(list).doc(id);
      if (list !== 'logs') { const v = units[0][1]; return v === null ? ref.delete() : ref.set(JSON.parse(v)); }
      const items = Object.fromEntries(units.map(([k, v]) => [k.split('/')[2], v === null ? null : JSON.parse(v)]));
      // update รวมทีละบันทึก จึงไม่ทับของที่อีกเครื่องเพิ่งจด
      try { await ref.update({ items }); }
      catch (e) { if (e.code !== 'invalid_argument') throw e; await ref.set({ items }); }
    }
    async function write(key) {
      busy.add(key);
      try {
        for (;;) {
          const units = [...pending].filter(([k]) => docKey(k) === key);
          if (!units.length) break;
          for (let n = 0; ; n++) {
            try { await put(key, units); break; }
            catch (e) {
              if (n >= 3 || !['unavailable', 'resource_exhausted'].includes(e && e.code)) throw e;
              await new Promise(r => setTimeout(r, retryMs * 2 ** n * (1 + Math.random())));
            }
          }
          for (const [k, v] of units) {
            v === null ? remote.delete(k) : remote.set(k, v);
            if (pending.get(k) === v) pending.delete(k);
          }
        }
      } catch (e) { failed = true; }
      busy.delete(key); pump();
    }
    function pump() {
      if (!failed) for (const key of new Set([...pending.keys()].map(docKey))) {
        if (busy.size >= 4) break;
        if (!busy.has(key)) write(key);
      }
      state();
      if (!busy.size) { const w = waiters; waiters = []; w.forEach(f => f(!pending.size)); }
    }
    function save(db) {
      if (status !== 'ready') return Promise.resolve(false);
      const want = toUnits(db), have = view();
      for (const [k, v] of want) if (have.get(k) !== v) pending.set(k, v);
      for (const k of have.keys()) if (!want.has(k)) pending.set(k, null);
      shown = sig(view()); failed = false;
      return new Promise(r => { waiters.push(r); pump(); });
    }
    async function start() {
      state();
      const slow = setTimeout(() => { if (status === 'loading') { status = 'slow'; state(); } }, slowMs);
      try {
        const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
        const id = db && user && await user.id();
        if (!id) { status = 'off'; return state(); }
        base = db.doc(`data/users/${id}/phasadu`);
        for (const list of LISTS) base.collection(list).onSnapshot(s => receive(list, s), () => { status = 'lost'; state(); });
      } catch (e) { status = 'off'; state(); }
      finally { if (status === 'off') clearTimeout(slow); }
    }
    return { mode: 'cloud', start, save, retry: () => { failed = false; pump(); } };
  }

  function local({ onData, onState }) {
    const KEY = 'phasadu-helper'; let broken = false;
    function load() {
      let db = C.empty(); broken = false;
      try { const raw = localStorage.getItem(KEY); if (raw) db = C.checkBackup(JSON.parse(raw)); } catch (e) { broken = true; }
      onState({ status: 'ready', broken }); onData(db);
    }
    return {
      mode: 'local', raw: () => localStorage.getItem(KEY) || '',
      start() { root.addEventListener('storage', e => { if (e.key === KEY) load(); }); load(); },
      save(db, force) {
        if (broken && !force) return Promise.resolve(false);
        try { localStorage.setItem(KEY, JSON.stringify(db)); broken = false; onState({ status: 'ready', failed: 0 }); return Promise.resolve(true); }
        catch (e) { onState({ status: 'ready', failed: 1 }); return Promise.resolve(false); }
      },
      retry() {},
    };
  }
  const api = { cloud, local, toUnits, fromUnits, valid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Store = api;
})(this);
