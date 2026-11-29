import { describe, expect, it } from 'vitest';
import type { EditOp } from '../../src/shared/contract';
import { applyEdit, checkSite, freshIds, readText, type SiteFiles } from '../../src/api/domain';
import { builtinParts } from '../../src/generated/assets';
import { SHIPPED_HANH_VI, byId, sampleSite, siteDoc } from './sample-site';

const ids = (files: SiteFiles): string[] =>
  Array.from(siteDoc(files).querySelectorAll('[data-id]')).map((el) => el.getAttribute('data-id')!);
const part = (id: string): string => builtinParts.find((p) => p.id === id)!.html;

describe('BR-19 freshIds', () => {
  it('BR-19 example: xem-mon-bac-xiu → xem-mon-bac-xiu-2, descendants suffixed, internal targets follow', () => {
    const html = freshIds(
      '<div data-id="xem-mon-bac-xiu" data-feature="menu"><button data-id="nut" data-action="mo" data-target="hop"></button><div data-id="hop" data-feature="menu"></div><a data-id="x" data-action="dong" data-target="ngoai"></a></div>',
      new Set(['xem-mon-bac-xiu', 'nut', 'nut-2', 'hop', 'ngoai']),
      null,
    );
    expect(html).toBe(
      '<div data-id="xem-mon-bac-xiu-2" data-feature="menu"><button data-id="nut-3" data-action="mo" data-target="hop-2"></button><div data-id="hop-2" data-feature="menu"></div><a data-id="x-2" data-action="dong" data-target="ngoai"></a></div>',
    );
  });

  it('BR-19 feature retags the root and descendants that had a data-feature', () => {
    const html = freshIds('<div data-id="a"><b data-id="b" data-feature="cu"></b><i data-id="c"></i></div>', new Set(), 'menu');
    const root = siteDoc(new Map([['index.html', new TextEncoder().encode(html)]])).querySelector('div')!;
    expect(root.getAttribute('data-id')).toBe('a-2');
    expect(root.getAttribute('data-feature')).toBe('menu');
    expect(root.querySelector('b')!.getAttribute('data-feature')).toBe('menu');
    expect(root.querySelector('i')!.getAttribute('data-id')).toBe('c-2');
    expect(root.querySelector('i')!.hasAttribute('data-feature')).toBe(false);
  });
});

