// ตรรกะล้วน ไม่ยุ่งกับหน้าจอ ใช้ได้ทั้งในเบราว์เซอร์และใน node (สำหรับทดสอบ)
(function (root) {
  'use strict';
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const pad = n => String(n).padStart(2, '0');

  // วันที่เก็บเป็น 'YYYY-MM-DD' และเวลาเป็น 'HH:mm' ตามเวลาเครื่อง (ค.ศ.) แสดงผลเป็น พ.ศ.
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const addMonths = (s, n, day) => {
    const d = parse(s), want = day || d.getDate();
    const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
    return ymd(new Date(d.getFullYear(), d.getMonth() + n, Math.min(want, last)));
  };
  const utc = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
  // วันทำการ: ไม่ใช่เสาร์-อาทิตย์ และไม่อยู่ในรายการวันหยุดที่ผู้ใช้ใส่ (Map ของ วันที่ → ชื่อวันหยุด)
  const isWorkday = (s, hol) => { const d = parse(s).getDay(); return d !== 0 && d !== 6 && !hol.has(s); };
  function addWorkdays(s, n, hol) { // วันถัดจากวันตั้งต้นที่เป็นวันทำการ นับเป็นวันที่ 1
    const step = n < 0 ? -1 : 1;
    for (let left = Math.abs(n); left > 0;) { s = addDays(s, step); if (isWorkday(s, hol)) left--; }
    return s;
  }
  function workdaysBetween(a, b, hol) { let n = 0; while (a < b) { a = addDays(a, 1); if (isWorkday(a, hol)) n++; } return n; }
  const nextWorkday = (s, hol) => { while (!isWorkday(s, hol)) s = addDays(s, 1); return s; };
  // เฉพาะวันที่ตรงกันทุกปี ไม่รวมวันพระใหญ่ วันพืชมงคล และวันหยุดชดเชย
  const FIXED = [['01-01', 'วันขึ้นปีใหม่'], ['04-06', 'วันจักรี'], ['04-13', 'วันสงกรานต์'], ['04-14', 'วันสงกรานต์'], ['04-15', 'วันสงกรานต์'], ['05-04', 'วันฉัตรมงคล'],
    ['06-03', 'วันเฉลิมพระชนมพรรษาพระบรมราชินี'], ['07-28', 'วันเฉลิมพระชนมพรรษา ร.10'], ['08-12', 'วันแม่แห่งชาติ'], ['10-13', 'วันนวมินทรมหาราช'],
    ['10-23', 'วันปิยมหาราช'], ['12-05', 'วันพ่อแห่งชาติ'], ['12-10', 'วันรัฐธรรมนูญ'], ['12-31', 'วันสิ้นปี']];
  const fixedHolidays = year => FIXED.map(([d, name]) => ({ id: `${year}-${d}`, name }));
  const fmtDate = s => { const d = parse(s); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`; };
  const fmtDue = r => fmtDate(r.date) + (r.time ? ` ${r.time} น.` : '');
  const fmtAt = at => `${fmtDate(at.slice(0, 10))} ${at.slice(11, 16)} น.`;

  // เส้นทางหนังสือ: แต่ละ move เริ่มช่วงใหม่ จบเมื่อ move ถัดไปเริ่ม (in = อยู่กับเรา, out = อยู่กับผู้อื่น, close = ปิดเรื่อง)
  const minutes = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 6e4));
  const segments = (moves, now) => moves.map((m, i) => { const end = moves[i + 1] ? moves[i + 1].at : now; return { ...m, end, min: minutes(m.at, end) }; });
  const totalMin = (moves, kind, now) => segments(moves, now).reduce((n, s) => n + (s.kind === kind ? s.min : 0), 0);
  // ไม่ถึง 24 ชม. แสดงเป็นนาที/ชั่วโมง เกินนั้นนับตามวันที่ ให้ตรงกับวิธีนับวันทำการ
  const fmtSpan = (min, days) => min < 60 ? `${min} นาที` : min < 1440 ? `${Math.floor(min / 60)} ชม.` : `${Math.max(1, days)} วัน`;
  const dayDiff = (a, b) => daysBetween(a.slice(0, 10), b.slice(0, 10));
  const totalText = (moves, kind, now) => fmtSpan(totalMin(moves, kind, now),
    segments(moves, now).reduce((n, s) => n + (s.kind === kind ? dayDiff(s.at, s.end) : 0), 0));
  function heldText(a, b, hol) {
    const n = minutes(a, b);
    return fmtSpan(n, dayDiff(a, b)) + (n < 1440 ? '' : ` (${workdaysBetween(a.slice(0, 10), b.slice(0, 10), hol)} วันทำการ)`);
  }
  // รวมเส้นทางกับบันทึกงานเป็นลำดับเดียว เก่าไปใหม่
  function timeline(moves, logs, now) {
    const L = logs.slice().sort((a, b) => (a.at + (a.createdAt || '')).localeCompare(b.at + (b.createdAt || ''))), out = [];
    // นาทีเดียวกัน ใช้ลำดับที่กดบันทึกจริงตัดสิน
    const before = (g, m) => g.at < m.at || (g.at === m.at && !!g.createdAt && !!m.createdAt && g.createdAt < m.createdAt);
    const until = m => { while (L.length && (!m || before(L[0], m))) out.push({ type: 'log', log: L.shift() }); };
    segments(moves, now).forEach((m, i) => {
      const end = i === moves.length - 1;
      until(m); out.push({ type: 'move', move: m, no: i + 1, last: end }); until(end ? null : moves[i + 1]);
    });
    until();
    return out;
  }
  // รวมขั้นตอนของหนังสือหลายเรื่องในงานเดียวกันเป็นเส้นเดียว (sort คงลำดับเดิมเมื่อเวลาเท่ากัน)
  const mergeMoves = letters => letters.flatMap(l => l.moves.map(m => ({ ...m, doc: l.id }))).sort((a, b) =>
    a.at.localeCompare(b.at) || (a.doc !== b.doc && a.createdAt && b.createdAt ? a.createdAt.localeCompare(b.createdAt) : 0));
  // เวลาต้องเรียงตามลำดับและไม่อยู่ในอนาคต ไม่อย่างนั้นจำนวนวันจะเพี้ยน
  function checkMoves(moves, now) {
    for (let i = 0; i < moves.length; i++) {
      if (moves[i].at > now) return 'วันเวลายังมาไม่ถึง กรุณาตรวจอีกครั้ง';
      if (i && moves[i].at < moves[i - 1].at) return `วันเวลาต้องไม่ก่อนขั้นก่อนหน้า (${fmtAt(moves[i - 1].at)})`;
    }
    return '';
  }
  function bucket(r, now) {
    const n = daysBetween(ymd(now), r.date);
    if (n < 0 || (n === 0 && r.time && r.time < hm(now))) return 'overdue';
    if (n === 0) return 'today';
    // "เตือนล่วงหน้า" ที่ตั้งไว้ยาวกว่า 7 วัน ทำให้รายการขึ้นมาก่อน
    return n <= Math.max(7, r.lead || 0) ? 'soon' : 'later';
  }
  function countdown(r, now) {
    const n = daysBetween(ymd(now), r.date);
    if (n < 0) return `เลยมา ${-n} วัน`;
    if (n === 0) return bucket(r, now) === 'overdue' ? 'เลยเวลาแล้ว' : 'วันนี้';
    return n === 1 ? 'พรุ่งนี้' : `อีก ${n} วัน`;
  }
  const nextDue = r => addMonths(r.date, r.repeat === 'yearly' ? 12 : 1, r.day);
  const byDue = (a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99'));

  const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  function fold(line) { // RFC 5545: บรรทัดละไม่เกิน 75 ไบต์
    let out = '', size = 0;
    for (const ch of line) {
      const b = new TextEncoder().encode(ch).length;
      if (size + b > 73) { out += '\r\n '; size = 1; }
      out += ch; size += b;
    }
    return out;
  }
  function makeICS(list, jobName, now) {
    const c = s => s.replace(/[-:]/g, '');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//phasadu-helper//TH', 'CALSCALE:GREGORIAN'];
    for (const r of list) {
      const job = jobName(r);
      L.push('BEGIN:VEVENT', `UID:${r.id}@phasadu-helper`, `DTSTAMP:${c(now.toISOString().slice(0, 19))}Z`);
      if (r.time) L.push(`DTSTART:${c(r.date)}T${c(r.time)}00`, 'DURATION:PT30M');
      else L.push(`DTSTART;VALUE=DATE:${c(r.date)}`, `DTEND;VALUE=DATE:${c(addDays(r.date, 1))}`);
      if (r.repeat) L.push(`RRULE:FREQ=${r.repeat.toUpperCase()}`);
      L.push(`SUMMARY:${icsText(r.title)}`);
      if (job) L.push(`DESCRIPTION:${icsText('งาน: ' + job)}`);
      // งานทั้งวันเริ่มเที่ยงคืน จึงเลื่อนเสียงเตือนมาเป็น 08:30 น.
      const alarms = [r.time ? '-PT30M' : 'PT8H30M'];
      if (r.lead) alarms.push(r.time ? `-P${r.lead}D` : `-PT${r.lead * 24 - 9}H30M`);
      for (const t of alarms) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(r.title)}`, `TRIGGER:${t}`, 'END:VALARM');
      L.push('END:VEVENT');
    }
    L.push('END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }

  function makeCSV(rows) {
    const cell = v => {
      let s = String(v ?? '');
      // เลขอย่าง 5/2569 หรือ 0123 ให้ Excel เก็บเป็นข้อความ ไม่แปลงเป็นวันที่หรือตัดศูนย์
      if (/^(\d+([/-]\d+)+|0\d+)$/.test(s)) s = `="${s}"`;
      else if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // กัน Excel ตีความข้อความเป็นสูตร
      return `"${s.replace(/"/g, '""')}"`;
    };
    return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n');
  }

  const empty = () => ({ version: 1, jobs: [], logs: [], reminders: [], holidays: [], letters: [], people: [], lastBackup: null });
  function checkBackup(x) {
    const str = v => typeof v === 'string';
    const id = v => str(v) && /^[\w-]+$/.test(v);
    const date = v => str(v) && /^\d{4}-\d\d-\d\d$/.test(v);
    const made = v => v == null || (str(v) && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v));
    const link = v => v == null || v === '' || id(v);
    const at = v => str(v) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v);
    const opt = v => v == null || str(v);
    const list = (v, f) => v == null || (Array.isArray(v) && v.every(i => i && f(i)));
    const ok = x && x.version === 1 && [x.jobs, x.logs, x.reminders].every(Array.isArray) &&
      list(x.people, p => id(p.id) && str(p.name) && opt(p.role)) &&
      list(x.letters, l => id(l.id) && str(l.title) && str(l.createdAt) && made(l.createdAt) && made(l.deletedAt) && link(l.jobId) && (!l.docDate || date(l.docDate)) &&
        [l.docNo, l.regNo, l.from, l.urgency, l.note].every(opt) && Array.isArray(l.moves) && l.moves.length > 0 &&
        l.moves.every(m => m && id(m.id) && ['in', 'out', 'close'].includes(m.kind) && at(m.at) && made(m.createdAt) && [m.who, m.action, m.note].every(opt))) &&
      (x.holidays == null || (Array.isArray(x.holidays) && x.holidays.every(h => h && date(h.id) && str(h.name)))) &&
      [...x.jobs, ...x.logs, ...x.reminders].every(i => i && made(i.deletedAt) && link(i.docId)) &&
      x.jobs.every(j => j && id(j.id) && str(j.createdAt) && made(j.createdAt) && str(j.name) && Array.isArray(j.checklist) && j.checklist.every(c => c && id(c.id) && str(c.text) && made(c.deletedAt))) &&
      x.logs.every(l => l && id(l.id) && made(l.createdAt) && link(l.jobId) && str(l.text) && str(l.at) && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(l.at)) &&
      x.reminders.every(r => r && id(r.id) && link(r.jobId) && str(r.title) && date(r.date) &&
        (!r.time || /^\d\d:\d\d$/.test(r.time)) && ['', 'monthly', 'yearly'].includes(r.repeat || '') &&
        (r.lead == null || Number.isInteger(r.lead)));
    if (!ok) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของแอป หรือไฟล์เสียหาย');
    return Object.assign(empty(), x, { holidays: x.holidays || [], letters: x.letters || [], people: x.people || [] });
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const api = { timeline, mergeMoves, segments, totalMin, totalText, heldText, checkMoves, isWorkday, addWorkdays, workdaysBetween, nextWorkday, fixedHolidays, ymd, hm, addDays, addMonths, daysBetween, fmtDate, fmtDue, fmtAt, bucket, countdown, nextDue, byDue, makeICS, makeCSV, empty, checkBackup, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(this);
