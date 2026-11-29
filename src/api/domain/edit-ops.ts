import type { EditOp } from '../../shared/contract';
import { addRootVariables, appendCss, findRootBlock, rootVariables } from './css';
import {
  dataIds, editableTextNodes, parseDocument, parseFragment, removeDanglingActions, requireById, serializeDocument,
} from './dom';
import { DomainError } from './errors';
import { freshIds } from './ids';
import { cloneFiles, readText, writeText, type SiteFiles } from './site-files';

export interface EditContext { partHtml?: string; partCss?: string }

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function requireText(files: SiteFiles, path: string): string {
  const text = readText(files, path);
  if (text === null) throw new DomainError('VALIDATION', `Thiếu file: ${path}`);
  return text;
}

/** Inserts the snippet's top-level nodes into `parent` before `before` (null = append). */
function insertHtml(doc: Document, html: string, parent: Element, before: Node | null): void {
  const holder = parseFragment(doc, html);
  for (const node of Array.from(holder.childNodes)) parent.insertBefore(node, before);
}

function requireChild(doc: Document, parent: Element, beforeId: string | null): Element | null {
  if (beforeId === null) return null;
  const before = requireById(doc, beforeId);
  if (before.parentNode !== parent) throw new DomainError('VALIDATION', `Khối ${beforeId} không nằm trong khối đích`);
  return before;
}

function featureForInsert(parent: Element): string {
  if (parent.hasAttribute('data-page')) return 'chung';
  for (let el: Element | null = parent; el; el = el.parentElement) {
    const feature = el.getAttribute('data-feature');
    if (feature !== null && feature.trim()) return feature.trim();
  }
  return 'chung';
}

function setColor(css: string, id: string, payload: Extract<EditOp, { op: 'set_color' }>['payload']): string {
  if (!findRootBlock(css)) throw new DomainError('VALIDATION', 'base.css thiếu khối :root');
  const vars = rootVariables(css);
  let variable: string;
  if (payload.variable !== undefined) {
    variable = payload.variable.startsWith('--') ? payload.variable : `--${payload.variable}`;
    if (!(variable in vars)) throw new DomainError('VALIDATION', `Không có biến màu ${variable}`);
  } else if (payload.custom !== undefined) {
    if (!HEX.test(payload.custom)) throw new DomainError('VALIDATION', 'Màu khác cần dạng mã #rrggbb');
    let n = 1;
    while (`--mau-them-${n}` in vars) n++;
    variable = `--mau-them-${n}`;
    css = addRootVariables(css, [{ name: variable, value: payload.custom.toLowerCase() }]);
  } else {
    throw new DomainError('VALIDATION', 'Cần chọn một màu');
  }

  const selector = `[data-id="${id}"]`;
  const rule = `${selector} { ${payload.property}: var(${variable}); }`;
  const lines = css.split('\n');
  const prefix = `${selector} { ${payload.property}: `;
  const at = lines.findIndex((line) => line.startsWith(prefix));
  if (at !== -1) {
    lines[at] = rule;
    return lines.join('\n');
  }
  return appendCss(css, rule);
}

/** Applies one manual edit op (UC-11, UC-13, UC-16) and returns a new file map. */
export function applyEdit(files: SiteFiles, op: EditOp, ctx: EditContext = {}): SiteFiles {
  const out = cloneFiles(files);
  const doc = parseDocument(requireText(files, 'index.html'));
  const targets = op.target_ids.map((id) => requireById(doc, id));

  switch (op.op) {
    case 'edit_text': {
      const nodes = editableTextNodes(targets[0]);
      for (const { index, text } of op.payload.texts) {
        const node = nodes[index];
        if (!node) throw new DomainError('VALIDATION', `Không có đoạn chữ số ${index}`);
        node.nodeValue = text;
      }
      break;
    }
    case 'set_color': {
      const id = op.target_ids[0];
      writeText(out, 'base.css', setColor(requireText(files, 'base.css'), id, op.payload));
      return out;
    }
    case 'duplicate': {
      const original = targets[0];
      const html = freshIds(original.outerHTML, new Set(dataIds(doc)), null);
      insertHtml(doc, html, original.parentElement!, original.nextSibling);
      break;
    }
    case 'delete': {
      for (const el of targets) el.remove();
      removeDanglingActions(doc);
      break;
    }
    case 'move': {
      const target = targets[0];
      const parent = requireById(doc, op.payload.parent_id);
      if (target === parent || target.contains(parent)) {
        throw new DomainError('VALIDATION', 'Không thể kéo một khối vào bên trong chính nó');
      }
      const before = requireChild(doc, parent, op.payload.before_id);
      if (before !== target) parent.insertBefore(target, before);
      break;
    }
    case 'insert_part': {
      if (!ctx.partHtml) throw new DomainError('VALIDATION', 'Thiếu nội dung phần cần chèn');
      const parent = requireById(doc, op.payload.parent_id);
      const before = requireChild(doc, parent, op.payload.before_id);
      const html = freshIds(ctx.partHtml, new Set(dataIds(doc)), featureForInsert(parent));
      insertHtml(doc, html, parent, before);
      const partCss = ctx.partCss?.trim();
      if (partCss) {
        const css = requireText(files, 'base.css');
        if (!css.includes(partCss)) writeText(out, 'base.css', appendCss(css, partCss));
      }
      break;
    }
  }

  writeText(out, 'index.html', serializeDocument(doc));
  return out;
}