describe('UC-11 manual edits', () => {
  it('AC-25 edit_text replaces only the indexed text node', () => {
    const before = sampleSite();
    const op: EditOp = { op: 'edit_text', target_ids: ['xem-mon-bac-xiu'], payload: { texts: [{ index: 2, text: '30.000đ' }] } };
    const after = applyEdit(before, op);
    const card = byId(siteDoc(after), 'xem-mon-bac-xiu')!;
    expect(card.querySelector('.gia')!.textContent).toBe('30.000đ');
    expect(card.querySelector('b')!.textContent).toBe('Bạc xỉu');
    expect(card.querySelector('button')!.textContent).toBe('Thêm vào giỏ');
    expect(readText(before, 'index.html')).toContain('32.000đ');
    expect(() => applyEdit(before, { ...op, payload: { texts: [{ index: 99, text: 'x' }] } })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });

  it('AC-26 duplicate xem-mon-bac-xiu creates xem-mon-bac-xiu-2 right after it, same data-feature, no duplicate ids', () => {
    const after = applyEdit(sampleSite(), { op: 'duplicate', target_ids: ['xem-mon-bac-xiu'] });
    const doc = siteDoc(after);
    const original = byId(doc, 'xem-mon-bac-xiu')!;
    const clone = byId(doc, 'xem-mon-bac-xiu-2')!;
    expect(original.nextElementSibling).toBe(clone);
    expect(clone.getAttribute('data-feature')).toBe(original.getAttribute('data-feature'));
    expect(clone.querySelector('[data-id="xem-them-bac-xiu-2"]')).not.toBeNull();
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });

  it('AC-27 Màu khác adds --mau-them-1 to :root and keeps index.html free of raw colours', () => {
    const before = sampleSite();
    const after = applyEdit(before, {
      op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'background-color', custom: '#FF6600' },
    });
    const css = readText(after, 'base.css')!;
    const root = css.slice(css.indexOf(':root'), css.indexOf('}'));
    expect(root).toContain('--mau-them-1: #ff6600;');
    expect(css.trimEnd().endsWith('[data-id="xem-chan-trang"] { background-color: var(--mau-them-1); }')).toBe(true);
    expect(readText(after, 'index.html')).toBe(readText(before, 'index.html'));
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);

    const again = applyEdit(after, {
      op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'background-color', custom: '#00aa00' },
    });
    const css2 = readText(again, 'base.css')!;
    expect(css2).toContain('--mau-them-2: #00aa00;');
    expect(css2.match(/\[data-id="xem-chan-trang"\] \{ background-color/g)).toHaveLength(1);
    expect(css2).toContain('[data-id="xem-chan-trang"] { background-color: var(--mau-them-2); }');
  });

  it('BR-18 palette variable sets one rule per id and property; unknown variable or bad hex is rejected', () => {
    let files = applyEdit(sampleSite(), { op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'color', variable: '--xem-nhan' } });
    files = applyEdit(files, { op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'background-color', variable: 'xem-chinh-nhat' } });
    files = applyEdit(files, { op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'color', variable: '--xem-chu' } });
    const css = readText(files, 'base.css')!;
    expect(css).toContain('[data-id="xem-chan-trang"] { color: var(--xem-chu); }');
    expect(css).toContain('[data-id="xem-chan-trang"] { background-color: var(--xem-chinh-nhat); }');
    expect(css).not.toContain('var(--xem-nhan); }');
    const site = sampleSite();
    expect(() => applyEdit(site, { op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'color', variable: '--khong-co' } }))
      .toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    expect(() => applyEdit(site, { op: 'set_color', target_ids: ['xem-chan-trang'], payload: { property: 'color', custom: 'red' } }))
      .toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
  });

  it('BR-12 delete removes the targets and data-action elements whose target vanished', () => {
    const after = applyEdit(sampleSite(), { op: 'delete', target_ids: ['xem-gio-hang', 'xem-mon-tra-dao'] });
    const doc = siteDoc(after);
    expect(byId(doc, 'xem-gio-hang')).toBeNull();
    expect(byId(doc, 'xem-mon-tra-dao')).toBeNull();
    expect(byId(doc, 'xem-nut-gio')).toBeNull();
    expect(byId(doc, 'xem-mon-bac-xiu')).not.toBeNull();
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });

  it('UC-11 any unknown target, parent or before id is a VALIDATION error and leaves the input untouched', () => {
    const site = sampleSite();
    const snapshot = readText(site, 'index.html');
    const bad: EditOp[] = [
      { op: 'delete', target_ids: ['xem-mon-bac-xiu', 'khong-co'] },
      { op: 'duplicate', target_ids: ['khong-co'] },
      { op: 'move', target_ids: ['xem-chan-trang'], payload: { parent_id: 'khong-co', before_id: null } },
      { op: 'move', target_ids: ['xem-chan-trang'], payload: { parent_id: 'trang-chu', before_id: 'khong-co' } },
      { op: 'insert_part', target_ids: [], payload: { part: { source: 'builtin', id: 'nut' }, parent_id: 'khong-co', before_id: null } },
    ];
    for (const op of bad) expect(() => applyEdit(site, op, { partHtml: part('nut') })).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    expect(readText(site, 'index.html')).toBe(snapshot);
  });
});

