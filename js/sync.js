// ซิงก์แบบไม่ต้องล็อกอิน ใช้เมื่อเปิดเว็บจากที่วางเว็บทั่วไป (ไม่ใช่บน claude.ai และไม่ใช่เปิดจากไฟล์)
// "รหัสสมุด" คือทุกอย่าง: แตกเป็นกุญแจเข้ารหัส (อยู่ในเครื่องเท่านั้น) กับกุญแจเปิดสมุดที่ส่งให้เซิร์ฟเวอร์
// เซิร์ฟเวอร์จึงอ่านเนื้อหาไม่ได้ แก้ในเครื่องก่อนแล้วค่อยส่ง จึงใช้ตอนออฟไลน์ได้ ดูฝั่งฐานข้อมูลที่ supabase/schema.sql
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const S = node ? require('./store.js') : root.Store;
  // ค่านี้เปิดเผยได้ ตารางเรียกตรงไม่ได้ เรียกได้แค่ฟังก์ชันที่ต้องมีรหัสสมุด
  const CONFIG = root.SARABAN || { url: 'https://yotosgxvmsagvggnivjb.supabase.co', key: 'sb_publishable_JN0Okzbq6gcX3uz9PdvU6A_hpzBPb1K' };
  const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // ไม่มี I L O U ที่อ่านสับสน
  const KEEP = 'saraban-code', DATA = 'saraban-data', DRAFT = 'saraban-new';

  // 18 ตัวสุ่ม (90 บิต) + 2 ตัวตรวจพิมพ์ผิด
  function sum(s) { let a = 7; for (const c of s) a = (a * 33 + ABC.indexOf(c)) % 1021; return ABC[a >> 5] + ABC[a & 31]; } // 1021 เป็นจำนวนเฉพาะ พิมพ์ผิดหนึ่งตัวจึงจับได้เสมอ
  const show = c => c.match(/.{4}/g).join('-');
  function newCode() { const s = [...crypto.getRandomValues(new Uint8Array(18))].map(n => ABC[n % 32]).join(''); return s + sum(s); }
  function readCode(text) { // รับได้ทั้งรหัสและลิงก์ที่มีรหัส
    const t = String(text).trim(), m = t.match(/#k=([^&\s]+)/);
    const s = (m ? m[1] : t).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return s.length === 20 && [...s].every(c => ABC.includes(c)) && sum(s.slice(0, 18)) === s.slice(18) ? s : '';
  }
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function keys(code) {
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
    const how = info => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('saraban-v1'), info: enc.encode(info) });
    const token = [...new Uint8Array(await crypto.subtle.deriveBits(how('book'), base, 256))].map(n => n.toString(16).padStart(2, '0')).join('');
    const key = await crypto.subtle.deriveKey(how('data'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    // ผูกเนื้อหากับที่อยู่ของมัน เนื้อหาที่ถูกสลับที่จะถอดไม่ได้
    return {
      token,
      async seal(path, text) { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(path) }, key, enc.encode(text))); const o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return b64(o); },
      async open(path, body) { const u = un64(body); return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: enc.encode(path) }, key, u.subarray(12))); },
    };
  }
  async function rpc(name, args, cfg = CONFIG) {
    const r = await fetch(`${cfg.url}/rest/v1/rpc/saraban_${name}`, { method: 'POST', headers: { apikey: cfg.key, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(20000), cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  // เปิดสมุดที่มีอยู่ หรือสร้างใหม่ คืน true เมื่อใช้รหัสนี้ได้
  async function check(code) { return await rpc('pull', { p_token: (await keys(code)).token, p_since: 9e15 }) !== null; }
  async function create(code) { return rpc('create', { p_token: (await keys(code)).token }); }

  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const code = () => readCode(get(KEEP) || '');

  function store(code, { onData, onState, everyMs = 20000 }) {
    // base = สิ่งที่หน้าจอถืออยู่ เทียบกับอันนี้เสมอ ของที่เพิ่งมาจากเครื่องอื่นจึงไม่ถูกนับว่าเราลบ
    let k, since = 0, remote = new Map(), pending = new Map(), base = null, running = null, again = false, ready = false, stuck = false, missing = false, fails = 0;
    const view = () => { const m = new Map(remote); for (const [p, v] of pending) v === null ? m.delete(p) : m.set(p, v); return m; };
    const same = (a, b) => a && a.size === b.size && [...a].every(([p, v]) => b.get(p) === v);
    const state = () => onState({ status: ready ? 'ready' : missing ? 'missing' : fails ? 'slow' : 'loading', offline: fails ? pending.size : 0, away: fails > 2, gone: missing, failed: stuck ? 1 : 0 });
    const mine = () => api.code() === code; // ออกจากเครื่องนี้แล้ว ห้ามเขียนข้อมูลกลับลงไปอีก
    function keep() {
      if (!mine()) return false;
      try { localStorage.setItem(DATA, JSON.stringify({ code, since, remote: [...remote], pending: [...pending] })); stuck = false; } catch (e) { stuck = true; }
      return !stuck;
    }
    // หลายแท็บในเครื่องเดียวใช้ข้อมูลก้อนเดียวกัน อ่านก่อนแก้ทุกครั้ง
    function load() {
      if (stuck) return;
      try { const d = JSON.parse(get(DATA)); if (d && d.code === code) { since = d.since; remote = new Map(d.remote); pending = new Map(d.pending); ready = true; } } catch (e) { /* อ่านไม่ได้ รับใหม่ทั้งหมด */ }
    }
    function emit() { const v = view(); if (!same(base, v)) { base = v; onData(S.fromUnits(v)); } }
    async function pull() {
      for (;;) {
        const from = since, r = await rpc('pull', { p_token: k.token, p_since: from });
        if (r === null) { missing = true; return; }
        const got = await Promise.all(r.rows.map(async ([path, body]) => {
          if (body === null) return [path, null];
          try { const text = await k.open(path, body); if (S.valid(path.split('/')[0], JSON.parse(text))) return [path, text]; } catch (e) { /* แจ้งด้านล่าง */ }
          console.warn('อ่านรายการไม่ได้', path); return null;
        }));
        load();
        for (const g of got) if (g) g[1] === null ? remote.delete(g[0]) : remote.set(g[0], g[1]);
        since = Math.max(since, r.seq);
        if (r.rows.length < 1000) { missing = false; ready = true; keep(); return; }
        if (ready) keep();
      }
    }
    async function push() {
      for (load(); pending.size; ) {
        const part = [...pending].slice(0, 200);
        const rows = await Promise.all(part.map(async ([p, v]) => [p, v === null ? null : await k.seal(p, v)]));
        if (!await rpc('push', { p_token: k.token, p_rows: rows })) { missing = true; return; }
        load();
        for (const [p, v] of part) { v === null ? remote.delete(p) : remote.set(p, v); if (pending.get(p) === v) pending.delete(p); }
        if (!keep()) return;
      }
    }
    const alone = f => navigator.locks ? navigator.locks.request('saraban-sync', f) : f();
    // ทีละรอบ: ส่งของเราก่อน แล้วรับของเครื่องอื่น ถ้าแก้รายการเดียวกัน ของที่ส่งทีหลังชนะ
    function sync() {
      if (running) { again = true; return running; }
      running = (async () => {
        try { k = k || await keys(code); await alone(async () => { await push(); await pull(); }); fails = 0; } catch (e) { fails++; }
        running = null;
        state(); if (ready) emit();
        if (again) { again = false; return sync(); }
      })();
      return running;
    }
    function start() {
      load(); state(); if (ready) emit();
      sync(); setInterval(() => { if (!document.hidden) sync(); }, everyMs);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
      root.addEventListener('online', sync);
      root.addEventListener('storage', e => { if (e.key === KEEP || e.key === null) { if (!mine()) location.reload(); } else if (e.key === DATA) { load(); state(); if (ready) emit(); } });
    }
    function save(db) {
      if (!ready) return Promise.resolve(false);
      const want = S.toUnits(db), diff = [];
      for (const [p, v] of want) if (base.get(p) !== v) diff.push([p, v]);
      for (const p of base.keys()) if (!want.has(p)) diff.push([p, null]);
      base = want; load();
      for (const [p, v] of diff) pending.set(p, v);
      const ok = keep(); state(); sync();
      return Promise.resolve(ok); // เก็บในเครื่องแล้วถือว่าบันทึกแล้ว
    }
    return { mode: 'sync', start, save, retry: sync };
  }
  // เก็บรหัสไว้ในเครื่องก่อนสร้าง เน็ตหลุดหรือปิดหน้าระหว่างทางก็กลับมาได้รหัสเดิม
  function draft() { let c = readCode(get(DRAFT) || ''); if (!c) { c = newCode(); localStorage.setItem(DRAFT, c); } return c; }
  const api = {
    CONFIG, newCode, readCode, show, keys, check, create, store, draft, code,
    remember: c => { localStorage.setItem(KEEP, c); localStorage.removeItem(DRAFT); navigator.storage?.persist?.().catch(() => {}); },
    forget: () => { localStorage.removeItem(KEEP); localStorage.removeItem(DATA); },
    unsent: () => { try { return JSON.parse(localStorage.getItem(DATA)).pending.length; } catch (e) { return 0; } },
  };
  if (node) module.exports = api; else root.Sync = api;
})(typeof window !== 'undefined' ? window : globalThis);
