import { parseDocument, parseFragment, withAttribute } from './dom';
import { DomainError } from './errors';

/**
 * BR-19: gives every data-id in the snippet the form `<id>-<n>` (smallest free n ≥ 2), rewrites
 * data-target references inside the snippet to match, and, when `feature` is given, retags the
 * root(s) and every descendant that had a data-feature.
 */
export function freshIds(snippetHtml: string, existingIds: Set<string>, feature: string | null): string {
  const holder = parseFragment(parseDocument('<!doctype html><html><body></body></html>'), snippetHtml);
  const roots = Array.from(holder.children);
  if (roots.length === 0) throw new DomainError('VALIDATION', 'Phần chèn vào không có khối nào');

  const taken = new Set(existingIds);
  const renamed = new Map<string, string>();
  for (const el of withAttribute(holder, 'data-id')) {
    const id = el.getAttribute('data-id') ?? '';
    let n = 2;
    while (taken.has(`${id}-${n}`)) n++;
    const next = `${id}-${n}`;
    taken.add(next);
    if (!renamed.has(id)) renamed.set(id, next);
    el.setAttribute('data-id', next);
  }
  for (const el of withAttribute(holder, 'data-target')) {
    const next = renamed.get(el.getAttribute('data-target') ?? '');
    if (next) el.setAttribute('data-target', next);
  }
  if (feature !== null) {
    for (const el of withAttribute(holder, 'data-feature')) el.setAttribute('data-feature', feature);
    for (const root of roots) root.setAttribute('data-feature', feature);
  }
  return holder.innerHTML;
}
