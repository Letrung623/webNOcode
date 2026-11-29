import { describe, expect, it } from 'vitest';
import { DomainError, applyLocalEdit, checkSite, extractBlocks, readText, siteStyleContext } from '../../src/api/domain';
import { siteBaseCss } from '../../src/generated/assets';
import { SHIPPED_HANH_VI, byId, sampleSite, siteDoc } from './sample-site';

const grid = (inner: string): string => `<div class="xem-luoi" data-id="xem-luoi-mon" data-feature="menu">${inner}</div>`;
const card = '<div class="xem-the" data-id="xem-mon-bac-xiu" data-feature="menu"><b>Bạc xỉu</b><div class="gia">32.000đ</div></div>';

function expectOutOfScope(fn: () => unknown): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe('OUT_OF_SCOPE');
    return;
  }
  throw new Error('expected OUT_OF_SCOPE');
}

describe('BR-17 local AI edit', () => {
  it('UC-12 extractBlocks returns the selected blocks, siteStyleContext lists :root variables and classes', () => {
    const blocks = extractBlocks(readText(sampleSite(), 'index.html')!, ['xem-luoi-mon', 'xem-chan-trang']);
    expect(blocks.map((b) => b.id)).toEqual(['xem-luoi-mon', 'xem-chan-trang']);
    expect(blocks[0].html.startsWith('<div class="xem-luoi dang-boi-den" data-id="xem-luoi-mon"')).toBe(true);
    expect(blocks[0].html).toContain('xem-mon-bac-xiu');

    const ctx = siteStyleContext(siteBaseCss);
    expect(ctx.rootVariables['--mau-chinh']).toBe('#a8e0a0');
    expect(ctx.rootVariables['--bo-goc']).toBe('14px');
    for (const cls of ['nut', 'the', 'luoi', 'o-dien', 'xem-the', 'hien']) expect(ctx.classes).toContain(cls);
    expect(ctx.classes).not.toContain('5s');
  });

  it('AC-28 returned HTML that also modifies xem-chan-trang is rejected and the site is unchanged', () => {
    const site = sampleSite();
    const snapshot = new Map(site);
    expectOutOfScope(() =>
      applyLocalEdit(site, ['xem-luoi-mon'], {
        blocks: [{ id: 'xem-luoi-mon', html: grid(card + '<div data-id="xem-chan-trang" data-feature="lien-he">Đã đổi</div>') }],
      }),
    );
    expectOutOfScope(() =>
      applyLocalEdit(site, ['xem-luoi-mon'], { blocks: [{ id: 'xem-chan-trang', html: '<div data-id="xem-chan-trang">x</div>' }] }),
    );
    expect(site).toEqual(snapshot);
  });

  it('BR-17 block root must carry its own id; raw colours outside :root are rejected', () => {
    const site = sampleSite();
    const reject = [
      { blocks: [{ id: 'xem-luoi-mon', html: card }] },
      { blocks: [{ id: 'xem-luoi-mon', html: grid(card) + grid('') }] },
      { blocks: [{ id: 'xem-luoi-mon', html: grid('<b style="color: #f00">x</b>') }] },
      { blocks: [{ id: 'xem-luoi-mon', html: grid(card) }], css: '.xem-luoi { color: rgb(1, 2, 3); }' },
      { blocks: [{ id: 'xem-luoi-mon', html: grid(card) }], css: ':root { color: #fff; }' },
      { blocks: [{ id: 'xem-luoi-mon', html: grid(card) }], css: ':root { --mau-chinh: #000000; }' },
    ];
    for (const result of reject) expectOutOfScope(() => applyLocalEdit(site, ['xem-luoi-mon'], result));
  });

  it('BR-17 an in-scope edit replaces the block, keeps descendants of the selection, and merges new :root colours', () => {
    const after = applyLocalEdit(sampleSite(), ['xem-luoi-mon'], {
      blocks: [{ id: 'xem-luoi-mon', html: grid(card + '<div class="xem-the" data-id="xem-mon-moi" data-feature="menu">Mới</div>') }],
      css: ':root { --mau-hong: #ffc0cb; }\n.xem-luoi { grid-template-columns: repeat(3, 1fr); border-color: var(--mau-hong); }',
    });
    const doc = siteDoc(after);
    expect(byId(doc, 'xem-mon-moi')).not.toBeNull();
    expect(byId(doc, 'xem-mon-tra-dao')).toBeNull();
    expect(byId(doc, 'xem-chan-trang')).not.toBeNull();
    const css = readText(after, 'base.css')!;
    const rootEnd = css.indexOf('}');
    expect(css.indexOf('--mau-hong: #ffc0cb;')).toBeLessThan(rootEnd);
    expect(css.match(/:root\s*\{/g)!.length).toBe(siteBaseCss.match(/:root\s*\{/g)!.length);
    expect(css.trimEnd().endsWith('.xem-luoi { grid-template-columns: repeat(3, 1fr); border-color: var(--mau-hong); }')).toBe(true);
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });
});
