import { addRootVariables, appendCss, declarations, findRootBlock, rootVariables, selectorClasses, stripCssComments } from './css';
import { dataIds, findById, parseDocument, parseFragment, rawColoursInCss, rawColoursInHtml, requireById, serializeDocument } from './dom';
import { DomainError } from './errors';
import { cloneFiles, readText, writeText, type SiteFiles } from './site-files';

export interface LocalEditResult { blocks: { id: string; html: string }[]; css?: string }

function outOfScope(detail: string): DomainError {
  return new DomainError('OUT_OF_SCOPE', `AI sửa ra ngoài phần đã chọn: ${detail}`);
}

/** BR-17: the selected blocks' outer HTML, in the order given. */
export function extractBlocks(indexHtml: string, ids: string[]): { id: string; html: string }[] {
  const doc = parseDocument(indexHtml);
  return ids.map((id) => ({ id, html: requireById(doc, id).outerHTML }));
}

/** BR-17: what a local AI edit may reuse from the site's stylesheet. */
export function siteStyleContext(baseCss: string): { rootVariables: Record<string, string>; classes: string[] } {
  return { rootVariables: rootVariables(baseCss), classes: selectorClasses(baseCss) };
}

/** Splits returned CSS into new :root variables and the remaining rules; rejects anything a local edit may not do. */
function splitCss(css: string, existingVars: Record<string, string>): { vars: { name: string; value: string }[]; rules: string } {
  const vars: { name: string; value: string }[] = [];
  let rules = stripCssComments(css);
  for (let block = findRootBlock(rules); block; block = findRootBlock(rules)) {
    for (const d of declarations(rules.slice(block.open, block.close))) {
      if (!d.name.startsWith('--')) throw outOfScope(`:root chỉ được thêm biến màu mới (${d.name})`);
      if (d.name in existingVars) throw outOfScope(`không được đổi biến có sẵn ${d.name}`);
      vars.push(d);
    }
    const start = rules.lastIndexOf(':root', block.open);
    rules = rules.slice(0, start) + rules.slice(block.close + 1);
  }
  const colours = rawColoursInCss(rules);
  if (colours.length) throw outOfScope(`CSS có mã màu trực tiếp ${colours[0]}`);
  return { vars, rules: rules.trim() };
}

/** BR-17 local edit (UC-12): replaces exactly the selected blocks, rejecting out-of-scope output. */
export function applyLocalEdit(files: SiteFiles, targetIds: string[], result: LocalEditResult): SiteFiles {
  const indexHtml = readText(files, 'index.html');
  const baseCss = readText(files, 'base.css');
  if (indexHtml === null || baseCss === null) throw new DomainError('VALIDATION', 'Thiếu file index.html hoặc base.css');
  const doc = parseDocument(indexHtml);
  const targets = targetIds.map((id) => requireById(doc, id));
  const insideSelection = new Set(targets.flatMap((el) => dataIds(el)));
  const outsideSelection = new Set(dataIds(doc).filter((id) => !insideSelection.has(id)));

  const replacements = result.blocks.map((block) => {
    if (!targetIds.includes(block.id)) throw outOfScope(`khối ${block.id} không nằm trong phần đã chọn`);
    const holder = parseFragment(doc, block.html);
    const roots = Array.from(holder.children);
    if (roots.length !== 1 || roots[0].getAttribute('data-id') !== block.id) {
      throw outOfScope(`khối trả về phải có đúng một khối gốc data-id="${block.id}"`);
    }
    for (const id of dataIds(holder)) if (outsideSelection.has(id)) throw outOfScope(`đụng tới khối ${id}`);
    const colours = rawColoursInHtml(holder);
    if (colours.length) throw outOfScope(`HTML có mã màu trực tiếp ${colours[0]}`);
    return { target: findById(doc, block.id)!, root: roots[0] };
  });

  const existingVars = rootVariables(baseCss);
  const { vars, rules } = splitCss(result.css ?? '', existingVars);
  if (vars.length && !findRootBlock(baseCss)) throw new DomainError('VALIDATION', 'base.css thiếu khối :root');

  for (const { target, root } of replacements) target.replaceWith(root);
  const out = cloneFiles(files);
  writeText(out, 'index.html', serializeDocument(doc));
  let css = addRootVariables(baseCss, vars);
  if (rules) css = appendCss(css, rules);
  if (css !== baseCss) writeText(out, 'base.css', css);
  return out;
}
