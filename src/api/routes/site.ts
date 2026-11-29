import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AiEditBody, EditOp, VersionDto } from '../../shared/contract';
import { applyEdit, applyLocalEdit, deleteFeature, extractBlocks, readText, siteStyleContext, type EditContext, type SiteFiles } from '../domain';
import { customParts } from '../db/schema';
import { localAi, RejectedResult } from '../ai/local';
import { attachment, jsonBody, notFound, validation } from '../http';
import { contentType } from '../mime';
import type { Deps } from '../ports';
import { postSystemChip } from '../services/conversations';
import { loadProject, type ProjectRow } from '../services/projects';
import { requireAiKey } from '../services/settings';
import { canUndo, featuresOf, requireSiteFiles, saveVersion, undo, workingFiles, type SiteVersionRow } from '../services/site';
import { makeZip } from '../zip';
import { subPath } from './frames';

const OPS = ['edit_text', 'set_color', 'duplicate', 'delete', 'move', 'insert_part'];

async function versionDto(deps: Deps, pid: string, v: SiteVersionRow, files: SiteFiles): Promise<VersionDto> {
  return { version_seq: v.seq, can_undo: await canUndo(deps, pid, v), features: featuresOf(files) };
}

export const exportZipName = (p: ProjectRow) => `giao-dien-${p.slug}.zip`;

export async function siteZip(deps: Deps, p: ProjectRow) {
  return makeZip(await requireSiteFiles(deps, p));
}

export function siteRoutes(deps: Deps) {
  const r = new Hono();

  r.get('/projects/:id/site/export.zip', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    return new Response(await siteZip(deps, p) as BodyInit, {
      headers: { 'content-type': 'application/zip', 'content-disposition': attachment(exportZipName(p)) },
    });
  });

  r.get('/projects/:id/site/*', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    const path = subPath(c.req.path, `/projects/${p.id}/site/`) || 'index.html';
    const files = await workingFiles(deps, p);
    const bytes = files?.get(path);
    if (!bytes) throw notFound('Không tìm thấy file');
    return new Response(bytes as BodyInit, { headers: { 'content-type': contentType(path), 'cache-control': 'no-store' } });
  });

  r.post('/projects/:id/site/edits', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const op = await jsonBody<EditOp>(c);
    if (!OPS.includes(op.op) || !Array.isArray(op.target_ids) || !op.target_ids.every((t) => typeof t === 'string')) {
      throw validation('Thao tác sửa không hợp lệ');
    }
    const files = await requireSiteFiles(deps, p);
    const ctx: EditContext = {};
    if (op.op === 'insert_part') {
      const ref = op.payload?.part;
      if (!ref) throw validation('Thiếu phần cần chèn');
      if (ref.source === 'builtin') {
        const part = deps.assets.builtinParts.find((b) => b.id === ref.id);
        if (!part) throw validation('Không có phần này');
        ctx.partHtml = part.html;
      } else {
        const [part] = await deps.db.select().from(customParts).where(and(eq(customParts.projectId, p.id), eq(customParts.id, String(ref.id))));
        if (!part) throw validation('Không có phần này');
        Object.assign(ctx, { partHtml: part.html, partCss: part.css });
      }
    }
    const next = applyEdit(files, op, ctx);
    const v = await saveVersion(deps, p.id, next, op.op === 'insert_part' ? 'part_insert' : 'manual_edit');
    return c.json(await versionDto(deps, p.id, v, next));
  });

  r.post('/projects/:id/site/ai-edit', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const body = await jsonBody<AiEditBody>(c);
    const request = typeof body.request === 'string' ? body.request.trim() : '';
    if (!Array.isArray(body.target_ids) || !body.target_ids.length || !body.target_ids.every((t) => typeof t === 'string')) {
      throw validation('Bạn chưa chọn khối nào');
    }
    if (!request) throw validation('Bạn chưa nhập yêu cầu');
    const files = await requireSiteFiles(deps, p);
    const blocks = extractBlocks(readText(files, 'index.html') ?? '', body.target_ids);
    const key = await requireAiKey(deps);
    const style = siteStyleContext(readText(files, 'base.css') ?? '');
    const next = await localAi(deps, key, {
      system: LOCAL_EDIT_SYSTEM,
      userText: [
        `Yêu cầu của người dùng: ${request}`,
        '', 'Các khối đang chọn (HTML):', ...blocks.map((b) => `<!-- ${b.id} -->\n${b.html}`),
        '', 'Biến màu trong :root của base.css:', ...Object.entries(style.rootVariables).map(([k, v]) => `${k}: ${v};`),
        '', `Class có sẵn: ${style.classes.map((k) => `.${k}`).join(' ')}`,
      ].join('\n'),
      tool: SUBMIT_EDIT_TOOL,
      accept: (input) => applyLocalEdit(files, body.target_ids, parseLocalEdit(input)),
    });
    const v = await saveVersion(deps, p.id, next, 'ai_edit_block');
    return c.json(await versionDto(deps, p.id, v, next));
  });

  r.post('/projects/:id/site/undo', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const v = await undo(deps, p.id, p.currentSiteVersionId);
    return c.json(await versionDto(deps, p.id, v, await requireSiteFiles(deps, { id: p.id, currentSiteVersionId: v.id })));
  });

  r.delete('/projects/:id/features/:featureId', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const featureId = c.req.param('featureId');
    const files = await requireSiteFiles(deps, p);
    const feature = featuresOf(files).find((f) => f.id === featureId);
    if (!feature) throw notFound('Không tìm thấy chức năng');
    const next = deleteFeature(files, featureId);
    const v = await saveVersion(deps, p.id, next, 'feature_delete');
    await postSystemChip(deps, p.id, 'create_ui', { text: `🗑 Đã xoá chức năng ${feature.ten}` });
    return c.json(await versionDto(deps, p.id, v, next));
  });

  return r;
}

