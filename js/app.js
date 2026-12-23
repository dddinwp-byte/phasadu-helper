(function () {
  'use strict';
  const C = window.Core, esc = C.esc;
  const $ = s => document.querySelector(s);
  const LOG_TYPES = ['ทั่วไป', 'โทรศัพท์', 'รับเอกสาร', 'ส่งเอกสาร', 'ประชุม', 'ตรวจรับ', 'ปัญหา'];
  const URGENCY = ['ปกติ', 'ด่วน', 'ด่วนมาก', 'ด่วนที่สุด'];
  const ACTIONS = ['เพื่อพิจารณา', 'เพื่อลงนาม', 'เพื่ออนุมัติ', 'เพื่อทราบ', 'เพื่อดำเนินการ', 'ส่งคืน'];

  let db = C.empty(), st = { status: 'loading' }, saver = null, cur = null, late = false;
  // สามแบบ: บน claude.ai เก็บกับบัญชี, บนเว็บทั่วไปซิงก์ด้วยรหัสสมุด, เปิดจากไฟล์เก็บในเครื่องนี้
  const claude = window.claude && window.claude.use ? window.claude : null;
  const book = !claude && location.protocol.startsWith('http') ? window.Sync : null, code = book ? book.code() : '';
  const online = !!(claude || code);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nowAt = () => { const d = new Date(); return `${C.ymd(d)}T${C.hm(d)}`; };
  // แอปมีแค่สารบรรณ ส่วนงานและบันทึกทั่วไปจากรุ่นก่อน (db.jobs, logs ที่ไม่มี docId) เก็บไว้เฉยๆ ไม่ลบ อยู่ในไฟล์สำรองและ CSV
  // ของในถังขยะยังอยู่ใน db แต่มี deletedAt ส่วนของที่อยู่ในหนังสือที่ถูกลบจะซ่อนตามหนังสือนั้น
  const deadIds = () => new Set([...db.jobs, ...db.letters].filter(x => x.deletedAt).map(x => x.id));
  const hidden = (x, dead = deadIds()) => dead.has(x.docId || x.jobId); // ของหนังสือซ่อนตามหนังสือ ของงานซ่อนตามงาน
  const live = k => {
    if (k === 'jobs' || k === 'letters') return db[k].filter(x => !x.deletedAt);
    return db[k].filter(x => !x.deletedAt && !hidden(x));
  };
  const find = (k, id) => live(k).find(x => x.id === id);
  const job = id => find('jobs', id);
  const letter = id => find('letters', id);
  // โครงการเก็บใน db.jobs โดยมี project: true รุ่นเก่าที่ยังเปิดค้างอยู่รู้จักช่องนี้แล้ว จึงไม่ลบทิ้งตอนซิงก์ งานชี้มาด้วย letters.projectId
  const projects = () => live('jobs').filter(j => j.project).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const project = id => projects().find(p => p.id === id);
  // ชื่องานที่แสดง = เรื่องที่พิมพ์ + ชื่อโครงการ ประกอบตอนแสดง เปลี่ยนชื่อโครงการแล้วจึงตามกันเอง โครงการที่อยู่ในถังขยะยังใช้ชื่อเดิม
  const projectOf = l => db.jobs.find(j => j.project && j.id === l.projectId);
  const plain = s => s.replace(/\s+/g, '').toLowerCase();
  const titleOf = l => { if (!l) return ''; const p = projectOf(l); return !p || plain(l.title).includes(plain(p.name)) ? l.title : `${l.title} ${p.name}`; }; // พิมพ์ชื่อโครงการมาเองแล้วไม่ต่อซ้ำ
  const oldJobs = () => live('jobs').filter(j => !j.project);
  const last = l => l.moves[l.moves.length - 1];
  const holidays = () => new Map(db.holidays.map(h => [h.id, h.name]));
  const trash = x => { x.deletedAt = new Date().toISOString(); };
  let timer;
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 4000); }
  // moveId = จดไว้ที่ขั้นไหนของเส้นเวลา ไม่ระบุคือขั้นล่าสุด ของเก่าที่ไม่มีค่านี้ดูจากเวลาที่จด
  const stepOf = (l, x) => (l.moves.find(m => m.id === x.moveId) || l.moves.filter(m => m.at <= x.at).pop() || l.moves[0]).id;
  const stepLogs = (l, mid) => sortLogs(live('logs').filter(x => x.docId === l.id && stepOf(l, x) === mid));
  function addLog({ docId, jobId, moveId }, text, type = 'อัตโนมัติ') {
    const l = docId && letter(docId); moveId = moveId || (l && last(l).id) || null;
    db.logs.push({ id: uid(), jobId: jobId || null, docId: docId || null, moveId, type, text, at: nowAt(), createdAt: new Date().toISOString() });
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
  const docLink = id => { const l = letter(id); return l ? `<a href="#doc-${esc(l.id)}">${esc(titleOf(l))}</a>` : ''; };
  const btn = (act, id, text, cls = 'link') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id || '')}">${text}</button>`;

  function workLeft(r, now) {
    const today = C.ymd(now), n = C.daysBetween(today, r.date);
    return !r.doneAt && n > 1 && n <= 366 ? `เหลือ ${C.workdaysBetween(today, r.date, holidays())} วันทำการ` : '';
  }
  function remItem(r, home) { // home: ในหน้าทะเบียน บอกด้วยว่าเป็นของเรื่องไหน
    const now = new Date(), b = C.bucket(r, now);
    const extra = [C.fmtDue(r), r.repeat === 'monthly' ? 'ซ้ำทุกเดือน' : r.repeat === 'yearly' ? 'ซ้ำทุกปี' : '', workLeft(r, now)].filter(Boolean).join(' · ');
    return `<li>${tick('rem-done', r.id, 'ทำแล้ว: ' + r.title, r.doneAt)}
      <div class="grow"><div class="${r.doneAt ? 'done' : ''}">${esc(r.title)}</div> <div class="mute">${extra}${home && (docLink(r.docId) || esc(ownerName(r))) ? ' · ' + (docLink(r.docId) || esc(ownerName(r))) : ''}</div></div>
      ${r.doneAt ? '' : `<span class="when ${b}">${C.countdown(r, now)}</span>`}<div class="row acts">${btn('rem-edit', r.id, 'แก้ไข')}</div></li>`;
  }
  const sortLogs = a => a.slice().sort((x, y) => (y.at + y.createdAt).localeCompare(x.at + x.createdAt));
  const quick = docId => `<form class="quick" data-form="quick"><label>จดเหตุการณ์ (ลงวันเวลาปัจจุบันให้เอง)
      <textarea name="text" required placeholder="เช่น โทรตามใบเสนอราคา ร้านแจ้งว่าจะส่งพรุ่งนี้"></textarea></label>
      <div class="row"><select name="type" aria-label="ประเภท">${opts(LOG_TYPES)}</select><input type="hidden" name="docId" value="${esc(docId)}"><button class="pri">บันทึก</button></div></form>`;

  // ---------- หน้าต่างๆ ----------
  // ---------- งานที่ต้องทำ ----------
  // แยกตามว่างานอยู่ที่ใคร: อยู่กับเรา = แท็บงาน, เสนอ/ส่งไปแล้วหรือปิดแล้ว = สารบรรณ งานจึงอยู่ที่ใดที่หนึ่งเสมอ
  // draft = ยังไม่เคยเสนอ/ส่งหรือปิด ตอนทำเสร็จครั้งแรกจะถามเลขหนังสือ (ค่า done จากรุ่นก่อนไม่ใช้แล้ว)
  // แต่ละงานอยู่หัวข้อเดียว: มีวันที่จะทำ (doOn) ดูจากวัน ถึงวันแล้วเข้าทำวันนี้เอง ไม่มีวันดูจาก slot ('later' อนาคต, 'soon' กำลังจะมา, 'basket' ตะกร้างาน)
  // pre = จดไว้ตั้งแต่ยังไม่ได้รับ วันเวลาที่รับลงตอนย้ายออกจากกำลังจะมา ส่วน reminders ที่ coming คืองานกำลังจะมาที่จดจากรุ่นก่อน
  let tk = 'in', from = 'todo';
  const today = () => C.ymd(new Date());
  const filed = () => live('letters').filter(l => last(l).kind !== 'in');
  const logged = () => live('letters').filter(l => !l.draft); // เคยลงสารบรรณแล้ว รวมที่รับกลับมาอยู่กับเรา ใช้กับไฟล์ส่งออก
  const headOf = l => l.slot === 'soon' ? 'soon' : l.doOn ? (l.doOn <= today() ? 'now' : 'later') : ['later', 'basket'].includes(l.slot) ? l.slot : 'in';
  const under = k => live('letters').filter(l => last(l).kind === 'in' && headOf(l) === k);
  const TODO = {
    in: ['งาน', () => under('in'), l => last(l).at],
    now: ['ทำวันนี้', () => under('now'), l => l.doOn],
    later: ['อนาคต', () => under('later'), l => l.doOn || ''],
    soon: ['กำลังจะมา', () => [...under('soon'), ...live('reminders').filter(r => r.coming)], x => x.date || x.doOn || ''],
    basket: ['ตะกร้างาน', () => under('basket'), l => last(l).at],
  };
  const heads = sel => opts(Object.entries(TODO).map(([k, x]) => [k, x[0]]), sel);
  const tick = (act, id, label, on) => `<label class="tick"><input type="checkbox" data-act="${act}" data-id="${esc(id)}" aria-label="${esc(label)}"${on ? ' checked' : ''}></label>`;
  // แถวงานบอกแค่เรื่องกับชื่อคนที่ส่งมา วันเวลาอยู่ในหน้างาน ดรอปดาวท้ายแถวย้ายงานไปหัวข้ออื่น
  const pick = (id, name) => `<label class="pick"><span>ย้าย</span><select data-move="${esc(id)}" aria-label="${esc('ย้ายหัวข้อ: ' + name)}">${heads(tk)}</select></label>`;
  const days = {}; // วันเดิมของแต่ละหัวข้อ เผื่อย้ายแล้วเปลี่ยนใจ
  function putIn(l, k) {
    days[l.id + headOf(l)] = l.doOn;
    if (l.pre && k !== 'soon') { l.pre = false; l.moves = [{ ...l.moves[0], at: nowAt() }, ...l.moves.slice(1)]; }
    l.slot = k === 'in' || k === 'now' ? '' : k;
    l.doOn = k === 'now' ? today() : k === 'later' || k === 'soon' ? days[l.id + k] || '' : '';
  }
  function moveTo(id, k) {
    let l = letter(id); const r = !l && find('reminders', id);
    if (!l && !r) return gone();
    if (r) {
      l = { id: uid(), createdAt: r.createdAt, title: r.title, note: r.note || '', urgency: URGENCY[0], projectId: '', slot: 'soon', doOn: r.date, pre: true, draft: true, moves: [{ id: uid(), kind: 'in', createdAt: new Date().toISOString(), who: r.who || '', at: nowAt(), note: '' }] };
      db.letters.push(l); db.reminders = db.reminders.filter(x => x.id !== id);
    }
    putIn(l, k); commit(`ย้ายไป "${TODO[k][0]}" แล้ว`);
  }
  const fixText = m => !m.fix ? '' : /^แก้/.test(m.fix) ? m.fix : 'แก้ไข ' + m.fix; // สิ่งที่ต้องแก้ จดไว้ตอนรับงานกลับ แถวงานบอกแค่ว่ามีแก้ไข รายละเอียดอยู่ในเส้นเวลา
  const todoItem = l => `<li>${tk === 'soon' ? '' : tick('todo-done', l.id, 'ทำเสร็จ: ' + titleOf(l))}<div class="grow">${docLink(l.id)}${urgent(l)}${last(l).fix ? ' <span class="fix">แก้ไข</span>' : ''}${last(l).who ? ` <span class="mute">${esc(last(l).who)}</span>` : ''}</div>${pick(l.id, titleOf(l))}</li>`;
  const comingItem = r => `<li><button type="button" class="ev grow" title="แตะเพื่อแก้ไข" data-act="soon-edit" data-id="${esc(r.id)}">${esc(r.title)} <span class="mute">${esc([r.who, r.note].filter(Boolean).join(' · '))}</span></button>${pick(r.id, r.title)}</li>`;
  function vTodo() {
    const d0 = today(), [, list, at] = TODO[tk], all = C.byDay(list(), at), G = [...all.filter(g => g[0]), ...all.filter(g => !g[0])]; // งานที่ยังไม่มีวันอยู่ท้าย
    const near = d => ({ [d0]: 'วันนี้', [C.addDays(d0, -1)]: 'เมื่อวาน', [C.addDays(d0, 1)]: 'พรุ่งนี้' }[d]), late = d => (tk === 'now' || tk === 'soon') && d < d0;
    const due = live('reminders').filter(r => !r.coming && !r.doneAt && C.bucket(r, new Date()) !== 'later').sort(C.byDue);
    return `<div class="head"><div><h1 class="sr">งาน</h1><div class="mute">${C.fmtLong(d0)}</div></div>${btn('let-new', '', 'รับงาน/เพิ่มงาน', 'pri')}</div>
      <div class="segs filters" role="group" aria-label="เลือกดูงาน">${Object.entries(TODO).map(([k, x]) => `<button type="button" class="seg" data-act="todo-tab" data-id="${k}" aria-pressed="${tk === k}"><b>${x[1]().length}</b>${x[0]}</button>`).join('')}</div>
      ${G.map(([d, L]) => `${d ? `<h3 class="day${late(d) ? ' overdue' : ''}">${C.fmtLong(d)}${late(d) ? ' · เลยกำหนด' : near(d) ? ` · ${near(d)}` : ''}</h3>` : G.length > 1 ? '<h3 class="day">ยังไม่กำหนดวัน</h3>' : ''}<ul class="list slim">${L.map(x => x.moves ? todoItem(x) : comingItem(x)).join('')}</ul>`).join('')}
      ${due.length ? `<h2>เตือนความจำ (${due.length})</h2><ul class="list slim">${due.map(r => remItem(r, true)).join('')}</ul>` : ''}`;
  }
  // ---------- ทะเบียนสารบรรณ ----------
  let dq = '', dt = 'out';
  const since = l => { const m = last(l); return C.heldText(m.at, nowAt(), holidays()); };
  const place = l => { const m = last(l); return m.kind === 'in' ? `อยู่กับเรา ${since(l)}` : m.kind === 'out' ? `อยู่ที่ ${m.who} ${since(l)}` : 'ปิดงานแล้ว'; };
  // หน้าจอไม่บอกระยะเวลา ตัวเลขเต็มอยู่ในไฟล์ CSV
  const whereNow = l => last(l).kind === 'out' ? `อยู่ที่ ${last(l).who}` : l.pre ? 'กำลังจะมา' : 'อยู่กับเรา';
  const urgent = l => l.urgency && l.urgency !== 'ปกติ' ? ` <span class="hot">${esc(l.urgency)}</span>` : '';
  // แถวแบบเดียวกับแท็บงาน: ชื่องาน กับเลขรับถ้ามี งานอยู่ที่ใครบอกไว้ที่หัวกลุ่ม รายละเอียดอยู่ในหน้างาน
  const letterItem = l => `<li><div class="grow">${docLink(l.id)}${isShut(l) ? '' : urgent(l)}${l.regNo ? ` <span class="mute no">${esc(l.regNo)}</span>` : ''}</div></li>`;
  const byAge = (a, b) => last(a).at.localeCompare(last(b).at) || (last(a).createdAt || '').localeCompare(last(b).createdAt || ''); // เวลาเดียวกันดูว่าบันทึกอันไหนก่อน
  // ส่งไปแล้ว: ส่งก่อนอยู่บน, ปิดแล้ว: เพิ่งปิดอยู่บน
  function filteredLetters(kind) {
    const q = dq.toLowerCase();
    return filed().filter(l => last(l).kind === kind && [titleOf(l), l.docNo, l.regNo, l.from, l.note, ...l.moves.flatMap(m => [m.who, m.note, m.fix])].join(' ').toLowerCase().includes(q))
      .sort(kind === 'out' ? byAge : (a, b) => byAge(b, a));
  }
  const FILED = { out: 'ส่งไปแล้ว', close: 'ปิดแล้ว' };
  // งานที่ส่งไปแล้วแยกกลุ่มตามคนที่ถืองานอยู่ มีเลขลำดับตามที่ส่งก่อนหลัง คนที่ถืองานเก่าสุดอยู่บน
  function docRows() {
    const sent = new Map(), shut = dt === 'out' ? [] : filteredLetters('close');
    if (dt !== 'close') for (const l of filteredLetters('out')) { const w = whereNow(l).trim(); sent.set(w, [...(sent.get(w) || []), l]); }
    const list = (head, tag, L) => `${head ? `<h3 class="day">${esc(head)}</h3>` : ''}<${tag} class="list slim tap">${L.map(letterItem).join('')}</${tag}>`;
    return [...sent].map(([w, L]) => list(w, 'ol', L)).join('') + (shut.length ? list(dt === 'all' && FILED.close, 'ul', shut) : '') || (dq ? '<p class="empty">ไม่พบงานที่ค้นหา</p>' : '');
  }
  function vDocs() {
    const n = k => filed().filter(l => k === 'all' || last(l).kind === k).length;
    const has = db.letters.length + db.jobs.length + db.logs.length + db.reminders.length;
    const old = !online && has && (!db.lastBackup || Date.now() - new Date(db.lastBackup) > 7 * 864e5);
    return `<h1 class="sr">ทะเบียนสารบรรณ</h1>
      ${old ? `<p class="note">${db.lastBackup ? 'ไม่ได้สำรองข้อมูลมาเกิน 7 วันแล้ว' : 'ยังไม่เคยสำรองข้อมูล'} <a href="#data">ไปสำรองข้อมูล</a></p>` : ''}
      <div class="segs three filters" role="group" aria-label="กรองสถานะ">${[...Object.entries(FILED), ['all', 'ทั้งหมด']].map(([k, t]) => `<button type="button" class="seg" data-act="let-tab" data-id="${k}" aria-pressed="${dt === k}"><b>${n(k)}</b>${t}</button>`).join('')}</div>
      ${filed().length ? `<input class="filters" type="search" data-q="docs" value="${esc(dq)}" placeholder="ค้นหา" aria-label="ค้นหาจากชื่องาน เลขรับ เลขที่ หรือชื่อผู้รับ">` : ''}
      <div id="rows">${docRows()}</div>`;
  }
  // ---------- โครงการ ----------
  const isShut = l => last(l).kind === 'close';
  const inProject = id => live('letters').filter(l => l.projectId === id).sort((a, b) => byAge(b, a));
  function vProjects() {
    const L = projects().map(p => { const J = inProject(p.id); return [p, J.length, J.filter(l => !isShut(l)).length]; }).sort((a, b) => !!b[2] - !!a[2]);
    return `<div class="head"><h1 class="sr">โครงการ</h1>${btn('proj-new', '', 'เพิ่มโครงการ', 'pri')}</div>
      ${L.length ? `<ul class="list slim big">${L.map(([p, all, left]) => `<li><a class="grow" href="#proj-${esc(p.id)}">${esc(p.name)}</a><span class="when mute">${left ? `เหลือ ${left} จาก ${all} งาน` : all ? `ปิดครบ ${all} งาน` : 'ยังไม่มีงาน'}</span></li>`).join('')}</ul>` : ''}`;
  }
  function vProject(id) {
    const p = project(id); if (!p) return '<h1>ไม่พบโครงการนี้</h1><p><a href="#projects">กลับไปหน้าโครงการ</a></p>';
    const J = inProject(id), row = l => `<li><a class="grow" href="#doc-${esc(l.id)}">${esc(l.title)}</a>${isShut(l) ? '' : `<span class="when mute wrap">${esc(whereNow(l))}</span>`}</li>`;
    const part = (t, L) => L.length ? `<h3 class="day">${t}</h3><ul class="list slim big">${L.map(row).join('')}</ul>` : '';
    return `<p class="back"><a href="#projects">โครงการ</a></p><div class="head"><h1>${esc(p.name)}</h1>${p.note ? `<div class="mute pre">${esc(p.note)}</div>` : ''}${btn('proj-edit', id, 'แก้ไขโครงการ')}${btn('proj-add', id, 'เพิ่มงานในโครงการ', 'pri')}</div>
      ${part('ยังไม่ปิดงาน', J.filter(l => !isShut(l)))}${part('ปิดงานแล้ว', J.filter(isShut))}`;
  }
  const backLink = () => { const p = from.startsWith('proj-') && project(from.slice(5)); return p ? [from, p.name] : { todo: ['todo', 'งาน'], docs: ['docs', 'ทะเบียนสารบรรณ'] }[from] || ['projects', 'โครงการ']; };
  const moveText = m => m.kind === 'in' ? (m.who ? `รับจาก ${m.who}` : 'รับงาน') : m.kind === 'out' ? `ส่งถึง ${m.who}${m.action ? ' ' + m.action : ''}` : 'ปิดงาน';
  // ขั้นปิดงานโชว์ข้อความที่บันทึกไว้เลย เรียงเก่าไปใหม่ตามเส้นเวลา ขั้นอื่นบอกแค่จำนวน แตะเข้าไปอ่าน
  const step = (l, m) => {
    const L = stepLogs(l, m.id), shut = m.kind === 'close';
    return entry('move-edit', m.id, l, moveText(m), '', !shut && L.length ? `จดไว้ ${L.length}` : '', [m.note, ...(shut ? L.map(x => x.text).reverse() : [])].filter(Boolean).join('\n'), fixText(m));
  };
  const entry = (act, id, l, title, at, tag, text, fix) => `<button type="button" class="ev" title="แตะเพื่อแก้ไข" data-act="${act}" data-id="${esc(id)}" data-job="${esc(l.id)}">${title ? `<strong>${esc(title)}</strong>` : ''}${fix ? `<span class="fix">${esc(fix)}</span>` : ''}${at || tag ? `<span class="mute">${[at && `<time>${C.fmtAt(at)}</time>`, esc(tag)].filter(Boolean).join(' · ')}</span>` : ''}${text ? `<span class="pre">${esc(text)}</span>` : ''}</button>`;
  // วงทึบคือขั้นที่ผ่านไปแล้ว วงกลวงคือขั้นล่าสุดของงานที่ยังไม่ปิด
  // เส้นเวลาบอกแค่ลำดับ วันเวลาของแต่ละขั้นอยู่ในหน้าต่างที่แตะเปิด
  const vTimeline = l => `<h2>เส้นเวลา</h2><div class="sides" aria-hidden="true"><span>เรา</span><span>ผู้อื่น</span></div>
      <ol class="tl">${l.moves.map((m, i) => `<li class="${m.kind}${m === last(l) && m.kind !== 'close' ? ' cur' : ''}"><span class="dot" aria-hidden="true">${i + 1}</span>${step(l, m)}</li>`).join('')}</ol>`;
  // บันทึกและเตือนความจำของงานพับรวมกันในหัวข้อเดียว แตะเพื่อเปิด ไม่ขึ้นเส้นเวลา
  let notesFor = '';
  function vNotes(l) {
    const L = sortLogs(live('logs').filter(x => x.docId === l.id)), rem = live('reminders').filter(r => r.docId === l.id).sort((a, b) => !!a.doneAt - !!b.doneAt || C.byDue(a, b)), n = L.length + rem.length;
    return `<details id="jot"${notesFor === l.id ? ' open' : ''}><summary><h2><span>บันทึกและเตือนความจำ${n ? ` (${n})` : ''}<i aria-hidden="true"></i></span></h2></summary>${quick(l.id)}
      ${L.length ? `<ul class="list notes">${L.map(x => `<li>${entry('log-edit', x.id, l, '', x.at, ['ทั่วไป', 'อัตโนมัติ'].includes(x.type) ? '' : x.type, x.text)}</li>`).join('')}</ul>` : ''}
      <h3 class="day">เตือนความจำ</h3>${rem.length ? `<ul class="list">${rem.map(x => remItem(x)).join('')}</ul>` : ''}<p class="under">${btn('rem-doc', l.id, 'เพิ่มเตือนความจำ', '')}</p></details>`;
  }
  const dayName = l => l.slot === 'soon' ? 'คาดว่าจะมาวันที่' : 'จะทำวันที่';
  function vDoc(id) {
    const l = letter(id);
    if (!l) return '<h1>ไม่พบงานนี้</h1><p><a href="#docs">กลับไปทะเบียนสารบรรณ</a></p>';
    const k = last(l).kind, got = l.moves[0].at;
    const pr = project(l.projectId), [back, backName] = backLink();
    const info = [['โครงการ', pr && pr.name, pr && `<a href="#proj-${esc(pr.id)}">${esc(pr.name)}</a>`], ['เลขที่หนังสือ', l.docNo], ['ลงวันที่', l.docDate && C.fmtDate(l.docDate)], ['จาก', l.from], ['วันที่อนุมัติ', l.approvedOn && C.fmtDate(l.approvedOn)], [dayName(l), k === 'in' && l.doOn && C.fmtDate(l.doOn)], ['หมายเหตุ', l.note],
      ...[['ต่อจาก', live('letters').filter(x => x.id === l.prevId)], ['เรื่องต่อไป', live('letters').filter(x => x.prevId === id)]].map(([a, L]) => [a, L.length, L.map(x => docLink(x.id)).join('<br>')])].filter(x => x[1]);
    const stamp = l.pre ? '' : `<div class="stamp"><b>รับงาน</b><dl><dt>เลขรับ</dt><dd>${esc(l.regNo) || '&nbsp;'}</dd><dt>วันที่</dt><dd>${C.fmtDate(got.slice(0, 10))}</dd><dt>เวลา</dt><dd>${esc(got.slice(11))} น.</dd></dl></div>`;
    return `<p class="back"><a href="#${esc(back)}">${esc(backName)}</a></p><div class="head"><h1>${esc(titleOf(l))}${urgent(l)}</h1><div class="row">${btn('let-edit', id, 'แก้ไขข้อมูลงาน', 'link')}${btn('let-next', id, 'โอนสร้างเรื่องใหม่', 'link')}</div></div>
      ${!info.length && !stamp ? '' : `<div class="sheet${info.length && stamp ? '' : ' one'}">${info.length ? `<dl>${info.map(([a, b, html]) => `<dt>${a}</dt><dd class="pre">${html || esc(b)}</dd>`).join('')}</dl>` : ''}${stamp}</div>`}
      <div class="now"><div class="row">${l.pre ? btn('let-got', id, 'รับงาน', 'pri') : l.draft ? btn('todo-done', id, 'ทำเสร็จ ลงสารบรรณ', 'pri') : k === 'in' ? btn('let-send', id, 'เสนอ / ส่ง', 'pri') + btn('let-close', id, 'ปิดงาน') : k === 'out' ? btn('let-send', id, 'ส่งต่อ') + btn('let-recv', id, 'รับกลับ', 'pri') + btn('let-close', id, 'ปิดงาน') : btn('let-recv', id, 'เปิดงานอีกครั้ง', '')}</div></div>
      ${l.pre ? '' : vTimeline(l)}
      ${vNotes(l)}`;
  }
  const people = () => db.people.slice().sort((a, b) => (a.order || 0) - (b.order || 0) || a.id.localeCompare(b.id));
  const pname = p => p.role ? `${p.name} (${p.role})` : p.name;
  function vPeople() {
    const L = people();
    return `<p class="back"><a href="#data">ตั้งค่า</a></p><div class="head"><h1>รายชื่อผู้รับ</h1></div><p>ผู้บังคับบัญชาหรือคนที่คุณส่งงานให้บ่อย คนบนสุดจะถูกเลือกไว้ก่อนตอนส่ง</p>
      <form class="quick" data-form="person"><div class="row"><label>ชื่อ<input name="text" required placeholder="เช่น ผอ.สมชาย"></label><label>ตำแหน่ง<input name="role" placeholder="เช่น ผู้อำนวยการกอง"></label><button class="pri" style="align-self:end">เพิ่ม</button></div></form>
      ${L.length ? `<ul class="list">${L.map((p, i) => `<li><div class="grow">${esc(p.name)}<div class="mute">${esc(p.role)}</div></div><div class="row acts">${i ? btn('per-up', p.id, 'เลื่อนขึ้น') : ''}${btn('per-edit', p.id, 'แก้ไข')}</div></li>`).join('')}</ul>` : '<p class="empty">ยังไม่มีรายชื่อ</p>'}
      <p class="mute">แก้ไขหรือลบชื่อแล้ว ประวัติการส่งเดิมจะยังคงชื่อเดิม</p>`;
  }

  const ownerName = x => (titleOf(letter(x.docId)) || job(x.jobId)?.name || '');
  const plainLogs = () => sortLogs(live('logs').filter(l => !l.docId)); // บันทึกทั่วไปจากรุ่นก่อน
  function trashed() {
    const L = [];
    for (const l of db.letters) if (l.deletedAt) L.push(['let', l, 'งาน', titleOf(l), [l.regNo && 'เลขรับ ' + l.regNo, l.docNo, `เส้นทาง ${l.moves.length} ขั้น`].filter(Boolean).join(' · ')]);
    for (const p of db.jobs) if (p.project && p.deletedAt) L.push(['proj', p, 'โครงการ', p.name, `มีงาน ${inProject(p.id).length} งาน`]);
    const dead = deadIds(), gone = x => hidden(x, dead), of = ownerName;
    for (const r of db.reminders) if (r.deletedAt && !gone(r)) L.push(['rem', r, r.coming ? 'งานที่กำลังจะมา' : 'เตือนความจำ', r.title, ['กำหนด ' + C.fmtDue(r), of(r)].filter(Boolean).join(' · ')]);
    for (const l of db.logs) if (l.deletedAt && !gone(l)) L.push(['log', l, 'บันทึก', l.text, [C.fmtAt(l.at), of(l)].filter(Boolean).join(' · ')]);
    return L.sort((a, b) => b[1].deletedAt.localeCompare(a[1].deletedAt));
  }
  const when = iso => { const d = new Date(iso); return C.fmtAt(`${C.ymd(d)}T${C.hm(d)}`); };
  function vTrash() {
    const L = trashed();
    return `<p class="back"><a href="#data">ตั้งค่า</a></p><div class="head"><h1>ถังขยะ</h1>${L.length ? btn('trash-empty', '', 'ล้างถังขยะ', 'danger') : ''}</div>
      <p>ของที่ลบจะอยู่ที่นี่จนกว่าคุณจะลบถาวร</p>
      ${L.length ? `<ul class="list">${L.map(([k, x, kind, title, info]) => `<li><div class="grow"><span class="tag">${kind}</span> <span class="pre">${esc(title)}</span><div class="mute">${esc(info)}</div><div class="mute">ลบเมื่อ ${when(x.deletedAt)}</div></div>
        <div class="row acts">${[['trash-back', 'กู้คืน', ''], ['trash-purge', 'ลบถาวร', 'link danger']].map(([a, t, c]) => `<button type="button" class="${c}" data-act="${a}" data-id="${esc(x.id)}" data-kind="${k}">${t}</button>`).join('')}</div></li>`).join('')}</ul>` : '<p class="empty">ถังขยะว่าง</p>'}`;
  }
  function vHolidays() {
    const L = db.holidays.slice().sort((a, b) => b.id.localeCompare(a.id)), y = new Date().getFullYear();
    const years = [...new Set(L.map(h => h.id.slice(0, 4)))];
    return `<p class="back"><a href="#data">ตั้งค่า</a></p><div class="head"><h1>วันหยุดราชการ</h1></div>
      <p>ใช้ตอนนับวันทำการ โดยข้ามเสาร์-อาทิตย์ให้อยู่แล้ว กรุณาใส่ตามประกาศของแต่ละปี</p>
      <form class="quick" data-form="hol"><div class="row"><label>วันที่<input name="date" type="date" required></label><label>ชื่อวันหยุด<input name="text" required placeholder="เช่น วันหยุดชดเชย"></label><button class="pri" style="align-self:end">เพิ่ม</button></div></form>
      <h2>เติมวันหยุดที่ตรงวันเดิมทุกปี</h2><div class="row">${[y, y + 1].map(n => btn('hol-fix', String(n), `เติมปี ${n + 543}`, '')).join('')}</div>
      <p class="mute">ไม่รวมวันมาฆบูชา วิสาขบูชา อาสาฬหบูชา เข้าพรรษา พืชมงคล วันหยุดชดเชย และวันหยุดพิเศษ ต้องเพิ่มเอง และควรเทียบกับประกาศอีกครั้ง</p>
      ${years.map(n => `<h2>ปี ${Number(n) + 543}</h2><ul class="list">${L.filter(h => h.id.startsWith(n)).reverse().map(h => `<li><div class="grow">${esc(h.name)}<div class="mute">${C.fmtDate(h.id)}</div></div>${btn('hol-del', h.id, 'ลบ')}</li>`).join('')}</ul>`).join('') || '<p class="empty">ยังไม่มีวันหยุด</p>'}`;
  }
  // เทียบรุ่นที่เปิดอยู่กับรุ่นบนเว็บ
  let verMsg = '', verNew = false;
  const vVer = () => `<div id="ver"><p class="mute" role="status">รุ่น ${VERSION.no} (${C.fmtDate(VERSION.date)})${verMsg ? '<br>' + verMsg : ''}</p>${book ? verNew ? btn('ver-use', '', 'เปิดรุ่นใหม่', 'pri') : btn('ver-check', '', 'ตรวจรุ่นใหม่', '') : ''}</div>`;
  async function checkVersion() {
    const draw = m => { verMsg = m; const e = $('#ver'); if (e) { const on = e.contains(document.activeElement); e.outerHTML = vVer(); if (on) $('#ver button')?.focus({ preventScroll: true }); } };
    if (!book || !$('#ver')) return;
    draw('กำลังตรวจ…');
    try {
      const r = await fetch('js/version.js?check=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(10000) }), no = r.ok && +(await r.text()).match(/no: (\d+)/)?.[1];
      if (!no) throw 0;
      verNew = no > VERSION.no; draw(verNew ? `มีรุ่น ${no} บนเว็บแล้ว` : 'เป็นรุ่นล่าสุดบนเว็บแล้ว');
    } catch (e) { draw('ตรวจไม่ได้ กรุณาดูอินเทอร์เน็ตแล้วลองใหม่'); }
  }
  const vData = () => `<p class="back"><a href="#todo">งาน</a></p><div class="head"><h1>ตั้งค่า</h1></div>
    <ul class="list"><li><div class="grow"><a href="#people">รายชื่อผู้รับ</a><div class="mute">${db.people.length} คน</div></div></li>
    <li><div class="grow"><a href="#holidays">วันหยุดราชการ</a><div class="mute">ใส่ไว้ ${db.holidays.length} วัน ใช้คำนวณวันทำการ</div></div></li>
    <li><div class="grow"><a href="#trash">ถังขยะ</a><div class="mute">${trashed().length} รายการ</div></div></li></ul>
    ${st.broken ? `<p class="note danger">อ่านข้อมูลเดิมในเครื่องไม่ได้ แอปจึงหยุดบันทึกเพื่อไม่ให้ทับของเดิม ${btn('raw', '', 'ดาวน์โหลดข้อมูลดิบ', '')} แล้วกู้คืนจากไฟล์สำรองด้านล่าง</p>` : ''}
    ${code ? `<h2>ใช้กับเครื่องอื่น</h2><p>เปิดลิงก์นี้ในมือถือหรือคอมพิวเตอร์อีกเครื่อง จะเห็นข้อมูลชุดเดียวกัน ใครมีลิงก์หรือรหัสนี้ก็เปิดสมุดได้ จึงอย่าส่งให้คนอื่น</p>
    <div class="row">${btn('code-link', '', 'คัดลอกลิงก์', 'pri')}${btn('code-show', '', 'ดูรหัสสมุด', '')}${btn('code-out', '', 'ออกจากเครื่องนี้')}</div>` : ''}
    <h2>สำรองและกู้คืน</h2><p>${code ? 'ข้อมูลอยู่ในเครื่องนี้และสำเนาออนไลน์ที่เข้ารหัสไว้ เปิดอ่านได้ด้วยรหัสสมุดเท่านั้น ควรมีไฟล์สำรองไว้เผื่อรหัสหาย' : online ? 'ข้อมูลเก็บออนไลน์กับหน้าเว็บนี้ แยกเป็นของแต่ละบัญชี เปิดจากเครื่องไหนด้วยบัญชี Claude เดิมก็เห็นข้อมูลชุดเดียวกัน ถ้าลบหน้าเว็บนี้ ข้อมูลจะถูกลบไปด้วย จึงควรมีไฟล์สำรองไว้' : 'ข้อมูลเก็บอยู่ในเบราว์เซอร์นี้เท่านั้น ไม่ได้ส่งขึ้นเซิร์ฟเวอร์ใด ถ้าล้างข้อมูลเบราว์เซอร์หรือเปลี่ยนเครื่อง ข้อมูลจะหาย จึงควรสำรองเป็นประจำ'}</p>
    ${online ? '' : `<p class="mute">สำรองล่าสุด: ${db.lastBackup ? C.fmtAt((d => `${C.ymd(d)}T${C.hm(d)}`)(new Date(db.lastBackup))) : 'ยังไม่เคย'}</p>`}
    <div class="row">${canDownload() ? btn('backup', '', 'สำรองข้อมูล', 'pri') : ''}<button type="button" data-act="restore">กู้คืนจากไฟล์</button><input type="file" id="file" accept=".json,application/json" hidden></div>
    ${canDownload() && logged().length ? `<h2>ส่งออกทะเบียน</h2>${btn('let-csv', '', 'ส่งออกทะเบียนเป็น Excel (CSV)', '')}` : ''}
    ${oldJobs().length + plainLogs().length ? `<h2>ข้อมูลจากแท็บเดิม</h2><p>งานพัสดุเดิม ${oldJobs().length} งาน และบันทึก ${plainLogs().length} รายการยังเก็บไว้ครบ และรวมอยู่ในไฟล์สำรอง</p>${canDownload() && plainLogs().length ? btn('csv', '', 'ส่งออกบันทึกเดิมเป็น Excel (CSV)', '') : ''}` : ''}
    ${canDownload() ? `<h2>ให้ปฏิทินในมือถือช่วยเตือน</h2><p>แอปนี้แสดงเรื่องที่ต้องทำเมื่อเปิดดู แต่ส่งเสียงเตือนตอนปิดแอปไม่ได้ ส่งออกไปเข้า Google Calendar หรือปฏิทินในมือถือเพื่อให้เตือนได้ รายการที่เพิ่มหรือแก้ภายหลังต้องส่งออกใหม่</p>${btn('ics', '', 'ส่งออกไปปฏิทิน (.ics)', '')}` : ''}
    <h2>รุ่นของแอป</h2>${vVer()}`;

  const WAIT = {
    loading: 'กำลังโหลดข้อมูล…',
    slow: 'ยังเชื่อมต่อข้อมูลไม่ได้ กำลังลองต่อให้ กรุณาตรวจอินเทอร์เน็ต',
    missing: 'ไม่พบสมุดของรหัสนี้ในฐานข้อมูลออนไลน์',
    off: 'เปิดข้อมูลในมุมมองนี้ไม่ได้ กรุณาลงชื่อเข้าใช้ Claude แล้วเปิดลิงก์นี้อีกครั้ง หรือขอสิทธิ์ Contributor จากเจ้าของหน้าเว็บ',
  };
  // เปิดครั้งแรกบนเครื่องนี้: ใส่รหัสเดิม หรือสร้างสมุดใหม่
  let fresh = '', gateMsg = '';
  const bookLink = c => `${location.origin}${location.pathname}#k=${book.show(c)}`;
  const vGate = () => fresh ? `<div class="head"><h1>รหัสสมุดของคุณ</h1></div><p class="code">${book.show(fresh)}</p>
      <p>จดหรือคัดลอกเก็บไว้ก่อน ใช้เปิดสมุดเล่มนี้ในเครื่องอื่น ถ้ารหัสหายและไม่มีเครื่องไหนเปิดค้างไว้ จะไม่มีใครกู้ข้อมูลให้ได้</p>
      <div class="row">${btn('code-copy', '', 'คัดลอกรหัส', '')}${btn('code-start', '', 'เก็บรหัสแล้ว เริ่มใช้', 'pri')}</div>`
    : `<div class="head"><h1>เปิดสมุดสารบรรณ</h1></div>
      <form class="quick" data-form="code"><label>รหัสสมุด<input name="text" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"></label><p class="danger" role="alert"${gateMsg ? '' : ' hidden'}>${esc(gateMsg)}</p><button class="pri">เปิดสมุด</button></form>
      <h2>ยังไม่มีรหัส</h2><p class="under">${btn('code-new', '', 'สร้างสมุดใหม่', '')}</p>`;
  async function openBook(c, make) {
    gateMsg = '';
    try {
      if (!c) gateMsg = 'รหัสไม่ถูกต้อง กรุณาตรวจตัวอักษรอีกครั้ง';
      else if (!await (make ? book.create(c) : book.check(c))) gateMsg = make ? 'มีสมุดอยู่แล้ว ใช้รหัสของสมุดเดิมเปิด' : 'ไม่พบสมุดของรหัสนี้';
      else if (make) fresh = c;
      else { book.remember(c); history.replaceState(null, '', '#todo'); location.reload(); return; }
    } catch (e) { gateMsg = 'เชื่อมต่อไม่ได้ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่'; }
    render();
  }
  async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch (e) { await ask(text); } }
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
      el.className = 'danger'; el.textContent = claude ? `ยังไม่ได้บันทึก ${st.failed} รายการ อย่าเพิ่งปิดหน้านี้ ` : 'บันทึกไม่สำเร็จ พื้นที่เก็บข้อมูลเต็มหรือถูกปิด กรุณาสำรองข้อมูลทันที';
      if (claude) { const b = document.createElement('button'); b.dataset.act = 'retry'; b.textContent = 'ลองใหม่'; el.append(b); }
    } else if (st.status === 'lost') { el.className = 'danger'; el.textContent = 'การเชื่อมต่อข้อมูลหลุด กรุณาโหลดหน้านี้ใหม่'; }
    else if (st.gone) { el.className = 'danger'; el.textContent = 'ไม่พบสมุดนี้ในฐานข้อมูลออนไลน์ ข้อมูลในเครื่องนี้ยังอยู่ กรุณากด ⋯ แล้วสำรองข้อมูลไว้'; }
    else if (st.away && navigator.onLine) el.textContent = 'ติดต่อฐานข้อมูลออนไลน์ไม่ได้ ข้อมูลเก็บไว้ในเครื่องนี้ก่อน ถ้าเป็นนาน ให้เข้า supabase.com แล้วกด Resume project';
    else if (st.offline) el.textContent = `ออฟไลน์อยู่ บันทึกไว้ในเครื่องแล้ว ${st.offline} รายการ จะส่งขึ้นเองเมื่อต่อเน็ตได้`;
    else if (st.saving) el.textContent = 'กำลังบันทึก…';
  }
  const gated = () => book && !code;
  // ป้ายบนแท็บสารบรรณ: จำนวนงานที่เสนอ/ส่งไปแล้วและยังไม่ปิด ไม่มีก็ไม่ขึ้นป้าย
  function tabCount() {
    const a = $('nav a[href="#docs"]'), n = filed().filter(l => !isShut(l)).length; a.querySelector('.count')?.remove();
    if (n) a.insertAdjacentHTML('beforeend', `<span class="count"><span class="sr"> ส่งไปแล้ว </span>${n > 99 ? '99+' : n}<span class="sr"> เรื่อง</span></span>`);
  }
  function render() {
    late = false;
    document.body.classList.toggle('gate', !!gated());
    if (gated()) { $('#view').innerHTML = `<div class="solo">${vGate()}${vVer()}</div>`; if (!verMsg) checkVersion(); return; }
    const h = location.hash.slice(1), id = h.startsWith('doc-') ? h.slice(4) : '', pid = h.startsWith('proj-') ? h.slice(5) : '', V = { todo: vTodo, docs: vDocs, projects: () => pid ? vProject(pid) : vProjects(), people: vPeople, data: vData, trash: vTrash, holidays: vHolidays }, name = id ? 'docs' : pid ? 'projects' : Object.hasOwn(V, h) ? h : 'todo';
    if (!id && ['todo', 'docs', 'projects'].includes(name)) from = pid ? h : name; // กลับจากหน้างานไปที่รายการที่เปิดมา
    if (id && !page && !WAIT[st.status]) { const l = letter(id); if (l && last(l).kind !== 'in') from = 'docs'; } // เปิดลิงก์ของงานตรงๆ ให้แท็บและปุ่มย้อนกลับเป็นรายการที่มีงานนั้น
    const tab = !id ? name : from.startsWith('proj-') ? 'projects' : from, key = id || (pid ? h : name);
    const f = document.activeElement?.closest?.('#view [data-act]'), sel = f && `[data-act="${f.dataset.act}"][data-id="${CSS.escape(f.dataset.id || '')}"]`;
    keep(); if (!WAIT[st.status] && page !== key) { page = key; notesFor = drafts[page]?.['quick.text'] ? id : ''; } // เข้าหน้างานใหม่ให้พับไว้ เว้นแต่มีข้อความพิมพ์ค้าง
    const body = WAIT[st.status] ? `<p class="empty">${WAIT[st.status]}</p>` : id ? vDoc(id) : V[name]();
    $('#view').innerHTML = `<div class="solo">${body}</div>`;
    for (const e of fields()) { const v = drafts[page]?.[fkey(e)]; if (v) { e.value = v; if (e.selectedIndex === -1) e.selectedIndex = 0; } }
    if (sel) $('#view ' + sel)?.focus({ preventScroll: true });
    document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    tabCount();
    if (!verMsg) checkVersion(); // เปิดหน้าตั้งค่าตรงๆ ตรวจให้ครั้งแรก
  }

  // ---------- แบบฟอร์ม ----------
  function openForm(title, body, onSave, onDelete) {
    const f = $('#form');
    f.innerHTML = `<h1 tabindex="-1" autofocus>${title}</h1>${body}<p id="err" class="danger" role="alert"></p><div class="end">${onDelete ? '<button type="button" class="link danger" id="del" style="margin-right:auto">ลบ</button>' : ''}<button type="button" id="cancel">ยกเลิก</button><button class="pri">บันทึก</button></div>`;
    f.onsubmit = e => { e.preventDefault(); const d = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, v.trim()])); const r = onSave(d); if (typeof r === 'string') { $('#err').textContent = r; return; } $('#dlg').close(); if (typeof r === 'function') r(); }; // onSave คืนข้อความ = ยังบันทึกไม่ได้, คืนฟังก์ชัน = เปิดฟอร์มถัดไปต่อเลย
    $('#cancel').onclick = () => $('#dlg').close();
    if (onDelete) $('#del').onclick = async () => { if (await onDelete()) $('#dlg').close(); };
    $('#dlg').showModal();
    f.querySelector('h1').focus(); // ไม่โฟกัสช่องแรก มือถือจะได้ไม่เด้งตัวเลือกหรือแป้นพิมพ์เอง
  }
  const gone = () => toast('รายการนี้ถูกลบจากอีกเครื่องแล้ว');
  const beHint = f => { const show = () => { $('#be').textContent = f.at.value ? 'ตรงกับ ' + C.fmtAt(f.at.value) : ''; }; f.at.addEventListener('input', show); show(); };
  const names = () => `<datalist id="names">${people().map(p => `<option value="${esc(pname(p))}">`).join('')}</datalist>`;
  const numFields = v => `<div class="two"><label>เลขรับสารบรรณ<input name="regNo" value="${esc(v.regNo)}" placeholder="เช่น 1234/2569" autocomplete="off"></label><label>เลขที่หนังสือ<input name="docNo" value="${esc(v.docNo)}"></label>
      <label>ลงวันที่<input name="docDate" type="date" value="${esc(v.docDate)}"></label><label>จากหน่วยงาน<input name="from" value="${esc(v.from)}"></label></div>`;
  const approved = (l, v = l.approvedOn, hint = ' (ไม่ใส่ก็ได้)') => `<label>วันที่อนุมัติ${hint}<input name="approvedOn" type="date" value="${esc(v)}"></label>`;
  function doneForm(id) {
    const l = letter(id); if (!l) return gone();
    cur = ['done', id]; let next = 'out';
    openForm(l.draft ? 'ทำเสร็จ ลงสารบรรณ' : 'ทำเสร็จ', `<p class="mute" style="margin:0">${esc(titleOf(l))}</p>${l.draft ? numFields(l) : ''}
      <label>บันทึกงานที่ทำ (ไม่ใส่ก็ได้)<textarea name="work"></textarea></label>`,
    d => {
      const l = letter(id); if (!l) return gone();
      const { work, ...x } = d;
      Object.assign(l, x); if (work) addLog({ docId: id, moveId: last(l).id }, work, 'ทั่วไป');
      commit('');
      const to = next; return () => moveForm(id, to); // ลงสารบรรณเมื่อส่งหรือปิดจริงในหน้าถัดไป ถ้ากดยกเลิก งานยังอยู่ในแท็บงาน
    });
    // กดปุ่มไหนไปหน้านั้นทันที
    const f = $('#form'), end = f.querySelector('.end'), shut = document.createElement('button');
    f.querySelector('.pri').textContent = 'เสนอ / ส่งต่อ'; $('#cancel').className = 'link';
    shut.type = 'button'; shut.id = 'shut'; shut.textContent = 'ปิดงาน'; shut.onclick = () => { next = 'close'; f.requestSubmit(); next = 'out'; };
    end.classList.add('pair'); end.prepend(shut);
  }
  function comingForm(v) { // งานกำลังจะมาที่จดจากรุ่นก่อน
    if (!v) return gone();
    const id = v.id; cur = ['soon', id];
    openForm('แก้ไขงานที่กำลังจะมา', `<label>เรื่อง<input name="title" required value="${esc(v.title)}" placeholder="เช่น ขออนุมัติจัดซื้อวัสดุสำนักงาน"></label>
      <label>คาดว่าจะมาวันที่<input name="date" type="date" required value="${esc(v.date)}"></label><label>จากใคร<input name="who" list="names" value="${esc(v.who)}"></label>${names()}<label>หมายเหตุ<textarea name="note">${esc(v.note)}</textarea></label>`,
    d => {
      const r = find('reminders', id); if (!r) return gone();
      Object.assign(r, d); commit('บันทึกแล้ว');
    }, (async () => { const r = find('reminders', id); if (r) trash(r); commit('ย้ายไปถังขยะแล้ว'); return true; }));
  }
  function projectForm(p) {
    const id = p && p.id; cur = ['proj', id];
    openForm(p ? 'แก้ไขโครงการ' : 'เพิ่มโครงการ', `<label>ชื่อโครงการ<input name="name" required value="${esc(p?.name)}" placeholder="เช่น จัดซื้อครุภัณฑ์คอมพิวเตอร์ ปี 2570"></label><label>หมายเหตุ (ไม่ใส่ก็ได้)<textarea name="note">${esc(p?.note)}</textarea></label>`,
    d => {
      if (!d.name) return 'กรุณาใส่ชื่อโครงการ';
      if (projects().some(q => q.id !== id && q.name === d.name)) return 'มีโครงการชื่อนี้แล้ว';
      if (id) { const p = project(id); if (!p) return gone(); Object.assign(p, d); return void commit('บันทึกแล้ว'); }
      location.hash = '#proj-' + addProject(d.name, d.note); commit('เพิ่มโครงการแล้ว');
    }, id && (async () => {
      if (!await ask(`ลบโครงการ "${p.name}"? งานในโครงการยังอยู่ครบ และกู้คืนโครงการได้จากถังขยะ`)) return false;
      const it = project(id); if (it) trash(it); location.hash = '#projects'; commit('ย้ายโครงการไปถังขยะแล้ว'); return true;
    }));
  }
  function addProject(name, note = '') { const id = uid(); db.jobs.push({ id, project: true, name, note, checklist: [], createdAt: new Date().toISOString() }); return id; }
  // เพิ่มงานใหม่ถามเท่าที่จำเป็น วันที่จะทำกับความเร่งด่วนอยู่ในแก้ไขงาน รับจากใครใส่ได้ที่ขั้นแรกของเส้นเวลา
  // โอนสร้างเรื่องใหม่ (prevId): ยกโครงการ หน่วยงาน และหมายเหตุของงานเดิมมาให้ เลขหนังสือเว้นไว้กรอกเอง งานที่ไม่มีโครงการยกชื่อเดิมมาแก้ต่อ
  function letterForm(l, head, projId, prevId) { // head: หัวข้อที่เปิดอยู่ตอนกดเพิ่ม, projId: เพิ่มจากหน้าโครงการ
    const id = l && l.id, prev = !l && prevId && letter(prevId); cur = ['let', id, head, projId, prevId];
    const v = l || (prev ? { title: project(prev.projectId) ? '' : prev.title, projectId: prev.projectId, from: prev.from, note: prev.note } : { projectId: projId }), was = projectOf(v), binned = was?.deletedAt && was;
    openForm(l ? 'แก้ไขงาน' : prev ? 'โอนสร้างเรื่องใหม่' : 'รับงาน/เพิ่มงาน', `${prev ? `<p class="mute" style="margin:0">ต่อจาก ${esc(titleOf(prev))}</p>` : ''}<label>เรื่อง<input name="title" required value="${esc(v.title)}" placeholder="เช่น ขออนุมัติจัดซื้อวัสดุสำนักงาน"></label>
      ${l ? '' : `<div class="two"><label>หัวข้อ<select name="head">${heads(Object.hasOwn(TODO, head || '') ? head : 'in')}</select></label>`}<label>โครงการ<select name="project">${opts([['', 'ไม่อยู่ในโครงการ'], ...(binned ? [[binned.id, `${binned.name} (อยู่ในถังขยะ)`]] : []), ...projects().map(p => [p.id, p.name]), ['new', 'เพิ่มโครงการใหม่…']], projectOf(v)?.id)}</select></label>${l ? '' : '</div>'}<label id="pn" hidden>ชื่อโครงการใหม่<input name="projName"></label>
      ${l ? '' : `<label id="on" hidden><span></span> (ไม่ใส่ก็ได้)<input name="doOn" type="date"></label><label class="got">${prev ? 'วันเวลาที่เริ่ม' : 'วันเวลาที่ได้รับ'}<input name="at" type="datetime-local" required value="${nowAt()}"></label><div id="be" class="mute got"></div>
      <label class="got">คำสั่งการ / เกษียนที่แทงมา<textarea name="mnote"></textarea></label>`}
      ${l ? `<div class="two"><label>${dayName(l)} (ไม่ใส่ก็ได้)<input name="doOn" type="date" value="${esc(v.doOn)}"></label><label>ความเร่งด่วน<select name="urgency">${opts(URGENCY, v.urgency)}</select></label></div>` : ''}
      <details${(l && !l.draft) || v.regNo || v.docNo || v.docDate || v.from || v.note || v.approvedOn ? ' open' : ''}><summary>เลขหนังสือ / หมายเหตุ (ใส่ทีหลังได้)</summary>${numFields(v)}${l && (!l.draft || l.approvedOn) ? approved(l) : ''}
      <label>หมายเหตุ<textarea name="note">${esc(v.note)}</textarea></label></details>`,
    d => {
      const { at, mnote, head: to, project: pick, projName, ...x } = d;
      if (pick === 'new' && !projName) return 'กรุณาใส่ชื่อโครงการใหม่';
      if (pick && pick !== 'new' && !project(pick) && pick !== (id && letter(id)?.projectId)) return 'โครงการนี้ถูกลบจากอีกเครื่องแล้ว กรุณาเลือกใหม่';
      const chosen = () => pick === 'new' ? projects().find(p => p.name === projName)?.id || addProject(projName) : pick; // ชื่อซ้ำใช้โครงการเดิม
      if (id) {
        const l = letter(id); if (!l) return gone();
        Object.assign(l, x, { projectId: chosen() }); commit('บันทึกแล้ว'); return;
      }
      const pre = to === 'soon', slot = to === 'in' || to === 'now' ? '' : to, doOn = to === 'now' ? today() : pre || to === 'later' ? x.doOn : '';
      if (to === 'later' && doOn && doOn <= today()) return 'อนาคตต้องเป็นวันตั้งแต่พรุ่งนี้ไป ถ้าจะทำวันนี้ให้เลือกหัวข้อ "ทำวันนี้"';
      const moves = [{ id: uid(), kind: 'in', createdAt: new Date().toISOString(), who: '', at: pre ? nowAt() : at.slice(0, 16), note: mnote }], bad = C.checkMoves(moves, nowAt());
      if (bad) return bad;
      const n = { id: uid(), createdAt: new Date().toISOString(), urgency: URGENCY[0], ...x, slot, doOn, projectId: chosen(), draft: true, moves }; if (pre) n.pre = true; if (prev) n.prevId = prevId; db.letters.push(n);
      tk = to; if (!projId && location.hash !== '#todo') location.hash = '#todo'; // รับแล้วไปอยู่ในงานที่ต้องทำ ถ้าเพิ่มจากหน้าโครงการให้อยู่หน้าเดิม
      commit(`${prev ? 'สร้างเรื่องใหม่' : 'เพิ่ม'}ใน "${TODO[to][0]}" แล้ว`);
    }, id && (async () => {
      if (!await ask(`ลบงาน "${titleOf(l)}" พร้อมบันทึกและเตือนความจำของงานนี้? กู้คืนได้จากถังขยะ`)) return false;
      const it = letter(id); if (it) trash(it); location.hash = '#' + from; commit('ย้ายงานไปถังขยะแล้ว'); return true;
    }));
    const f = $('#form'), t = () => { $('#pn').hidden = f.elements.project.value !== 'new'; }; f.elements.project.oninput = t; t();
    if (l) return;
    beHint(f);
    // อนาคตกับกำลังจะมาใส่วันได้ งานที่ยังไม่มาไม่ต้องถามวันรับ
    const h = f.elements.head, u = () => {
      const soon = h.value === 'soon'; f.at.disabled = soon; f.querySelectorAll('.got').forEach(e => { e.hidden = soon; });
      $('#on').hidden = !soon && h.value !== 'later'; $('#on span').textContent = dayName({ slot: h.value });
    };
    h.oninput = u; u();
  }
  function moveForm(id, kind, mid) {
    const l = letter(id), m = mid && l.moves.find(x => x.id === mid); if (mid && !m) return gone();
    kind = m ? m.kind : kind; cur = ['move', id, kind, mid];
    const P = people(), prev = last(l), out = kind === 'out', v = m || { at: nowAt(), who: kind === 'in' && prev.kind === 'out' ? prev.who : '', action: ACTIONS[0] };
    const title = m ? esc(moveText(m)) : out ? 'เสนอ / ส่งงาน' : kind === 'close' ? 'ปิดงาน' : 'รับงานกลับ';
    const L = m ? stepLogs(l, mid) : [], shut = kind === 'close' && !m, shutAt = kind === 'close' && m === prev; // shutAt: แตะขั้นปิดงานล่าสุดเพื่อดูหรือแก้
    // แตะขั้นไหนก็จดงานของขั้นนั้นได้ ส่วนการแก้ไขขั้นตอนพับไว้
    openForm(title, `<p class="mute" style="margin:0">${esc(titleOf(l))}${m ? ' · ' + C.fmtAt(m.at) : ''}</p>
      ${L.length && !shutAt ? `<ul class="list notes">${L.map(x => `<li><button type="button" class="ev" title="แตะเพื่อแก้ไข" data-log="${esc(x.id)}"><span class="mute">${C.fmtAt(x.at)}</span><span class="pre">${esc(x.text)}</span></button></li>`).join('')}</ul>` : ''}
      ${shut ? approved(l, l.approvedOn || today(), '') : shutAt ? approved(l) : ''}${shutAt && L.length ? L.map(x => `<label>บันทึกงาน<textarea name="log:${esc(x.id)}">${esc(x.text)}</textarea></label>`).reverse().join('') : m || shut ? `<label>บันทึกงาน${shut ? 'ก่อนปิด (ไม่ใส่ก็ได้)' : ''}<textarea name="work"></textarea></label>` : ''}${m || shut ? `<details><summary>${shut ? 'วันเวลาที่ปิดงาน' : 'แก้ไขขั้นตอนนี้'}</summary>` : ''}
      ${out && !m ? `<label>ส่งถึง<select name="person">${opts([...P.map(p => [p.id, pname(p)]), ['other', 'พิมพ์ชื่ออื่น…']], P[0]?.id || 'other')}</select></label>
        <div id="other"><label>ชื่อผู้รับ<input name="who"></label><label class="check"><input type="checkbox" name="keep" checked> เก็บชื่อนี้ไว้ในรายชื่อ</label></div>`
        : kind === 'close' ? '' : `<label>${out ? 'ส่งถึง' : 'รับจากใคร'}<input name="who" list="names" value="${esc(v.who)}"${out ? ' required' : ''}></label>${names()}`}
      ${out ? `<label>เพื่อ<select name="action">${opts(ACTIONS.includes(v.action) ? ACTIONS : [v.action || '', ...ACTIONS], v.action)}</select></label>` : ''}
      <label>วันเวลา${out ? 'ที่เสนอ / ส่ง' : kind === 'close' ? 'ที่ปิดงาน' : 'ที่ได้รับ'}<input name="at" type="datetime-local" required value="${v.at}"></label><div id="be" class="mute"></div>
      ${kind === 'in' && (!m || m !== l.moves[0]) ? `<label>แก้ไข (ไม่มีก็ว่างไว้)<input name="fix" value="${esc(v.fix)}" placeholder="เช่น คำผิด"></label>` : ''}
      ${shut ? '' : `<label>${kind === 'in' ? 'คำสั่งการ / เกษียน' : 'หมายเหตุ'}<textarea name="note">${esc(v.note)}</textarea></label>`}${m || shut ? '</details>' : ''}${kind === 'in' && !m ? `<label>จะทำวันที่ (ไม่ใส่ก็ได้)<input name="doOn" type="date" value=""></label>` : ''}`,
    d => {
      const l = letter(id); if (!l) return gone();
      const x = { at: d.at.slice(0, 16), note: d.note || '', who: d.who || '' }, nid = mid || uid(); if (out) x.action = d.action; if ('fix' in d) x.fix = d.fix;
      const old = m && l.moves.find(y => y.id === mid); if (m && !old) return gone();
      const same = m && Object.keys(x).every(k => (old[k] || '') === x[k]), dated = 'approvedOn' in d && d.approvedOn !== (l.approvedOn || '');
      // บันทึกของขั้นปิดงานอยู่ในช่องให้แก้ได้เลย คู่กับวันที่อนุมัติ ลบข้อความจนว่าง = ย้ายไปถังขยะ
      const notes = Object.keys(d).filter(k => k.startsWith('log:')).map(k => [find('logs', k.slice(4)), d[k].replace(/\r\n/g, '\n')]).filter(([x, t]) => x && !x.deletedAt && x.text !== t);
      if (same && !dated && !d.work && !notes.length) return;
      const p = out && !m && db.people.find(p => p.id === d.person);
      if (p) x.who = pname(p); else if (out && !x.who) return 'กรุณาใส่ชื่อผู้รับ';
      const moves = m ? l.moves.map(y => y.id === mid ? { ...y, ...x } : y) : [...l.moves, { id: nid, kind, createdAt: new Date().toISOString(), ...x }];
      const bad = !same && C.checkMoves(moves, nowAt()); if (bad) return bad;
      l.moves = moves; if (dated) l.approvedOn = d.approvedOn; if (!m) { l.doOn = d.doOn || ''; l.slot = ''; l.pre = false; if (kind !== 'in') { l.draft = false; dt = kind; } } // ออกจากมือเราแล้วจึงลงสารบรรณ วันทำเดิมไม่ใช้ต่อ
      if (out && !m && !p && d.keep && !db.people.some(q => pname(q) === x.who)) addPerson(x.who, '');
      if (d.work) addLog({ docId: id, moveId: nid }, d.work, 'ทั่วไป');
      for (const [x, t] of notes) t ? Object.assign(x, { text: t, editedAt: new Date().toISOString() }) : trash(x);
      commit(m ? (d.work ? 'บันทึกแล้ว ' + C.fmtAt(nowAt()) : 'แก้ไขแล้ว') : out ? `บันทึกว่าส่งถึง ${x.who} แล้ว` : kind === 'close' ? 'ปิดงานแล้ว' : 'รับกลับแล้ว อยู่ในแท็บงาน');
    }, m && l.moves.length > 1 && last(l).id === mid && (async () => { // ลบได้เฉพาะขั้นล่าสุด เส้นทางจะได้ไม่ขาดตอน
      if (!await ask('ลบขั้นตอนล่าสุดนี้? งานจะกลับไปอยู่ขั้นก่อนหน้า และกู้คืนขั้นนี้ไม่ได้')) return false;
      const l = letter(id); if (!l || l.moves.length < 2 || last(l).id !== mid) { gone(); return true; }
      l.moves = l.moves.slice(0, -1); commit('ลบขั้นตอนแล้ว'); return true;
    }));
    const f = $('#form'); beHint(f); if (shut) f.querySelector('.pri').textContent = 'ปิดงาน';
    if (m && $('#del')) { $('#del').textContent = 'ลบขั้นตอนนี้'; f.querySelector('details').append($('#del')); }
    f.querySelectorAll('[data-log]').forEach(b => { b.onclick = () => { // บันทึกที่พิมพ์ค้างก่อน แล้วค่อยเปิดบันทึกเก่าให้แก้
      f.requestSubmit();
      if (!$('#dlg').open) { const x = find('logs', b.dataset.log); if (x) logForm(x); }
    }; });
    if (f.elements.person) { const t = () => { $('#other').hidden = f.elements.person.value !== 'other'; }; f.elements.person.oninput = t; t(); }
  }
  const addPerson = (name, role) => db.people.push({ id: uid(), name, role, order: Math.max(0, ...db.people.map(p => p.order || 0)) + 1 });
  function personForm(p) {
    const id = p.id; cur = ['per', id];
    openForm('แก้ไขรายชื่อ', `<label>ชื่อ<input name="name" required value="${esc(p.name)}"></label><label>ตำแหน่ง<input name="role" value="${esc(p.role)}"></label>`,
      d => { const p = find('people', id); if (!p) return gone(); Object.assign(p, d); commit('บันทึกแล้ว'); },
      async () => { if (!await ask(`ลบ "${p.name}" ออกจากรายชื่อ? ประวัติการส่งเดิมไม่หาย`)) return false; db.people = db.people.filter(x => x.id !== id); commit('ลบแล้ว'); return true; });
  }
  function remForm(r, docId) {
    const id = r && r.id; cur = ['rem', id, docId]; docId = r ? r.docId : docId;
    const v = r || { date: C.ymd(new Date()), lead: 0 };
    openForm(r ? 'แก้ไขเตือนความจำ' : 'เพิ่มเตือนความจำ', `<label>เรื่องที่ต้องทำ<input name="title" required value="${esc(v.title)}" placeholder="เช่น ครบกำหนดส่งมอบงาน"></label>
      <div class="two"><label>วันที่<input name="date" type="date" required value="${v.date}"></label><label>เวลา (ไม่ใส่ก็ได้)<input name="time" type="time" value="${esc(v.time)}"></label></div>
      <div id="be" class="mute"></div>
      <details><summary>คำนวณวันครบกำหนด</summary><div class="two"><label>นับจากวันที่<input id="from" type="date" value="${C.ymd(new Date())}"></label><label>บวกอีกกี่วัน<input id="plus" type="number" step="1" min="-3650" max="3650" placeholder="เช่น 30"></label></div>
      <label>นับแบบ<select id="unit"><option value="cal">วันปฏิทิน (นับทุกวัน)</option><option value="work">วันทำการ (ข้ามเสาร์-อาทิตย์และวันหยุด)</option></select></label>
      <div id="how" class="mute" role="status"></div><p class="mute">วันถัดจากวันตั้งต้นเป็นวันที่ 1 กรุณาตรวจกับสัญญาหรือระเบียบอีกครั้ง</p></details>
      <div class="two"><label>ขึ้นเตือนล่วงหน้า<select name="lead">${opts([['0', 'ตามปกติ (7 วัน)'], ['14', '14 วัน'], ['30', '30 วัน'], ['60', '60 วัน']], String(v.lead || 0))}</select></label><label>ทำซ้ำ<select name="repeat">${opts([['', 'ไม่ซ้ำ'], ['monthly', 'ทุกเดือน'], ['yearly', 'ทุกปี']], v.repeat)}</select></label></div>
      ${docId ? `<p class="mute">งาน: ${esc(titleOf(letter(docId)))}</p>` : ''}`,
    d => {
      const r = id && find('reminders', id); if (id && !r) return gone();
      d.docId = docId || null; d.lead = Number(d.lead); d.day = r && r.date === d.date && r.day ? r.day : Number(d.date.slice(8));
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
        none.length ? `ยังไม่ได้ใส่วันหยุดปี ${none.join(', ')} ผลอาจคลาดเคลื่อน เพิ่มได้ที่ "ตั้งค่า"` : ''].filter(Boolean).join(' · ');
    }
    f.date.oninput = show; $('#from').oninput = $('#plus').oninput = $('#unit').oninput = calc; show();
  }
  function logForm(l) {
    const id = l.id; cur = ['log', id];
    openForm('แก้ไขบันทึก', `<label>วันเวลาที่เกิดเหตุการณ์<input name="at" type="datetime-local" required value="${l.at}"></label><label>ประเภท<select name="type">${opts(LOG_TYPES.includes(l.type) ? LOG_TYPES : [l.type, ...LOG_TYPES], l.type)}</select></label>
      ${l.docId ? `<p class="mute">งาน: ${esc(titleOf(letter(l.docId)))}</p>` : ''}<label>รายละเอียด<textarea name="text" required>${esc(l.text)}</textarea></label>`,
    d => { const l = find('logs', id); if (!l) return gone(); d.at = d.at.slice(0, 16); Object.assign(l, d, { editedAt: new Date().toISOString() }); commit('แก้ไขแล้ว'); },
    async () => { const l = find('logs', id); if (l) trash(l); commit('ย้ายไปถังขยะแล้ว'); return true; });
  }
  const canDownload = () => !claude || !!saver;
  async function download(name, text, type) {
    if (claude) {
      try { return (await saver.save({ filename: name, data: text })).status === 'saved'; }
      catch (e) { if (e.code !== 'declined') toast('บันทึกไฟล์ในมุมมองนี้ไม่ได้ ลองเปิดหน้านี้ในเบราว์เซอร์บนคอมพิวเตอร์'); return false; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return true;
  }

  const LIST = { soon: 'reminders', done: 'letters', rem: 'reminders', log: 'logs', let: 'letters', move: 'letters', per: 'people', proj: 'jobs' };
  const inTrash = (k, id) => db[LIST[k]].find(x => x.id === id && x.deletedAt);
  function purge(k, id) {
    if (k === 'let') for (const n of ['logs', 'reminders']) db[n] = db[n].filter(x => x.docId !== id);
    if (k === 'proj') for (const l of db.letters) if (l.projectId === id) { l.title = titleOf(l); l.projectId = ''; } // เก็บชื่อโครงการไว้ในชื่องานก่อนตัดออก
    db[LIST[k]] = db[LIST[k]].filter(x => x.id !== id);
  }
  const acts = {
    'proj-new': () => projectForm(), 'proj-edit': id => project(id) ? projectForm(project(id)) : gone(), 'proj-add': id => letterForm(null, '', id),
    'let-new': () => letterForm(null, tk), 'let-edit': id => letterForm(letter(id)), 'let-next': id => letter(id) ? letterForm(null, '', '', id) : gone(),
    'let-send': id => moveForm(id, 'out'), 'let-recv': id => moveForm(id, 'in'), 'let-close': id => moveForm(id, 'close'),
    'todo-tab': id => { tk = id; render(); }, 'todo-done': id => doneForm(id),
    'soon-edit': id => comingForm(find('reminders', id)), 'let-got': id => { const l = letter(id); if (!l) return gone(); putIn(l, 'in'); commit('รับงานแล้ว'); },
    'let-tab': id => { dt = id; render(); },
    'move-edit': (id, el) => moveForm(el.dataset.job, '', id),
    'let-csv': () => { const now = nowAt(); download(`ทะเบียนสารบรรณ-${C.ymd(new Date())}.csv`, C.makeCSV([['เลขรับสารบรรณ', 'เลขที่หนังสือ', 'ลงวันที่', 'เรื่อง', 'จาก', 'ความเร่งด่วน', 'รับครั้งแรก', 'ส่งล่าสุดถึง', 'ส่งล่าสุดเมื่อ', 'สถานะ', 'รวมอยู่กับเรา', 'โครงการ', 'วันที่อนุมัติ'], ...logged().sort((a, b) => byAge(b, a)).map(l => { // ปุ่มอยู่ในหน้าตั้งค่า จึงส่งออกครบทุกงาน ไม่ตามช่องที่เลือกค้างไว้ในทะเบียน
      const o = l.moves.filter(m => m.kind === 'out').pop();
      return [l.regNo, l.docNo, l.docDate && C.fmtDate(l.docDate), titleOf(l), l.from, l.urgency, C.fmtAt(l.moves[0].at), o?.who, o && C.fmtAt(o.at), place(l), C.totalText(l.moves, 'in', now), project(l.projectId)?.name, l.approvedOn && C.fmtDate(l.approvedOn)];
    })]), 'text/csv'); },
    'per-edit': id => personForm(find('people', id)),
    'per-up': id => { const L = people(), i = L.findIndex(p => p.id === id); if (i > 0) { [L[i - 1], L[i]] = [L[i], L[i - 1]]; L.forEach((p, n) => { p.order = n + 1; }); commit(); } },
    'rem-doc': id => remForm(null, id),
    'rem-edit': id => remForm(find('reminders', id)), 'log-edit': id => logForm(find('logs', id)),
    'rem-done': id => {
      const r = find('reminders', id);
      if (r.doneAt) { r.doneAt = null; addLog(r, `ยกเลิกการทำเสร็จ: ${r.title}`); return commit(); }
      addLog(r, `ทำแล้ว: ${r.title} (กำหนด ${C.fmtDue(r)})`);
      if (r.repeat) { r.date = C.nextDue(r); return commit(`บันทึกแล้ว รอบถัดไป ${C.fmtDate(r.date)}`); }
      r.doneAt = nowAt(); commit('ทำแล้ว ลงบันทึกให้เรียบร้อย');
    },
    'trash-back': (id, el) => { const x = inTrash(el.dataset.kind, id); if (!x) return gone(); x.deletedAt = null; commit('กู้คืนแล้ว'); },
    'trash-purge': async (id, el) => {
      const { kind } = el.dataset;
      if (!await ask('ลบถาวร? หลังจากนี้กู้คืนไม่ได้')) return;
      if (inTrash(kind, id)) purge(kind, id);
      commit('ลบถาวรแล้ว');
    },
    'trash-empty': async () => {
      const L = trashed().map(([k, x]) => [k, x.id]);
      if (!await ask(`ลบถาวรทั้งหมด ${L.length} รายการ? หลังจากนี้กู้คืนไม่ได้`)) return;
      for (const [k, id] of L) if (inTrash(k, id)) purge(k, id);
      commit('ล้างถังขยะแล้ว');
    },
    'hol-fix': y => {
      const have = holidays(), add = C.fixedHolidays(y).filter(h => !have.has(h.id));
      db.holidays.push(...add); commit(add.length ? `เพิ่ม ${add.length} วันแล้ว` : 'มีครบแล้ว');
    },
    'hol-del': id => { db.holidays = db.holidays.filter(h => h.id !== id); commit('ลบวันหยุดแล้ว'); },
    csv: () => download(`บันทึกเดิม-${C.ymd(new Date())}.csv`, C.makeCSV([['วันที่เกิดเหตุการณ์', 'ประเภท', 'งาน', 'รายละเอียด', 'แก้ไขภายหลัง'], ...plainLogs().map(l => [C.fmtAt(l.at), l.type, ownerName(l), l.text, l.editedAt ? 'ใช่' : ''])]), 'text/csv'),
    ics: () => { const L = [...live('reminders').filter(r => !r.doneAt), ...under('soon').filter(l => l.doOn).map(l => ({ id: l.id, title: titleOf(l), date: l.doOn, note: l.note }))]; if (!L.length) return toast('ยังไม่มีเตือนความจำให้ส่งออก'); download('เตือนงาน.ics', C.makeICS(L, ownerName, new Date()), 'text/calendar'); },
    backup: async () => {
      if (st.broken) return toast('อ่านข้อมูลเดิมไม่ได้ ใช้ปุ่มดาวน์โหลดข้อมูลดิบแทน');
      const at = new Date().toISOString();
      if (!await download(`สำรองสารบรรณ-${C.ymd(new Date())}.json`, JSON.stringify({ ...db, lastBackup: at }, null, 2), 'application/json')) return;
      db.lastBackup = at; commit('สร้างไฟล์สำรองแล้ว');
    },
    'code-new': () => openBook(book.draft(), true),
    'code-copy': () => copy(book.show(fresh), 'คัดลอกรหัสแล้ว'),
    'code-start': () => openBook(fresh),
    'code-link': () => copy(bookLink(code), 'คัดลอกลิงก์แล้ว'),
    'code-show': () => ask(`รหัสสมุด: ${book.show(code)}`),
    'code-out': async () => {
      const n = book.unsent();
      if (!await ask(`ออกจากเครื่องนี้? ข้อมูลในเครื่องนี้จะถูกลบ แต่ข้อมูลออนไลน์ยังอยู่${n ? ` และมี ${n} รายการที่ยังไม่ได้ส่งขึ้น จะหายไป` : ''} ต้องใช้รหัสสมุดเพื่อเปิดอีกครั้ง`)) return;
      book.forget(); location.reload();
    },
    'ver-check': checkVersion,
    'ver-use': () => location.reload(),
    raw: () => download('ข้อมูลดิบ.txt', store.raw(), 'text/plain'),
    retry: () => store.retry(),
    restore: () => $('#file').click(),
  };
  document.addEventListener('toggle', e => { if (e.target.id === 'jot' && e.target.isConnected) notesFor = e.target.open ? page : ''; }, true);
  document.addEventListener('invalid', e => { const d = e.target.closest('details'); if (d) d.open = true; }, true); // ช่องที่กรอกผิดอยู่ในส่วนที่พับ ต้องเปิดให้เห็น
  document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act](b.dataset.id, b); });
  document.addEventListener('submit', e => {
    const f = e.target, k = f.dataset.form; if (!k) return;
    e.preventDefault(); const d = new FormData(f), text = d.get('text').trim(); if (!text) return;
    if (k === 'code') return openBook(book.readCode(text));
    f.reset(); drafts[page] = {};
    if (k === 'hol') { const id = d.get('date'); db.holidays = db.holidays.filter(h => h.id !== id).concat({ id, name: text }); commit('เพิ่มวันหยุดแล้ว'); }
    else if (k === 'person') { addPerson(text, d.get('role').trim()); commit('เพิ่มรายชื่อแล้ว'); }
    else { addLog({ docId: d.get('docId') }, text, d.get('type')); commit('บันทึกแล้ว ' + C.fmtAt(nowAt())); }
  });
  document.addEventListener('input', e => {
    if (e.target.dataset.q) { dq = e.target.value; $('#rows').innerHTML = docRows(); }
  });
  document.addEventListener('change', e => { if (e.target.dataset.move) moveTo(e.target.dataset.move, e.target.value); });
  document.addEventListener('change', async e => {
    if (e.target.id !== 'file' || !e.target.files[0]) return;
    try {
      const x = C.checkBackup(JSON.parse(await e.target.files[0].text()));
      const pj = x.jobs.filter(j => j.project).length, oj = x.jobs.length - pj;
      if (await ask(`กู้คืน ${x.letters.length} งาน${pj ? ` ${pj} โครงการ` : ''}${oj ? ` ${oj} งานพัสดุเดิม` : ''} ${x.logs.length} บันทึก ${x.reminders.length} เตือนความจำ โดยแทนที่ข้อมูลทั้งหมดในเครื่องนี้?`)) { db = x; st.broken = false; render(); if (await store.save(db, true)) toast('กู้คืนแล้ว'); }
    } catch (err) { toast(err instanceof SyntaxError ? 'อ่านไฟล์ไม่ได้ กรุณาเลือกไฟล์สำรองนามสกุล .json' : err.message); }
    e.target.value = '';
  });
  window.addEventListener('hashchange', () => { if (book && location.hash.startsWith('#k=')) return location.reload(); render(); checkVersion(); scrollTo(0, 0); });
  // ข้อมูลจากอีกเครื่องเข้ามา: ถ้ากำลังพิมพ์อยู่ รอให้พิมพ์เสร็จก่อนค่อยวาดหน้าใหม่
  const refresh = () => { if (typing()) late = true; else render(); };
  document.addEventListener('focusout', () => setTimeout(() => { if (late && !typing()) render(); }, 600));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && st.status === 'ready') refresh(); });
  window.addEventListener('beforeunload', e => { if (st.saving || (online && st.failed)) e.preventDefault(); });
  $('#dlg').addEventListener('close', () => { if ($('#dlg').open) return; cur = null; document.querySelectorAll('[data-act=todo-done]').forEach(c => { c.checked = false; }); });

  const openers = { rem: (id, ...a) => remForm(id && find('reminders', id), a.pop()), let: (id, ...a) => letterForm(id && letter(id), ...a), proj: id => projectForm(id && project(id)), done: doneForm, soon: id => comingForm(find('reminders', id)), move: moveForm, per: id => personForm(find('people', id)), log: id => logForm(find('logs', id)) };
  // งานที่จดไว้ในเครื่องนี้ก่อนมีรหัสสมุด ย้ายเข้าสมุดให้ครั้งเดียว
  async function moveOld() {
    const KEY = 'phasadu-helper'; let old, n = 0;
    try { const raw = localStorage.getItem(KEY); if (!raw) return; old = C.checkBackup(JSON.parse(raw)); } catch (e) { return; }
    for (const k of ['jobs', 'reminders', 'logs', 'holidays', 'letters', 'people']) for (const x of old[k]) if (!db[k].some(y => y.id === x.id)) { db[k].push(x); n++; }
    if (n && !await store.save(db)) return;
    localStorage.removeItem(KEY);
    if (n) { refresh(); toast(`ย้ายข้อมูลเดิมในเครื่องนี้ ${n} รายการเข้าสมุดแล้ว`); }
  }
  const hooks = {
    onData: d => { db = d; refresh(); if (code) setTimeout(moveOld); if (reopen) { const f = reopen; reopen = null; restoreForm(f); } },
    onState: s => { const was = st.status; st = s; status(); if (was !== s.status && s.status !== 'ready' && s.status !== 'lost') render(); },
  };
  // หน้าเว็บถูกอัปเดตระหว่างกรอกอยู่: คืนข้อความและแบบฟอร์มที่เปิดค้างไว้
  let reopen = null;
  function restoreForm({ cur: [k, id, ...rest], values }) {
    if (!openers[k] || (id && !find(LIST[k], id))) return;
    openers[k](id, ...rest);
    for (const [n, v] of Object.entries(values)) if ($('#form').elements[n]) $('#form').elements[n].value = v;
    $('#form').querySelectorAll('select').forEach(s => s.oninput?.()); // ช่องที่ซ่อนตามตัวเลือก ให้ตรงกับค่าที่คืนมา
  }
  const store = claude ? Store.cloud(claude, hooks) : code ? book.store(code, hooks) : Store.local(hooks);
  function boot(d) {
    drafts = d?.drafts || {}; reopen = d?.form || null;
    if (book && location.hash.startsWith('#k=')) return fromLink();
    render(); if (gated()) return; store.start();
    if (claude) claude.use('downloads').then(x => { saver = x; if (st.status === 'ready') refresh(); }).catch(() => {});
  }
  async function fromLink() { // เปิดจากลิงก์ที่มีรหัส เอารหัสออกจากแถบที่อยู่ทันที
    const c = book.readCode(location.hash); history.replaceState(null, '', '#todo');
    if (c && c === code) return boot();
    const n = book.unsent();
    if (code && !await ask(`ลิงก์นี้เป็นสมุดคนละเล่มกับที่ใช้อยู่ในเครื่องนี้ เปลี่ยนไปใช้เล่มใหม่?${n ? ` มี ${n} รายการของเล่มเดิมที่ยังไม่ได้ส่งขึ้น จะหายไป` : ''}`)) return boot();
    render(); if (code) { if (!c || !await book.check(c).catch(() => false)) { toast('เปิดสมุดจากลิงก์นี้ไม่ได้'); return boot(); } book.forget(); }
    openBook(c);
  }
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => { keep(); return { drafts, form: cur && { cur: cur.map(x => x ?? null), values: Object.fromEntries(new FormData($('#form'))) } }; });
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);

  if (book) {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
    const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'manifest.webmanifest'; document.head.append(l);
    navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
})();
