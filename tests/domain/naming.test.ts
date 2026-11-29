import { describe, expect, it } from 'vitest';
import {
  DomainError, compareFrameCodes, doneFeatures, nextFrameCode, parseFeatures, slugify, validateProjectName,
} from '../../src/api/domain';

describe('BR-08 project name and slug', () => {
  it('BR-08 slug example: "Cà phê Gió Biển" → ca-phe-gio-bien', () => {
    expect(slugify('Cà phê Gió Biển')).toBe('ca-phe-gio-bien');
  });

  it('BR-08 slug maps đ to d, collapses separators, trims, caps at 50, falls back to du-an', () => {
    expect(slugify('Đồ ăn  đường phố -- Đà Nẵng!!')).toBe('do-an-duong-pho-da-nang');
    expect(slugify('  --Quán #1--  ')).toBe('quan-1');
    const long = slugify('a'.repeat(49) + ' bcd');
    expect(long).toBe('a'.repeat(49));
    expect(slugify('x'.repeat(80))).toHaveLength(50);
    expect(slugify('!!! ???')).toBe('du-an');
    expect(slugify('')).toBe('du-an');
  });

  it('AC-41 rename trims the name, derives the slug, and rejects an empty name', () => {
    const name = validateProjectName('  Tiệm Bánh Mì Cô Ba  ');
    expect(name).toBe('Tiệm Bánh Mì Cô Ba');
    expect(slugify(name)).toBe('tiem-banh-mi-co-ba');
    expect(() => validateProjectName('   ')).toThrowError(DomainError);
    expect(() => validateProjectName('')).toThrowError(
      expect.objectContaining({ code: 'VALIDATION', message_vi: 'Tên dự án cần 1–80 ký tự' }),
    );
  });

  it('BR-08 name length boundary is 80 characters after trimming', () => {
    expect(validateProjectName('ắ'.repeat(80))).toHaveLength(80);
    expect(() => validateProjectName('a'.repeat(81))).toThrowError(DomainError);
  });
});

describe('BR-10 / BR-07 frame codes', () => {
  it('AC-43 BH-01 plus soft-deleted BH-02 gives BH-03', () => {
    expect(nextFrameCode('BH', ['BH-01', 'BH-02'])).toBe('BH-03');
  });

  it('BR-10 empty group starts at 01, other groups are ignored, numbers grow past 2 digits', () => {
    expect(nextFrameCode('BH', [])).toBe('BH-01');
    expect(nextFrameCode('BH', ['QL-07'])).toBe('BH-01');
    expect(nextFrameCode('LP', ['LP-99'])).toBe('LP-100');
  });

  it('AC-52 frames BH-03, BH-01 are ordered BH-01, BH-03 (numeric)', () => {
    expect(['BH-03', 'BH-01'].sort(compareFrameCodes)).toEqual(['BH-01', 'BH-03']);
    expect(['BH-100', 'BH-09'].sort(compareFrameCodes)).toEqual(['BH-09', 'BH-100']);
  });
});

describe('features.json', () => {
  it('UC-09 doneFeatures lists only xong features ordered by thu_tu', () => {
    const list = parseFeatures(JSON.stringify([
      { id: 'b', ten: 'B', thu_tu: 3, trang_thai: 'xong' },
      { id: 'a', ten: 'A', thu_tu: 1, trang_thai: 'xong' },
      { id: 'c', ten: 'C', thu_tu: 2, trang_thai: 'dang-lam' },
    ]));
    expect(doneFeatures(list).map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('BR-13 parseFeatures rejects bad JSON and bad shapes with VALIDATION', () => {
    for (const bad of ['{', '{}', '[{"id":"a"}]', '[{"id":"a","ten":"A","thu_tu":1,"trang_thai":"done"}]']) {
      expect(() => parseFeatures(bad)).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
    }
  });
});
