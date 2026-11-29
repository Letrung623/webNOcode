import type { Feature, FeatureState } from '../../shared/contract';
import { DomainError } from './errors';

const STATES: FeatureState[] = ['chua-lam', 'dang-lam', 'xong'];

function invalid(detail: string): DomainError {
  return new DomainError('VALIDATION', `features.json không hợp lệ: ${detail}`);
}

export function parseFeatures(json: string): Feature[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw invalid('không đọc được JSON');
  }
  if (!Array.isArray(data)) throw invalid('cần là một danh sách');
  return data.map((item, i) => {
    const f = item as Partial<Feature> | null;
    if (!f || typeof f !== 'object') throw invalid(`mục ${i + 1} không phải đối tượng`);
    if (typeof f.id !== 'string' || !f.id.trim()) throw invalid(`mục ${i + 1} thiếu id`);
    if (typeof f.ten !== 'string') throw invalid(`mục ${f.id} thiếu ten`);
    if (typeof f.thu_tu !== 'number' || !Number.isFinite(f.thu_tu)) throw invalid(`mục ${f.id} thiếu thu_tu`);
    if (!STATES.includes(f.trang_thai as FeatureState)) throw invalid(`mục ${f.id} có trang_thai sai`);
    return { id: f.id, ten: f.ten, thu_tu: f.thu_tu, trang_thai: f.trang_thai as FeatureState };
  });
}

export function doneFeatures(list: Feature[]): Feature[] {
  return list.filter((f) => f.trang_thai === 'xong').sort((a, b) => a.thu_tu - b.thu_tu);
}

export function featuresToJson(list: Feature[]): string {
  return JSON.stringify(list, null, 2) + '\n';
}
