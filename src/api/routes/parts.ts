import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { uuidv7 } from 'uuidv7';
import type { BuiltinPartDto, CustomPartDto } from '../../shared/contract';
import { readText, siteStyleContext, slugify } from '../domain';
import { customParts } from '../db/schema';
import { localAi, RejectedResult } from '../ai/local';
import { ApiError, attachment, authorize, formBody, jsonBody, notFound, validation } from '../http';
import type { Deps } from '../ports';
import { loadProject, touchProject, type ProjectRow } from '../services/projects';
import { requireAiKey } from '../services/settings';
import { workingFiles } from '../services/site';
import { makeZip, safeUnzip } from '../zip';

type PartRow = typeof customParts.$inferSelect;
const NOT_A_PART = 'File này không phải phần của webNOcode';

const toDto = (p: PartRow): CustomPartDto => ({
  id: p.id, name: p.name, icon: p.icon, html: p.html, css: p.css, origin: p.origin, created_at: p.createdAt.toISOString(),
});

const enc = new TextEncoder();
const dec = new TextDecoder();

async function siteCss(deps: Deps, p: ProjectRow) {
  const files = await workingFiles(deps, p);
  return (files && readText(files, 'base.css')) ?? deps.assets.siteBaseCss;
}

function styleText(css: string) {
  const s = siteStyleContext(css);
  return [
    'Biến màu trong :root của base.css:', ...Object.entries(s.rootVariables).map(([k, v]) => `${k}: ${v};`),
    '', `Class có sẵn: ${s.classes.map((k) => `.${k}`).join(' ')}`,
  ].join('\n');
}

const PART_SYSTEM = [
  'Bạn tạo một "phần" (đoạn HTML nhỏ) để chèn vào trang web tĩnh trên app webNOcode, cho người không biết IT.',
  'Dùng lại class có sẵn của trang và màu qua var(--...) có trong :root của trang. Không viết mã màu trực tiếp; chỉ khai báo biến mới trong :root của CSS khi thật cần một màu mới.',
  'Mỗi khối có ý nghĩa mang data-id tiếng Việt không dấu nối gạch ngang. Không viết JS, không thêm data-feature.',
  'Trả kết quả bằng cách gọi tool submit_part đúng một lần.',
].join('\n');

const SUBMIT_PART_TOOL = {
  name: 'submit_part',
  description: 'Nộp phần đã tạo: tên ngắn (tối đa 40 ký tự), một emoji, HTML và CSS (có thể rỗng).',
  inputSchema: {
    type: 'object',
    properties: { name: { type: 'string' }, icon: { type: 'string' }, html: { type: 'string' }, css: { type: 'string' } },
    required: ['name', 'html', 'css'],
    additionalProperties: false,
  },
};

/** BR-17: the part's CSS may only use the site's variables or ones it declares in its own :root. */
function acceptPart(input: unknown, siteCssText: string) {
  const i = (input ?? {}) as Record<string, unknown>;
  const html = typeof i.html === 'string' ? i.html.trim() : '';
  const css = typeof i.css === 'string' ? i.css.trim() : '';
  if (!html) throw new RejectedResult('html đang trống');
  const known = new Set([...Object.keys(siteStyleContext(siteCssText).rootVariables), ...Object.keys(siteStyleContext(css).rootVariables)]);
  const unknown = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]).filter((v) => !known.has(v));
  if (unknown.length) throw new RejectedResult(`CSS dùng biến không có trong trang: ${[...new Set(unknown)].join(', ')}`);
  const name = typeof i.name === 'string' && i.name.trim() ? [...i.name.trim()].slice(0, 40).join('') : 'Phần mới';
  const icon = typeof i.icon === 'string' && i.icon.trim() ? [...i.icon.trim()].slice(0, 4).join('') : '🧩';
  return { name, icon, html, css };
}

