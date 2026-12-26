// Runs in a disposable, time and heap limited process. No file paths from uploads.
import { buffer } from 'node:stream/consumers';
import { once } from 'node:events';
import yauzl from 'yauzl';
import { SaxesParser } from 'saxes';

const data = await buffer(process.stdin);
const format = process.argv[2];
async function emit(text) {
  if (!process.stdout.write(text)) await once(process.stdout, 'drain');
}

async function office() {
  const zip = await yauzl.fromBufferPromise(data, { autoClose: false });
  const parts = [];
  let size = 0;
  if (zip.entryCount > 10000) throw Error();
  for await (const entry of zip.eachEntry()) {
    if (
      !(format === 'docx'
        ? entry.fileName === 'word/document.xml'
        : /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(
            entry.fileName,
          ))
    )
      continue;
    size += entry.uncompressedSize;
    if (size > 512 * 1024 ** 2) throw Error();
    parts.push(entry);
  }
  parts.sort((a, b) =>
    a.fileName.localeCompare(b.fileName, 'en', { numeric: true }),
  );
  const strings = [];
  for (const entry of parts) {
    const shared = entry.fileName === 'xl/sharedStrings.xml';
    const doc = format === 'docx';
    const parser = new SaxesParser();
    let output = '',
      value = '',
      reading = false,
      type,
      col = 0,
      sheetStarted = false;
    parser.on('doctype', () => {
      throw Error();
    });
    parser.on('opentag', ({ name, attributes }) => {
      if (doc) {
        if (name === 'w:tab') output += '\t';
        if (name === 'w:br') output += '\n';
        reading = name === 'w:t';
        return;
      }
      name = name.split(':').pop();
      if (name === 'si') value = '';
      if (name === 'row') col = 0;
      if (name === 'c') {
        type = attributes.t;
        value = '';
        const letters = attributes.r?.match(/^[A-Z]{1,3}/)?.[0];
        const index = letters
          ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)
          : col + 1;
        if (index <= col || index > 16384) throw Error();
        output += '\t'.repeat(index - Math.max(1, col));
        col = index;
      }
      reading = name === 't' || name === 'v';
    });
    parser.on('text', (text) => {
      if (!reading) return;
      if (doc) output += text;
      else value += text;
    });
    parser.on('closetag', ({ name }) => {
      reading = false;
      if (doc) {
        if (name === 'w:p') output += '\n';
        return;
      }
      name = name.split(':').pop();
      if (shared && name === 'si') strings.push(value);
      if (name === 'c') {
        if (type === 's') {
          if (!/^\d+$/.test(value) || strings[Number(value)] === undefined)
            throw Error();
          value = strings[Number(value)];
        }
        if (value && !sheetStarted) {
          output =
            '[' +
            entry.fileName.split('/').pop().split('.')[0] +
            ']\n' +
            output;
          sheetStarted = true;
        }
        output += /[\t\r\n"]/.test(value)
          ? '"' + value.replaceAll('"', '""') + '"'
          : value;
      }
      if (name === 'row') output += '\n';
      if (output.length > 8 * 1024 ** 2) throw Error();
    });
    const stream = await zip.openReadStreamPromise(entry);
    for await (const chunk of stream.setEncoding('utf8')) {
      parser.write(chunk);
      if (output) await emit(output);
      output = '';
    }
    parser.close();
  }
  zip.close();
}

if (format === 'pdf') {
  if (!data.subarray(0, 1024).includes('%PDF-')) throw Error();
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({
    data: new Uint8Array(data),
    verbosity: 0,
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const { items } = await page.getTextContent();
    const content = items
      .map((item) => (item.str ? item.str + (item.hasEOL ? '\n' : ' ') : ''))
      .join('');
    if (content.trim()) await emit(content + '\n');
    page.cleanup();
  }
} else if (format === 'xlsx' || format === 'docx') await office();
else {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  if (/[\x00-\x08\x0e-\x1f]/.test(text)) throw Error();
  if (format === 'json') JSON.parse(text);
  await emit(text);
}
