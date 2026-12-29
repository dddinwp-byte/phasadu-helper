const test = require('node:test'), assert = require('node:assert');
const C = require('../calories/core.js'), F = require('../calories/foods.js'), D = require('../calories/dishes.js');
const food = (id) => { const f = F.find(x => x[0] === id); return { id, name: f[1], cat: f[2], per: { k: f[3], p: f[4], c: f[5], f: f[6] }, src: 'lab' }; };
const item = (id, g, left = 0, w = 'scale', x = {}) => ({ ...food(id), g, left, w, ...x });

test('ฐานอาหาร: ไม่ซ้ำ ค่าอยู่ในช่วงที่เป็นไปได้ และแคลสอดคล้องกับสารอาหาร', () => {
  assert.equal(new Set(F.map(f => f[0])).size, F.length); assert.equal(new Set(F.map(f => f[1])).size, F.length);
  for (const [id, name, cat, k, p, c, f] of F) {
    assert.ok(k >= 0 && k <= 902 && p + c + f <= 101 && 'rmvfodsx'.includes(cat), name);
    if (!['u14003', 'u09160'].includes(id)) assert.ok(Math.abs(4 * p + 4 * c + 9 * f - k) <= Math.max(16, k * .15), `${name} ${k} ${4 * p + 4 * c + 9 * f}`);
  }
});
test('ค่าอ้างอิง USDA ที่รู้แน่', () => {
  for (const [id, k] of [['u20045', 130], ['u05064', 165], ['u01129', 155], ['u04044', 884], ['u09040', 89], ['u19335', 387]]) assert.equal(food(id).per.k, k);
});
test('สูตรตั้งต้นอ้างอาหารที่มีจริง', () => { for (const [, r] of D) for (const id in r) assert.ok(F.some(f => f[0] === id), id); });
test('ก่อนกิน ลบ หลังกิน', () => {
  const t = C.sum([item('u20045', 200, 50), item('u05064', 100)]);
  assert.equal(Math.round(t.k), 195 + 165); assert.equal(Math.round(t.wasted), 65);
  assert.equal(t.solid, t.k); assert.equal(Math.round(t.lo), Math.round(t.hi));
  assert.equal(C.eaten({ g: 50, left: 80 }), 0);
});
test('กะจากรูปมีช่วง และไม่นับเป็นค่าที่ยืนยันแล้ว', () => {
  const t = C.sum([item('u20045', 200, 0, 'photo', { err: .25 })]);
  assert.deepEqual([Math.round(t.lo), Math.round(t.k), Math.round(t.hi), t.solid], [195, 260, 325, 0]);
});
test('ฉลากและสูตร', () => {
  assert.deepEqual(C.fromLabel(30, { k: 150, p: 3, c: 15, f: 9 }), { k: 500, p: 10, c: 50, f: 30 });
  assert.equal(C.fromLabel(0, {}), null);
  const r = C.recipe([item('u20045', 100), item('u04044', 10)], 220);
  assert.equal(Math.round(r.total.k), 218); assert.equal(Math.round(r.per.k), 99);
});
test('จับตัวเลขที่กรอกผิด', () => {
  assert.ok(C.check({ k: 1500 })); assert.ok(C.check({ k: 100, p: 50, c: 50, f: 50 })); assert.ok(C.check({ k: 100, p: 10, c: 40, f: 10 }));
  assert.equal(C.check({ k: 130, p: 2.7, c: 28, f: .3 }), '');
});
test('เป้าแคล Mifflin-St Jeor ไม่ต่ำกว่า BMR', () => {
  const t = C.target({ sex: 'm', age: 30, cm: 175, kg: 70, act: 1.2, diff: 0 });
  assert.equal(t.bmr, 1649); assert.equal(t.tdee, 1979);
  assert.equal(C.target({ sex: 'm', age: 30, cm: 175, kg: 70, act: 1.2, diff: -900 }).k, 1650);
});
test('วัดความแม่นจากค่าที่ชั่งจริง', () => {
  const a = C.accuracy([{ date: 'x', items: [item('u20045', 200, 0, 'scale', { est: 150 }), item('u20045', 100, 0, 'scale', { est: 110 }), item('u20045', 100, 0, 'photo', { est: 100 })] }]);
  assert.equal(a.n, 2); assert.ok(Math.abs(a.err - .175) < 1e-9); assert.ok(Math.abs(a.bias + .075) < 1e-9);
});
test('อธิบายมากน้อย', () => {
  const e = C.explain([item('u20045', 1000, 0), item('u05064', 100, 40)], { k: 1000, p: 100, c: 100 }).map(x => x.t).join('\n');
  assert.match(e, /เกินเป้า/); assert.match(e, /คาร์บมาก.*ข้าวสวย/); assert.match(e, /โปรตีนน้อย/); assert.match(e, /เหลือไม่ได้กิน/);
});
test('คำตอบ Claude: จัดเป็นเมนู ใช้ค่าแล็บเมื่อรู้จัก ตัดค่าที่เกินจริง และไม่พังกับข้อมูลเพี้ยน', () => {
  const a = { menus: [{ name: 'ข้าวแกง', items: [{ id: 'u20045', name: 'x', g: 200, lo: 150, hi: 230, left: 999, per100: { kcal: 9999 } }, { id: 'zz', name: 'ซุป', cat: '<b>', g: 100, per100: { kcal: 5000, p: 'x' } }, null, { g: -5 }] }, null] };
  const r = C.fromAI(a, [food('u20045')]);
  assert.equal(r.items.length, 2); assert.equal(r.items[0].per.k, 130); assert.equal(r.items[0].left, 200); assert.equal(r.items[0].err, .25);
  assert.equal(r.items[1].src, 'ai'); assert.equal(r.items[1].per.k, 905); assert.equal(r.items[1].cat, 'x');
  assert.deepEqual(C.menus(r.items).map(m => [m.name, m.at]), [['ข้าวแกง', [0, 1]]]);
  assert.deepEqual(C.fromAI(null, []).items, []);
  assert.equal(C.sum(C.fromAI({ ...a, same: true }, [food('u20045')]).items).k, 0);
});
test('หลังกินเหมือนเดิม = ไม่ได้กิน 0 kcal และผลไม่ครบต้องไม่ถูกนับว่ากินหมด', () => {
  const l = [item('u20045', 200, 0, 'photo'), item('u05064', 100)], run = a => { const v = C.leftFromAI(a, l); return v && l.map((i, n) => { const c = { ...i }; C.setLeft(c, v[n]); return c; }); };
  assert.equal(C.sum(run({ same: true })).k, 0);
  assert.equal(C.sum(run({ left: [{ n: 0, pct: 100 }, { n: 1, pct: 100 }] })).k, 0);
  assert.equal(Math.round(C.sum(run({ left: [{ n: 0, pct: 50 }, { n: 1, pct: 0 }] })).k), 295);
  assert.equal(C.leftFromAI({ left: [{ n: 0, pct: 50 }] }, l), null); assert.equal(C.leftFromAI({ left: [{ n: 0, pct: null }, { n: 1, pct: 0 }] }, l), null); assert.equal(C.leftFromAI(null, l), null);
});
test('มื้อที่มีแค่รูปก่อนกินยังไม่นับ', () => {
  assert.ok(C.pending({ before: 'a' })); assert.ok(!C.pending({ before: 'a', done: true })); assert.ok(!C.pending({ before: 'a', after: 'b' })); assert.ok(!C.pending({ before: '' }));
});
test('CSV กันสูตร', () => assert.match(C.csv([{ date: '2026-01-01', time: '08:00', slot: 'เช้า', items: [item('u20045', 1, 0, 'scale', { name: '=1+1' })] }]), /"'=1\+1"/));
test('เลื่อนวันข้ามปี', () => assert.equal(C.shift('2026-12-31', 1), '2027-01-01'));
test('จานรวมที่ชั่งแล้วยังแสดงเป็นช่วง', () => {
  const f = F.find(x => x[0] === 'n58137240'); assert.ok(f);
  const t = C.sum([{ name: f[1], cat: f[2], src: 'std', per: { k: f[3], p: f[4], c: f[5], f: f[6] }, g: 300, left: 0, w: 'scale' }]);
  assert.equal(t.solid, 0); assert.ok(t.hi > t.k);
});
