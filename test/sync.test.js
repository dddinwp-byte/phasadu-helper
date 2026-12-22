const test = require('node:test'), assert = require('node:assert');
const Y = require('../js/sync.js');
test('รหัสสมุด: อ่านได้หลายแบบ และจับพิมพ์ผิดได้', () => {
  for (let i = 0; i < 200; i++) {
    const c = Y.newCode();
    assert.equal(Y.readCode(Y.show(c).toLowerCase()), c);
    assert.equal(Y.readCode(`https://x.github.io/a/#k=${Y.show(c)}`), c);
    const n = i % 18, other = c[n] === '7' ? '8' : '7';
    assert.equal(Y.readCode(c.slice(0, n) + other + c.slice(n + 1)), '');
  }
  for (const bad of ['', 'abc', '#k=', 'x'.repeat(20)]) assert.equal(Y.readCode(bad), '');
});
test('เข้ารหัส: รหัสเดิมเปิดได้ รหัสอื่นหรือสลับที่เปิดไม่ได้', async () => {
  const c = Y.newCode(), a = await Y.keys(c), b = await Y.keys(c), z = await Y.keys(Y.newCode());
  const s = await a.seal('letters/x', 'ขอซื้อตรายาง');
  assert.equal(a.token, b.token); assert.match(a.token, /^[0-9a-f]{64}$/); assert.notEqual(a.token, z.token);
  assert.equal(await b.open('letters/x', s), 'ขอซื้อตรายาง');
  assert.ok(!Buffer.from(s, 'base64').toString().includes('ตรายาง') && !s.includes(c));
  await assert.rejects(b.open('letters/y', s)); await assert.rejects(z.open('letters/x', s));
});
