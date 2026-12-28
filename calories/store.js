// ที่เก็บข้อมูล: บน claude.ai เก็บในพื้นที่ส่วนตัวของบัญชี เปิดนอกนั้นเก็บในเบราว์เซอร์นี้
(function (root) {
  'use strict';
  const LISTS = ['meals', 'foods', 'days', 'settings'];
  function local(on) {
    const KEY = 'calorie-diary'; let d = {};
    try { d = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* เริ่มใหม่ */ }
    const emit = l => on.data(l, Object.entries(d[l] || {}).map(([id, v]) => ({ ...v, id })));
    const save = l => { localStorage.setItem(KEY, JSON.stringify(d)); emit(l); };
    LISTS.forEach(emit);
    return { mode: 'local', since() {}, async put(l, id, v) { (d[l] ||= {})[id] = JSON.parse(JSON.stringify(v)); save(l); }, async del(l, id) { delete (d[l] || {})[id]; save(l); } };
  }
  async function open(on, from) {
    const cl = root.claude;
    if (cl && cl.use) {
      const [db, user] = await Promise.all([cl.use('db'), cl.use('user')]).catch(() => []);
      const id = db && user && await user.id();
      if (id) {
        const base = db.doc(`data/users/${id}/calories`), seen = new Set(); let off = null, n = 0;
        const got = (l, s, live) => {
          if (!live()) return;
          on.data(l, s.docs.map(x => ({ ...x.data(), id: x.id })));
          // ยังไม่ให้แก้จนกว่าจะได้ข้อมูลจริงครบ กันการเขียนทับของเดิม
          if (!s.metadata.fromCache && !seen.has(l)) { seen.add(l); if (seen.size === LISTS.length) on.ready(); }
        };
        const since = day => { off && off(); const me = ++n; off = base.collection('meals').where('date', '>=', day).onSnapshot(s => got('meals', s, () => me === n), on.fail); };
        since(from);
        for (const l of LISTS.slice(1)) base.collection(l).onSnapshot(s => got(l, s, () => true), on.fail);
        const plain = v => JSON.parse(JSON.stringify(v));
        return { mode: 'cloud', since, put: (l, i, v) => base.collection(l).doc(i).set(plain(v)), del: (l, i) => base.collection(l).doc(i).delete() };
      }
    }
    const s = local(on); on.ready(); return s;
  }
  root.Store = { open };
})(this);