export function partRoutes(deps: Deps) {
  const r = new Hono();

  async function savePart(p: ProjectRow, part: { name: string; icon: string; html: string; css: string }, origin: PartRow['origin']) {
    const row: PartRow = { id: uuidv7(), projectId: p.id, ...part, origin, createdAt: deps.now() };
    await deps.db.insert(customParts).values(row);
    await touchProject(deps, p.id);
    return row;
  }

  r.get('/builtin-parts', (c) => {
    authorize('part.read', { kind: 'app' });
    return c.json(deps.assets.builtinParts.map((b): BuiltinPartDto => ({ id: b.id, name: b.name, icon: b.icon, html: b.html })));
  });

  r.get('/projects/:id/parts', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    const rows = await deps.db.select().from(customParts).where(eq(customParts.projectId, p.id)).orderBy(asc(customParts.createdAt));
    return c.json(rows.map(toDto));
  });

  r.get('/projects/:id/parts/:partId/download', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    const [part] = await deps.db.select().from(customParts).where(and(eq(customParts.projectId, p.id), eq(customParts.id, c.req.param('partId'))));
    if (!part) throw notFound('Không tìm thấy phần');
    const zip = makeZip({
      'part.html': enc.encode(part.html),
      'part.css': enc.encode(part.css),
      'part.json': enc.encode(JSON.stringify({ format: 'webnocode-part', version: 1, name: part.name, icon: part.icon }, null, 2)),
    });
    return new Response(zip as BodyInit, {
      headers: { 'content-type': 'application/zip', 'content-disposition': attachment(`${slugify(part.name)}.zip`) },
    });
  });

  r.post('/projects/:id/parts/ai', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const body = await jsonBody<{ description?: unknown }>(c);
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (!description) throw validation('Bạn chưa mô tả phần cần tạo');
    const key = await requireAiKey(deps);
    const css = await siteCss(deps, p);
    const part = await localAi(deps, key, {
      system: PART_SYSTEM,
      userText: `Phần người dùng muốn tạo: ${description}\n\n${styleText(css)}`,
      tool: SUBMIT_PART_TOOL,
      accept: (input) => acceptPart(input, css),
    });
    return c.json(toDto(await savePart(p, part, 'ai_created')), 201);
  });

  r.post('/projects/:id/parts/import', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const { files } = await formBody(c);
    const file = files[0];
    if (!file) throw validation('Bạn chưa chọn file phần (.zip)');
    const parsed = readPartZip(new Uint8Array(await file.arrayBuffer()));
    if (!parsed) throw new ApiError(400, 'NOT_A_PART', NOT_A_PART);
    const key = await requireAiKey(deps);
    const css = await siteCss(deps, p);
    const part = await localAi(deps, key, {
      system: `${PART_SYSTEM}\nĐây là phần lấy từ dự án khác: giữ nội dung và bố cục, đổi class và biến màu sang của trang hiện tại.`,
      userText: [
        `Tên phần: ${parsed.name}`, '', 'HTML của phần:', parsed.html, '', 'CSS của phần:', parsed.css || '(trống)', '',
        'Trang hiện tại:', styleText(css),
      ].join('\n'),
      tool: SUBMIT_PART_TOOL,
      accept: (input) => ({ ...acceptPart(input, css), name: parsed.name, icon: parsed.icon }),
    });
    return c.json(toDto(await savePart(p, part, 'imported')), 201);
  });

  return r;
}

function readPartZip(bytes: Uint8Array): { name: string; icon: string; html: string; css: string } | null {
  let files: Map<string, Uint8Array>;
  try {
    files = safeUnzip(bytes, { maxTotalBytes: 20 * 1024 * 1024, maxEntries: 50 });
  } catch {
    return null;
  }
  const meta = files.get('part.json');
  const html = files.get('part.html');
  if (!meta || !html) return null;
  let json: { format?: unknown; version?: unknown; name?: unknown; icon?: unknown };
  try {
    json = JSON.parse(dec.decode(meta));
  } catch {
    return null;
  }
  if (json.format !== 'webnocode-part' || json.version !== 1 || typeof json.name !== 'string' || !json.name.trim()) return null;
  return {
    name: [...json.name.trim()].slice(0, 40).join(''),
    icon: typeof json.icon === 'string' && json.icon ? json.icon : '🧩',
    html: dec.decode(html),
    css: files.has('part.css') ? dec.decode(files.get('part.css')!) : '',
  };
}
