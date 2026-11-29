import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { applyEdit, checkSite, siteStyleContext } from '../../src/api/domain';
import { builtinParts, siteBaseCss } from '../../src/generated/assets';
import { SHIPPED_HANH_VI, sampleSite } from './sample-site';

describe('UC-16 built-in parts', () => {
  it('AC-40 eight built-in parts ship with real snippets', () => {
    expect(builtinParts.map((p) => p.id)).toEqual(['chu', 'anh', 'nut', 'the-mon', 'bang-gia', 'o-dien', 'ban-do', 'cam-nhan']);
    for (const p of builtinParts) expect(p.html).not.toContain('TODO');
  });

  it.each(builtinParts.map((p) => [p.id, p.html]))('BR-13 part %s: one root with data-id, shared classes only, no raw colours', (id, html) => {
    const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
    const roots = Array.from(document.body.children);
    expect(roots).toHaveLength(1);
    expect(roots[0].getAttribute('data-id')).toBe(`phan-${id}`);
    const known = new Set(siteStyleContext(siteBaseCss).classes);
    for (const el of Array.from(document.body.querySelectorAll('[class]'))) {
      for (const cls of el.getAttribute('class')!.split(/\s+/)) expect(known.has(cls), `class ${cls}`).toBe(true);
    }
    for (const el of Array.from(document.body.querySelectorAll('[style]'))) {
      expect(el.getAttribute('style')).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    }
  });

  it.each(builtinParts.map((p) => [p.id, p.html]))('AC-33 part %s inserted into the sample site passes check_site', (id, html) => {
    const after = applyEdit(
      sampleSite(),
      { op: 'insert_part', target_ids: [], payload: { part: { source: 'builtin', id }, parent_id: 'trang-chu', before_id: null } },
      { partHtml: html },
    );
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });
});
