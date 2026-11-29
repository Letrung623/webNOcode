import { findRootBlock } from './css';
import { DomainError } from './errors';
import { dataIds, parseDocument, rawColoursInHtml, withAttribute } from './dom';
import { parseFeatures } from './features';
import { readText, type SiteFiles } from './site-files';

const normalise = (text: string): string => text.replace(/\r\n/g, '\n');

/** BR-15: returns every BR-13 violation as a Vietnamese message; empty when the site is valid. */
export function checkSite(files: SiteFiles, shippedHanhVi: string): string[] {
  const errors: string[] = [];
  const missing = (path: string): void => {
    errors.push(`Thiếu file: ${path}`);
  };

  let featureIds: Set<string> | null = null;
  const featuresJson = readText(files, 'features.json');
  if (featuresJson === null) missing('features.json');
  else {
    try {
      const features = parseFeatures(featuresJson);
      featureIds = new Set(features.map((f) => f.id));
      for (const f of features) if (!files.has(`features/${f.id}.md`)) missing(`features/${f.id}.md`);
    } catch (e) {
      errors.push(e instanceof DomainError ? e.message_vi : 'features.json không hợp lệ');
    }
  }

  const hanhVi = readText(files, 'hanh-vi.js');
  if (hanhVi === null) missing('hanh-vi.js');
  else if (normalise(hanhVi) !== normalise(shippedHanhVi)) errors.push('hanh-vi.js đã bị sửa, cần giữ nguyên bản gốc');

  const baseCss = readText(files, 'base.css');
  if (baseCss === null) missing('base.css');
  else if (!findRootBlock(baseCss)) errors.push('base.css thiếu khối :root');

  const indexHtml = readText(files, 'index.html');
  if (indexHtml === null) {
    missing('index.html');
    return errors;
  }
  const doc = parseDocument(indexHtml);

  const ids = dataIds(doc);
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) (seen.has(id) ? duplicates : seen).add(id);
  for (const id of duplicates) errors.push(`Trùng data-id: ${id}`);

  const badTargets = new Set<string>();
  for (const el of withAttribute(doc, 'data-target')) {
    const target = el.getAttribute('data-target') ?? '';
    if (!seen.has(target)) badTargets.add(target);
  }
  for (const t of badTargets) errors.push(`data-target không trỏ tới khối nào: ${t}`);

  if (featureIds) {
    const unknown = new Set<string>();
    for (const el of withAttribute(doc, 'data-feature')) {
      for (const token of (el.getAttribute('data-feature') ?? '').split(/\s+/).filter(Boolean)) {
        if (token !== 'chung' && !featureIds.has(token)) unknown.add(token);
      }
    }
    for (const t of unknown) errors.push(`data-feature không có trong features.json: ${t}`);
  }

  for (const colour of new Set(rawColoursInHtml(doc))) errors.push(`Có mã màu trực tiếp trong index.html: ${colour}`);

  return errors;
}
