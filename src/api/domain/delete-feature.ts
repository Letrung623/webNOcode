import { parseDocument, removeDanglingActions, serializeDocument, withAttribute } from './dom';
import { DomainError } from './errors';
import { featuresToJson, parseFeatures } from './features';
import { cloneFiles, readText, writeText, type SiteFiles } from './site-files';

/** BR-12: removes a feature from the site, features.json and features/<id>.md. */
export function deleteFeature(files: SiteFiles, featureId: string): SiteFiles {
  const featuresJson = readText(files, 'features.json');
  const indexHtml = readText(files, 'index.html');
  if (featuresJson === null || indexHtml === null) throw new DomainError('VALIDATION', 'Thiếu file index.html hoặc features.json');
  const features = parseFeatures(featuresJson);
  if (!features.some((f) => f.id === featureId)) throw new DomainError('NOT_FOUND', `Không có chức năng ${featureId}`);

  const doc = parseDocument(indexHtml);
  for (const el of withAttribute(doc, 'data-feature')) {
    const tokens = (el.getAttribute('data-feature') ?? '').split(/\s+/).filter(Boolean);
    if (!tokens.includes(featureId)) continue;
    const rest = tokens.filter((t) => t !== featureId);
    if (rest.length === 0) el.remove();
    else el.setAttribute('data-feature', rest.join(' '));
  }
  removeDanglingActions(doc);

  const remaining = features
    .filter((f) => f.id !== featureId)
    .sort((a, b) => a.thu_tu - b.thu_tu)
    .map((f, i) => ({ ...f, thu_tu: i + 1 }));

  const out = cloneFiles(files);
  writeText(out, 'index.html', serializeDocument(doc));
  writeText(out, 'features.json', featuresToJson(remaining));
  out.delete(`features/${featureId}.md`);
  return out;
}
