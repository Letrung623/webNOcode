/** Same shape as BR-08: lowercase, Vietnamese diacritics removed, non-alphanumerics → "-", max 50 chars. */
export function slugify(name: string, fallback = 'du-an'): string {
  const s = name
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');
  return s || fallback;
}
