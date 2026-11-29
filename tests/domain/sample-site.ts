// Builds the AC-31 sample site ("Gió Biển") from the mockup's workspace preview (du-an/index.html #khung-xem).
// Blocks with their own data-nb get that feature list; nested blocks take the first token of the nearest one
// (so xem-phan-menu is "menu dat-mon" and xem-luoi-mon is "menu", as AC-31/AC-33 describe); the rest is "chung".
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { siteBaseCss, siteHanhViJs } from '../../src/generated/assets';
import { readText, writeText, type SiteFiles } from '../../src/api/domain';

const mockup = readFileSync(join(__dirname, '../../du-an/index.html'), 'utf8');

function sampleIndexHtml(): string {
  const { document } = parseHTML(mockup);
  const preview = document.querySelector('[data-id="khung-xem"]')!;
  for (const el of Array.from(preview.querySelectorAll('.chi-khi-sua'))) el.remove();
  for (const el of Array.from(preview.querySelectorAll('[data-feature]'))) {
    const own = el.getAttribute('data-nb');
    const inherited = el.closest('[data-nb]')?.getAttribute('data-nb')?.split(' ')[0];
    el.setAttribute('data-feature', own ?? inherited ?? 'chung');
  }
  for (const el of Array.from(preview.querySelectorAll('[data-nb]'))) el.removeAttribute('data-nb');
  return `<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><title>Gió Biển</title><link rel="stylesheet" href="base.css"></head>
<body>
<section data-page data-id="trang-chu" data-feature="chung">${preview.innerHTML}</section>
<script src="hanh-vi.js"></script>
</body>
</html>
`;
}

export const SHIPPED_HANH_VI = siteHanhViJs;

export function sampleSite(): SiteFiles {
  const files: SiteFiles = new Map();
  writeText(files, 'index.html', sampleIndexHtml());
  writeText(files, 'base.css', siteBaseCss);
  writeText(files, 'hanh-vi.js', siteHanhViJs);
  writeText(files, 'features.json', JSON.stringify([
    { id: 'menu', ten: 'Xem menu', thu_tu: 1, trang_thai: 'xong' },
    { id: 'dat-mon', ten: 'Đặt món', thu_tu: 2, trang_thai: 'xong' },
    { id: 'lien-he', ten: 'Liên hệ', thu_tu: 3, trang_thai: 'xong' },
  ], null, 2));
  writeText(files, 'features/menu.md', '# Xem menu\nAi dùng: khách\n');
  writeText(files, 'features/dat-mon.md', '# Đặt món\nAi dùng: khách\n');
  writeText(files, 'features/lien-he.md', '# Liên hệ\nAi dùng: khách\n');
  return files;
}

export function siteDoc(files: SiteFiles): Document {
  return parseHTML(readText(files, 'index.html')!).document;
}

export function byId(doc: Document, id: string): Element | null {
  return Array.from(doc.querySelectorAll('[data-id]')).find((el) => el.getAttribute('data-id') === id) ?? null;
}
