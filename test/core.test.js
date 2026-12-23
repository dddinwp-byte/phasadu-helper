const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');
const now = new Date(2026, 11, 22, 10, 0);

test('วันที่แสดงเป็น พ.ศ.', () => {
  assert.equal(C.fmtDate('2026-12-22'), 'อ. 22 ธ.ค. 2569');
  assert.equal(C.fmtAt('2026-12-22T09:05'), 'อ. 22 ธ.ค. 2569 09:05 น.');
});
test('บวกวันข้ามเดือน ข้ามปี และปีอธิกสุรทิน', () => {
  assert.equal(C.addDays('2026-12-22', 15), '2027-01-06');
  assert.equal(C.addDays('2028-02-28', 1), '2028-02-29');
});
test('รายการซ้ำสิ้นเดือนไม่เลื่อนวันถาวร', () => {
  const feb = C.nextDue({ date: '2027-01-31', day: 31, repeat: 'monthly' });
  assert.equal(feb, '2027-02-28');
  assert.equal(C.nextDue({ date: feb, day: 31, repeat: 'monthly' }), '2027-03-31');
  assert.equal(C.nextDue({ date: '2026-09-30', day: 30, repeat: 'yearly' }), '2027-09-30');
});
test('จัดกลุ่มตามความเร่งด่วน', () => {
  const b = (date, time, lead) => C.bucket({ date, time, lead }, now);
  assert.equal(b('2026-12-21'), 'overdue');
  assert.equal(b('2026-12-22', '09:00'), 'overdue');
  assert.equal(b('2026-12-22', '11:00'), 'today');
  assert.equal(b('2026-12-22'), 'today');
  assert.equal(b('2026-12-29'), 'soon');
  assert.equal(b('2027-01-15'), 'later');
  assert.equal(b('2027-01-15', '', 30), 'soon');
});
test('ICS: พับบรรทัด escape และเวลาเตือน', () => {
  const s = C.makeICS([{ id: 'a', title: 'คืนหลักประกันสัญญา, บริษัท ก; '.repeat(5), date: '2026-12-31', lead: 7, repeat: 'yearly' }], () => 'งาน', now);
  for (const l of s.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
  const un = s.replace(/\r\n /g, '');
  assert.ok(un.includes('\\, บริษัท ก\\;'));
  assert.ok(un.includes('DTEND;VALUE=DATE:20270101'));
  assert.ok(un.includes('TRIGGER:PT8H30M'));
  assert.ok(un.includes('TRIGGER:-PT159H30M')); // 7 วันก่อน เวลา 08:30
  assert.ok(un.includes('RRULE:FREQ=YEARLY'));
});
test('CSV: เครื่องหมายคำพูดและสูตร', () => {
  assert.equal(C.makeCSV([['a"b', '=1+1']]), '\ufeff"a""b","\'=1+1"');
});
test('ไฟล์สำรอง: ผ่านเมื่อถูกต้อง ปฏิเสธเมื่อผิด', () => {
  assert.deepEqual(C.checkBackup(C.empty()), C.empty());
  assert.throws(() => C.checkBackup({}));
  assert.throws(() => C.checkBackup(null));
  assert.throws(() => C.checkBackup({ ...C.empty(), reminders: [{ id: 'x', title: 't', date: 'พรุ่งนี้' }] }));
  assert.throws(() => C.checkBackup({ ...C.empty(), logs: [{ id: '"><img>', text: 't', at: '2026-12-22T09:00' }] }));
});
test('วันทำการ: ข้ามเสาร์-อาทิตย์และวันหยุด', () => {
  const none = new Map(), hol = new Map([['2026-12-31', 'สิ้นปี'], ['2027-01-01', 'ปีใหม่']]);
  assert.equal(C.addWorkdays('2026-12-25', 1, none), '2026-12-28'); // ศุกร์ → จันทร์
  assert.equal(C.addWorkdays('2026-12-26', 1, none), '2026-12-28'); // เริ่มวันเสาร์
  assert.equal(C.addWorkdays('2026-12-30', 1, hol), '2027-01-04');
  assert.equal(C.addWorkdays('2027-01-04', -1, hol), '2026-12-30');
  assert.equal(C.addWorkdays('2026-12-26', 0, hol), '2026-12-26');
  assert.equal(C.workdaysBetween('2026-12-30', '2027-01-04', hol), 1);
  assert.equal(C.nextWorkday('2026-12-31', hol), '2027-01-04');
  assert.equal(C.fixedHolidays(2027).length, 14);
});
test('ไฟล์สำรองรุ่นเก่าที่ไม่มีวันหยุดยังกู้คืนได้', () => {
  const { holidays, ...old } = C.empty();
  assert.deepEqual(C.checkBackup(old).holidays, []);
  assert.throws(() => C.checkBackup({ ...C.empty(), holidays: [{ id: 'x', name: 'y' }] }));
});
test('หนังสือ: เวลาที่อยู่กับเราและผู้อื่น', () => {
  const mv = [{ kind: 'in', at: '2026-12-18T09:00' }, { kind: 'out', at: '2026-12-21T09:00' }, { kind: 'in', at: '2026-12-22T09:00' }], now = '2026-12-22T10:30';
  assert.equal(C.totalMin(mv, 'in', now), 3 * 1440 + 90);
  assert.equal(C.totalMin(mv, 'out', now), 1440);
  assert.equal(C.totalMin([...mv, { kind: 'close', at: '2026-12-22T09:30' }], 'in', '2027-12-22T10:30'), 3 * 1440 + 30);
  assert.equal(C.heldText('2026-12-18T09:00', '2026-12-21T09:00', new Map()), '3 วัน (1 วันทำการ)');
  assert.equal(C.heldText('2026-12-20T15:30', '2026-12-22T14:00', new Map()), '2 วัน (2 วันทำการ)');
  assert.equal(C.totalText(mv, 'in', now), '3 วัน'); assert.equal(C.totalText(mv, 'out', now), '1 วัน');
  assert.equal(C.heldText('2026-12-22T09:00', now, new Map()), '1 ชม.');
  assert.equal(C.checkMoves(mv, now), '');
  assert.match(C.checkMoves([mv[1], mv[0]], now), /ไม่ก่อน/);
  assert.match(C.checkMoves(mv, '2026-12-22T08:00'), /ยังมาไม่ถึง/);
});
test('CSV: เลขรับไม่ถูก Excel แปลงเป็นวันที่', () => {
  assert.equal(C.makeCSV([['5/2569', '0123', '12', 'ศธ 01/2']]), '\ufeff"=""5/2569""","=""0123""","12","ศธ 01/2"');
});
test('ไฟล์สำรอง: หนังสือที่เส้นทางผิดรูปถูกปฏิเสธ', () => {
  const l = { id: 'a', title: 't', createdAt: '2026-12-22T00:00:00.000Z', moves: [{ id: 'm', kind: 'in', at: '2026-12-22T09:00' }] };
  assert.equal(C.checkBackup({ ...C.empty(), letters: [l] }).letters.length, 1);
  assert.throws(() => C.checkBackup({ ...C.empty(), letters: [{ ...l, moves: [] }] }));
  assert.throws(() => C.checkBackup({ ...C.empty(), letters: [{ ...l, moves: [{ id: 'm', kind: 'x', at: '2026-12-22T09:00' }] }] }));
  const fix = v => C.checkBackup({ ...C.empty(), letters: [{ ...l, moves: [...l.moves, { id: 'n', kind: 'in', at: '2026-12-22T10:00', fix: v }] }] });
  assert.equal(fix('คำผิด').letters[0].moves[1].fix, 'คำผิด'); assert.throws(() => fix({ x: 1 }));
  const { letters, people, ...old } = C.empty(); assert.deepEqual(C.checkBackup(old).letters, []);
});
test('รายการงานแยกตามวัน เก่าไปใหม่ และวันที่แบบเต็ม', () => {
  const L = [{ i: 'c', at: '2027-01-01T08:00' }, { i: 'b', at: '2026-12-22T15:00' }, { i: 'a', at: '2026-12-22T09:00' }];
  assert.deepEqual(C.byDay(L, x => x.at).map(([d, x]) => d + x.map(y => y.i).join('')), ['2026-12-22ab', '2027-01-01c']);
  assert.equal(C.fmtLong('2026-12-22'), 'วันอังคารที่ 22 ธันวาคม 2569');
});
test('ไฟล์สำรอง: ธงยังไม่ลงสารบรรณ/ทำเสร็จต้องเป็นจริงเท็จ', () => {
  const l = x => ({ ...C.empty(), letters: [{ id: 'a', title: 't', createdAt: '2026-12-22T00:00:00.000Z', moves: [{ id: 'm', kind: 'in', at: '2026-12-22T09:00' }], ...x }] });
  assert.equal(C.checkBackup(l({ draft: true, done: false })).letters[0].draft, true);
  C.checkBackup(l({}));
  assert.throws(() => C.checkBackup(l({ draft: '<b>' })));
  C.checkBackup(l({ approvedOn: '2026-12-23' })); C.checkBackup(l({ approvedOn: '' }));
  assert.throws(() => C.checkBackup(l({ approvedOn: '<b>' })));
  const g = moveId => ({ ...C.empty(), logs: [{ id: 'g', docId: 'a', moveId, text: 't', at: '2026-12-22T09:00', type: 'ทั่วไป' }] });
  C.checkBackup(g('m')); C.checkBackup(g(null));
  assert.throws(() => C.checkBackup(g('"><b>')));
});
test('โครงการ: งานชี้ไปโครงการได้ และลิงก์แปลกปลอมไม่ผ่าน', () => {
  const l = projectId => ({ ...C.empty(), jobs: [{ id: 'p', project: true, name: 'โครงการ', note: '', checklist: [], createdAt: '2026-12-22T00:00:00.000Z' }],
    letters: [{ id: 'a', title: 't', projectId, createdAt: '2026-12-22T00:00:00.000Z', moves: [{ id: 'm', kind: 'in', at: '2026-12-22T09:00' }] }] });
  assert.equal(C.checkBackup(l('p')).letters[0].projectId, 'p'); C.checkBackup(l('')); C.checkBackup(l(undefined));
  const next = prevId => { const x = l('p'); x.letters[0].prevId = prevId; return x; }; // โอนสร้างเรื่องใหม่
  assert.equal(C.checkBackup(next('b')).letters[0].prevId, 'b'); assert.throws(() => C.checkBackup(next('"><b>'))); assert.throws(() => C.checkBackup(next(5)));
  const slot = (v, pre) => { const x = l('p'); Object.assign(x.letters[0], { slot: v, pre }); return x; }; // หัวข้อที่เลือกไว้
  for (const v of ['', 'later', 'soon', 'basket', undefined]) C.checkBackup(slot(v, v === 'soon'));
  assert.throws(() => C.checkBackup(slot('<b>'))); assert.throws(() => C.checkBackup(slot('soon', 'yes')));
  assert.throws(() => C.checkBackup(l('"><b>')));
});
