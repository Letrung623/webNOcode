import { describe, expect, it } from 'vitest';
import { checkSite, deleteFeature, parseFeatures, readText, writeText } from '../../src/api/domain';
import { SHIPPED_HANH_VI, byId, sampleSite, siteDoc } from './sample-site';

describe('BR-12 delete feature', () => {
  it('AC-31 delete Đặt món on sample site', () => {
    const before = sampleSite();
    expect(byId(siteDoc(before), 'xem-phan-menu')!.getAttribute('data-feature')).toBe('menu dat-mon');

    const after = deleteFeature(before, 'dat-mon');
    const doc = siteDoc(after);
    expect(byId(doc, 'xem-phan-dat-mon')).toBeNull();
    expect(byId(doc, 'xem-phan-menu')!.getAttribute('data-feature')).toBe('menu');
    expect(byId(doc, 'xem-dau-trang')!.getAttribute('data-feature')).toBe('menu lien-he');
    expect(parseFeatures(readText(after, 'features.json')!)).toEqual([
      { id: 'menu', ten: 'Xem menu', thu_tu: 1, trang_thai: 'xong' },
      { id: 'lien-he', ten: 'Liên hệ', thu_tu: 2, trang_thai: 'xong' },
    ]);
    expect(after.has('features/dat-mon.md')).toBe(false);
    expect(after.has('features/menu.md')).toBe(true);
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
    expect(before.has('features/dat-mon.md')).toBe(true);
  });

  it('BR-12 removes data-action elements whose target was removed with the feature', () => {
    const files = sampleSite();
    writeText(
      files,
      'index.html',
      '<!doctype html><html><head></head><body><section data-page data-id="trang-chu" data-feature="chung">' +
        '<button data-id="mo-gio" data-feature="chung" data-action="mo" data-target="gio"></button>' +
        '<button data-id="bao" data-feature="chung" data-action="thong-bao" data-message="Xin chào"></button>' +
        '<div data-id="gio" data-feature="dat-mon"><b data-id="tong" data-feature="menu">61.000đ</b></div>' +
        '</section></body></html>',
    );
    const after = deleteFeature(files, 'dat-mon');
    const doc = siteDoc(after);
    expect(byId(doc, 'gio')).toBeNull();
    expect(byId(doc, 'tong')).toBeNull();
    expect(byId(doc, 'mo-gio')).toBeNull();
    expect(byId(doc, 'bao')).not.toBeNull();
    expect(checkSite(after, SHIPPED_HANH_VI)).toEqual([]);
  });

  it('BR-12 renumbers thu_tu 1..n keeping order; unknown feature is NOT_FOUND', () => {
    const files = sampleSite();
    writeText(files, 'features.json', JSON.stringify([
      { id: 'lien-he', ten: 'Liên hệ', thu_tu: 9, trang_thai: 'xong' },
      { id: 'menu', ten: 'Xem menu', thu_tu: 2, trang_thai: 'dang-lam' },
      { id: 'dat-mon', ten: 'Đặt món', thu_tu: 5, trang_thai: 'xong' },
    ]));
    const after = deleteFeature(files, 'menu');
    expect(parseFeatures(readText(after, 'features.json')!).map((f) => [f.id, f.thu_tu])).toEqual([['dat-mon', 1], ['lien-he', 2]]);
    expect(() => deleteFeature(files, 'khong-co')).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});
