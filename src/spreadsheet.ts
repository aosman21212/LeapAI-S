// Reads scenarios from CSV and Excel files in the browser. The file itself is never uploaded.
export type Imported = { title: string; scenarios: { title: string; steps: string; expected: string }[] };
export type ImportProblem = 'type' | 'size' | 'read' | 'columns' | 'empty' | 'missing' | 'long' | 'many';
export class ImportError extends Error {
  readonly problem: ImportProblem;
  readonly row: number;
  constructor(problem: ImportProblem, row = 0) {
    super(problem);
    this.problem = problem;
    this.row = row;
  }
}
const fileLimit = 5 * 1024 * 1024;
const unpackedLimit = 40 * 1024 * 1024;
const names = {
  group: ['usecase', 'usecases', 'usecasename', 'حالةالاستخدام', 'اسمحالةالاستخدام'],
  title: ['scenario', 'scenarios', 'scenarioname', 'testcase', 'السيناريو', 'اسمالسيناريو'],
  steps: ['steps', 'teststeps', 'الخطوات', 'خطواتالاختبار'],
  expected: ['expected', 'expectedresult', 'expectedresults', 'النتيجةالمتوقعة'],
};

export function parseCsv(text: string): string[][] {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/).find((line) => line.trim()) || '';
  // Excel uses semicolons in some regions, and tabs in "Unicode text" files.
  const divider = [',', ';', '\t'].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === divider) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

// The byte order mark makes Excel read Arabic text correctly.
export function toCsv(rows: string[][]): string {
  const cell = (text: string) => {
    // Excel runs cells that start like a formula. An apostrophe keeps them as text.
    const safe = /^\s*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',') + '\r\n').join('');
}

export function toCases(rows: string[][]): Imported[] {
  const plain = (text = '') => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const find = (row: string[] = [], key: keyof typeof names) =>
    Array.from(row).findIndex((cell) => names[key].includes(plain(cell)));
  // Allow a title or notes above the header row.
  const header = Array.from(rows.slice(0, 20)).findIndex(
    (row) => find(row, 'group') >= 0 && find(row, 'title') >= 0 && find(row, 'expected') >= 0,
  );
  if (header < 0) throw new ImportError('columns');
  const at = {
    group: find(rows[header], 'group'),
    title: find(rows[header], 'title'),
    steps: find(rows[header], 'steps'),
    expected: find(rows[header], 'expected'),
  };
  const cases = new Map<string, Imported>();
  let group = '';
  for (let i = header + 1; i < rows.length; i++) {
    const read = (index: number) => (rows[i]?.[index] || '').replace(/\r\n?/g, '\n').trim();
    const title = read(at.title),
      steps = read(at.steps),
      expected = read(at.expected);
    // A blank use case repeats the one above it, as in merged cells.
    group = read(at.group) || group;
    if (!title && !steps && !expected) continue;
    if (!group || !title || !expected) throw new ImportError('missing', i + 1);
    if (group.length > 200 || title.length > 200 || steps.length > 8000 || expected.length > 8000)
      throw new ImportError('long', i + 1);
    const found = cases.get(group) || { title: group, scenarios: [] };
    found.scenarios.push({ title, steps, expected });
    if (found.scenarios.length > 300) throw new ImportError('many');
    cases.set(group, found);
  }
  if (!cases.size) throw new ImportError('empty');
  if (cases.size > 150) throw new ImportError('many');
  return [...cases.values()];
}

// An .xlsx file is a ZIP archive of XML files.
function unzip(buffer: ArrayBuffer) {
  const view = new DataView(buffer),
    decoder = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new ImportError('read');
  const entries = new Map<string, { method: number; start: number; size: number }>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new ImportError('read');
    const length = view.getUint16(at + 28, true),
      local = view.getUint32(at + 42, true);
    entries.set(decoder.decode(new Uint8Array(buffer, at + 46, length)), {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true),
    });
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let total = 0;
  return async (name: string) => {
    const entry = entries.get(name);
    if (!entry) return null;
    let stream: ReadableStream<Uint8Array> = new Blob([
      buffer.slice(entry.start, entry.start + entry.size),
    ]).stream();
    if (entry.method === 8)
      stream = stream.pipeThrough(
        new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>,
      );
    else if (entry.method !== 0) throw new ImportError('read');
    const reader = stream.getReader(),
      text = new TextDecoder();
    let result = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // A small file can unpack to an enormous one.
      total += value.length;
      if (total > unpackedLimit) {
        await reader.cancel();
        throw new ImportError('size');
      }
      result += text.decode(value, { stream: true });
    }
    const xml = new DOMParser().parseFromString(result + text.decode(), 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new ImportError('read');
    return xml;
  };
}
const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag));
// Skip phonetic hints, which repeat the text.
const words = (node: Element) =>
  all(node, 't')
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent)
    .join('');

async function readExcel(buffer: ArrayBuffer): Promise<string[][]> {
  const open = unzip(buffer);
  const book = await open('xl/workbook.xml'),
    links = await open('xl/_rels/workbook.xml.rels');
  const sheet = book && all(book, 'sheet')[0];
  const link =
    sheet &&
    links &&
    all(links, 'Relationship').find((x) =>
      Array.from(sheet.attributes).some((a) => a.localName === 'id' && a.value === x.getAttribute('Id')),
    );
  const target = link?.getAttribute('Target') || '';
  const xml = await open(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  if (!xml) throw new ImportError('read');
  const strings = await open('xl/sharedStrings.xml');
  const shared = strings ? all(strings, 'si').map(words) : [];
  const rows: string[][] = [];
  for (const row of all(xml, 'row')) {
    const number = Number(row.getAttribute('r')) || rows.length + 1;
    // Excel's own limit. A larger number would keep the browser busy with empty rows.
    if (number > 1048576) throw new ImportError('read');
    const cells: string[] = [];
    for (const cell of all(row, 'c')) {
      const letters = /^[A-Z]+/.exec(cell.getAttribute('r') || '')?.[0];
      const column = letters
        ? Array.from(letters).reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0) - 1
        : cells.length;
      if (column > 200) continue;
      const type = cell.getAttribute('t'),
        value = all(cell, 'v')[0]?.textContent || '';
      cells[column] = type === 's' ? shared[Number(value)] || '' : type === 'inlineStr' ? words(cell) : value;
    }
    rows[number - 1] = cells;
  }
  return rows;
}

export async function readCases(file: File): Promise<Imported[]> {
  const kind = /\.(csv|txt|xlsx)$/i.exec(file.name)?.[1].toLowerCase();
  if (!kind) throw new ImportError('type');
  if (file.size > fileLimit) throw new ImportError('size');
  try {
    const buffer = await file.arrayBuffer();
    if (kind === 'xlsx') return toCases(await readExcel(buffer));
    const [a, b] = new Uint8Array(buffer);
    if (a === 0xff && b === 0xfe) return toCases(parseCsv(new TextDecoder('utf-16le').decode(buffer)));
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      // Older Excel versions save Arabic CSV files in this encoding.
      text = new TextDecoder('windows-1256').decode(buffer);
    }
    return toCases(parseCsv(text));
  } catch (error) {
    throw error instanceof ImportError ? error : new ImportError('read');
  }
}
