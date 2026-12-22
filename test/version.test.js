const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test('เลขรุ่นตรงกันทุกที่ และไฟล์ที่หน้าเว็บใช้มีครบในชุดออฟไลน์', () => {
  const no = read('js/version.js').match(/no: (\d+), date: '\d{4}-\d\d-\d\d'/)[1], html = read('index.html'), sw = read('sw.js');
  const used = [...html.matchAll(/(?:src|href)="((?:js\/|style)[^"?]+)(?:\?v=(\d+))?"/g)];
  assert.ok(used.length >= 6);
  for (const [, f, v] of used) { assert.equal(v, no, f); assert.ok(sw.includes(`'${f}'`), f); }
});
