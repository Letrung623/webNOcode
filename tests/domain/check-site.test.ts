import { describe, expect, it } from 'vitest';
import { checkSite, readText, writeText, type SiteFiles } from '../../src/api/domain';
import { SHIPPED_HANH_VI, sampleSite } from './sample-site';

function withIndexBody(body: string): SiteFiles {
  const files = sampleSite();
  writeText(
    files,
    'index.html',
    `<!doctype html><html><head></head><body><section data-page data-id="trang-chu" data-feature="chung">${body}</section></body></html>`,
  );
  return files;
}

describe('BR-15 checkSite', () => {
  it('BR-15 the sample site passes', () => {
    expect(checkSite(sampleSite(), SHIPPED_HANH_VI)).toEqual([]);
  });

  it('BR-15 duplicate data-id: "Trùng data-id: nut-dat"', () => {
    const files = withIndexBody('<button data-id="nut-dat" data-feature="chung"></button><a data-id="nut-dat" data-feature="chung"></a>');
    expect(checkSite(files, SHIPPED_HANH_VI)).toEqual(['Trùng data-id: nut-dat']);
  });

  it('BR-15 data-target must match a data-id', () => {
    const files = withIndexBody('<button data-id="nut" data-feature="chung" data-action="mo" data-target="o-gio"></button>');
    expect(checkSite(files, SHIPPED_HANH_VI)).toEqual(['data-target không trỏ tới khối nào: o-gio']);
  });

  it('BR-15 data-feature tokens must be in features.json or chung', () => {
    const files = withIndexBody('<div data-id="a" data-feature="menu bao-cao"></div><div data-id="b" data-feature="chung"></div>');
    expect(checkSite(files, SHIPPED_HANH_VI)).toEqual(['data-feature không có trong features.json: bao-cao']);
  });

  it('BR-15 raw colours in style attributes, presentational attributes and <style> are errors', () => {
    const files = withIndexBody(
      '<div data-id="a" data-feature="chung" style="color: #ff6600"></div>' +
        '<font data-id="b" data-feature="chung" color="rgb(1,2,3)"></font>' +
        '<style>.x { background: hsl(10, 20%, 30%); }</style>' +
        '<a data-id="c" data-feature="chung" href="#abc" data-message="Mã #1">ok</a>' +
        '<div data-id="d" data-feature="chung" style="color: var(--mau-chu)"></div>',
    );
    expect(checkSite(files, SHIPPED_HANH_VI)).toEqual([
      'Có mã màu trực tiếp trong index.html: #ff6600',
      'Có mã màu trực tiếp trong index.html: rgb(',
      'Có mã màu trực tiếp trong index.html: hsl(',
    ]);
  });

  it('BR-15 missing required files are listed, including features/<id>.md', () => {
    const files = sampleSite();
    files.delete('index.html');
    files.delete('features/lien-he.md');
    files.delete('base.css');
    const errors = checkSite(files, SHIPPED_HANH_VI);
    expect(errors).toContain('Thiếu file: index.html');
    expect(errors).toContain('Thiếu file: base.css');
    expect(errors).toContain('Thiếu file: features/lien-he.md');

    const noTemplate = sampleSite();
    noTemplate.delete('hanh-vi.js');
    noTemplate.delete('features.json');
    expect(checkSite(noTemplate, SHIPPED_HANH_VI)).toEqual(['Thiếu file: features.json', 'Thiếu file: hanh-vi.js']);
  });

  it('BR-15 hanh-vi.js must equal the shipped copy (CRLF line endings tolerated)', () => {
    const crlf = sampleSite();
    writeText(crlf, 'hanh-vi.js', SHIPPED_HANH_VI.replace(/\n/g, '\r\n'));
    expect(checkSite(crlf, SHIPPED_HANH_VI)).toEqual([]);

    const edited = sampleSite();
    writeText(edited, 'hanh-vi.js', readText(edited, 'hanh-vi.js') + '\nalert(1);\n');
    expect(checkSite(edited, SHIPPED_HANH_VI)).toEqual(['hanh-vi.js đã bị sửa, cần giữ nguyên bản gốc']);
  });

  it('BR-15 base.css must have a :root block; invalid features.json is reported', () => {
    const files = sampleSite();
    writeText(files, 'base.css', '.nut { color: var(--x); }');
    writeText(files, 'features.json', 'not json');
    expect(checkSite(files, SHIPPED_HANH_VI)).toEqual([
      'features.json không hợp lệ: không đọc được JSON',
      'base.css thiếu khối :root',
    ]);
  });
});
