import { DomainError } from './errors';

export function slugify(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '');
  return slug || 'du-an';
}

export function validateProjectName(raw: string): string {
  const name = raw.trim();
  const length = Array.from(name).length;
  if (length < 1 || length > 80) throw new DomainError('VALIDATION', 'Tên dự án cần 1–80 ký tự');
  return name;
}