const LOCAL_EDIT_SYSTEM = [
  'Bạn sửa một phần nhỏ của trang web tĩnh cho người không biết IT, trên app webNOcode.',
  'Chỉ trả về HTML thay thế cho đúng các khối được đưa (giữ nguyên data-id của khối gốc, mỗi khối một phần tử gốc) và tuỳ chọn thêm CSS để nối vào cuối base.css.',
  'Dùng lại class có sẵn và màu qua var(--...). Không viết mã màu trực tiếp. Chỉ thêm biến mới trong :root khi người dùng xin một màu mới.',
  'Không đụng tới khối nào khác. Khối con mới cần data-id mới không trùng, đặt bằng tiếng Việt không dấu nối gạch ngang.',
  'Trả kết quả bằng cách gọi tool submit_result đúng một lần.',
].join('\n');

const SUBMIT_EDIT_TOOL = {
  name: 'submit_result',
  description: 'Nộp HTML thay thế cho các khối đang chọn và CSS (nếu cần) để nối vào base.css.',
  inputSchema: {
    type: 'object',
    properties: {
      blocks: {
        type: 'array',
        items: { type: 'object', properties: { id: { type: 'string' }, html: { type: 'string' } }, required: ['id', 'html'], additionalProperties: false },
      },
      css: { type: 'string' },
    },
    required: ['blocks'],
    additionalProperties: false,
  },
};

function parseLocalEdit(input: unknown): { blocks: { id: string; html: string }[]; css?: string } {
  const i = input as { blocks?: unknown; css?: unknown } | null;
  const blocks = Array.isArray(i?.blocks)
    ? i.blocks.filter((b): b is { id: string; html: string } => !!b && typeof b.id === 'string' && typeof b.html === 'string')
    : [];
  if (!blocks.length) throw new RejectedResult('chưa có khối nào trong blocks');
  return { blocks, css: typeof i?.css === 'string' ? i.css : undefined };
}
