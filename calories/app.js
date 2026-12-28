(function () {
  'use strict';
  const C = window.Cal, $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = C.fmt, n0 = C.n0, uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const CAT = { r: ['ข้าว แป้ง', '#ffe08a'], m: ['เนื้อ ไข่ ถั่ว', '#e8866a'], v: ['ผัก', '#8cc67a'], f: ['ผลไม้', '#ffab4a'], o: ['น้ำมัน เครื่องปรุง', '#d9c05a'], d: ['เครื่องดื่ม นม', '#9db8f2'], s: ['ขนม', '#f2a7bd'], x: ['จานรวม', '#cdbb9c'] };
  const SRC = { lab: 'ค่าแล็บ', std: 'สูตรมาตรฐาน USDA', label: 'ฉลาก', recipe: 'สูตรของฉัน', mine: 'กรอกเอง', ai: 'Claude กะค่าแคล' };
  const DEF = { goal: { k: 1800, p: 90, c: 220, f: 60 }, slots: ['เช้า', 'กลางวัน', 'เย็น', 'ของว่าง'], plates: [], track: [], me: { sex: 'f', act: '1.375', diff: '0' } };
  const S = { tab: 'today', date: C.day(), meals: [], foods: [], days: {}, set: DEF, draft: null, form: null, range: 7, ready: false, from: C.shift(C.day(), -60), pick: null };
  const blobs = {}; let store = null, sample = null, assets = null, saver = null, busy = null, toastT = 0;

  const LAB = window.FOODS.map(f => ({ id: f[0], name: f[1], cat: f[2], per: { k: f[3], p: f[4], c: f[5], f: f[6] }, ref: f[7], por: f[8], src: f[0][0] === 'n' ? 'std' : 'lab' }));
  const foods = () => { const over = new Set(S.foods.map(f => f.over)); return [...S.foods.map(f => ({ ...f, mine: 1 })), ...LAB.filter(f => !over.has(f.id))]; };
  const food = id => foods().find(f => f.id === id) || LAB.find(f => f.id === id);
  const itemOf = (f, g, w = 'guess') => ({ id: f.id, name: f.name, cat: f.cat, per: f.per, src: f.src, g, left: 0, w });
  const ofDay = d => S.meals.filter(m => m.date === d).sort((a, b) => (a.time < b.time ? -1 : 1));
  const src = id => /^[\w-]+$/.test(id || '') ? '/_blob/' + id : '';
  const thDay = d => { const [y, m, x] = d.split('-').map(Number); return new Date(y, m - 1, x).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' }); };
  const kc = v => `<span class="num">${F(v)}</span>`;

  function toast(t, label, fn) {
    const el = $('#toast'); el.hidden = false; el.textContent = t; clearTimeout(toastT);
    if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { el.hidden = true; fn(); }; el.append(b); }
    toastT = setTimeout(() => { el.hidden = true; }, label ? 8000 : 4500);
  }
  async function write(op, ...a) {
    if (!S.ready) { toast('ยังโหลดข้อมูลเดิมไม่เสร็จ รอสักครู่'); return false; }
    try { await store[op](...a); return true; } catch (e) { toast('บันทึกไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่ ข้อมูลที่กรอกยังอยู่'); return false; }
  }
  const saveSet = p => write('put', 'settings', 'main', { ...S.set, ...p });

  // ---------- หน้าวันนี้ ----------
  function plate(items, t, goal) {
    const by = {}; for (const i of items) { const c = CAT[i.cat] ? i.cat : 'x'; by[c] = (by[c] || 0) + C.nut(i).k; }
    const P = (r, a) => [200 + r * Math.sin(a), 200 - r * Math.cos(a)].map(v => v.toFixed(1)).join(' ');
    let a = 0, w = '', l = '';
    const list = Object.entries(by).filter(x => x[1] > 0).sort((x, y) => y[1] - x[1]);
    for (const [c, k] of list) {
      const s = k / t.k, b = a + Math.min(s, .9999) * 2 * Math.PI, m = (a + b) / 2;
      w += `<path d="M${P(66, a)}L${P(140, a)}A140 140 0 ${s > .5 ? 1 : 0} 1 ${P(140, b)}L${P(66, b)}A66 66 0 ${s > .5 ? 1 : 0} 0 ${P(66, a)}Z" fill="${CAT[c][1]}" stroke="#fffdf6" stroke-width="4"/>`;
      if (s >= .13) { const [x, y] = P(104, m).split(' '); l += `<text x="${x}" y="${+y + 2}" text-anchor="middle" font-size="14">${CAT[c][0].split(' ')[0]}</text><text x="${x}" y="${+y + 18}" text-anchor="middle" font-size="13">${F(s * 100)}%</text>`; }
      a = b;
    }
    const r = goal ? Math.min(t.k / goal, 1) : 0, L = 2 * Math.PI * 176, over = goal && t.k > goal * 1.05;
    return `<svg class="plate" viewBox="0 0 400 400" role="img" aria-label="กินไป ${F(t.k)} จากเป้า ${F(goal)} กิโลแคลอรี">
      <ellipse cx="206" cy="214" rx="186" ry="182" fill="#171b3a" opacity=".22"/><circle cx="200" cy="200" r="186" fill="var(--enamel)"/>
      <circle cx="200" cy="200" r="176" fill="none" stroke="#c3cdee" stroke-width="18"/>
      ${r ? `<circle cx="200" cy="200" r="176" fill="none" stroke="${over ? '#c4270f' : '#1f3fae'}" stroke-width="18" stroke-dasharray="${L * r} ${L}" transform="rotate(-90 200 200)"/>` : ''}
      <circle cx="200" cy="200" r="150" fill="#f3efe1"/>${w}${l}<circle cx="200" cy="200" r="64" fill="#fffdf6"/>
      <text x="200" y="204" text-anchor="middle" font-size="34">${F(t.k)}</text><text x="200" y="226" text-anchor="middle" font-size="14">kcal</text></svg>`;
  }
  const say = l => l.length ? `<ul class="say">${l.map(x => `<li class="${x.s === 'info' ? '' : x.s}">${esc(x.t)}</li>`).join('')}</ul>` : '';
  const macros = (t, g, d = 1) => `<div class="mac">${[['p', 'โปรตีน'], ['c', 'คาร์บ'], ['f', 'ไขมัน']].map(([m, n]) => { const G = n0(g[m]) * d, r = G ? t[m] / G : 0; return `<div><span>${n}</span><span class="num">${F(t[m] / d)}${G ? ' / ' + F(G / d) : ''} ก.</span>${G ? `<div class="bar"><i class="${r > 1.1 ? 'x' : ''}" style="width:${Math.min(100, r * 100)}%"></i></div>` : ''}</div>`; }).join('')}</div>`;
  const sure = t => t.k ? `ชั่งจริง ${F(t.solid / t.k * 100)}%` + (t.hi - t.lo > 5 ? ` ช่วงที่น่าจะเป็น ${F(t.lo)} ถึง ${F(t.hi)} kcal` : '') : '';
  function today() {
    const ms = ofDay(S.date), items = ms.flatMap(m => m.items), t = C.sum(items), g = S.set.goal, isNow = S.date === C.day(), rest = n0(g.k) - t.k;
    return `<section class="sun"><div class="wrap hero"><div>${plate(items, t, n0(g.k))}</div><div>
      <div class="row"><button data-a="day" data-v="-1" aria-label="วันก่อนหน้า">‹</button><h1>${isNow ? 'วันนี้' : esc(thDay(S.date))}</h1><button data-a="day" data-v="1" aria-label="วันถัดไป" ${isNow ? 'disabled' : ''}>›</button></div>
      ${n0(g.k) ? `<p style="margin-top:14px">${rest >= 0 ? 'กินได้อีก' : 'เกินเป้า'}</p><p class="big num">${F(Math.abs(rest))}</p><p>จากเป้า ${F(n0(g.k))} kcal</p>` : ''}
      ${macros(t, g)}<p class="dim" style="margin-top:10px">${sure(t)}</p>
      <div class="row" style="margin-top:16px"><button class="go" data-a="new" data-v="shot">ถ่ายรูปก่อนกิน</button><button data-a="new">จดเอง</button></div></div></div></section>
    <div class="wrap stackv">
      ${S.draft && S.draft.dirty ? `<div class="note row sp"><span>มีมื้อที่ยังไม่ได้บันทึก</span><button data-a="resume">ทำต่อ</button></div>` : ''}
      ${store && store.mode === 'local' ? '<p class="note">เปิดนอก claude.ai: ข้อมูลเก็บเฉพาะเบราว์เซอร์นี้ รูปไม่ถูกเก็บ และให้ Claude อ่านรูปไม่ได้</p>' : ''}
      <h2>มื้ออาหาร</h2>
      ${ms.length ? `<div>${ms.map(mealRow).join('')}</div>` : `<p class="dim">${S.ready ? 'ยังไม่มีมื้อที่จดไว้ ถ่ายรูปจานก่อนกิน แล้วกลับมาถ่ายจานหลังกินทีหลังได้' : 'กำลังโหลด…'}</p>`}
      ${items.length ? `<h2 style="margin-top:28px">กินอะไรมาก อะไรน้อย</h2>${say(C.explain(items, g, { open: isNow }))}` : ''}
      ${S.set.track.length ? `<h2 style="margin-top:28px">บันทึกของฉัน</h2><div class="grid">${S.set.track.map(x => `<label>${esc(x.name)}${x.unit ? ` (${esc(x.unit)})` : ''}<input id="tr-${esc(x.id)}" inputmode="decimal" data-track="${esc(x.id)}" value="${esc((S.days[S.date] || {})[x.id] ?? '')}"></label>`).join('')}</div>` : ''}
    </div>`;
  }
  function mealRow(m) {
    const t = C.sum(m.items), wait = m.before && !m.after && !m.done;
    const pic = (id, x) => src(id) ? `<img src="${src(id)}" alt="${x}" loading="lazy">` : '';
    return `<button class="meal" data-a="open" data-v="${esc(m.id)}"><span class="pics">${pic(m.before, 'ก่อนกิน')}${pic(m.after, 'หลังกิน')}${m.before || m.after ? '' : `<span>${esc(m.time)}</span>`}</span>
      <span><b>${esc(m.slot)}</b> <span class="dim">${esc(m.time)}</span> ${wait ? '<span class="tag wait">รอรูปหลังกิน</span>' : ''}<br><span class="dim">${esc(m.items.map(i => i.name).join(', ') || 'ยังไม่มีรายการ')}</span></span>
      <span style="text-align:end"><b>${kc(t.k)}</b><br><span class="dim">kcal</span></span></button>`;
  }

  // ---------- แก้มื้อ ----------
  const slotNow = () => { const h = new Date().getHours(), s = S.set.slots; return s[h < 10 ? 0 : h < 15 ? 1 : h < 17 ? 3 : 2] || s[0] || 'มื้อ'; };
  const hhmm = () => { const d = new Date(); return [d.getHours(), d.getMinutes()].map(x => String(x).padStart(2, '0')).join(':'); };
  function clearBlobs() { for (const k of ['before', 'after']) { if (blobs[k]) URL.revokeObjectURL(blobs[k].url); delete blobs[k]; } }
  function newMeal() { clearBlobs(); S.draft = { id: uid('m'), date: S.date, time: hhmm(), slot: slotNow(), items: [], before: '', after: '', text: '', note: '', done: false, isNew: true }; go('edit'); }
  function edit() {
    const d = S.draft, ai = !!sample;
    const shot = (k, t) => { const u = blobs[k] ? blobs[k].url : src(d[k]); return `<button class="shot ${u ? 'has' : ''}" data-a="shot" data-v="${k}">${u ? `<img src="${esc(u)}" alt="">` : ''}<b>${t}</b></button>`; };
    return `<div class="wrap stackv" style="max-width:760px"><div class="row sp"><button data-a="back">‹ กลับ</button>${d.isNew ? '' : `<span class="row"><button data-a="again">กินซ้ำวันนี้</button><button data-a="delmeal" class="over">ลบมื้อ</button></span>`}</div>
      <div class="shots">${shot('before', 'ก่อนกิน')}${shot('after', 'หลังกิน')}</div>
      <p class="dim">วางช้อนหรือเหรียญไว้ข้างจาน ถ่ายเฉียงราว 45 องศา และถ่ายมุมเดิมทั้งก่อนและหลัง จะกะน้ำหนักได้ดีขึ้น</p>
      <label>บอกเพิ่ม เช่น ผัดน้ำมันน้อย หวานน้อย กินครึ่งเดียว<textarea id="d-text" data-k="draft.text">${esc(d.text)}</textarea></label>
      ${ai ? `<div class="row"><button class="go" id="ask" data-a="${busy ? 'stop' : 'ask'}">${busy ? 'หยุด (กำลังดูอาหาร…)' : blobs.after && d.items.length ? 'ให้ Claude ดูว่าเหลือเท่าไร' : 'ให้ Claude แยกรายการ'}</button></div>` : ''}
      ${d.note ? `<p class="note"><b>Claude ไม่แน่ใจ:</b> ${esc(d.note)}</p>` : ''}
      <div class="row sp"><h2>รายการในจาน</h2><button data-a="add">เพิ่มอาหาร</button></div>
      <div>${d.items.map((i, x) => itemRow(i, x, 'draft')).join('') || '<p class="dim">ยังไม่มีรายการ</p>'}</div>
      <div class="grid"><label>มื้อ<select id="d-slot" data-k="draft.slot">${[...new Set([...S.set.slots, d.slot])].map(s => `<option ${s === d.slot ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label><label>วันที่<input id="d-date" type="date" data-k="draft.date" value="${esc(d.date)}" max="${C.day()}"></label><label>เวลา<input id="d-time" type="time" data-k="draft.time" value="${esc(d.time)}"></label></div>
      ${d.items.length ? '<button class="link" data-a="torecipe">เก็บจานนี้เป็นเมนูของฉัน</button>' : ''}
      <div class="tot row sp"><span><b class="num" data-o="k" style="font-size:22px"></b><br><span class="dim" data-o="sure"></span></span><button class="go" data-a="save" ${busy === 'save' ? 'disabled' : ''}>บันทึก</button></div></div>`;
  }
  function itemRow(i, x, at) {
    const f = food(i.id), por = (f && f.por) || [], k = `${at}.items.${x}`, id = `${at}-${x}`;
    return `<div class="item"><div class="row sp"><span><b>${esc(i.name)}</b><br><span class="dim"><span class="num">${F(i.per.k)}</span> kcal ต่อ 100 ก. <span class="tag ${i.src === 'ai' ? 'over' : ''}">${SRC[i.src] || ''}</span></span></span><b class="num" data-o="i${x}"></b></div>
      <div class="g"><label>${at === 'draft' ? 'ก่อนกิน (ก.)' : 'น้ำหนัก (ก.)'}<input id="${id}-g" inputmode="decimal" data-k="${k}.g" value="${esc(i.g || '')}"></label>${at === 'draft' ? `<label>เหลือ (ก.)<input id="${id}-l" inputmode="decimal" data-k="${k}.left" value="${esc(i.left || '')}" placeholder="0"></label>` : '<span></span>'}<button class="${i.w === 'scale' ? 'on' : ''}" aria-pressed="${i.w === 'scale'}" data-a="scale" data-v="${k}">ชั่งแล้ว</button></div>
      <div class="chips">${por.map(([n, g]) => `<button data-a="por" data-v="${k}" data-g="${n0(g)}">+1 ${esc(n)} (${F(n0(g), 1)} ก.)</button>`).join('')}${S.set.plates.filter(p => n0(p.g)).map(p => `<button data-a="tare" data-v="${k}" data-g="${n0(p.g)}">หัก${esc(p.name)} ${F(n0(p.g))} ก.</button>`).join('')}${at === 'draft' ? `<button data-a="ate" data-v="${k}" data-g=".5">กินครึ่งเดียว</button>` : ''}<button data-a="swap" data-v="${x}">เปลี่ยนอาหาร</button><button data-a="rm" data-v="${x}">ลบ</button></div>
      ${i.why ? `<p class="dim">${esc(i.why)}</p>` : ''}</div>`;
  }
  function outs() {
    const list = S.tab === 'edit' ? S.draft.items : S.form ? S.form.items : null, o = (k, v) => { const e = app.querySelector(`[data-o="${k}"]`); if (e) e.textContent = v; };
    if (!list) return;
    list.forEach((i, x) => o('i' + x, F(C.nut(i).k) + ' kcal'));
    if (S.tab === 'edit') { const t = C.sum(list); o('k', F(t.k) + ' kcal'); o('sure', sure(t)); return; }
    const per = formPer(S.form); o('per', per && per.k ? `${F(per.k)} kcal ต่อ 100 ก. · โปรตีน ${F(per.p, 1)} · คาร์บ ${F(per.c, 1)} · ไขมัน ${F(per.f, 1)}` : 'กรอกให้ครบเพื่อดูค่าต่อ 100 ก.'); o('warn', per ? C.check(per) : '');
  }

  // ---------- รูปและ Claude ----------
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = new Image(); im.src = url; await im.decode();
      const s = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return await new Promise((r, j) => c.toBlob(b => b ? r(b) : j(new Error('blob')), 'image/jpeg', .85));
    } finally { URL.revokeObjectURL(url); }
  }
  let pickFor = null;
  function choose(k) { pickFor = k; $('#pick').value = ''; $('#pick').click(); }
  $('#pick').onchange = async e => {
    const f = e.target.files[0], k = pickFor; if (!f) return;
    let b; try { b = await shrink(f); } catch (x) { return toast('เปิดรูปนี้ไม่ได้ ลองใช้ไฟล์ JPEG หรือ PNG'); }
    if (k === 'label') return readLabel(b);
    if (!S.draft) return;
    if (blobs[k]) URL.revokeObjectURL(blobs[k].url);
    blobs[k] = { b, url: URL.createObjectURL(b) }; touch(); render();
  };
  // รูปที่บันทึกไว้แล้วต้องอ่านกลับมาเป็นไฟล์ก่อนส่งให้ Claude
  async function blobOf(k) {
    if (blobs[k]) return blobs[k].b; const u = src(S.draft[k]); if (!u) return null;
    try { const r = await fetch(u); if (!r.ok) throw 0; return await shrink(await r.blob()); } catch (e) { return null; }
  }
  const ERR = { not_granted: 'ยังไม่ได้อนุญาตให้หน้านี้ใช้ Claude', sampling_disabled: 'บัญชีนี้ใช้ Claude ในหน้านี้ไม่ได้', rate_limited: 'ใช้ Claude ถี่หรือครบโควตาแล้ว ลองใหม่ภายหลัง หรือจดเองได้เลย', image_rejected: 'Claude เปิดรูปนี้ไม่ได้ ลองถ่ายใหม่', images_unavailable: 'หน้านี้ส่งรูปให้ Claude ไม่ได้ พิมพ์บอกแทนได้', invalid_json: 'Claude ตอบไม่ครบ กดลองอีกครั้ง', session_expired: 'เข้าสู่ระบบ claude.ai ใหม่อีกครั้ง' };
  const oops = e => { if (!e || e.code !== 'cancelled') toast(ERR[e && e.code] || 'ติดต่อ Claude ไม่สำเร็จ ลองอีกครั้ง หรือจดเองได้'); };
  async function ask() {
    const d = S.draft, ctl = busy = new AbortController(); render();
    try {
      const before = await blobOf('before'), after = await blobOf('after'), imgs = [before, after].filter(Boolean);
      if (!imgs.length && !d.text.trim() && !d.items.length) { toast('ถ่ายรูป หรือพิมพ์บอกว่ากินอะไรก่อน'); return; }
      if (imgs.length && !((await sample.limits().catch(() => 0)) || {}).images) throw { code: 'images_unavailable' };
      const known = after && d.items.length ? d.items.map(i => ({ id: i.id, name: i.name, g: n0(i.g) })) : null;
      if (!known && d.items.length && !d.items.every(i => i.w === 'photo') && !(await sureDlg('แยกรายการใหม่จะแทนรายการที่มีอยู่ทั้งหมด', 'แยกใหม่'))) return;
      const names = new Set(), hints = C.pairs(S.meals).reverse().filter(p => !names.has(p.name) && names.add(p.name)).slice(0, 12);
      const ans = await sample.json(C.prompt({ foods: foods(), before, after, text: d.text, hints, known, plate: S.set.plates.filter(p => n0(p.cm)).map(p => `${p.name} กว้าง ${p.cm} ซม.`).join(', ') }), { ...(imgs.length ? { images: imgs } : {}), modelTier: 'complex', signal: ctl.signal, cache: false });
      if (S.draft !== d) return;
      const r = C.fromAI(ans, foods());
      if (!r.items.length) { d.note = r.note; toast('Claude ไม่พบอาหารในรูป'); return; }
      if (known) {
        const pool = r.items.slice(); let hit = 0;
        for (const i of d.items) {
          const at = pool.findIndex(p => (i.id && p.id === i.id) || p.name === i.name); if (at < 0) continue;
          const p = pool.splice(at, 1)[0]; hit++;
          i.left = Math.min(n0(i.g), p.left); if (i.est) i.estLeft = p.left;
          if (i.left && i.w === 'scale') { i.w = 'photo'; i.err = Math.min(.8, Math.max(.1, i.left * .3 / Math.max(1, C.eaten(i)))); }
        }
        if (hit < d.items.length) toast(`Claude ระบุได้ ${hit} จาก ${d.items.length} รายการ ที่เหลือกรอกเอง`);
      } else d.items = r.items;
      d.note = r.note; touch();
    } catch (e) { oops(e); } finally { if (busy === ctl) busy = null; if (S.tab === 'edit') render(); }
  }
  async function readLabel(b) {
    const f = S.form; if (!f) return; toast('Claude กำลังอ่านฉลาก…');
    try {
      const r = await sample.json('อ่านฉลากโภชนาการในภาพ ตอบเป็น JSON อย่างเดียว {"name":"","serving":0,"k":0,"p":0,"c":0,"f":0} serving คือกรัมหรือมล.ต่อหนึ่งหน่วยบริโภค k คือพลังงาน kcal ต่อหนึ่งหน่วยบริโภค ไม่ใช่ต่อทั้งห่อ p โปรตีน c คาร์โบไฮเดรตทั้งหมด f ไขมันทั้งหมด เป็นกรัม ถ้าอ่านไม่ออกให้ใส่ null ห้ามเดา', { images: [b], modelTier: 'default', cache: false });
      if (S.form !== f) return;
      for (const k of ['serving', 'k', 'p', 'c', 'f']) f[k] = r && r[k] != null ? String(n0(r[k])) : '';
      if (!f.name && r && r.name) f.name = String(r.name).slice(0, 80);
      f.mode = 'label'; render(); toast('อ่านแล้ว เทียบกับฉลากอีกครั้งก่อนบันทึก');
    } catch (e) { oops(e); }
  }

  // ---------- เลือกอาหาร ----------
  function openPick(at, swap) { S.pick = { at, swap, q: '', cat: '' }; dlg.innerHTML = `<div class="row sp"><h2>เลือกอาหาร</h2><button data-a="close">ปิด</button></div><input id="q" type="search" placeholder="ค้นหา เช่น ข้าวสวย อกไก่" style="margin-top:10px" autocomplete="off"><div class="chips" id="cats"></div><div id="hits"></div>`; hits(); dlg.showModal(); }
  function hits() {
    const p = S.pick, list = C.search(foods(), p.q, p.cat && p.cat !== '*' ? p.cat : '').slice(0, 80);
    const words = p.q.toLowerCase().split(/\s+/).filter(Boolean), ds = p.swap == null && p.at === 'draft' && (!p.cat || p.cat === 'x') ? window.DISHES.filter(d => words.every(w => d[0].toLowerCase().includes(w))) : [];
    const recent = !p.q && !p.cat ? [...new Map(S.meals.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).flatMap(m => m.items).filter(i => i.id && food(i.id)).map(i => [i.id, food(i.id)])).values()].slice(0, 6) : [];
    $('#cats').innerHTML = [['', 'ทั้งหมด'], ...Object.entries(CAT).map(([k, v]) => [k, v[0]])].map(([k, n]) => `<button data-a="cat" data-v="${k}" class="${p.cat === k ? 'on' : ''}">${n}</button>`).join('');
    const row = f => `<button class="food" data-a="use" data-v="${esc(f.id)}"><span>${esc(f.name)}<small>${esc(f.mine || f.src === 'std' ? SRC[f.src] : 'ค่าแล็บ ' + (f.id[0] === 't' ? 'มหิดล' : 'USDA'))}</small></span><span class="num">${F(f.per.k)}<small>kcal/100 ก.</small></span></button>`;
    $('#hits').innerHTML = (recent.length ? `<h3 style="margin:12px 0 6px">กินล่าสุด</h3>${recent.map(row).join('')}` : '') +
      (ds.length ? `<h3 style="margin:18px 0 2px">จานสำเร็จ</h3><p class="dim" style="margin-bottom:6px">สูตรตั้งต้นแบบกะ ใส่ให้ทีละส่วนประกอบแล้วปรับกรัมได้</p>${ds.map(d => `<button class="food" data-a="dish" data-v="${window.DISHES.indexOf(d)}"><span>${esc(d[0])}</span><span class="num">~${F(C.sum(Object.entries(d[1]).map(([i, g]) => itemOf(food(i), g))).k)}<small>kcal/จาน</small></span></button>`).join('')}` : '') +
      `<h3 style="margin:18px 0 6px">อาหารทั้งหมด</h3>${list.map(row).join('') || '<p class="dim">ไม่พบ ลองคำอื่น หรือสร้างเอง</p>'}<button style="margin-top:14px" data-a="newfood">สร้างอาหารใหม่${p.q ? ` “${esc(p.q)}”` : ''}</button>`;
  }
  const listAt = () => S.pick.at === 'draft' ? S.draft.items : S.form.items;
  function use(f) {
    const p = S.pick, l = listAt();
    if (p.swap != null) { const o = l[p.swap]; l[p.swap] = { ...itemOf(f, o.g, o.w), left: o.left, ...(o.est ? { est: o.est, estLeft: o.estLeft, err: o.err } : {}) }; }
    else l.push(itemOf(f, f.por && f.por[0] ? n0(f.por[0][1]) : 100));
    dlg.close(); touch(); render();
  }
  let answer = null;
  function sureDlg(t, yes) { dlg.innerHTML = `<div class="stackv"><h2>${esc(t)}</h2><div class="row"><button class="go" data-a="yes">${esc(yes)}</button><button data-a="close">ยกเลิก</button></div></div>`; dlg.style.height = 'auto'; dlg.showModal(); return new Promise(r => { answer = r; }); }
  dlg.addEventListener('close', () => { dlg.style.height = ''; if (answer) { answer(false); answer = null; } });

  // ---------- อาหารของฉัน ----------
  const blank = x => ({ id: uid('c'), name: '', cat: 'x', mode: 'label', serving: '', k: '', p: '', c: '', f: '', items: [], cooked: '', porN: '', porG: '', over: '', ...x });
  const formPer = f => f.mode === 'recipe' ? C.recipe(f.items, f.cooked).per : f.mode === 'label' ? C.fromLabel(f.serving, f) : { k: n0(f.k), p: n0(f.p), c: n0(f.c), f: n0(f.f) };
  function openForm(x, back) { S.form = blank({ ...x, back: back || 'foods' }); go('form'); }
  function editFood(f, back) {
    if (f.items && f.items.length) return openForm({ ...f, mode: 'recipe', items: f.items.map(i => ({ ...i })), cooked: String(f.cooked || ''), porN: f.por && f.por[0] ? f.por[0][0] : '', porG: f.por && f.por[0] ? f.por[0][1] : '' }, back);
    openForm({ id: f.mine ? f.id : uid('c'), over: f.mine ? f.over || '' : f.id, name: f.name, cat: f.cat, mode: 'per', ...Object.fromEntries(C.MAC.map(m => [m, String(+f.per[m].toFixed(1))])), wasLabel: f.src === 'label', porN: f.por && f.por[0] ? f.por[0][0] : '', porG: f.por && f.por[0] ? f.por[0][1] : '' }, back);
  }
  function myFoods() {
    const l = C.search(foods(), S.fq || ''), row = f => `<button class="food" data-a="editfood" data-v="${esc(f.id)}"><span>${esc(f.name)}<small>${esc(f.mine ? SRC[f.src] : SRC[f.src] + ' ' + f.ref)}</small></span><span class="num">${F(f.per.k)}<small>kcal/100 ก.</small></span></button>`;
    const mine = l.filter(f => f.mine), lab = l.filter(f => !f.mine);
    return `<div class="wrap stackv" style="max-width:760px"><h1>อาหารของฉัน</h1><div class="row"><button class="go" data-a="mk" data-v="label">จากฉลาก</button><button data-a="mk" data-v="recipe">จากสูตรที่ทำเอง</button><button data-a="mk" data-v="per">กรอกต่อ 100 ก.</button></div>
      <input id="fq" type="search" placeholder="ค้นหา" value="${esc(S.fq || '')}"><div id="fl">${mine.length ? mine.map(row).join('') : '<p class="dim">ยังไม่มีอาหารที่สร้างเอง ฉลากและสูตรที่ชั่งวัตถุดิบเองให้ค่าแม่นที่สุด</p>'}
      <h2 style="margin:26px 0 4px">ฐานข้อมูลในแอป</h2><p class="dim" style="margin-bottom:8px">แตะเพื่อปรับเป็นค่าของตัวเอง ค่าเดิมจะถูกแทนที่ในมื้อใหม่ มื้อเก่าไม่เปลี่ยน</p>${lab.map(row).join('')}</div></div>`;
  }
  function form() {
    const f = S.form, inp = (k, t) => `<label>${t}<input id="f-${k}" inputmode="decimal" data-k="form.${k}" value="${esc(f[k])}"></label>`, isOld = S.foods.some(x => x.id === f.id);
    const M = { label: 'ฉลาก', recipe: 'สูตร', per: 'ต่อ 100 ก.' };
    return `<div class="wrap stackv" style="max-width:760px"><div class="row sp"><button data-a="unform">‹ กลับ</button>${isOld ? `<button class="over" data-a="delfood">${f.over ? 'คืนค่าเดิมจากแล็บ' : 'ลบอาหารนี้'}</button>` : ''}</div>
      <div class="row">${Object.entries(M).map(([k, n]) => `<button data-a="mode" data-v="${k}" class="${f.mode === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <label>ชื่ออาหาร<input id="f-name" data-k="form.name" value="${esc(f.name)}"></label>
      <label>หมวด<select id="f-cat" data-k="form.cat">${Object.entries(CAT).map(([k, v]) => `<option value="${k}" ${k === f.cat ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
      ${f.mode === 'recipe' ? `<div class="row sp"><h2>วัตถุดิบ</h2><button data-a="addform">เพิ่มวัตถุดิบ</button></div><p class="dim">ชั่งตอนใส่ลงหม้อ และเลือกค่าดิบหรือสุกให้ตรงกับตอนชั่ง</p><div>${f.items.map((i, x) => itemRow(i, x, 'form')).join('')}</div>${inp('cooked', 'น้ำหนักรวมหลังทำเสร็จ ไม่รวมหม้อ (ก.) เว้นว่างจะใช้น้ำหนักวัตถุดิบรวม')}`
        : `${f.mode === 'label' ? `${sample ? '<button data-a="label">ถ่ายรูปฉลากให้ Claude อ่าน</button>' : ''}${inp('serving', 'หนึ่งหน่วยบริโภค (ก. หรือ มล.)')}` : ''}<div class="grid">${inp('k', 'พลังงาน (kcal)')}${inp('p', 'โปรตีน (ก.)')}${inp('c', 'คาร์บ (ก.)')}${inp('f', 'ไขมัน (ก.)')}</div>`}
      <div class="grid"><label>หน่วยที่ใช้บ่อย เช่น ชิ้น ถ้วย<input id="f-porN" data-k="form.porN" value="${esc(f.porN)}"></label>${inp('porG', 'หนักหน่วยละ (ก.)')}</div>
      <div class="note"><b data-o="per"></b><p class="over" data-o="warn"></p></div><button class="go" data-a="savefood">บันทึกอาหาร</button></div>`;
  }
  async function saveFood() {
    const f = S.form, per = formPer(f), name = f.name.trim();
    if (!name) return toast('ใส่ชื่ออาหารก่อน');
    if (!per || !(per.k > 0 || (f.mode !== 'recipe' && String(f.k).trim() === '0'))) return toast(f.mode === 'label' && !n0(f.serving) ? 'ใส่น้ำหนักหนึ่งหน่วยบริโภคก่อน' : 'ใส่พลังงานก่อน');
    if (per.k > 905) return toast(C.check(per));
    const cookedW = f.mode === 'recipe' ? C.recipe(f.items, f.cooked).w : 0;
    const por = n0(f.porG) ? [[f.porN.trim() || 'หน่วย', n0(f.porG)]] : f.mode === 'label' ? [['หน่วยบริโภค', n0(f.serving)]] : cookedW ? [['ทั้งสูตร', Math.round(cookedW)]] : [];
    const usesAI = f.mode === 'recipe' && f.items.some(i => i.src === 'ai');
    const doc = { name, cat: f.cat, per, por, over: f.over || '', src: usesAI ? 'ai' : f.mode === 'recipe' ? 'recipe' : f.mode === 'label' || f.wasLabel ? 'label' : 'mine', ...(f.mode === 'recipe' ? { items: f.items, cooked: n0(f.cooked) } : {}) };
    if (!await write('put', 'foods', f.id, doc)) return;
    const back = f.back; S.form = null; toast('บันทึกอาหารแล้ว');
    if (back === 'edit' && S.draft) { if (f.insert) S.draft.items.push(itemOf({ ...doc, id: f.id }, por[0] ? por[0][1] : 100)); S.draft.dirty = true; go('edit'); } else go('foods');
  }

  // ---------- สรุป ----------
  function sumTab() {
    const n = S.range, days = Array.from({ length: n }, (_, i) => C.shift(C.day(), i - n + 1)), g = S.set.goal, G = n0(g.k);
    const per = days.map(d => C.sum(ofDay(d).flatMap(m => m.items))), logged = per.filter(t => t.k).length, items = days.flatMap(d => ofDay(d).flatMap(m => m.items)), t = C.sum(items);
    const max = Math.max(G * 1.15, ...per.map(x => x.k), 1), acc = C.accuracy(S.meals), over = per.filter(x => G && x.k > G * 1.05).length;
    return `<div class="wrap stackv"><div class="row sp"><h1>${logged ? `เฉลี่ยวันละ ${F(t.k / logged)} kcal` : 'ยังไม่มีข้อมูลช่วงนี้'}</h1><div class="row">${[7, 30].map(x => `<button data-a="range" data-v="${x}" class="${n === x ? 'on' : ''}">${x} วัน</button>`).join('')}</div></div>
      <p class="dim">คิดเฉพาะ ${logged} วันที่จด${over ? ` เกินเป้า ${over} วัน` : ''}</p>
      <div class="days ${n > 7 ? 'm' : ''}">${per.map((x, i) => `<button data-a="goday" data-v="${days[i]}" aria-label="${esc(thDay(days[i]))} ${F(x.k)} kcal">${n <= 7 && x.k ? kc(x.k) : ''}<i class="${G && x.k > G * 1.05 ? 'x' : ''}" style="height:${(x.k / max * 78).toFixed(1)}%"></i></button>`).join('')}${G ? `<div class="goal" style="bottom:${(G / max * 78).toFixed(1)}%"><b>เป้า ${F(G)}</b></div>` : ''}</div>
      <div class="days" style="height:auto">${n <= 7 ? days.map(d => `<span style="flex:1;text-align:center" class="dim">${esc(thDay(d).split(' ').slice(0, 2).join(' '))}</span>`).join('') : `<span class="dim">${esc(thDay(days[0]))} ถึงวันนี้</span>`}</div>
      ${logged ? `<h2 style="margin-top:28px">กินอะไรมาก อะไรน้อย</h2>${macros(t, g, logged)}${say(C.explain(items, g, { days: logged }))}` : ''}
      <h2 style="margin-top:28px">ตัวเลขนี้แม่นแค่ไหน</h2>
      ${t.k ? `<p>${sure(t)}</p>` : ''}
      ${acc ? `<p><b>กะจากรูปพลาดเฉลี่ย ${F(acc.err * 100)}%</b> จาก ${acc.n} รายการที่ชั่งเทียบ ${Math.abs(acc.bias) > .03 ? `มักกะ${acc.bias < 0 ? 'ต่ำ' : 'สูง'}ไป ${F(Math.abs(acc.bias) * 100)}%` : ''} ${acc.n < 20 ? 'ยังน้อยไปที่จะสรุป ควรมี 20 รายการขึ้นไป' : acc.err <= .05 ? 'ผ่านเกณฑ์ 95%' : 'ยังไม่ถึงเกณฑ์ 95%'}</p>` : '<p>ยังไม่มีผลเทียบ ให้ Claude กะจากรูปก่อน แล้วชั่งจริง กด “ชั่งแล้ว” และแก้กรัมให้ตรง แอปจะคิดความคลาดเคลื่อนให้และบอก Claude ให้กะดีขึ้นครั้งหน้า</p>'}
      <p class="dim">ความแม่นนี้วัดเฉพาะน้ำหนัก ค่าแคลต่อกรัมจากแล็บเป็นค่าเฉลี่ยของอาหารชนิดนั้น ของจริงในจานต่างไปได้ตามพันธุ์ ความมัน และวิธีปรุง</p>
      ${saver ? '<button data-a="csv">ส่งออก CSV</button>' : ''}</div>`;
  }

  // ---------- ตั้งค่า ----------
  function settings() {
    const s = S.sf ||= JSON.parse(JSON.stringify({ goal: { ...DEF.goal, ...S.set.goal }, slots: S.set.slots.join(', '), plates: S.set.plates, track: S.set.track, me: { ...DEF.me, ...S.set.me } }));
    const i = (k, t, v, m = 'decimal') => `<label>${t}<input id="s-${k.replace(/\./g, '-')}" inputmode="${m}" data-k="sf.${k}" value="${esc(v ?? '')}"></label>`;
    const sel = (k, t, v, o) => `<label>${t}<select id="s-${k.replace(/\./g, '-')}" data-k="sf.${k}">${o.map(([a, b]) => `<option value="${a}" ${String(v) === a ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`;
    return `<div class="wrap stackv" style="max-width:760px"><h1>ตั้งค่า</h1><h2>เป้าต่อวัน</h2><p class="dim">ช่องไหนไม่อยากติดตาม เว้นว่างไว้</p>
      <div class="grid">${i('goal.k', 'พลังงาน (kcal)', s.goal.k)}${i('goal.p', 'โปรตีน (ก.)', s.goal.p)}${i('goal.c', 'คาร์บ (ก.)', s.goal.c)}${i('goal.f', 'ไขมัน (ก.)', s.goal.f)}</div>
      <details><summary>คำนวณเป้าให้จากร่างกาย</summary><div class="grid">${sel('me.sex', 'เพศตามสูตรคำนวณ', s.me.sex, [['f', 'หญิง'], ['m', 'ชาย']])}${i('me.age', 'อายุ (ปี)', s.me.age)}${i('me.cm', 'ส่วนสูง (ซม.)', s.me.cm)}${i('me.kg', 'น้ำหนัก (กก.)', s.me.kg)}${sel('me.act', 'การเคลื่อนไหว', s.me.act, [['1.2', 'นั่งเป็นหลัก'], ['1.375', 'ออกกำลัง 1-3 วัน'], ['1.55', 'ออกกำลัง 3-5 วัน'], ['1.725', 'ออกกำลังเกือบทุกวัน']])}${sel('me.diff', 'ต้องการ', s.me.diff, [['0', 'คงน้ำหนัก'], ['-300', 'ลดช้า ๆ (-300)'], ['-500', 'ลด (-500)'], ['300', 'เพิ่ม (+300)']])}</div>
      <div class="row" style="margin-top:10px"><button data-a="calc">คำนวณ</button></div><p class="dim">สูตร Mifflin-St Jeor เป็นค่าประมาณสำหรับผู้ใหญ่ทั่วไป ไม่ใช้กับเด็ก ผู้ตั้งครรภ์หรือให้นม หรือผู้ที่มีโรคประจำตัว ให้ถามแพทย์หรือนักกำหนดอาหาร</p></details>
      ${i('slots', 'ชื่อมื้อ คั่นด้วยจุลภาค', s.slots, 'text')}
      <div class="row sp"><h2>จานชามของฉัน</h2><button data-a="addplate">เพิ่ม</button></div><p class="dim">น้ำหนักใช้หักออกตอนชั่ง ความกว้างช่วยให้ Claude เทียบสเกลในรูป</p>
      ${s.plates.map((p, x) => `<div class="grid">${i(`plates.${x}.name`, 'ชื่อ', p.name, 'text')}${i(`plates.${x}.g`, 'หนัก (ก.)', p.g)}${i(`plates.${x}.cm`, 'กว้าง (ซม.)', p.cm)}<button data-a="rmset" data-v="plates" data-g="${x}" style="align-self:end">ลบ</button></div>`).join('')}
      <div class="row sp"><h2>ช่องบันทึกเพิ่มเอง</h2><button data-a="addtrack">เพิ่ม</button></div><p class="dim">เช่น น้ำหนักตัว น้ำดื่ม จำนวนก้าว จะขึ้นให้กรอกในหน้าวันนี้</p>
      ${s.track.map((p, x) => `<div class="grid">${i(`track.${x}.name`, 'ชื่อ', p.name, 'text')}${i(`track.${x}.unit`, 'หน่วย', p.unit, 'text')}<button data-a="rmset" data-v="track" data-g="${x}" style="align-self:end">ลบ</button></div>`).join('')}
      <button class="go" data-a="saveset">บันทึกการตั้งค่า</button>
      <details><summary>ที่มาของข้อมูล</summary><p class="dim">ค่าต่อ 100 กรัมของส่วนที่กินได้ จาก USDA National Nutrient Database SR28, USDA FNDDS 2021-2023 (จานที่คำนวณจากสูตรมาตรฐานในสหรัฐฯ) และ Thai Food Composition Tables 2015 สถาบันโภชนาการ มหาวิทยาลัยมหิดล (สำเนาโดย BaoWio, CC BY-SA 4.0 คัดและตั้งชื่อใหม่) รายการไทยที่ต้นทางไม่ได้ให้แคลหรือคาร์บ แอปคำนวณจากสารอาหารตัวอื่น</p></details></div>`;
  }

  // ---------- วาดหน้าและรับการกด ----------
  const VIEW = { today, edit, foods: myFoods, form, sum: sumTab, set: settings };
  function render() {
    if (S.tab === 'edit' && !S.draft || S.tab === 'form' && !S.form) S.tab = 'today';
    app.innerHTML = VIEW[S.tab](); outs();
    const on = { edit: 'today', form: 'foods' }[S.tab] || S.tab;
    document.querySelectorAll('#nav button').forEach(b => b.dataset.v === on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  }
  function go(t) { S.tab = t; render(); scrollTo(0, 0); }
  function touch() { if (S.draft && S.tab === 'edit') { S.draft.dirty = true; try { localStorage.setItem('calorie-draft', JSON.stringify(S.draft)); } catch (e) { /* ไม่มีที่เก็บก็ทำงานต่อได้ */ } } }
  const undraft = () => { S.draft = null; clearBlobs(); try { localStorage.removeItem('calorie-draft'); } catch (e) { /* - */ } };
  const at = path => path.split('.').reduce((o, k) => o[k], S);
  async function saveMeal() {
    const d = S.draft; if (!d.items.length && !blobs.before && !d.before) return toast('เพิ่มอาหารหรือถ่ายรูปก่อน');
    if (!d.date || d.date > C.day()) return toast('ตรวจวันที่อีกครั้ง');
    const empty = d.items.find(i => !n0(i.g)); if (empty) return toast(`ยังไม่ได้ใส่น้ำหนัก${empty.name}`);
    if (!S.ready) return toast('ยังโหลดข้อมูลเดิมไม่เสร็จ รอสักครู่');
    if (busy) return toast('รอ Claude ให้เสร็จ หรือกดหยุดก่อน');
    busy = 'save'; render(); let lost = false; const old = [];
    try {
      for (const k of ['before', 'after']) if (blobs[k]) {
        if (!assets) { lost = true; continue; }
        try { const a = await assets.upload(blobs[k].b); if (d[k]) old.push(d[k]); d[k] = a.id; URL.revokeObjectURL(blobs[k].url); delete blobs[k]; } catch (e) { lost = true; }
      }
      const doc = { date: d.date, time: d.time || hhmm(), slot: d.slot, text: d.text, note: d.note, before: d.before, after: d.after, done: !!d.after || !!d.done || d.items.some(i => n0(i.left)), items: d.items.map(i => ({ ...i, g: n0(i.g), left: n0(i.left) })) };
      busy = null;
      if (!await write('put', 'meals', d.id, doc)) return render();
      old.forEach(id => assets.delete(id).catch(() => {}));
      S.date = d.date; ensure(d.date); undraft(); go('today'); toast(lost ? 'บันทึกมื้อแล้ว แต่เก็บรูปไม่ได้' : 'บันทึกแล้ว');
    } finally { if (busy === 'save') { busy = null; render(); } }
  }
  function ensure(d) { if (d < S.from) { S.from = C.shift(d, -60); store.since(S.from); } }
  const strip = m => { const { id, ...x } = m; return x; };
  const ACT = {
    tab: v => { if (v === 'set') S.sf = null; go(v); }, day: v => { S.date = C.shift(S.date, +v); ensure(S.date); render(); }, goday: v => { S.date = v; go('today'); },
    range: v => { S.range = +v; render(); }, new: v => { if (S.draft && S.draft.dirty) { toast('มีมื้อค้างอยู่ บันทึกหรือทิ้งก่อน', 'ทิ้ง', () => { undraft(); newMeal(); }); return go('edit'); } newMeal(); if (v) choose('before'); },
    resume: () => go('edit'), back: () => { if (busy && busy.abort) busy.abort(); if (!S.draft.dirty) undraft(); go('today'); },
    open: v => { const m = S.meals.find(x => x.id === v); if (!m) return; if (S.draft && S.draft.dirty && S.draft.id !== v) { toast('มีมื้ออื่นค้างอยู่ บันทึกหรือทิ้งก่อน', 'ทิ้ง', () => { undraft(); ACT.open(v); }); return go('edit'); } if (!(S.draft && S.draft.id === v)) { clearBlobs(); S.draft = { text: '', note: '', ...JSON.parse(JSON.stringify(m)) }; } go('edit'); },
    shot: v => choose(v), ask, stop: () => busy && busy.abort && busy.abort(), save: saveMeal,
    again: () => { const d = S.draft; undraft(); S.date = C.day(); S.draft = { id: uid('m'), date: S.date, time: hhmm(), slot: slotNow(), items: d.items.map(({ est, estLeft, ...i }) => ({ ...i, left: 0, w: i.w === 'photo' ? 'guess' : i.w === 'scale' ? 'guess' : i.w })), before: '', after: '', text: '', note: '', isNew: true, dirty: true }; go('edit'); toast('คัดลอกมาแล้ว ปรับกรัมให้ตรงกับครั้งนี้'); },
    delmeal: async () => { const m = S.meals.find(x => x.id === S.draft.id); if (!m || !await write('del', 'meals', m.id)) return; undraft(); go('today');
      let keep = false; toast('ลบมื้อแล้ว', 'เรียกคืน', () => { keep = true; write('put', 'meals', m.id, strip(m)); });
      setTimeout(() => { if (!keep && assets) [m.before, m.after].filter(Boolean).forEach(id => assets.delete(id).catch(() => {})); }, 9000); },
    add: () => openPick('draft'), addform: () => openPick('form'), swap: v => openPick(S.tab === 'edit' ? 'draft' : 'form', +v), rm: v => { const l = S.tab === 'edit' ? S.draft.items : S.form.items, [i] = l.splice(+v, 1); touch(); render(); toast('ลบรายการแล้ว', 'เรียกคืน', () => { l.splice(+v, 0, i); touch(); render(); }); },
    scale: v => { const i = at(v); i.w = i.w === 'scale' ? 'guess' : 'scale'; touch();
      // ตัวเลขที่ Claude กะไม่ใช่ค่าชั่ง ล้างออกให้กรอกจากตาชั่ง ไม่งั้นผลวัดความแม่นจะดีเกินจริง
      const clear = i.w === 'scale' && i.est && n0(i.g) === n0(i.est); if (clear) i.g = '';
      render(); if (clear) { $(`#${v.replace('.items.', '-')}-g`).focus(); toast(`ใส่น้ำหนัก${i.name}ที่อ่านจากตาชั่ง`); } },
    por: (v, g) => { const i = at(v); i.g = +(n0(i.g) + g).toFixed(1); if (i.w === 'photo') i.w = 'guess'; touch(); render(); },
    tare: (v, g) => { const i = at(v); if (n0(i.g) <= g) return toast('น้ำหนักน้อยกว่าภาชนะ ใส่น้ำหนักรวมที่อ่านจากตาชั่งก่อน'); i.g = +(n0(i.g) - g).toFixed(1); i.w = 'scale'; touch(); render(); },
    ate: (v, g) => { const i = at(v); i.left = +(n0(i.g) * g).toFixed(1); if (i.w === 'scale') i.w = 'guess'; touch(); render(); },
    close: () => dlg.close(), yes: () => { const a = answer; answer = null; dlg.close(); a && a(true); }, cat: v => { S.pick.cat = v; hits(); }, use: v => use(food(v)),
    dish: v => { const d = window.DISHES[v]; S.draft.items.push(...Object.entries(d[1]).map(([i, g]) => itemOf(food(i), g))); if (!S.draft.text) S.draft.text = d[0]; dlg.close(); touch(); render(); },
    newfood: () => { const p = S.pick, q = p.q; dlg.close(); if (p.at === 'draft') { openForm({ name: q, insert: true }, 'edit'); } else toast('บันทึกสูตรนี้ก่อน แล้วสร้างวัตถุดิบใหม่จากหน้าอาหารของฉัน'); },
    mk: v => openForm({ mode: v }), mode: v => { S.form.mode = v; render(); }, editfood: v => editFood(food(v)), unform: () => { const b = S.form.back; S.form = null; go(b); }, label: () => choose('label'), savefood: saveFood,
    delfood: async () => { const f = S.foods.find(x => x.id === S.form.id); if (!f || !await write('del', 'foods', f.id)) return; S.form = null; go('foods'); toast('ลบแล้ว มื้อเก่าไม่เปลี่ยน', 'เรียกคืน', () => write('put', 'foods', f.id, strip(f))); },
    torecipe: () => { const d = S.draft; openForm({ mode: 'recipe', name: d.text.split('\n')[0].slice(0, 60), items: d.items.map(({ est, estLeft, why, ...i }) => ({ ...i, left: 0 })) }, 'edit'); },
    csv: async () => { try { await saver.save({ filename: `calories-${C.day()}.csv`, data: C.csv(S.meals) }); } catch (e) { toast('ไม่ได้บันทึกไฟล์'); } },
    calc: () => { const t = C.target(S.sf.me); if (!t) return toast('กรอกอายุ ส่วนสูง และน้ำหนักก่อน'); S.sf.goal.k = t.k; const kg = n0(S.sf.me.kg); S.sf.goal.p = Math.round(kg * 1.2); S.sf.goal.f = Math.round(t.k * .28 / 9); S.sf.goal.c = Math.max(0, Math.round((t.k - S.sf.goal.p * 4 - S.sf.goal.f * 9) / 4)); render(); toast(`ใช้พลังงานราว ${F(t.tdee)} kcal ต่อวัน ตั้งเป้า ${F(t.k)} แล้ว กดบันทึกเพื่อใช้`); },
    addplate: () => { S.sf.plates.push({ name: '', g: '', cm: '' }); render(); }, addtrack: () => { S.sf.track.push({ id: uid('t'), name: '', unit: '' }); render(); }, rmset: (v, g) => { S.sf[v].splice(g, 1); render(); },
    saveset: async () => { const s = S.sf, slots = s.slots.split(',').map(x => x.trim()).filter(Boolean); if (await saveSet({ goal: Object.fromEntries(C.MAC.map(m => [m, n0(s.goal[m])])), slots: slots.length ? slots : DEF.slots, plates: s.plates.filter(p => p.name.trim()), track: s.track.filter(p => p.name.trim()), me: s.me })) toast('บันทึกการตั้งค่าแล้ว'); },
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) ACT[b.dataset.a](b.dataset.v, +b.dataset.g); });
  document.addEventListener('input', e => {
    const el = e.target, k = el.dataset.k;
    if (el.id === 'q') { S.pick.q = el.value; return hits(); }
    if (el.id === 'fq') { S.fq = el.value; const t = document.createElement('div'); t.innerHTML = myFoods(); $('#fl').innerHTML = t.querySelector('#fl').innerHTML; return; }
    if (!k) return;
    const p = k.split('.'), last = p.pop(), o = at(p.join('.')); o[last] = el.value;
    if ((last === 'g' || last === 'left') && p.includes('items') && o.w === 'photo') { o.w = 'guess'; }
    touch(); outs();
  });
  document.addEventListener('change', async e => { const id = e.target.dataset.track; if (id) { const v = { ...(S.days[S.date] || {}) }; v[id] = e.target.value.trim(); if (await write('put', 'days', S.date, v)) toast('บันทึกแล้ว'); } });

  const typing = () => dlg.open || ['edit', 'form', 'set'].includes(S.tab) || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
  const on = {
    data(l, docs) {
      if (l === 'settings') { const s = docs.find(x => x.id === 'main') || {}; S.set = { ...DEF, ...s }; delete S.set.id; }
      else if (l === 'days') S.days = Object.fromEntries(docs.map(({ id, ...x }) => [id, x]));
      else if (l === 'meals') S.meals = docs.filter(m => Array.isArray(m.items) && m.date); else S.foods = docs.filter(f => f.per && f.name);
      if (!typing()) render();
    },
    ready() { S.ready = true; clearTimeout(slow); if (!typing()) render(); },
    fail() { toast('เชื่อมต่อข้อมูลหลุด โหลดหน้าใหม่อีกครั้ง'); },
  };
  const slow = setTimeout(() => toast('เชื่อมต่อช้ากว่าปกติ ถ้ายังไม่ขึ้นให้โหลดหน้าใหม่'), 10000);
  function start(h) {
    h = h || {};
    if (h.S) Object.assign(S, h.S);
    else try { S.draft = JSON.parse(localStorage.getItem('calorie-draft')); } catch (e) { /* ไม่มีร่าง */ }
    render();
    Store.open(on, S.from).then(s => { store = s; render0(); });
    const u = n => window.claude && window.claude.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null);
    u('sample').then(x => { sample = x; render0(); }); u('assets').then(x => { assets = x; }); u('downloads').then(x => { saver = x; render0(); });
  }
  // ความสามารถมาถึงทีหลังได้ วาดใหม่เฉพาะตอนไม่ได้กำลังพิมพ์
  const render0 = () => { if (!dlg.open && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) render(); };
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ S: { tab: S.tab, date: S.date, draft: S.draft, form: S.form, sf: S.sf, range: S.range } }));
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
})();
