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
