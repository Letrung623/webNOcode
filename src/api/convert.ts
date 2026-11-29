// BR-23: business files are converted once on upload into text the AI can read.
import { DOMParser } from 'linkedom';
import * as XLSX from 'xlsx';
import { fileExt } from './http';
import { safeUnzip } from './zip';

export const MAX_SHEET_ROWS = 2000;

export type FileClass = 'sheet' | 'docx' | 'text' | 'image' | 'pdf';

const CLASS: Record<string, FileClass> = {
  xlsx: 'sheet', xls: 'sheet', csv: 'sheet', docx: 'docx', txt: 'text', md: 'text',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', pdf: 'pdf',
};
export const ALLOWED_BUSINESS_EXT = Object.keys(CLASS);

export const classify = (fileName: string): FileClass | null => CLASS[fileExt(fileName)] ?? null;

export const IMAGE_MEDIA: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/** Text conversion for sheet/docx/text files; null for images and PDFs (sent as blocks). */
export function convertToText(fileName: string, bytes: Uint8Array): string | null {
  switch (classify(fileName)) {
    case 'sheet': return sheetsToCsvText(fileName, bytes);
    case 'docx': return docxToMarkdown(bytes);
    case 'text': return new TextDecoder().decode(bytes);
    default: return null;
  }
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function sheetsToCsvText(fileName: string, bytes: Uint8Array): string {
  const wb = fileExt(fileName) === 'csv'
    ? XLSX.read(new TextDecoder().decode(bytes), { type: 'string', raw: true })
    : XLSX.read(bytes, { type: 'array' });
  const parts: string[] = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false });
    const kept = rows.slice(0, MAX_SHEET_ROWS);
    const csv = kept.map((r) => r.map(csvCell).join(',')).join('\n');
    const note = rows.length > MAX_SHEET_ROWS
      ? `\n(Đã cắt: chỉ giữ ${MAX_SHEET_ROWS} dòng đầu trên tổng ${rows.length} dòng của sheet này.)`
      : '';
    parts.push(`## Sheet: ${name}\n\`\`\`csv\n${csv}\n\`\`\`${note}`);
  }
  return parts.join('\n\n');
}

/** docx → markdown-ish text: walks word/document.xml paragraphs and tables. */
export function docxToMarkdown(bytes: Uint8Array): string {
  const xml = safeUnzip(bytes).get('word/document.xml');
  if (!xml) return '';
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'text/xml') as unknown as Document;
  const body = doc.getElementsByTagName('w:body')[0];
  if (!body) return '';
  const out: string[] = [];
  for (const node of Array.from(body.children)) {
    if (node.tagName === 'w:p') {
      const line = paragraph(node);
      if (line.trim()) out.push(line);
    } else if (node.tagName === 'w:tbl') {
      out.push(table(node));
    }
  }
  return out.join('\n\n');
}

function runText(el: Element): string {
  let s = '';
  for (const n of Array.from(el.children)) {
    if (n.tagName === 'w:t') s += n.textContent ?? '';
    else if (n.tagName === 'w:tab') s += '\t';
    else if (n.tagName === 'w:br' || n.tagName === 'w:cr') s += '\n';
    else if (n.tagName === 'w:r' || n.tagName === 'w:hyperlink' || n.tagName === 'w:ins' || n.tagName === 'w:smartTag') s += runText(n);
  }
  return s;
}

function paragraph(p: Element): string {
  const text = runText(p);
  const style = p.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') ?? '';
  const heading = /^(?:Heading|Title)(\d?)$/i.exec(style);
  if (heading) return `${'#'.repeat(Math.min(Number(heading[1] || 1), 6))} ${text}`;
  if (p.getElementsByTagName('w:numPr').length) return `- ${text}`;
  return text;
}

function table(tbl: Element): string {
  const rows = Array.from(tbl.children).filter((r) => r.tagName === 'w:tr').map((tr) =>
    Array.from(tr.children).filter((c) => c.tagName === 'w:tc').map((tc) =>
      Array.from(tc.children).filter((p) => p.tagName === 'w:p').map(paragraph).join(' ').replace(/\|/g, '\\|').trim()));
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const fmt = (r: string[]) => `| ${[...r, ...Array(width - r.length).fill('')].join(' | ')} |`;
  return [fmt(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(fmt)].join('\n');
}