describe('UC-13 move (BR-20)', () => {
  it('AC-29 dragging xem-chan-trang above xem-phan-menu changes only DOM order', () => {
    const before = sampleSite();
    const after = applyEdit(before, {
      op: 'move', target_ids: ['xem-chan-trang'], payload: { parent_id: 'trang-chu', before_id: 'xem-phan-menu' },
    });
    const oldDoc = siteDoc(before);
    const newDoc = siteDoc(after);
    const moved = byId(newDoc, 'xem-chan-trang')!;
    expect(moved.nextElementSibling!.getAttribute('data-id')).toBe('xem-phan-menu');
    expect(moved.outerHTML).toBe(byId(oldDoc, 'xem-chan-trang')!.outerHTML);
    expect(ids(after).sort()).toEqual(ids(before).sort());
    const html = readText(after, 'index.html')!;
    expect(html).not.toMatch(/position\s*:|\btop\s*:|\bleft\s*:/);
    expect(html.replace(/\s+/g, '').length).toBe(oldDoc.toString().replace(/\s+/g, '').length);
    expect(readText(after, 'base.css')).toBe(readText(before, 'base.css'));
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });

  it('BR-20 append into a container with before_id null; moving into itself or a descendant is rejected', () => {
    const after = applyEdit(sampleSite(), { op: 'move', target_ids: ['xem-mon-ca-phe-muoi'], payload: { parent_id: 'xem-luoi-mon', before_id: null } });
    expect(byId(siteDoc(after), 'xem-luoi-mon')!.lastElementChild!.getAttribute('data-id')).toBe('xem-mon-ca-phe-muoi');
    for (const parent_id of ['xem-phan-menu', 'xem-mon-bac-xiu']) {
      expect(() => applyEdit(sampleSite(), { op: 'move', target_ids: ['xem-phan-menu'], payload: { parent_id, before_id: null } }))
        .toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    }
  });
});

describe('UC-16 insert part', () => {
  const insert = (parent_id: string, before_id: string | null, partCss?: string): SiteFiles =>
    applyEdit(
      sampleSite(),
      { op: 'insert_part', target_ids: [], payload: { part: { source: 'builtin', id: 'the-mon' }, parent_id, before_id } },
      { partHtml: part('the-mon'), partCss },
    );

  it('AC-33 dropping Thẻ món inside xem-luoi-mon gives fresh ids and data-feature="menu"', () => {
    const after = insert('xem-luoi-mon', null);
    const doc = siteDoc(after);
    const inserted = byId(doc, 'phan-the-mon-2')!;
    expect(inserted.parentElement!.getAttribute('data-id')).toBe('xem-luoi-mon');
    expect(inserted.getAttribute('data-feature')).toBe('menu');
    expect(byId(doc, 'phan-the-mon-nut-2')).not.toBeNull();
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });

  it('AC-33 dropping at the top level of a page gives data-feature="chung"', () => {
    const after = insert('trang-chu', 'xem-chan-trang');
    const inserted = byId(siteDoc(after), 'phan-the-mon-2')!;
    expect(inserted.getAttribute('data-feature')).toBe('chung');
    expect(inserted.nextElementSibling!.getAttribute('data-id')).toBe('xem-chan-trang');
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });

  it('UC-16 inserting twice yields distinct ids; part CSS is appended once', () => {
    const css = '.the-mon-moi { border-color: var(--mau-vien); }';
    const once = insert('xem-luoi-mon', null, css);
    const twice = applyEdit(
      once,
      { op: 'insert_part', target_ids: [], payload: { part: { source: 'custom', id: 'p' }, parent_id: 'xem-luoi-mon', before_id: null } },
      { partHtml: part('the-mon'), partCss: css },
    );
    expect(ids(twice)).toContain('phan-the-mon-3');
    expect(readText(twice, 'base.css')!.split(css).length - 1).toBe(1);
    expect(checkSite(twice, SHIPPED_HANH_VI)).toEqual([]);
    expect(() =>
      applyEdit(sampleSite(), { op: 'insert_part', target_ids: [], payload: { part: { source: 'builtin', id: 'x' }, parent_id: 'trang-chu', before_id: null } }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
  });
});
