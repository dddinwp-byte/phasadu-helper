(function () {
  'use strict';
  const C = window.Core, esc = C.esc;
  const $ = s => document.querySelector(s);
  const LOG_TYPES = ['ทั่วไป', 'โทรศัพท์', 'รับเอกสาร', 'ส่งเอกสาร', 'ประชุม', 'ตรวจรับ', 'ปัญหา'];
  const STATUS = ['กำลังทำ', 'รอผู้อื่น', 'เสร็จแล้ว'];
  const METHODS = ['เฉพาะเจาะจง', 'คัดเลือก', 'e-bidding', 'e-market', 'อื่นๆ'];
  const STARTER = ['รายงานขอซื้อขอจ้าง', 'ใบเสนอราคา', 'ประกาศผู้ชนะ', 'สัญญา / ใบสั่งซื้อสั่งจ้าง', 'ใบส่งของ / ใบแจ้งหนี้', 'ใบตรวจรับพัสดุ', 'ส่งเรื่องเบิกจ่าย'];
  const BUCKETS = [['overdue', 'เลยกำหนด'], ['today', 'วันนี้'], ['soon', 'ใกล้ถึง'], ['later', 'ถัดไป']];

  let db = C.empty(), st = { status: 'loading' }, saver = null, cur = null, late = false;
  const online = !!(window.claude && window.claude.use);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nowAt = () => { const d = new Date(); return `${C.ymd(d)}T${C.hm(d)}`; };
  const job = id => db.jobs.find(j => j.id === id);
  const find = (k, id) => db[k].find(x => x.id === id);
  let timer;
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4000); }
  function addLog(jobId, text, type = 'อัตโนมัติ', at = nowAt()) {
    db.logs.push({ id: uid(), jobId: jobId || null, type, text, at, createdAt: new Date().toISOString() });
  }
  async function commit(msg) { render(); if (await store.save(db) && msg) toast(msg); }
  // หน้าเว็บบน claude.ai ใช้ confirm() ไม่ได้ จึงมีกล่องยืนยันของแอปเอง
  function ask(text) {
    return new Promise(done => {
      const d = $('#ask'); $('#ask-text').textContent = text; d.returnValue = '';
      d.onclose = () => done(d.returnValue === 'yes'); d.showModal();
    });
  }

  // ---------- ชิ้นส่วนหน้าจอ ----------
  const opts = (list, sel) => list.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${v === (sel || '') ? ' selected' : ''}>${esc(t)}</option>`; }).join('');
  const jobOpts = sel => opts([['', 'ไม่ผูกกับงาน'], ...db.jobs.filter(j => j.status !== 'เสร็จแล้ว' || j.id === sel).map(j => [j.id, j.name])], sel);
  const jobLink = id => { const j = job(id); return j ? `<a href="#job-${esc(j.id)}">${esc(j.name)}</a>` : ''; };
  const btn = (act, id, text, cls = 'link') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id || '')}">${text}</button>`;

  function remItem(r, showJob) {
    const now = new Date(), b = C.bucket(r, now);
    const extra = [C.fmtDue(r), r.repeat === 'monthly' ? 'ซ้ำทุกเดือน' : r.repeat === 'yearly' ? 'ซ้ำทุกปี' : ''].filter(Boolean).join(' · ');
    return `<li><input type="checkbox" data-act="rem-done" data-id="${esc(r.id)}" aria-label="ทำแล้ว: ${esc(r.title)}"${r.doneAt ? ' checked' : ''}>
      <div class="grow"><div class="${r.doneAt ? 'done' : ''}">${esc(r.title)}</div><div class="mute">${extra}${showJob && job(r.jobId) ? ' · ' + jobLink(r.jobId) : ''}</div></div>
      ${r.doneAt ? '' : `<span class="when ${b}">${C.countdown(r, now)}</span>`}<div class="row acts">${btn('rem-edit', r.id, 'แก้ไข')}</div></li>`;
  }
  function logItem(l, showJob) {
    return `<li><div class="grow"><div class="mute"><time>${C.fmtAt(l.at)}</time> <span class="tag">${esc(l.type)}</span>${showJob && job(l.jobId) ? ' ' + jobLink(l.jobId) : ''}${l.editedAt ? ' · แก้ไขแล้ว' : ''}</div>
      <div class="pre">${esc(l.text)}</div></div><div class="row acts">${btn('log-edit', l.id, 'แก้ไข')}</div></li>`;
  }
  const sortLogs = a => a.slice().sort((x, y) => (y.at + y.createdAt).localeCompare(x.at + x.createdAt));
  const quick = jobId => `<form class="quick" data-form="quick"><label>จดเหตุการณ์ (ลงวันเวลาปัจจุบันให้เอง)
      <textarea name="text" required placeholder="เช่น โทรตามใบเสนอราคา ร้านแจ้งว่าจะส่งพรุ่งนี้"></textarea></label>
      <div class="row"><select name="type" aria-label="ประเภท">${opts(LOG_TYPES)}</select>${jobId ? `<input type="hidden" name="jobId" value="${esc(jobId)}">` : `<select name="jobId" aria-label="งาน">${jobOpts()}</select>`}<button class="pri">บันทึก</button></div></form>`;

  // ---------- หน้าต่างๆ ----------
  function vToday() {
    const now = new Date(), open = db.reminders.filter(r => !r.doneAt).sort(C.byDue);
    const waiting = db.jobs.filter(j => j.status === 'รอผู้อื่น');
    const has = db.jobs.length + db.logs.length + db.reminders.length;
    const old = !online && has && (!db.lastBackup || Date.now() - new Date(db.lastBackup) > 7 * 864e5);
    return `<div class="head"><div><h1>${C.fmtDate(C.ymd(now))}</h1></div>${btn('rem-new', '', 'เพิ่มเตือนความจำ', 'pri')}</div>
      ${old ? `<p class="note">${db.lastBackup ? 'ไม่ได้สำรองข้อมูลมาเกิน 7 วันแล้ว' : 'ยังไม่เคยสำรองข้อมูล'} <a href="#data">ไปสำรองข้อมูล</a></p>` : ''}
      ${quick()}
      ${BUCKETS.map(([k, t]) => { const L = open.filter(r => C.bucket(r, now) === k); return L.length ? `<h2 class="${k}">${t} (${L.length})</h2><ul class="list">${L.map(r => remItem(r, true)).join('')}</ul>` : ''; }).join('') || '<h2>เตือนความจำ</h2><p class="empty">ยังไม่มีเรื่องที่ต้องเตือน เพิ่มวันครบกำหนดส่งของ วันสิ้นสุดสัญญา หรือวันคืนหลักประกันไว้ได้</p>'}
      ${waiting.length ? `<h2>งานที่รอผู้อื่น</h2><ul class="list">${waiting.map(j => `<li><div class="grow">${jobLink(j.id)}<div class="mute">${j.waiting ? 'รอ: ' + esc(j.waiting) : 'ไม่ได้ระบุว่ารอใคร'}${j.statusAt ? ` · รอมา ${C.daysBetween(j.statusAt.slice(0, 10), C.ymd(now))} วัน` : ''}</div></div></li>`).join('')}</ul>` : ''}`;
  }
  let jq = '', lq = '', lt = '';
  function jobRows() {
    const q = jq.toLowerCase();
    const L = db.jobs.filter(j => [j.name, j.docNo, j.vendor, j.note].join(' ').toLowerCase().includes(q))
      .sort((a, b) => (a.status === 'เสร็จแล้ว') - (b.status === 'เสร็จแล้ว') || b.createdAt.localeCompare(a.createdAt));
    if (!L.length) return `<p class="empty">${db.jobs.length ? 'ไม่พบงานที่ค้นหา' : 'ยังไม่มีงาน เริ่มจากกด "เพิ่มงาน"'}</p>`;
    return `<ul class="list">${L.map(j => {
      const n = db.reminders.filter(r => r.jobId === j.id && !r.doneAt).sort(C.byDue)[0];
      const d = j.checklist.filter(c => c.doneAt).length;
      return `<li><div class="grow">${jobLink(j.id)}<div class="mute">${[j.docNo, j.vendor, j.checklist.length ? `เอกสาร ${d}/${j.checklist.length}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
        ${n ? `<div class="mute">${esc(n.title)} <span class="when ${C.bucket(n, new Date())}">${C.countdown(n, new Date())}</span></div>` : ''}</div><span class="tag">${esc(j.status)}</span></li>`;
    }).join('')}</ul>`;
  }
  const vJobs = () => `<div class="head"><h1>งานพัสดุ</h1>${btn('job-new', '', 'เพิ่มงาน', 'pri')}</div>
    <input class="filters" type="search" data-q="jobs" value="${esc(jq)}" placeholder="ค้นหาชื่องาน เลขที่หนังสือ หรือผู้ขาย" aria-label="ค้นหางาน"><br><div id="rows">${jobRows()}</div>`;

  function vJob(id) {
    const j = job(id);
    if (!j) return '<h1>ไม่พบงานนี้</h1><p><a href="#jobs">กลับไปหน้างาน</a></p>';
    const rem = db.reminders.filter(r => r.jobId === id).sort((a, b) => !!a.doneAt - !!b.doneAt || C.byDue(a, b));
    const logs = sortLogs(db.logs.filter(l => l.jobId === id));
    const info = [['สถานะ', j.status + (j.status === 'รอผู้อื่น' && j.waiting ? ` (${j.waiting})` : '')], ['เลขที่หนังสือ', j.docNo], ['วิธี', j.method], ['วงเงิน', j.budget ? Number(j.budget).toLocaleString('th-TH') + ' บาท' : ''], ['ผู้ขาย/ผู้รับจ้าง', j.vendor], ['ติดต่อ', j.contact], ['หมายเหตุ', j.note]].filter(x => x[1]);
    return `<p class="mute"><a href="#jobs">งานทั้งหมด</a></p><div class="head"><h1>${esc(j.name)}</h1><div class="row">${btn('job-edit', id, 'แก้ไขงาน', '')}${online ? '' : btn('print', '', 'พิมพ์', '')}</div></div>
      <dl>${info.map(([k, v]) => `<dt>${k}</dt><dd class="pre">${esc(v)}</dd>`).join('')}</dl>
      <div class="head" style="margin:28px 0 8px"><h2 style="margin:0">เตือนความจำ</h2>${btn('rem-new', id, 'เพิ่ม', '')}</div>
      ${rem.length ? `<ul class="list">${rem.map(r => remItem(r)).join('')}</ul>` : '<p class="empty">ยังไม่มีวันครบกำหนดของงานนี้</p>'}
      <h2>รายการเอกสาร</h2>
      ${j.checklist.length ? `<ul class="list">${j.checklist.map(c => `<li><input type="checkbox" data-act="chk" data-id="${esc(c.id)}" data-job="${esc(id)}" aria-label="${esc(c.text)}"${c.doneAt ? ' checked' : ''}><div class="grow"><span class="${c.doneAt ? 'done' : ''}">${esc(c.text)}</span>${c.doneAt ? `<div class="mute">${C.fmtAt(c.doneAt)}</div>` : ''}</div><button type="button" class="link" data-act="chk-del" data-id="${esc(c.id)}" data-job="${esc(id)}" aria-label="ลบ ${esc(c.text)}">ลบ</button></li>`).join('')}</ul>` : `<p class="empty">ยังไม่มีรายการ ${btn('chk-start', id, 'ใส่รายการตั้งต้น', '')}</p>`}
      <form class="row filters" data-form="chk" data-job="${esc(id)}" style="margin-top:8px"><input name="text" required placeholder="เพิ่มเอกสารที่ต้องมี" aria-label="เพิ่มเอกสาร" style="flex:1;width:auto"><button>เพิ่ม</button></form>
      <h2>บันทึกเหตุการณ์</h2>${quick(id)}
      ${logs.length ? `<ul class="list">${logs.map(l => logItem(l)).join('')}</ul>` : ''}`;
  }
  function filteredLogs() {
    const q = lq.toLowerCase();
    return sortLogs(db.logs.filter(l => (!lt || l.type === lt) && (l.text + ' ' + (job(l.jobId)?.name || '')).toLowerCase().includes(q)));
  }
  const logRows = () => { const L = filteredLogs(); return L.length ? `<ul class="list">${L.map(l => logItem(l, true)).join('')}</ul>` : `<p class="empty">${db.logs.length ? 'ไม่พบบันทึกที่ค้นหา' : 'ยังไม่มีบันทึก'}</p>`; };
  const vLog = () => `<div class="head"><h1>บันทึกเหตุการณ์</h1>${canDownload() ? btn('csv', '', 'ส่งออกเป็น Excel (CSV)', '') : ''}</div>${quick()}
    <div class="two filters" style="margin:16px 0"><input type="search" data-q="logs" value="${esc(lq)}" placeholder="ค้นหาบันทึก" aria-label="ค้นหาบันทึก"><select data-q="type" aria-label="กรองประเภท">${opts([['', 'ทุกประเภท'], ...LOG_TYPES, 'อัตโนมัติ'], lt)}</select></div><div id="rows">${logRows()}</div>`;
  const vData = () => `<h1>ข้อมูล</h1>
    ${st.broken ? `<p class="note danger">อ่านข้อมูลเดิมในเครื่องไม่ได้ แอปจึงหยุดบันทึกเพื่อไม่ให้ทับของเดิม ${btn('raw', '', 'ดาวน์โหลดข้อมูลดิบ', '')} แล้วกู้คืนจากไฟล์สำรองด้านล่าง</p>` : ''}
    <h2>สำรองและกู้คืน</h2><p>${online ? 'ข้อมูลเก็บออนไลน์กับหน้าเว็บนี้ แยกเป็นของแต่ละบัญชี เปิดจากเครื่องไหนด้วยบัญชี Claude เดิมก็เห็นข้อมูลชุดเดียวกัน ถ้าลบหน้าเว็บนี้ ข้อมูลจะถูกลบไปด้วย จึงควรมีไฟล์สำรองไว้' : 'ข้อมูลเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น ไม่ได้ส่งขึ้นเซิร์ฟเวอร์ใด ถ้าล้างข้อมูลเบราว์เซอร์หรือเปลี่ยนเครื่อง ข้อมูลจะหาย จึงควรสำรองเป็นประจำ'}</p>
    ${online ? '' : `<p class="mute">สำรองล่าสุด: ${db.lastBackup ? C.fmtAt((d => `${C.ymd(d)}T${C.hm(d)}`)(new Date(db.lastBackup))) : 'ยังไม่เคย'}</p>`}
    <div class="row">${canDownload() ? btn('backup', '', 'สำรองข้อมูล', 'pri') : ''}<button type="button" data-act="restore">กู้คืนจากไฟล์</button><input type="file" id="file" accept=".json,application/json" hidden></div>
    ${canDownload() ? `<h2>ให้ปฏิทินในมือถือช่วยเตือน</h2><p>แอปนี้แสดงเรื่องที่ต้องทำเมื่อเปิดดู แต่ส่งเสียงเตือนตอนปิดแอปไม่ได้ ส่งออกไปเข้า Google Calendar หรือปฏิทินในมือถือเพื่อให้เตือนได้ รายการที่เพิ่มหรือแก้ภายหลังต้องส่งออกใหม่</p>${btn('ics', '', 'ส่งออกไปปฏิทิน (.ics)', '')}` : ''}`;

  const WAIT = {
    loading: 'กำลังโหลดข้อมูล…',
    slow: 'ยังเชื่อมต่อข้อมูลไม่ได้ กำลังลองต่อให้ กรุณาตรวจอินเทอร์เน็ต',
    off: 'เปิดข้อมูลในมุมมองนี้ไม่ได้ กรุณาลงชื่อเข้าใช้ Claude แล้วเปิดลิงก์นี้อีกครั้ง หรือขอสิทธิ์ Contributor จากเจ้าของหน้าเว็บ',
  };
  // ข้อความที่พิมพ์ค้างในหน้าหลัก เก็บไว้ข้ามการวาดหน้าใหม่
  const fields = () => [...document.querySelectorAll('#view form [name]:not([type=hidden])')];
  const fkey = e => e.form.dataset.form + '.' + e.name;
  let page = '', drafts = {};
  const keep = () => { if (fields().length) drafts[page] = Object.fromEntries(fields().map(e => [fkey(e), e.value])); };
  const typing = () => { const a = document.activeElement; return a && a.matches('#view input:not([type=checkbox]),#view textarea,#view select'); };

  function status() {
    const el = $('#sync'); el.replaceChildren(); el.className = '';
    if (st.failed) {
      el.className = 'danger'; el.textContent = online ? `ยังไม่ได้บันทึก ${st.failed} รายการ อย่าเพิ่งปิดหน้านี้ ` : 'บันทึกไม่สำเร็จ พื้นที่เก็บข้อมูลเต็มหรือถูกปิด กรุณาสำรองข้อมูลทันที';
      if (online) { const b = document.createElement('button'); b.dataset.act = 'retry'; b.textContent = 'ลองใหม่'; el.append(b); }
    } else if (st.status === 'lost') { el.className = 'danger'; el.textContent = 'การเชื่อมต่อข้อมูลหลุด กรุณาโหลดหน้านี้ใหม่'; }
    else if (st.saving) el.textContent = 'กำลังบันทึก…';
  }
  function render() {
    late = false;
    const h = location.hash.slice(1), id = h.startsWith('job-') ? h.slice(4) : '';
    const name = id ? 'jobs' : { jobs: 1, log: 1, data: 1 }[h] ? h : 'today';
    const f = document.activeElement?.closest?.('#view [data-act]'), sel = f && `[data-act="${f.dataset.act}"][data-id="${CSS.escape(f.dataset.id || '')}"]`;
    keep(); page = id || name;
    $('#view').innerHTML = WAIT[st.status] ? `<p class="empty">${WAIT[st.status]}</p>` : id ? vJob(id) : { today: vToday, jobs: vJobs, log: vLog, data: vData }[name]();
    for (const e of fields()) { const v = drafts[page]?.[fkey(e)]; if (v) { e.value = v; if (e.selectedIndex === -1) e.selectedIndex = 0; } }
    if (sel) $('#view ' + sel)?.focus({ preventScroll: true });
    document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === '#' + name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  }

  // ---------- แบบฟอร์ม ----------
  function openForm(title, body, onSave, onDelete) {
    const f = $('#form');
    f.innerHTML = `<h1>${title}</h1>${body}<div class="end">${onDelete ? '<button type="button" class="link danger" id="del" style="margin-right:auto">ลบ</button>' : ''}<button type="button" id="cancel">ยกเลิก</button><button class="pri">บันทึก</button></div>`;
    f.onsubmit = e => { e.preventDefault(); const d = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, v.trim()])); $('#dlg').close(); onSave(d); };
    $('#cancel').onclick = () => $('#dlg').close();
    if (onDelete) $('#del').onclick = async () => { if (await onDelete()) $('#dlg').close(); };
    $('#dlg').showModal();
  }
  const gone = () => toast('รายการนี้ถูกลบจากอีกเครื่องแล้ว');
  function jobForm(j) {
    const id = j && j.id; cur = ['job', id];
    const v = j || { status: STATUS[0] };
    openForm(j ? 'แก้ไขงาน' : 'เพิ่มงาน', `<label>ชื่องาน<input name="name" required value="${esc(v.name)}" placeholder="เช่น จ้างซ่อมเครื่องปรับอากาศ"></label>
      <div class="two"><label>สถานะ<select name="status">${opts(STATUS, v.status)}</select></label><label>รอใคร / รออะไร<input name="waiting" value="${esc(v.waiting)}"></label>
      <label>เลขที่หนังสือ<input name="docNo" value="${esc(v.docNo)}"></label><label>วิธี<select name="method">${opts([['', 'ไม่ระบุ'], ...METHODS], v.method)}</select></label>
      <label>วงเงิน (บาท)<input name="budget" type="number" min="0" step="0.01" value="${esc(v.budget)}"></label><label>ผู้ขาย/ผู้รับจ้าง<input name="vendor" value="${esc(v.vendor)}"></label></div>
      <label>ข้อมูลติดต่อ<input name="contact" value="${esc(v.contact)}"></label><label>หมายเหตุ<textarea name="note">${esc(v.note)}</textarea></label>`,
    d => {
      if (id) {
        const j = job(id); if (!j) return gone();
        if (d.status !== j.status) { addLog(j.id, `เปลี่ยนสถานะ: ${j.status} → ${d.status}${d.status === 'รอผู้อื่น' && d.waiting ? ` (${d.waiting})` : ''}`); d.statusAt = nowAt(); }
        Object.assign(j, d); commit('บันทึกแล้ว');
      } else {
        const n = { id: uid(), createdAt: new Date().toISOString(), statusAt: nowAt(), checklist: [], ...d };
        db.jobs.push(n); addLog(n.id, 'เพิ่มงานนี้'); store.save(db); location.hash = '#job-' + n.id;
      }
    }, id && (async () => {
      if (!await ask(`ลบงาน "${j.name}" พร้อมบันทึกและเตือนความจำทั้งหมดของงานนี้? กู้คืนไม่ได้`)) return false;
      db.jobs = db.jobs.filter(x => x.id !== id); db.logs = db.logs.filter(l => l.jobId !== id); db.reminders = db.reminders.filter(r => r.jobId !== id);
      location.hash = '#jobs'; commit('ลบงานแล้ว'); return true;
    }));
  }
  function remForm(r, jobId) {
    const id = r && r.id; cur = ['rem', id, jobId];
    const v = r || { date: C.ymd(new Date()), jobId, lead: 0 };
    openForm(r ? 'แก้ไขเตือนความจำ' : 'เพิ่มเตือนความจำ', `<label>เรื่องที่ต้องทำ<input name="title" required value="${esc(v.title)}" placeholder="เช่น ครบกำหนดส่งมอบงาน"></label>
      <div class="two"><label>วันที่<input name="date" type="date" required value="${v.date}"></label><label>เวลา (ไม่ใส่ก็ได้)<input name="time" type="time" value="${esc(v.time)}"></label></div>
      <div id="be" class="mute"></div>
      <details><summary>คำนวณวันครบกำหนด</summary><div class="two"><label>นับจากวันที่<input id="from" type="date" value="${C.ymd(new Date())}"></label><label>บวกอีกกี่วัน<input id="plus" type="number" step="1" placeholder="เช่น 30"></label></div><p class="mute">นับวันปฏิทิน วันถัดจากวันตั้งต้นเป็นวันที่ 1 และไม่ข้ามวันหยุด กรุณาตรวจกับสัญญาหรือระเบียบอีกครั้ง</p></details>
      <div class="two"><label>ขึ้นเตือนล่วงหน้า<select name="lead">${opts([['0', 'ตามปกติ (7 วัน)'], ['14', '14 วัน'], ['30', '30 วัน'], ['60', '60 วัน']], String(v.lead || 0))}</select></label><label>ทำซ้ำ<select name="repeat">${opts([['', 'ไม่ซ้ำ'], ['monthly', 'ทุกเดือน'], ['yearly', 'ทุกปี']], v.repeat)}</select></label></div>
      <label>งาน<select name="jobId">${jobOpts(v.jobId)}</select></label>`,
    d => {
      const r = id && find('reminders', id); if (id && !r) return gone();
      d.lead = Number(d.lead); d.jobId = d.jobId || null; d.day = r && r.date === d.date && r.day ? r.day : Number(d.date.slice(8));
      if (r) Object.assign(r, d); else db.reminders.push({ id: uid(), createdAt: new Date().toISOString(), doneAt: null, ...d });
      commit('บันทึกเตือนความจำแล้ว');
    }, id && (async () => { if (!await ask(`ลบ "${r.title}"?`)) return false; db.reminders = db.reminders.filter(x => x.id !== id); commit('ลบแล้ว'); return true; }));
    const f = $('#form'), show = () => { $('#be').textContent = f.date.value ? 'ตรงกับ ' + C.fmtDate(f.date.value) : ''; };
    const calc = () => { if ($('#from').value && $('#plus').value) { f.date.value = C.addDays($('#from').value, Math.trunc(Number($('#plus').value))); show(); } };
    f.date.oninput = show; $('#from').oninput = $('#plus').oninput = calc; show();
  }
  function logForm(l) {
    const id = l.id; cur = ['log', id];
    openForm('แก้ไขบันทึก', `<label>วันเวลาที่เกิดเหตุการณ์<input name="at" type="datetime-local" required value="${l.at}"></label><label>ประเภท<select name="type">${opts(LOG_TYPES.includes(l.type) ? LOG_TYPES : [l.type, ...LOG_TYPES], l.type)}</select></label>
      <label>งาน<select name="jobId">${jobOpts(l.jobId)}</select></label><label>รายละเอียด<textarea name="text" required>${esc(l.text)}</textarea></label>`,
    d => { const l = find('logs', id); if (!l) return gone(); d.at = d.at.slice(0, 16); d.jobId = d.jobId || null; Object.assign(l, d, { editedAt: new Date().toISOString() }); commit('แก้ไขแล้ว'); },
    async () => { if (!await ask('ลบบันทึกนี้? กู้คืนไม่ได้')) return false; db.logs = db.logs.filter(x => x.id !== id); commit('ลบแล้ว'); return true; });
  }
  const canDownload = () => !online || !!saver;
  async function download(name, text, type) {
    if (online) {
      try { return (await saver.save({ filename: name, data: text })).status === 'saved'; }
      catch (e) { if (e.code !== 'declined') toast('บันทึกไฟล์ในมุมมองนี้ไม่ได้ ลองเปิดหน้านี้ในเบราว์เซอร์บนคอมพิวเตอร์'); return false; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return true;
  }

  const acts = {
    'job-new': () => jobForm(), 'job-edit': id => jobForm(job(id)),
    'rem-new': id => remForm(null, id), 'rem-edit': id => remForm(find('reminders', id)), 'log-edit': id => logForm(find('logs', id)),
    'rem-done': id => {
      const r = find('reminders', id);
      if (r.doneAt) { r.doneAt = null; addLog(r.jobId, `ยกเลิกการทำเสร็จ: ${r.title}`); return commit(); }
      addLog(r.jobId, `ทำแล้ว: ${r.title} (กำหนด ${C.fmtDue(r)})`);
      if (r.repeat) { r.date = C.nextDue(r); return commit(`บันทึกแล้ว รอบถัดไป ${C.fmtDate(r.date)}`); }
      r.doneAt = nowAt(); commit('ทำแล้ว ลงบันทึกให้เรียบร้อย');
    },
    chk: (id, el) => { const j = job(el.dataset.job), c = j.checklist.find(x => x.id === id); c.doneAt = c.doneAt ? null : nowAt(); addLog(j.id, `${c.doneAt ? 'เอกสารครบ' : 'ยกเลิกเครื่องหมายเอกสาร'}: ${c.text}`); commit(); },
    'chk-del': async (id, el) => { const jid = el.dataset.job, c = job(jid).checklist.find(x => x.id === id); if (await ask(`ลบ "${c.text}" ออกจากรายการ?`)) { const j = job(jid); if (!j) return gone(); j.checklist = j.checklist.filter(x => x.id !== id); commit(); } },
    'chk-start': id => { job(id).checklist = STARTER.map(text => ({ id: uid(), text, doneAt: null })); commit('ใส่รายการตั้งต้นแล้ว ปรับให้ตรงกับงานได้'); },
    print: () => window.print(),
    csv: () => download(`บันทึกพัสดุ-${C.ymd(new Date())}.csv`, C.makeCSV([['วันที่เกิดเหตุการณ์', 'ประเภท', 'งาน', 'รายละเอียด', 'แก้ไขภายหลัง'], ...filteredLogs().map(l => [C.fmtAt(l.at), l.type, job(l.jobId)?.name, l.text, l.editedAt ? 'ใช่' : ''])]), 'text/csv'),
    ics: () => { const L = db.reminders.filter(r => !r.doneAt); if (!L.length) return toast('ยังไม่มีเตือนความจำให้ส่งออก'); download('เตือนงานพัสดุ.ics', C.makeICS(L, r => job(r.jobId)?.name, new Date()), 'text/calendar'); },
    backup: async () => {
      if (st.broken) return toast('อ่านข้อมูลเดิมไม่ได้ ใช้ปุ่มดาวน์โหลดข้อมูลดิบแทน');
      const at = new Date().toISOString();
      if (!await download(`สำรองงานพัสดุ-${C.ymd(new Date())}.json`, JSON.stringify({ ...db, lastBackup: at }, null, 2), 'application/json')) return;
      db.lastBackup = at; commit('สร้างไฟล์สำรองแล้ว');
    },
    raw: () => download('ข้อมูลดิบ.txt', store.raw(), 'text/plain'),
    retry: () => store.retry(),
    restore: () => $('#file').click(),
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act](b.dataset.id, b); });
  document.addEventListener('submit', e => {
    const f = e.target, k = f.dataset.form; if (!k) return;
    e.preventDefault(); const d = new FormData(f), text = d.get('text').trim(); if (!text) return;
    f.reset(); drafts[page] = {};
    if (k === 'quick') { addLog(d.get('jobId'), text, d.get('type')); commit('บันทึกแล้ว ' + C.fmtAt(nowAt())); }
    else { job(f.dataset.job).checklist.push({ id: uid(), text, doneAt: null }); commit(); }
  });
  document.addEventListener('input', e => {
    const q = e.target.dataset.q; if (!q) return;
    if (q === 'jobs') { jq = e.target.value; $('#rows').innerHTML = jobRows(); }
    else { if (q === 'logs') lq = e.target.value; else lt = e.target.value; $('#rows').innerHTML = logRows(); }
  });
  document.addEventListener('change', async e => {
    if (e.target.id !== 'file' || !e.target.files[0]) return;
    try {
      const x = C.checkBackup(JSON.parse(await e.target.files[0].text()));
      if (await ask(`กู้คืน ${x.jobs.length} งาน ${x.logs.length} บันทึก ${x.reminders.length} เตือนความจำ โดยแทนที่ข้อมูลทั้งหมดในเครื่องนี้?`)) { db = x; st.broken = false; render(); if (await store.save(db, true)) toast('กู้คืนแล้ว'); }
    } catch (err) { toast(err instanceof SyntaxError ? 'อ่านไฟล์ไม่ได้ กรุณาเลือกไฟล์สำรองนามสกุล .json' : err.message); }
    e.target.value = '';
  });
  window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  // ข้อมูลจากอีกเครื่องเข้ามา: ถ้ากำลังพิมพ์อยู่ รอให้พิมพ์เสร็จก่อนค่อยวาดหน้าใหม่
  const refresh = () => { if (typing()) late = true; else render(); };
  document.addEventListener('focusout', () => setTimeout(() => { if (late && !typing()) render(); }, 600));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && st.status === 'ready') refresh(); });
  $('#dlg').addEventListener('close', () => { cur = null; });

  const openers = { job: id => jobForm(id && job(id)), rem: (id, j) => remForm(id && find('reminders', id), j), log: id => logForm(find('logs', id)) };
  const hooks = {
    onData: d => { db = d; refresh(); if (reopen) { const f = reopen; reopen = null; restoreForm(f); } },
    onState: s => { const was = st.status; st = s; status(); if (was !== s.status && s.status !== 'ready' && s.status !== 'lost') render(); },
  };
  // หน้าเว็บถูกอัปเดตระหว่างกรอกอยู่: คืนข้อความและแบบฟอร์มที่เปิดค้างไว้
  let reopen = null;
  function restoreForm({ cur: [k, id, j], values }) {
    if (id && !find({ job: 'jobs', rem: 'reminders', log: 'logs' }[k], id)) return;
    openers[k](id, j);
    for (const [n, v] of Object.entries(values)) if ($('#form').elements[n]) $('#form').elements[n].value = v;
  }
  const store = online ? Store.cloud(window.claude, hooks) : Store.local(hooks);
  function boot(d) {
    drafts = d?.drafts || {}; reopen = d?.form || null;
    render(); store.start();
    if (online) window.claude.use('downloads').then(x => { saver = x; if (st.status === 'ready') refresh(); }).catch(() => {});
  }
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => { keep(); return { drafts, form: cur && { cur: cur.map(x => x ?? null), values: Object.fromEntries(new FormData($('#form'))) } }; });
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);

  if (!online && location.protocol.startsWith('http')) {
    const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'manifest.webmanifest'; document.head.append(l);
    navigator.serviceWorker?.register('sw.js').catch(() => {});
  }
})();
