const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../js/store.js');
const server = require('./fake-claude.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open(S, id = 'u1') {
  const o = { renders: 0 };
  o.store = Store.cloud(S.client(id), { onData: d => { o.db = d; o.renders++; }, onState: s => { o.state = s; }, retryMs: 1 });
  o.store.start(); await wait(40); return o;
}
const log = (id, text) => ({ id, jobId: null, type: 'ทั่วไป', text, at: '2026-12-22T09:00', createdAt: '2026-12-22T02:00:00.000Z' });
const job = (id, name) => ({ id, name, checklist: [], createdAt: '2026-12-22T02:00:00.000Z' });

test('สองเครื่องจดพร้อมกัน บันทึกไม่ทับกันและเห็นตรงกัน', async () => {
  const S = server(), a = await open(S), b = await open(S);
  a.db.logs.push(log('x', 'แรก')); assert.equal(await a.store.save(a.db), true); await wait(30);
  a.db.logs.push(log('a', 'จาก A')); b.db.logs.push(log('b', 'จาก B'));
  await Promise.all([a.store.save(a.db), b.store.save(b.db)]); await wait(30);
  for (const o of [a, b]) assert.deepEqual(o.db.logs.map(l => l.id).sort(), ['a', 'b', 'x']);
});
test('ลบแล้วหายทุกเครื่อง และการบันทึกของตัวเองไม่ทำให้วาดหน้าซ้ำ', async () => {
  const S = server(), a = await open(S), b = await open(S);
  a.db.jobs.push(job('j', 'งาน')); a.db.logs.push(log('l', 'จด')); const n = a.renders;
  await a.store.save(a.db); await wait(30);
  assert.equal(a.renders, n); assert.equal(b.db.jobs.length, 1);
  b.db.jobs = []; b.db.logs = []; await b.store.save(b.db); await wait(30);
  assert.equal(a.db.jobs.length + a.db.logs.length, 0);
});
test('ข้อมูลของแต่ละคนแยกกัน', async () => {
  const S = server(), a = await open(S, 'u1'); a.db.jobs.push(job('j', 'ลับ')); await a.store.save(a.db);
  assert.equal((await open(S, 'u2')).db.jobs.length, 0);
});
test('บันทึกไม่สำเร็จ: แจ้ง เก็บไว้ และลองใหม่ได้', async () => {
  const S = server(), a = await open(S); S.fail = 'unavailable';
  a.db.jobs.push(job('j', 'งาน')); assert.equal(await a.store.save(a.db), false);
  assert.equal(a.state.failed, 1); S.fail = null; a.store.retry(); await wait(40);
  assert.equal(a.state.failed, 0); assert.equal(S.docs.size, 1);
});
test('แก้ซ้ำเร็วๆ ได้ค่าสุดท้าย', async () => {
  const S = server(), a = await open(S); const j = job('j', '1'); a.db.jobs.push(j);
  const ps = ['1', '2', '3'].map(v => { j.name = v; return a.store.save(a.db); }); await Promise.all(ps); await wait(30);
  assert.equal(JSON.parse([...S.docs.values()][0]).name, '3'); assert.equal(a.db.jobs[0].name, '3');
});
test('เปิดโดยไม่มีสิทธิ์: ไม่ให้บันทึก', async () => {
  const a = await open({ client: () => ({ use: async () => null }) });
  assert.equal(a.state.status, 'off'); assert.equal(await a.store.save({ jobs: [], logs: [], reminders: [] }), false);
});
test('ถังขยะและวันหยุดซิงก์ และกู้คืนแล้วเครื่องอื่นเห็นว่าไม่ถูกลบ', async () => {
  const S = server(), a = await open(S), b = await open(S);
  a.db.logs.push({ ...log('l', 'จด'), deletedAt: '2026-12-22T03:00:00.000Z' }); a.db.holidays.push({ id: '2027-01-01', name: 'ปีใหม่' });
  await a.store.save(a.db); await wait(30);
  assert.ok(b.db.logs[0].deletedAt); assert.equal(b.db.holidays[0].name, 'ปีใหม่');
  b.db.logs[0].deletedAt = null; b.db.holidays = []; await b.store.save(b.db); await wait(30);
  assert.equal(a.db.logs[0].deletedAt, null); assert.equal(a.db.holidays.length, 0);
});
