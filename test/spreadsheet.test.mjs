import assert from 'node:assert/strict';
import { test } from 'node:test';

// The source is TypeScript, which older Node.js versions cannot import directly.
const skip = !process.features.typescript && 'Needs a Node.js version that can import TypeScript';
const load = () => import('../src/spreadsheet.ts');

test('CSV import reads quotes, dividers, Arabic headings and blank use cases', { skip }, async () => {
  const { parseCsv, toCases, readCases } = await load();
  assert.deepEqual(parseCsv('\uFEFFa,"b ""x"", y"\r\n"line 1\nline 2",\n'), [['a', 'b "x", y'], ['line 1\nline 2', '']]);
  const english = 'My tests;;;\nUse Case;Scenario;Steps;Expected result\nLogin;Works;;Opens\n;Fails;"a;b";Error\n;;;\nPay;Card;;Paid\n';
  const expected = [
    {
      title: 'Login',
      scenarios: [
        { title: 'Works', steps: '', expected: 'Opens' },
        { title: 'Fails', steps: 'a;b', expected: 'Error' },
      ],
    },
    { title: 'Pay', scenarios: [{ title: 'Card', steps: '', expected: 'Paid' }] },
  ];
  assert.deepEqual(toCases(parseCsv(english)), expected);
  const arabic = 'النتيجة المتوقعة,السيناريو,حالة الاستخدام\nخطأ,كلمة مرور,الدخول\n';
  const [found] = await readCases(new File([arabic], 'a.csv'));
  assert.deepEqual(found, { title: 'الدخول', scenarios: [{ title: 'كلمة مرور', steps: '', expected: 'خطأ' }] });
  const wide = await readCases(new File([new Uint8Array([0xff, 0xfe]), Buffer.from(english.replaceAll(';', '\t'), 'utf16le')], 'a.txt'));
  assert.equal(wide.length, 2);
});

test('Import explains what is wrong and where', { skip }, async () => {
  const { parseCsv, toCases, readCases } = await load();
  const head = 'Use case,Scenario,Expected result\n';
  const fails = (text, problem, row = 0) =>
    assert.throws(() => toCases(parseCsv(text)), (e) => e.problem === problem && e.row === row);
  fails('Name,Other\na,b\n', 'columns');
  fails(head, 'empty');
  fails(head + 'A,B,C\nA,,C\n', 'missing', 3);
  fails(head + ',B,C\n', 'missing', 2);
  fails(head + 'A,' + 'x'.repeat(201) + ',C\n', 'long', 2);
  fails(head + 'A,B,C\n'.repeat(301), 'many');
  fails(head + Array.from({ length: 151 }, (_, i) => i + ',B,C\n').join(''), 'many');
  for (const [name, content, problem] of [
    ['a.xls', 'x', 'type'],
    ['a.xlsx', 'not a zip file, only text that is long enough', 'read'],
    ['a.csv', 'x'.repeat(5 * 1024 * 1024 + 1), 'size'],
  ])
    await assert.rejects(readCases(new File([content], name)), (e) => e.problem === problem);
});

test('CSV export survives a round trip and cannot run formulas', { skip }, async () => {
  const { parseCsv, toCsv } = await load();
  const rows = [['المعرّف', 'a "b", c'], ['line 1\nline 2', ''], ['SC-001', '5 = 5 - 0']];
  const text = toCsv(rows);
  assert.ok(text.startsWith('\uFEFF"المعرّف"'));
  assert.deepEqual(parseCsv(text), rows);
  const risky = ['=1+1', '+1', '-1', '@SUM(A1)', '  =1', '\t=1', '\r=1'];
  assert.deepEqual(parseCsv(toCsv([risky])), [risky.map((cell) => "'" + cell)]);
});
