(function () {
  'use strict';
  const C = window.Core, esc = C.esc;
  const $ = s => document.querySelector(s);
  const LOG_TYPES = ['ทั่วไป', 'โทรศัพท์', 'รับเอกสาร', 'ส่งเอกสาร', 'ประชุม', 'ตรวจรับ', 'ปัญหา'];
  const STATUS = ['กำลังทำ', 'รอผู้อื่น', 'เสร็จแล้ว'];
  const METHODS = ['เฉพาะเจาะจง', 'คัดเลือก', 'e-bidding', 'e-market', 'อื่นๆ'];
  const STARTER = ['รายงานขอซื้อขอจ้าง', 'ใบเสนอราคา', 'ประกาศผู้ชนะ', 'สัญญา / ใบสั่งซื้อสั่งจ้าง', 'ใบส่งของ / ใบแจ้งหนี้', 'ใบตรวจรับพัสดุ', 'ส่งเรื่องเบิกจ่าย'];
  const URGENCY = ['ปกติ', 'ด่วน', 'ด่วนมาก', 'ด่วนที่สุด'];
  const ACTIONS = ['เพื่อพิจารณา', 'เพื่อลงนาม', 'เพื่ออนุมัติ', 'เพื่อทราบ', 'เพื่อดำเนินการ', 'ส่งคืน'];
  const BUCKETS = [['overdue', 'เลยกำหนด'], ['today', 'วันนี้'], ['soon', 'ใกล้ถึง'], ['later', 'ถัดไป']];

  let db = C.empty(), st = { status: 'loading' }, saver = null, cur = null, late = false;
  const online = !!(window.claude && window.claude.use);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nowAt = () => { const d = new Date(); return `${C.ymd(d)}T${C.hm(d)}`; };
  // ของในถังขยะยังอยู่ใน db แต่มี deletedAt ส่วนของที่อยู่ในงานที่ถูกลบจะซ่อนตามงานนั้น
  const deadIds = () => new Set([...db.jobs, ...db.letters].filter(x => x.deletedAt).map(x => x.id));
  const hidden = (x, dead = deadIds()) => dead.has(x.docId || x.jobId); // ของหนังสือซ่อนตามหนังสือ ของงานซ่อนตามงาน
  const live = k => {
    if (k === 'jobs' || k === 'letters') return db[k].filter(x => !x.deletedAt);
    return db[k].filter(x => !x.deletedAt && !hidden(x));
  };
  const find = (k, id) => live(k).find(x => x.id === id);
  const job = id => find('jobs', id);
  const letter = id => find('letters', id);
  // ทุกอย่างที่ทำเลือกได้ว่าเป็นเรื่องเดียวกับงานไหน เก็บใน jobId ของรายการนั้น
  // ของหนังสือ: ว่าง = ตามงานที่หนังสือผูกไว้, 'none' = ตั้งใจไม่ผูก
  const jobOf = (x, l) => (x.jobId === 'none' ? undefined : job(x.jobId || l?.jobId));
  const tagFor = (l, v) => (!l ? v || null : v === (job(l.jobId)?.id || '') ? null : v || 'none');
  const last = l => l.moves[l.moves.length - 1];
  const docs = j => j.checklist.filter(c => !c.deletedAt);
  const holidays = () => new Map(db.holidays.map(h => [h.id, h.name]));
  const trash = x => { x.deletedAt = new Date().toISOString(); };
  let timer;
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4000); }
  function addLog(jobId, text, type = 'อัตโนมัติ', at = nowAt(), docId = null) {
    db.logs.push({ id: uid(), jobId: tagFor(letter(docId), jobId || ''), docId: docId || null, type, text, at, createdAt: new Date().toISOString() });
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
  const jobOpts = sel => opts([['', 'ไม่ผูกกับงาน'], ...live('jobs').filter(j => j.status !== 'เสร็จแล้ว' || j.id === sel).map(j => [j.id, j.name])], sel);
  const jobLink = id => { const j = job(id); return j ? `<a href="#job-${esc(j.id)}">${esc(j.name)}</a>` : ''; };
  const docLink = id => { const l = letter(id); return l ? `<a href="#doc-${esc(l.id)}">${esc(l.title)}</a>` : ''; };
  const owner = x => [docLink(x.docId), jobLink(x.jobId)].filter(Boolean).join(' · ');
  const btn = (act, id, text, cls = 'link') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id || '')}">${text}</button>`;

  function workLeft(r, now) {
    const today = C.ymd(now), n = C.daysBetween(today, r.date);
    return !r.doneAt && n > 1 && n <= 366 ? `เหลือ ${C.workdaysBetween(today, r.date, holidays())} วันทำการ` : '';
  }
  function remItem(r, showJob, tag) {
    const now = new Date(), b = C.bucket(r, now);
    const extra = [C.fmtDue(r), r.repeat === 'monthly' ? 'ซ้ำทุกเดือน' : r.repeat === 'yearly' ? 'ซ้ำทุกปี' : '', workLeft(r, now)].filter(Boolean).join(' · ');
    return `<li><input type="checkbox" data-act="rem-done" data-id="${esc(r.id)}" aria-label="ทำแล้ว: ${esc(r.title)}"${r.doneAt ? ' checked' : ''}>
      <div class="grow"><div class="${r.doneAt ? 'done' : ''}">${esc(r.title)}</div><div class="mute">${extra}${showJob && owner(r) ? ' · ' + owner(r) : ''}${tag ? ' · ' + esc(tag) : ''}</div></div>
      ${r.doneAt ? '' : `<span class="when ${b}">${C.countdown(r, now)}</span>`}<div class="row acts">${btn('rem-edit', r.id, 'แก้ไข')}</div></li>`;
  }
  function logItem(l, showJob) {
    return `<li><div class="grow"><div class="mute"><time>${C.fmtAt(l.at)}</time> <span class="tag">${esc(l.type)}</span>${showJob && owner(l) ? ' ' + owner(l) : ''}${l.editedAt ? ' · แก้ไขแล้ว' : ''}</div>
      <div class="pre">${esc(l.text)}</div></div><div class="row acts">${btn('log-edit', l.id, 'แก้ไข')}</div></li>`;
  }
  const sortLogs = a => a.slice().sort((x, y) => (y.at + y.createdAt).localeCompare(x.at + x.createdAt));
  const jobPick = sel => `<label>เป็นเรื่องเดียวกับงาน<select name="jobId">${jobOpts(sel)}</select></label>`;
  const quick = (jobId, docId) => `<form class="quick" data-form="quick"><label>จดเหตุการณ์ (ลงวันเวลาปัจจุบันให้เอง)
      <textarea name="text" required placeholder="เช่น โทรตามใบเสนอราคา ร้านแจ้งว่าจะส่งพรุ่งนี้"></textarea></label>
      <div class="row"><select name="type" aria-label="ประเภท">${opts(LOG_TYPES)}</select>${docId ? `<input type="hidden" name="docId" value="${esc(docId)}"><select name="jobId" aria-label="เป็นเรื่องเดียวกับงาน">${jobOpts(job(letter(docId).jobId)?.id)}</select>` : jobId ? `<input type="hidden" name="jobId" value="${esc(jobId)}">` : `<select name="jobId" aria-label="เป็นเรื่องเดียวกับงาน">${jobOpts()}</select>`}<button class="pri">บันทึก</button></div></form>`;

  // ---------- หน้าต่างๆ ----------
  function vToday() {
    const now = new Date(), open = live('reminders').filter(r => !r.doneAt).sort(C.byDue);
    const waiting = live('jobs').filter(j => j.status === 'รอผู้อื่น');
    return `<div class="head"><div><h1>เตือนความจำ</h1><div class="mute">${C.fmtDate(C.ymd(now))}</div></div>${btn('rem-new', '', 'เพิ่มเตือนความจำ', 'pri')}</div>
      ${quick()}
      ${BUCKETS.map(([k, t]) => { const L = open.filter(r => C.bucket(r, now) === k); return L.length ? `<h2 class="${k}">${t} (${L.length})</h2><ul class="list">${L.map(r => remItem(r, true)).join('')}</ul>` : ''; }).join('') || '<p class="empty">ยังไม่มีเรื่องที่ต้องเตือน เพิ่มวันครบกำหนดส่งของ วันสิ้นสุดสัญญา หรือวันคืนหลักประกันไว้ได้</p>'}
      ${waiting.length ? `<h2>งานที่รอผู้อื่น</h2><ul class="list">${waiting.map(j => `<li><div class="grow">${jobLink(j.id)}<div class="mute">${j.waiting ? 'รอ: ' + esc(j.waiting) : 'ไม่ได้ระบุว่ารอใคร'}${j.statusAt ? ` · รอมา ${C.daysBetween(j.statusAt.slice(0, 10), C.ymd(now))} วัน` : ''}</div></div></li>`).join('')}</ul>` : ''}`;
  }
  // ---------- ทะเบียนหนังสือ ----------
  let dq = '', dt = 'in';
  const since = l => { const m = last(l); return C.heldText(m.at, nowAt(), holidays()); };
  function age(l) { // เกิน 3 วันทำการเป็นสีเหลือง เกิน 7 เป็นสีแดง
    const m = last(l); if (m.kind !== 'in') return '';
    const n = C.workdaysBetween(m.at.slice(0, 10), C.ymd(new Date()), holidays());
    return n >= 7 ? 'overdue' : n >= 3 ? 'soon' : '';
  }
  const place = l => { const m = last(l); return m.kind === 'in' ? `อยู่กับเรา ${since(l)}` : m.kind === 'out' ? `อยู่ที่ ${m.who} ${since(l)}` : 'ปิดเรื่องแล้ว'; };
  // หน้าจอไม่บอกระยะเวลา ใช้แค่สีของชื่อเรื่องเตือนเรื่องที่ค้างนาน (ตัวเลขเต็มอยู่ในไฟล์ CSV)
  const whereNow = l => { const m = last(l); return m.kind === 'out' ? `อยู่ที่ ${m.who}` : m.kind === 'close' ? 'ปิดเรื่องแล้ว' : ''; };
  const urgent = l => l.urgency && l.urgency !== 'ปกติ' ? ` <span class="tag hot">${esc(l.urgency)}</span>` : '';
  // เรื่องเดินผ่านใครมาบ้าง เช่น หัวหน้าฝ่าย › เรา › ผอ.
  function route(l) {
    const r = [];
    for (const m of l.moves) if (m.kind !== 'close') for (const n of m.kind === 'in' ? [m.who, 'เรา'] : [m.who]) if (n && n !== r[r.length - 1]) r.push(n);
    return (r.length > 4 ? ['…', ...r.slice(-4)] : r).join(' › ');
  }
  function letterItem(l, full) { // full: ในหน้างาน มีปุ่มครบเหมือนหน้าหนังสือ
    const m = last(l), k = m.kind;
    return `<li><div class="no"><span class="lbl">เลขรับ</span>${esc(l.regNo || '–').replace(/\//g, '/<wbr>')}</div>
      <div><span class="${age(l)}">${docLink(l.id)}</span>${urgent(l)}<div class="mute">${[l.docNo, l.from && 'จาก ' + l.from].filter(Boolean).map(esc).join(' · ')}</div>${l.moves.length > 1 || l.moves[0].who ? `<div class="mute">${esc(route(l))}</div>` : ''}</div>
      <div class="st">${whereNow(l) ? `<span>${esc(whereNow(l))}</span>` : ''}${k === 'in' ? '' : `<span>${k === 'out' ? 'ส่ง' : 'ปิด'} ${C.fmtAt(m.at)}</span>`}</div>
      <div class="go${full ? ' full' : ''}">${full ? moveBtns(l) : k === 'in' ? btn('let-send', l.id, 'เสนอ / ส่ง', '') : k === 'out' ? btn('let-recv', l.id, 'รับกลับ', '') : ''}</div></li>`;
  }
  const byAge = (a, b) => last(a).at.localeCompare(last(b).at);
  function filteredLetters() {
    const q = dq.toLowerCase();
    return live('letters').filter(l => (dt === 'all' || last(l).kind === dt) && [l.title, l.docNo, l.regNo, l.from, l.note, job(l.jobId)?.name, ...l.moves.flatMap(m => [m.who, m.note])].join(' ').toLowerCase().includes(q))
      .sort(dt === 'in' || dt === 'out' ? byAge : (a, b) => byAge(b, a));
  }
  const docRows = () => { const L = filteredLetters(); return L.length ? `<ul class="list reg">${L.map(l => letterItem(l)).join('')}</ul>` : `<p class="empty">${dq ? 'ไม่พบหนังสือที่ค้นหา' : live('letters').length ? 'ไม่มีหนังสือในกลุ่มนี้' : 'ยังไม่มีหนังสือ เริ่มจากกด "ลงรับหนังสือ"'}</p>`; };
  const REGHEAD = '<div class="reghead" aria-hidden="true"><span>เลขรับ</span><span>เรื่อง</span><span>สถานะ</span><span></span></div>';
  function vDocs() {
    const now = new Date(), n = k => live('letters').filter(l => k === 'all' || last(l).kind === k).length;
    const due = live('reminders').filter(r => !r.doneAt && ['overdue', 'today'].includes(C.bucket(r, now))).sort(C.byDue);
    const has = db.letters.length + db.jobs.length + db.logs.length + db.reminders.length;
    const old = !online && has && (!db.lastBackup || Date.now() - new Date(db.lastBackup) > 7 * 864e5);
    return `<div class="head"><div><h1>ทะเบียนหนังสือ</h1><div class="mute">${C.fmtDate(C.ymd(now))}</div></div>${btn('let-new', '', 'ลงรับหนังสือ', 'pri')}</div>
      ${old ? `<p class="note">${db.lastBackup ? 'ไม่ได้สำรองข้อมูลมาเกิน 7 วันแล้ว' : 'ยังไม่เคยสำรองข้อมูล'} <a href="#data">ไปสำรองข้อมูล</a></p>` : ''}
      <div class="segs filters" role="group" aria-label="กรองสถานะ">${[['in', 'อยู่กับเรา'], ['out', 'ส่งไปแล้ว'], ['close', 'ปิดแล้ว'], ['all', 'ทั้งหมด']].map(([k, t]) => `<button type="button" class="seg" data-act="let-tab" data-id="${k}" aria-pressed="${dt === k}"><b>${n(k)}</b>${t}</button>`).join('')}</div>
      <input class="filters" type="search" data-q="docs" value="${esc(dq)}" placeholder="ค้นหาเรื่อง เลขรับ เลขที่ หรือชื่อผู้รับ" aria-label="ค้นหาหนังสือ">
      ${REGHEAD}<div id="rows">${docRows()}</div>
      ${due.length ? `<h2>ต้องทำวันนี้ (${due.length})</h2><ul class="list">${due.slice(0, 5).map(r => remItem(r, true)).join('')}</ul>${due.length > 5 ? '<p class="under"><a href="#today">ดูทั้งหมด</a></p>' : ''}` : ''}
      <div class="row filters" style="justify-content:center;margin-top:28px"><a href="#people">รายชื่อผู้รับ</a>${canDownload() && live('letters').length ? btn('let-csv', '', 'ส่งออกทะเบียนเป็น Excel (CSV)', '') : ''}</div>`;
  }
  const moveText = m => m.kind === 'in' ? (m.who ? `รับจาก ${m.who}` : 'ตั้งเรื่องเอง') : m.kind === 'out' ? `ส่งถึง ${m.who}${m.action ? ' ' + m.action : ''}` : 'ปิดเรื่อง';
  // งานกับหนังสือที่ผูกกันคือเรื่องเดียวกัน: บันทึก เตือนความจำ เอกสาร และสถานะ เห็นและทำได้จากทั้งสองหน้า
  // ข้อมูลเก็บที่เดียว ไม่ได้คัดลอก เลิกผูกเมื่อไรของใครก็กลับไปอยู่กับเรื่องนั้น
  function matter(j, l) {
    const letters = j ? live('letters').filter(x => x.jobId === j.id).sort((a, b) => a.moves[0].at.localeCompare(b.moves[0].at)) : [];
    const of = x => (!!l && x.docId === l.id) || (!!j && jobOf(x, letter(x.docId))?.id === j.id);
    // เส้นทางในหน้างาน: เฉพาะขั้นที่เป็นเรื่องเดียวกับงานนี้ รวมขั้นจากหนังสือที่ผูกไว้กับงานอื่นด้วย
    const paths = l ? [l] : live('letters').map(x => ({ ...x, moves: x.moves.filter(m => jobOf(m, x)?.id === j.id) })).filter(x => x.moves.length);
    return { letters, paths, logs: live('logs').filter(of), rem: live('reminders').filter(of).sort((a, b) => !!a.doneAt - !!b.doneAt || C.byDue(a, b)) };
  }
  const moveBtns = l => { const k = last(l).kind, id = l.id; return k === 'in' ? btn('let-send', id, 'เสนอ / ส่ง', 'pri') + btn('let-close', id, 'ปิดเรื่อง', '') : k === 'out' ? btn('let-recv', id, 'รับกลับ', 'pri') + btn('let-send', id, 'ส่งต่อไปที่อื่น', '') + btn('let-close', id, 'ปิดเรื่อง', '') : btn('let-recv', id, 'เปิดเรื่องอีกครั้ง', ''); };
  const tagText = (x, l, here) => { const j = jobOf(x, l); return j && j.id !== here ? 'งาน: ' + j.name : ''; }; // บอกเฉพาะเมื่อต่างจากงานของหน้านี้
  const vRems = (rem, act, id, here) => `<h2>เตือนความจำ</h2>${rem.length ? `<ul class="list">${rem.map(r => remItem(r, false, tagText(r, letter(r.docId), here))).join('')}</ul>` : '<p class="empty">ยังไม่มีวันครบกำหนดของเรื่องนี้</p>'}<p class="under">${btn(act, id, 'เพิ่มเตือนความจำ', '')}</p>`;
  const vChecks = j => `<h2>รายการเอกสาร</h2>
      ${docs(j).length ? `<ul class="list">${docs(j).map(c => `<li><input type="checkbox" data-act="chk" data-id="${esc(c.id)}" data-job="${esc(j.id)}" aria-label="${esc(c.text)}"${c.doneAt ? ' checked' : ''}><div class="grow"><span class="${c.doneAt ? 'done' : ''}">${esc(c.text)}</span>${c.doneAt ? `<div class="mute">${C.fmtAt(c.doneAt)}</div>` : ''}</div><button type="button" class="link" data-act="chk-del" data-id="${esc(c.id)}" data-job="${esc(j.id)}" aria-label="ลบ ${esc(c.text)}">ลบ</button></li>`).join('')}</ul>` : `<p class="empty">ยังไม่มีรายการ ${btn('chk-start', j.id, 'ใส่รายการตั้งต้น', '')}</p>`}
      <form class="row filters" data-form="chk" data-job="${esc(j.id)}" style="margin-top:8px"><input name="text" required placeholder="เพิ่มเอกสารที่ต้องมี" aria-label="เพิ่มเอกสาร" style="flex:1;width:auto"><button>เพิ่ม</button></form>`;
  const statusText = j => j.status + (j.status === 'รอผู้อื่น' && j.waiting ? ` (${j.waiting})` : '');
  function vTimeline(letters, logs, here, open) {
    const many = letters.length > 1 || letters.some(l => (job(l.jobId)?.id || '') !== (here || ''));
    const one = x => {
      const isLog = x.type === 'log', [cls, dot, title, at, note, act, id] = isLog
        ? ['log', '', '', x.log.at, x.log.text, 'log-edit', x.log.id]
        : [x.move.kind, x.no, moveText(x.move), x.move.at, x.move.note, 'move-edit', x.move.id];
      const l = letter(isLog ? x.log.docId : x.move.doc);
      const tag = [isLog ? (['ทั่วไป', 'อัตโนมัติ'].includes(x.log.type) ? '' : x.log.type) : many ? l.title : '', tagText(isLog ? x.log : x.move, l, here)].filter(Boolean).join(' · ');
      return `<li class="${cls}"><span class="dot" aria-hidden="true">${dot}</span><button type="button" class="ev" title="แตะเพื่อแก้ไข" data-act="${act}" data-id="${esc(id)}" data-job="${esc(isLog ? '' : x.move.doc)}">${title ? `<strong>${esc(title)}</strong>` : ''}<span class="mute"><time>${C.fmtAt(at)}</time>${tag ? ' · ' + esc(tag) : ''}</span>${note ? `<span class="pre">${esc(note)}</span>` : ''}</button></li>`;
    };
    const shown = logs.filter(g => !(g.type === 'อัตโนมัติ' && g.text === 'เพิ่มงานนี้'));
    return `<h2>เส้นเวลา</h2><div class="sides" aria-hidden="true"><span>เรา</span><span>ผู้อื่น</span></div>
      <ol class="tl">${C.timeline(C.mergeMoves(letters), shown, nowAt()).map(one).join('')}${!open ? '' : '<li class="nowli"><span class="dot" aria-hidden="true"></span><div class="ev mute">ตอนนี้</div></li>'}</ol>`;
  }
  function vDoc(id) {
    const l = letter(id);
    if (!l) return '<h1>ไม่พบหนังสือนี้</h1><p><a href="#docs">กลับไปทะเบียนหนังสือ</a></p>';
    const got = l.moves[0].at, j = job(l.jobId), { logs, rem } = matter(j, l);
    const info = [['เลขที่หนังสือ', l.docNo], ['ลงวันที่', l.docDate && C.fmtDate(l.docDate)], ['จาก', l.from], ['หมายเหตุ', l.note]].filter(x => x[1]);
    const stamp = `<div class="stamp"><b>${l.moves[0].who ? 'รับหนังสือ' : 'ตั้งเรื่อง'}</b><dl><dt>เลขรับ</dt><dd>${esc(l.regNo) || '&nbsp;'}</dd><dt>วันที่</dt><dd>${C.fmtDate(got.slice(0, 10))}</dd><dt>เวลา</dt><dd>${esc(got.slice(11))} น.</dd></dl></div>`;
    return `<p class="back"><a href="#docs">ทะเบียนหนังสือ</a></p><div class="head"><h1>${esc(l.title)}${urgent(l)}</h1>${btn('let-edit', id, 'แก้ไขข้อมูลหนังสือ', 'link')}</div>
      <div class="sheet"><dl>${info.map(([a, b]) => `<dt>${a}</dt><dd class="pre">${esc(b)}</dd>`).join('')}<dt>งาน</dt><dd>${j ? `${jobLink(j.id)} ${btn('let-link', id, 'เปลี่ยน')}` : btn('let-link', id, 'ผูกกับงาน', '')}</dd>${j ? `<dt>สถานะงาน</dt><dd>${esc(statusText(j))} ${btn('job-edit', j.id, 'แก้ไขงาน')}</dd>` : ''}</dl>${stamp}</div>
      <div class="now"><div class="row">${moveBtns(l)}</div></div>
      ${vTimeline([l], logs, j?.id, last(l).kind !== 'close')}
      <h2>จดงานของเรื่องนี้</h2>${quick('', id)}
      ${vRems(rem, 'rem-doc', id, j?.id)}
      ${j ? vChecks(j) : ''}`;
  }
  const people = () => db.people.slice().sort((a, b) => (a.order || 0) - (b.order || 0) || a.id.localeCompare(b.id));
  const pname = p => p.role ? `${p.name} (${p.role})` : p.name;
  function vPeople() {
    const L = people();
    return `<p class="back"><a href="#docs">ทะเบียนหนังสือ</a></p><div class="head"><h1>รายชื่อผู้รับ</h1></div><p>ผู้บังคับบัญชาหรือคนที่คุณส่งหนังสือให้บ่อย คนบนสุดจะถูกเลือกไว้ก่อนตอนส่ง</p>
      <form class="quick" data-form="person"><div class="row"><label>ชื่อ<input name="text" required placeholder="เช่น ผอ.สมชาย"></label><label>ตำแหน่ง<input name="role" placeholder="เช่น ผู้อำนวยการกอง"></label><button class="pri" style="align-self:end">เพิ่ม</button></div></form>
      ${L.length ? `<ul class="list">${L.map((p, i) => `<li><div class="grow">${esc(p.name)}<div class="mute">${esc(p.role)}</div></div><div class="row acts">${i ? btn('per-up', p.id, 'เลื่อนขึ้น') : ''}${btn('per-edit', p.id, 'แก้ไข')}</div></li>`).join('')}</ul>` : '<p class="empty">ยังไม่มีรายชื่อ</p>'}
      <p class="mute">แก้ไขหรือลบชื่อแล้ว ประวัติการส่งเดิมจะยังคงชื่อเดิม</p>`;
  }

  let jq = '', lq = '', lt = '';
  function jobRows() {
    const q = jq.toLowerCase();
    const L = live('jobs').filter(j => [j.name, j.docNo, j.vendor, j.note].join(' ').toLowerCase().includes(q))
      .sort((a, b) => (a.status === 'เสร็จแล้ว') - (b.status === 'เสร็จแล้ว') || b.createdAt.localeCompare(a.createdAt));
    if (!L.length) return `<p class="empty">${live('jobs').length ? 'ไม่พบงานที่ค้นหา' : 'ยังไม่มีงาน เริ่มจากกด "เพิ่มงาน"'}</p>`;
    return `<ul class="list">${L.map(j => {
      const n = live('reminders').filter(r => r.jobId === j.id && !r.doneAt).sort(C.byDue)[0];
      const all = docs(j), d = all.filter(c => c.doneAt).length;
      return `<li><div class="grow">${jobLink(j.id)}<div class="mute">${[j.docNo, j.vendor, all.length ? `เอกสาร ${d}/${all.length}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
        ${n ? `<div class="mute">${esc(n.title)} <span class="when ${C.bucket(n, new Date())}">${C.countdown(n, new Date())}</span></div>` : ''}</div><span class="tag">${esc(j.status)}</span></li>`;
    }).join('')}</ul>`;
  }
  const vJobs = () => `<div class="head"><h1>งานพัสดุ</h1>${btn('job-new', '', 'เพิ่มงาน', 'pri')}</div>
    <input class="filters" type="search" data-q="jobs" value="${esc(jq)}" placeholder="ค้นหาชื่องาน เลขที่หนังสือ หรือผู้ขาย" aria-label="ค้นหางาน"><br><div id="rows">${jobRows()}</div>`;

  const freeLetters = () => live('letters').filter(l => !job(l.jobId)).sort((a, b) => byAge(b, a)); // ยังไม่ผูกกับงานไหน
  function vJob(id) {
    const j = job(id);
    if (!j) return '<h1>ไม่พบงานนี้</h1><p><a href="#jobs">กลับไปหน้างาน</a></p>';
    const { letters, paths, logs, rem } = matter(j);
    const info = [['สถานะ', statusText(j)], ['เลขที่หนังสือ', j.docNo], ['วิธี', j.method], ['วงเงิน', j.budget ? Number(j.budget).toLocaleString('th-TH') + ' บาท' : ''], ['ผู้ขาย/ผู้รับจ้าง', j.vendor], ['ติดต่อ', j.contact], ['หมายเหตุ', j.note]].filter(x => x[1]);
    return `<p class="back"><a href="#jobs">งานทั้งหมด</a></p><div class="head"><h1>${esc(j.name)}</h1><div class="row">${btn('job-edit', id, 'แก้ไขงาน', '')}${online ? '' : btn('print', '', 'พิมพ์', '')}</div></div>
      <dl>${info.map(([k, v]) => `<dt>${k}</dt><dd class="pre">${esc(v)}</dd>`).join('')}</dl>
      <h2>หนังสือของงานนี้</h2>${letters.length ? `${REGHEAD}<ul class="list reg">${letters.map(l => letterItem(l, true)).join('')}</ul>` : '<p class="empty">ยังไม่มีหนังสือที่ผูกกับงานนี้</p>'}
      <div class="row under mid">${btn('job-let', id, 'ลงรับหนังสือของงานนี้', '')}${freeLetters().length ? btn('job-pick', id, 'เลือกหนังสือที่มีอยู่', '') : ''}</div>
      ${paths.length ? vTimeline(paths, logs, id, !letters.length || letters.some(l => last(l).kind !== 'close')) : ''}
      <h2>${paths.length ? 'จดงานของเรื่องนี้' : 'บันทึกเหตุการณ์'}</h2>${quick(id)}
      ${!paths.length && logs.length ? `<ul class="list">${sortLogs(logs).map(l => logItem(l)).join('')}</ul>` : ''}
      ${vRems(rem, 'rem-new', id, id)}
      ${vChecks(j)}`;
  }
  const ownerName = x => (letter(x.docId)?.title || job(x.jobId)?.name || '');
  const plainLogs = () => live('logs').filter(l => !l.docId); // ของหนังสืออยู่ในเส้นเวลาของเรื่องนั้น ไม่ปนที่นี่
  function filteredLogs() {
    const q = lq.toLowerCase();
    return sortLogs(plainLogs().filter(l => (!lt || l.type === lt) && (l.text + ' ' + ownerName(l)).toLowerCase().includes(q)));
  }
  const logRows = () => { const L = filteredLogs(); return L.length ? `<ul class="list">${L.map(l => logItem(l, true)).join('')}</ul>` : `<p class="empty">${plainLogs().length ? 'ไม่พบบันทึกที่ค้นหา' : 'ยังไม่มีบันทึก'}</p>`; };
  const vLog = () => `<div class="head"><h1>บันทึกเหตุการณ์</h1>${canDownload() ? btn('csv', '', 'ส่งออกเป็น Excel (CSV)', '') : ''}</div>${quick()}
    <div class="two filters" style="margin:16px 0"><input type="search" data-q="logs" value="${esc(lq)}" placeholder="ค้นหาบันทึก" aria-label="ค้นหาบันทึก"><select data-q="type" aria-label="กรองประเภท">${opts([['', 'ทุกประเภท'], ...LOG_TYPES, 'อัตโนมัติ'], lt)}</select></div><div id="rows">${logRows()}</div>`;
  function trashed() {
    const L = [];
    for (const j of db.jobs) {
      if (j.deletedAt) L.push(['job', j, 'งาน', j.name, `รวมบันทึก ${db.logs.filter(l => l.jobId === j.id && !l.docId && !l.deletedAt).length} และเตือนความจำ ${db.reminders.filter(r => r.jobId === j.id && !r.docId && !r.deletedAt).length} รายการ`]);
      else for (const c of j.checklist) if (c.deletedAt) L.push(['chk', c, 'เอกสาร', c.text, 'งาน: ' + j.name, j.id]);
    }
    for (const l of db.letters) if (l.deletedAt) L.push(['let', l, 'หนังสือ', l.title, [l.regNo && 'เลขรับ ' + l.regNo, l.docNo, `เส้นทาง ${l.moves.length} ขั้น`].filter(Boolean).join(' · ')]);
    const dead = deadIds(), gone = x => hidden(x, dead), of = x => letter(x.docId) ? 'หนังสือ: ' + letter(x.docId).title : job(x.jobId) ? 'งาน: ' + job(x.jobId).name : '';
    for (const r of db.reminders) if (r.deletedAt && !gone(r)) L.push(['rem', r, 'เตือนความจำ', r.title, ['กำหนด ' + C.fmtDue(r), of(r)].filter(Boolean).join(' · ')]);
    for (const l of db.logs) if (l.deletedAt && !gone(l)) L.push(['log', l, 'บันทึก', l.text, [C.fmtAt(l.at), of(l)].filter(Boolean).join(' · ')]);
    return L.sort((a, b) => b[1].deletedAt.localeCompare(a[1].deletedAt));
  }
  const when = iso => { const d = new Date(iso); return C.fmtAt(`${C.ymd(d)}T${C.hm(d)}`); };
  function vTrash() {
    const L = trashed();
    return `<p class="back"><a href="#data">ข้อมูล</a></p><div class="head"><h1>ถังขยะ</h1>${L.length ? btn('trash-empty', '', 'ล้างถังขยะ', 'danger') : ''}</div>
      <p>ของที่ลบจะอยู่ที่นี่จนกว่าคุณจะลบถาวร</p>
      ${L.length ? `<ul class="list">${L.map(([k, x, kind, title, info, jid]) => `<li><div class="grow"><span class="tag">${kind}</span> <span class="pre">${esc(title)}</span><div class="mute">${esc(info)}</div><div class="mute">ลบเมื่อ ${when(x.deletedAt)}</div></div>
        <div class="row acts">${[['trash-back', 'กู้คืน', ''], ['trash-purge', 'ลบถาวร', 'link danger']].map(([a, t, c]) => `<button type="button" class="${c}" data-act="${a}" data-id="${esc(x.id)}" data-kind="${k}" data-job="${esc(jid || '')}">${t}</button>`).join('')}</div></li>`).join('')}</ul>` : '<p class="empty">ถังขยะว่าง</p>'}`;
  }
  function vHolidays() {
    const L = db.holidays.slice().sort((a, b) => b.id.localeCompare(a.id)), y = new Date().getFullYear();
    const years = [...new Set(L.map(h => h.id.slice(0, 4)))];
    return `<p class="back"><a href="#data">ข้อมูล</a></p><div class="head"><h1>วันหยุดราชการ</h1></div>
      <p>ใช้ตอนนับวันทำการ โดยข้ามเสาร์-อาทิตย์ให้อยู่แล้ว กรุณาใส่ตามประกาศของแต่ละปี</p>
      <form class="quick" data-form="hol"><div class="row"><label>วันที่<input name="date" type="date" required></label><label>ชื่อวันหยุด<input name="text" required placeholder="เช่น วันหยุดชดเชย"></label><button class="pri" style="align-self:end">เพิ่ม</button></div></form>
      <h2>เติมวันหยุดที่ตรงวันเดิมทุกปี</h2><div class="row">${[y, y + 1].map(n => btn('hol-fix', String(n), `เติมปี ${n + 543}`, '')).join('')}</div>
      <p class="mute">ไม่รวมวันมาฆบูชา วิสาขบูชา อาสาฬหบูชา เข้าพรรษา พืชมงคล วันหยุดชดเชย และวันหยุดพิเศษ ต้องเพิ่มเอง และควรเทียบกับประกาศอีกครั้ง</p>
      ${years.map(n => `<h2>ปี ${Number(n) + 543}</h2><ul class="list">${L.filter(h => h.id.startsWith(n)).reverse().map(h => `<li><div class="grow">${esc(h.name)}<div class="mute">${C.fmtDate(h.id)}</div></div>${btn('hol-del', h.id, 'ลบ')}</li>`).join('')}</ul>`).join('') || '<p class="empty">ยังไม่มีวันหยุด</p>'}`;
  }
  const vData = () => `<div class="head"><h1>ข้อมูล</h1></div>
    <h2>เครื่องมือ</h2><ul class="list"><li><div class="grow"><a href="#holidays">วันหยุดราชการ</a><div class="mute">ใส่ไว้ ${db.holidays.length} วัน ใช้คำนวณวันทำการ</div></div></li>
    <li><div class="grow"><a href="#trash">ถังขยะ</a><div class="mute">${trashed().length} รายการ</div></div></li></ul>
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
  const changed = e => e.tagName !== 'SELECT' || !(e.querySelector('option[selected]') || e.options[0])?.selected; // ตัวเลือกที่ยังไม่ได้แตะให้ตามค่าล่าสุด
  const keep = () => { if (fields().length) drafts[page] = Object.fromEntries(fields().filter(changed).map(e => [fkey(e), e.value])); };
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
    const h = location.hash.slice(1), isDoc = h.startsWith('doc-'), id = isDoc || h.startsWith('job-') ? h.slice(4) : '';
    const name = id ? (isDoc ? 'docs' : 'jobs') : { today: 1, docs: 1, people: 1, jobs: 1, log: 1, data: 1, trash: 1, holidays: 1 }[h] ? h : 'docs';
    const tab = { trash: 'data', holidays: 'data', people: 'docs' }[name] || name;
    const f = document.activeElement?.closest?.('#view [data-act]'), sel = f && `[data-act="${f.dataset.act}"][data-id="${CSS.escape(f.dataset.id || '')}"]`;
    keep(); page = id || name;
    $('#view').innerHTML = WAIT[st.status] ? `<p class="empty">${WAIT[st.status]}</p>` : id ? (isDoc ? vDoc : vJob)(id) : { docs: vDocs, people: vPeople, today: vToday, jobs: vJobs, log: vLog, data: vData, trash: vTrash, holidays: vHolidays }[name]();
    for (const e of fields()) { const v = drafts[page]?.[fkey(e)]; if (v !== undefined) { e.value = v; if (e.selectedIndex === -1) e.selectedIndex = 0; } }
    if (sel) $('#view ' + sel)?.focus({ preventScroll: true });
    document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  }

  // ---------- แบบฟอร์ม ----------
  function openForm(title, body, onSave, onDelete) {
    const f = $('#form');
    f.innerHTML = `<h1 tabindex="-1" autofocus>${title}</h1>${body}<p id="err" class="danger" role="alert"></p><div class="end">${onDelete ? '<button type="button" class="link danger" id="del" style="margin-right:auto">ลบ</button>' : ''}<button type="button" id="cancel">ยกเลิก</button><button class="pri">บันทึก</button></div>`;
    f.onsubmit = e => { e.preventDefault(); const d = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, v.trim()])); const err = onSave(d); if (typeof err === 'string') { $('#err').textContent = err; return; } $('#dlg').close(); };
    $('#cancel').onclick = () => $('#dlg').close();
    if (onDelete) $('#del').onclick = async () => { if (await onDelete()) $('#dlg').close(); };
    $('#dlg').showModal();
    f.querySelector('h1').focus(); // ไม่โฟกัสช่องแรก มือถือจะได้ไม่เด้งตัวเลือกหรือแป้นพิมพ์เอง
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
      if (!await ask(`ลบงาน "${j.name}" พร้อมบันทึกและเตือนความจำของงานนี้? กู้คืนได้จากถังขยะ`)) return false;
      const it = job(id); if (it) trash(it);
      location.hash = '#jobs'; commit('ย้ายงานไปถังขยะแล้ว'); return true;
    }));
  }
  const beHint = f => { const show = () => { $('#be').textContent = f.at.value ? 'ตรงกับ ' + C.fmtAt(f.at.value) : ''; }; f.at.addEventListener('input', show); show(); };
  const names = () => `<datalist id="names">${people().map(p => `<option value="${esc(pname(p))}">`).join('')}</datalist>`;
  // ผูกหนังสือกับงาน: เก็บที่ letter.jobId ที่เดียว หนังสือหนึ่งเรื่องอยู่ได้งานเดียว
  function linkForm(id) {
    const l = letter(id); if (!l) return gone();
    cur = ['link', id]; const now = job(l.jobId), L = jobOpts(l.jobId);
    openForm('ผูกกับงาน', `<p class="mute" style="margin:0">${esc(l.title)}</p>
      <label>งาน<select name="jobId">${now ? L : L.replace('ไม่ผูกกับงาน', 'เลือกงาน…')}<option value="new">สร้างงานใหม่…</option></select></label>
      <div id="newjob"><label>ชื่องานใหม่<input name="name" value="${esc(l.title)}"></label></div>`,
    d => {
      const l = letter(id); if (!l) return gone();
      if (d.jobId === 'new') {
        if (!d.name) return 'กรุณาใส่ชื่องาน';
        const n = { id: uid(), createdAt: new Date().toISOString(), statusAt: nowAt(), checklist: [], name: d.name, status: STATUS[0], docNo: l.docNo || '' };
        db.jobs.push(n); addLog(n.id, 'เพิ่มงานนี้'); l.jobId = n.id; return void commit('สร้างงานและผูกแล้ว');
      }
      if (d.jobId && !job(d.jobId)) return 'งานนี้ถูกลบไปแล้ว กรุณาเลือกงานอื่น';
      if (!d.jobId && !now) return 'กรุณาเลือกงาน';
      l.jobId = d.jobId || null; commit(d.jobId ? 'ผูกกับงานแล้ว' : 'เลิกผูกกับงานแล้ว');
    });
    const s = $('#form').elements.jobId, t = () => { $('#newjob').hidden = s.value !== 'new'; };
    if (!live('jobs').length) s.value = 'new';
    s.oninput = t; t();
  }
  function pickForm(id) {
    const j = job(id); if (!j) return gone();
    cur = ['pick', id];
    openForm('เลือกหนังสือที่มีอยู่', `<p class="mute" style="margin:0">งาน: ${esc(j.name)}</p>
      <label>หนังสือที่ยังไม่ผูกกับงาน<select name="letter">${opts([['', 'เลือกหนังสือ…'], ...freeLetters().map(l => [l.id, l.regNo ? `${l.title} (เลขรับ ${l.regNo})` : l.title])])}</select></label>`,
    d => {
      if (!d.letter) return 'กรุณาเลือกหนังสือ';
      const l = letter(d.letter); if (!l || !job(id)) return gone();
      l.jobId = id; commit('ผูกหนังสือแล้ว');
    });
  }
  function letterForm(l, jobId) {
    const id = l && l.id; cur = ['let', id, jobId];
    const v = l || { jobId };
    openForm(l ? 'แก้ไขหนังสือ' : 'ลงรับหนังสือ', `<label>เรื่อง<input name="title" required value="${esc(v.title)}" placeholder="เช่น ขออนุมัติจัดซื้อวัสดุสำนักงาน"></label>
      ${l ? '' : `<div class="two"><label>วันเวลาที่ได้รับ<input name="at" type="datetime-local" required value="${nowAt()}"></label><label>รับจากใคร / ใครแทงมา<input name="who" list="names" placeholder="ว่างไว้ถ้าตั้งเรื่องเอง"></label></div>${names()}<div id="be" class="mute"></div>
      <label>คำสั่งการ / เกษียนที่แทงมา<textarea name="mnote"></textarea></label>`}
      <div class="two"><label>เลขรับ (ของสารบรรณหน่วยงาน)<input name="regNo" value="${esc(v.regNo)}" placeholder="เช่น 1234/2569" autocomplete="off"></label><label>ความเร่งด่วน<select name="urgency">${opts(URGENCY, v.urgency)}</select></label>
      <label>เลขที่หนังสือ<input name="docNo" value="${esc(v.docNo)}"></label><label>ลงวันที่<input name="docDate" type="date" value="${esc(v.docDate)}"></label></div>
      <label>หน่วยงานเจ้าของหนังสือ<input name="from" value="${esc(v.from)}"></label>${jobPick(v.jobId)}
      <label>หมายเหตุ<textarea name="note">${esc(v.note)}</textarea></label>`,
    d => {
      const { at, who, mnote, ...x } = d; x.jobId = x.jobId || null;
      if (id) { const l = letter(id); if (!l) return gone(); Object.assign(l, x); commit('บันทึกแล้ว'); return; }
      const moves = [{ id: uid(), kind: 'in', createdAt: new Date().toISOString(), who, at: at.slice(0, 16), note: mnote }], bad = C.checkMoves(moves, nowAt());
      if (bad) return bad;
      const n = { id: uid(), createdAt: new Date().toISOString(), ...x, moves }; db.letters.push(n);
      store.save(db).then(ok => ok && toast('รับหนังสือแล้ว')); location.hash = '#doc-' + n.id;
    }, id && (async () => {
      if (!await ask(`ลบหนังสือ "${l.title}" พร้อมบันทึกและเตือนความจำของเรื่องนี้? กู้คืนได้จากถังขยะ`)) return false;
      const it = letter(id); if (it) trash(it); location.hash = '#docs'; commit('ย้ายหนังสือไปถังขยะแล้ว'); return true;
    }));
    if (!l) beHint($('#form'));
  }
  function moveForm(id, kind, mid) {
    const l = letter(id), m = mid && l.moves.find(x => x.id === mid); if (mid && !m) return gone();
    kind = m ? m.kind : kind; cur = ['move', id, kind, mid];
    const P = people(), prev = last(l), out = kind === 'out', v = m || { at: nowAt(), who: kind === 'in' && prev.kind === 'out' ? prev.who : '', action: ACTIONS[0] };
    const title = m ? 'แก้ไขขั้นตอน' : out ? 'เสนอ / ส่งหนังสือ' : kind === 'close' ? 'ปิดเรื่อง' : 'รับหนังสือกลับ';
    openForm(title, `<p class="mute" style="margin:0">${esc(l.title)}</p>
      ${out && !m ? `<label>ส่งถึง<select name="person">${opts([...P.map(p => [p.id, pname(p)]), ['other', 'พิมพ์ชื่ออื่น…']], P[0]?.id || 'other')}</select></label>
        <div id="other"><label>ชื่อผู้รับ<input name="who"></label><label class="check"><input type="checkbox" name="keep" checked> เก็บชื่อนี้ไว้ในรายชื่อ</label></div>`
        : kind === 'close' ? '' : `<label>${out ? 'ส่งถึง' : 'รับจากใคร'}<input name="who" list="names" value="${esc(v.who)}"${out ? ' required' : ''}></label>${names()}`}
      ${out ? `<label>เพื่อ<select name="action">${opts(ACTIONS.includes(v.action) ? ACTIONS : [v.action || '', ...ACTIONS], v.action)}</select></label>` : ''}
      <label>วันเวลา${out ? 'ที่เสนอ / ส่ง' : kind === 'close' ? 'ที่ปิดเรื่อง' : 'ที่ได้รับ'}<input name="at" type="datetime-local" required value="${v.at}"></label><div id="be" class="mute"></div>
      <label>${kind === 'in' ? 'คำสั่งการ / เกษียน' : 'หมายเหตุ'}<textarea name="note">${esc(v.note)}</textarea></label>${jobPick(jobOf(v, l)?.id)}`,
    d => {
      const l = letter(id); if (!l) return gone();
      const x = { at: d.at.slice(0, 16), note: d.note, who: d.who || '', jobId: tagFor(l, d.jobId) }; if (out) x.action = d.action;
      const p = out && !m && db.people.find(p => p.id === d.person);
      if (p) x.who = pname(p); else if (out && !x.who) return 'กรุณาใส่ชื่อผู้รับ';
      const moves = m ? l.moves.map(y => y.id === mid ? { ...y, ...x } : y) : [...l.moves, { id: uid(), kind, createdAt: new Date().toISOString(), ...x }];
      const bad = C.checkMoves(moves, nowAt()); if (bad) return bad;
      l.moves = moves;
      if (out && !m && !p && d.keep && !db.people.some(q => pname(q) === x.who)) addPerson(x.who, '');
      commit(m ? 'แก้ไขแล้ว' : out ? `บันทึกว่าส่งถึง ${x.who} แล้ว` : kind === 'close' ? 'ปิดเรื่องแล้ว' : 'รับหนังสือแล้ว');
    }, m && l.moves.length > 1 && last(l).id === mid && (async () => { // ลบได้เฉพาะขั้นล่าสุด เส้นทางจะได้ไม่ขาดตอน
      if (!await ask('ลบขั้นตอนล่าสุดนี้? หนังสือจะกลับไปอยู่ขั้นก่อนหน้า และกู้คืนขั้นนี้ไม่ได้')) return false;
      const l = letter(id); if (!l || l.moves.length < 2 || last(l).id !== mid) { gone(); return true; }
      l.moves = l.moves.slice(0, -1); commit('ลบขั้นตอนแล้ว'); return true;
    }));
    const f = $('#form'); beHint(f);
    if (f.elements.person) { const t = () => { $('#other').hidden = f.elements.person.value !== 'other'; }; f.elements.person.oninput = t; t(); }
  }
  const addPerson = (name, role) => db.people.push({ id: uid(), name, role, order: Math.max(0, ...db.people.map(p => p.order || 0)) + 1 });
  function personForm(p) {
    const id = p.id; cur = ['per', id];
    openForm('แก้ไขรายชื่อ', `<label>ชื่อ<input name="name" required value="${esc(p.name)}"></label><label>ตำแหน่ง<input name="role" value="${esc(p.role)}"></label>`,
      d => { const p = find('people', id); if (!p) return gone(); Object.assign(p, d); commit('บันทึกแล้ว'); },
      async () => { if (!await ask(`ลบ "${p.name}" ออกจากรายชื่อ? ประวัติการส่งเดิมไม่หาย`)) return false; db.people = db.people.filter(x => x.id !== id); commit('ลบแล้ว'); return true; });
  }
  function remForm(r, jobId, docId) {
    const id = r && r.id; cur = ['rem', id, jobId, docId]; docId = r ? r.docId : docId;
    const v = r || { date: C.ymd(new Date()), jobId, lead: 0 };
    openForm(r ? 'แก้ไขเตือนความจำ' : 'เพิ่มเตือนความจำ', `<label>เรื่องที่ต้องทำ<input name="title" required value="${esc(v.title)}" placeholder="เช่น ครบกำหนดส่งมอบงาน"></label>
      <div class="two"><label>วันที่<input name="date" type="date" required value="${v.date}"></label><label>เวลา (ไม่ใส่ก็ได้)<input name="time" type="time" value="${esc(v.time)}"></label></div>
      <div id="be" class="mute"></div>
      <details><summary>คำนวณวันครบกำหนด</summary><div class="two"><label>นับจากวันที่<input id="from" type="date" value="${C.ymd(new Date())}"></label><label>บวกอีกกี่วัน<input id="plus" type="number" step="1" min="-3650" max="3650" placeholder="เช่น 30"></label></div>
      <label>นับแบบ<select id="unit"><option value="cal">วันปฏิทิน (นับทุกวัน)</option><option value="work">วันทำการ (ข้ามเสาร์-อาทิตย์และวันหยุด)</option></select></label>
      <div id="how" class="mute" role="status"></div><p class="mute">วันถัดจากวันตั้งต้นเป็นวันที่ 1 กรุณาตรวจกับสัญญาหรือระเบียบอีกครั้ง</p></details>
      <div class="two"><label>ขึ้นเตือนล่วงหน้า<select name="lead">${opts([['0', 'ตามปกติ (7 วัน)'], ['14', '14 วัน'], ['30', '30 วัน'], ['60', '60 วัน']], String(v.lead || 0))}</select></label><label>ทำซ้ำ<select name="repeat">${opts([['', 'ไม่ซ้ำ'], ['monthly', 'ทุกเดือน'], ['yearly', 'ทุกปี']], v.repeat)}</select></label></div>
      ${docId ? `<p class="mute">หนังสือ: ${esc(letter(docId)?.title)}</p>` : ''}${jobPick(jobOf(v, letter(docId))?.id)}`,
    d => {
      const r = id && find('reminders', id); if (id && !r) return gone();
      d.docId = docId || null; d.lead = Number(d.lead); d.jobId = tagFor(letter(docId), d.jobId); d.day = r && r.date === d.date && r.day ? r.day : Number(d.date.slice(8));
      if (r) Object.assign(r, d); else db.reminders.push({ id: uid(), createdAt: new Date().toISOString(), doneAt: null, ...d });
      commit('บันทึกเตือนความจำแล้ว');
    }, id && (async () => { const r = find('reminders', id); if (r) trash(r); commit('ย้ายไปถังขยะแล้ว'); return true; }));
    const f = $('#form'), hol = holidays();
    function show() {
      const s = f.date.value, el = $('#be'); if (!s) { el.textContent = ''; return; }
      el.textContent = 'ตรงกับ ' + C.fmtDate(s);
      if (C.isWorkday(s, hol)) return;
      const n = C.nextWorkday(s, hol), b = document.createElement('button');
      el.append(` ซึ่งเป็นวันหยุด${hol.has(s) ? ` (${hol.get(s)})` : ''} `);
      b.type = 'button'; b.id = 'next'; b.textContent = 'เลื่อนเป็น ' + C.fmtDate(n); b.onclick = () => { f.date.value = n; show(); }; el.append(b);
    }
    function calc() {
      const from = $('#from').value, n = Math.trunc(Number($('#plus').value)), how = $('#how'); how.textContent = '';
      if (!from || !$('#plus').value || Math.abs(n) > 3650) return;
      const work = $('#unit').value === 'work', to = work ? C.addWorkdays(from, n, hol) : C.addDays(from, n);
      f.date.value = to; show(); if (!work) return;
      const [a, b] = from < to ? [from, to] : [to, from];
      const skip = db.holidays.filter(h => h.id > a && h.id < b && ![0, 6].includes(new Date(h.id + 'T00:00').getDay())).sort((x, y) => x.id.localeCompare(y.id));
      const none = []; for (let y = +a.slice(0, 4); y <= +b.slice(0, 4); y++) if (!db.holidays.some(h => h.id.startsWith(y))) none.push(y + 543);
      how.textContent = [skip.length ? 'ข้ามวันหยุด: ' + skip.map(h => `${h.name} (${C.fmtDate(h.id)})`).join(', ') : 'ไม่มีวันหยุดราชการที่ใส่ไว้ในช่วงนี้',
        none.length ? `ยังไม่ได้ใส่วันหยุดปี ${none.join(', ')} ผลอาจคลาดเคลื่อน เพิ่มได้ที่หน้า "ข้อมูล"` : ''].filter(Boolean).join(' · ');
    }
    f.date.oninput = show; $('#from').oninput = $('#plus').oninput = $('#unit').oninput = calc; show();
  }
  function logForm(l) {
    const id = l.id; cur = ['log', id];
    openForm('แก้ไขบันทึก', `<label>วันเวลาที่เกิดเหตุการณ์<input name="at" type="datetime-local" required value="${l.at}"></label><label>ประเภท<select name="type">${opts(LOG_TYPES.includes(l.type) ? LOG_TYPES : [l.type, ...LOG_TYPES], l.type)}</select></label>
      ${l.docId ? `<p class="mute">หนังสือ: ${esc(letter(l.docId)?.title)}</p>` : ''}${jobPick(jobOf(l, letter(l.docId))?.id)}<label>รายละเอียด<textarea name="text" required>${esc(l.text)}</textarea></label>`,
    d => { const l = find('logs', id); if (!l) return gone(); d.at = d.at.slice(0, 16); d.jobId = tagFor(letter(l.docId), d.jobId); Object.assign(l, d, { editedAt: new Date().toISOString() }); commit('แก้ไขแล้ว'); },
    async () => { const l = find('logs', id); if (l) trash(l); commit('ย้ายไปถังขยะแล้ว'); return true; });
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

  const LIST = { job: 'jobs', rem: 'reminders', log: 'logs', let: 'letters', move: 'letters', per: 'people', link: 'letters', pick: 'jobs' };
  const inTrash = (k, id, jid) => (k === 'chk' ? job(jid)?.checklist || [] : db[LIST[k]]).find(x => x.id === id && x.deletedAt);
  function purge(k, id, jid) {
    if (k === 'chk') { const j = job(jid); j.checklist = j.checklist.filter(c => c.id !== id); return; }
    db[LIST[k]] = db[LIST[k]].filter(x => x.id !== id);
    if (k === 'job') for (const n of ['logs', 'reminders']) db[n] = db[n].filter(x => x.docId || x.jobId !== id); // ของหนังสือไม่หายไปกับงาน
    if (k === 'let') for (const n of ['logs', 'reminders']) db[n] = db[n].filter(x => x.docId !== id);
  }
  const acts = {
    'let-new': () => letterForm(), 'let-edit': id => letterForm(letter(id)),
    'let-send': id => moveForm(id, 'out'), 'let-recv': id => moveForm(id, 'in'), 'let-close': id => moveForm(id, 'close'),
    'let-link': id => linkForm(id), 'job-pick': id => pickForm(id), 'job-let': id => letterForm(null, id),
    'let-tab': id => { dt = id; render(); },
    'move-edit': (id, el) => moveForm(el.dataset.job, '', id),
    'let-csv': () => { const now = nowAt(); download(`ทะเบียนหนังสือ-${C.ymd(new Date())}.csv`, C.makeCSV([['เลขรับสารบรรณ', 'เลขที่หนังสือ', 'ลงวันที่', 'เรื่อง', 'จาก', 'ความเร่งด่วน', 'รับครั้งแรก', 'ส่งล่าสุดถึง', 'ส่งล่าสุดเมื่อ', 'สถานะ', 'รวมอยู่กับเรา', 'งาน'], ...filteredLetters().map(l => {
      const o = l.moves.filter(m => m.kind === 'out').pop();
      return [l.regNo, l.docNo, l.docDate && C.fmtDate(l.docDate), l.title, l.from, l.urgency, C.fmtAt(l.moves[0].at), o?.who, o && C.fmtAt(o.at), place(l), C.totalText(l.moves, 'in', now), job(l.jobId)?.name];
    })]), 'text/csv'); },
    'per-edit': id => personForm(find('people', id)),
    'per-up': id => { const L = people(), i = L.findIndex(p => p.id === id); if (i > 0) { [L[i - 1], L[i]] = [L[i], L[i - 1]]; L.forEach((p, n) => { p.order = n + 1; }); commit(); } },
    'rem-doc': id => remForm(null, null, id),
    'job-new': () => jobForm(), 'job-edit': id => jobForm(job(id)),
    'rem-new': id => remForm(null, id), 'rem-edit': id => remForm(find('reminders', id)), 'log-edit': id => logForm(find('logs', id)),
    'rem-done': id => {
      const r = find('reminders', id);
      if (r.doneAt) { r.doneAt = null; addLog(jobOf(r, letter(r.docId))?.id, `ยกเลิกการทำเสร็จ: ${r.title}`, 'อัตโนมัติ', nowAt(), r.docId); return commit(); }
      addLog(jobOf(r, letter(r.docId))?.id, `ทำแล้ว: ${r.title} (กำหนด ${C.fmtDue(r)})`, 'อัตโนมัติ', nowAt(), r.docId);
      if (r.repeat) { r.date = C.nextDue(r); return commit(`บันทึกแล้ว รอบถัดไป ${C.fmtDate(r.date)}`); }
      r.doneAt = nowAt(); commit('ทำแล้ว ลงบันทึกให้เรียบร้อย');
    },
    chk: (id, el) => { const j = job(el.dataset.job), c = j.checklist.find(x => x.id === id); c.doneAt = c.doneAt ? null : nowAt(); addLog(j.id, `${c.doneAt ? 'เอกสารครบ' : 'ยกเลิกเครื่องหมายเอกสาร'}: ${c.text}`); commit(); },
    'chk-del': (id, el) => { trash(job(el.dataset.job).checklist.find(x => x.id === id)); commit('ย้ายไปถังขยะแล้ว'); },
    'trash-back': (id, el) => { const x = inTrash(el.dataset.kind, id, el.dataset.job); if (!x) return gone(); x.deletedAt = null; commit('กู้คืนแล้ว'); },
    'trash-purge': async (id, el) => {
      const { kind, job: jid } = el.dataset;
      if (!await ask('ลบถาวร? หลังจากนี้กู้คืนไม่ได้')) return;
      if (inTrash(kind, id, jid)) purge(kind, id, jid);
      commit('ลบถาวรแล้ว');
    },
    'trash-empty': async () => {
      const L = trashed().map(([k, x, , , , jid]) => [k, x.id, jid]);
      if (!await ask(`ลบถาวรทั้งหมด ${L.length} รายการ? หลังจากนี้กู้คืนไม่ได้`)) return;
      for (const [k, id, jid] of L) if (inTrash(k, id, jid)) purge(k, id, jid);
      commit('ล้างถังขยะแล้ว');
    },
    'hol-fix': y => {
      const have = holidays(), add = C.fixedHolidays(y).filter(h => !have.has(h.id));
      db.holidays.push(...add); commit(add.length ? `เพิ่ม ${add.length} วันแล้ว` : 'มีครบแล้ว');
    },
    'hol-del': id => { db.holidays = db.holidays.filter(h => h.id !== id); commit('ลบวันหยุดแล้ว'); },
    'chk-start': id => { job(id).checklist.push(...STARTER.map(text => ({ id: uid(), text, doneAt: null }))); commit('ใส่รายการตั้งต้นแล้ว ปรับให้ตรงกับงานได้'); },
    print: () => window.print(),
    csv: () => download(`บันทึกพัสดุ-${C.ymd(new Date())}.csv`, C.makeCSV([['วันที่เกิดเหตุการณ์', 'ประเภท', 'งาน', 'รายละเอียด', 'แก้ไขภายหลัง'], ...filteredLogs().map(l => [C.fmtAt(l.at), l.type, ownerName(l), l.text, l.editedAt ? 'ใช่' : ''])]), 'text/csv'),
    ics: () => { const L = live('reminders').filter(r => !r.doneAt); if (!L.length) return toast('ยังไม่มีเตือนความจำให้ส่งออก'); download('เตือนงานพัสดุ.ics', C.makeICS(L, ownerName, new Date()), 'text/calendar'); },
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
    if (k === 'hol') { const id = d.get('date'); db.holidays = db.holidays.filter(h => h.id !== id).concat({ id, name: text }); commit('เพิ่มวันหยุดแล้ว'); }
    else if (k === 'person') { addPerson(text, d.get('role').trim()); commit('เพิ่มรายชื่อแล้ว'); }
    else if (k === 'quick') { addLog(d.get('jobId'), text, d.get('type'), nowAt(), d.get('docId')); commit('บันทึกแล้ว ' + C.fmtAt(nowAt())); }
    else { job(f.dataset.job).checklist.push({ id: uid(), text, doneAt: null }); commit(); }
  });
  document.addEventListener('input', e => {
    const q = e.target.dataset.q; if (!q) return;
    if (q === 'jobs') { jq = e.target.value; $('#rows').innerHTML = jobRows(); }
    else if (q === 'docs') { dq = e.target.value; $('#rows').innerHTML = docRows(); }
    else { if (q === 'logs') lq = e.target.value; else lt = e.target.value; $('#rows').innerHTML = logRows(); }
  });
  document.addEventListener('change', async e => {
    if (e.target.id !== 'file' || !e.target.files[0]) return;
    try {
      const x = C.checkBackup(JSON.parse(await e.target.files[0].text()));
      if (await ask(`กู้คืน ${x.letters.length} หนังสือ ${x.jobs.length} งาน ${x.logs.length} บันทึก ${x.reminders.length} เตือนความจำ โดยแทนที่ข้อมูลทั้งหมดในเครื่องนี้?`)) { db = x; st.broken = false; render(); if (await store.save(db, true)) toast('กู้คืนแล้ว'); }
    } catch (err) { toast(err instanceof SyntaxError ? 'อ่านไฟล์ไม่ได้ กรุณาเลือกไฟล์สำรองนามสกุล .json' : err.message); }
    e.target.value = '';
  });
  window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  // ข้อมูลจากอีกเครื่องเข้ามา: ถ้ากำลังพิมพ์อยู่ รอให้พิมพ์เสร็จก่อนค่อยวาดหน้าใหม่
  const refresh = () => { if (typing()) late = true; else render(); };
  document.addEventListener('focusout', () => setTimeout(() => { if (late && !typing()) render(); }, 600));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && st.status === 'ready') refresh(); });
  window.addEventListener('beforeunload', e => { if (st.saving || (online && st.failed)) e.preventDefault(); });
  $('#dlg').addEventListener('close', () => { cur = null; });

  const openers = { job: id => jobForm(id && job(id)), rem: (id, j, d) => remForm(id && find('reminders', id), j, d), let: (id, j) => letterForm(id && letter(id), j), link: linkForm, pick: pickForm, move: moveForm, per: id => personForm(find('people', id)), log: id => logForm(find('logs', id)) };
  const hooks = {
    onData: d => { db = d; refresh(); if (reopen) { const f = reopen; reopen = null; restoreForm(f); } },
    onState: s => { const was = st.status; st = s; status(); if (was !== s.status && s.status !== 'ready' && s.status !== 'lost') render(); },
  };
  // หน้าเว็บถูกอัปเดตระหว่างกรอกอยู่: คืนข้อความและแบบฟอร์มที่เปิดค้างไว้
  let reopen = null;
  function restoreForm({ cur: [k, id, ...rest], values }) {
    if (id && !find(LIST[k], id)) return;
    openers[k](id, ...rest);
    for (const [n, v] of Object.entries(values)) { const e = $('#form').elements[n]; if (e) { e.value = v; e.oninput?.(); } }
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
