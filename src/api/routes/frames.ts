import { and, asc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { uuidv7 } from 'uuidv7';
import type { FrameDto, FrameGroupDto, GroupSlug } from '../../shared/contract';
import { compareFrameCodes, nextFrameCode } from '../domain';
import { frameGroups, frames } from '../db/schema';
import { ApiError, authorize, fileExt, formBody, MB, notFound, validation } from '../http';
import { contentType } from '../mime';
import type { Deps } from '../ports';
import { rootAtIndexHtml, safeUnzip, ZipError } from '../zip';

const MAX_FRAME_ZIP = 20 * MB;
type FrameRow = typeof frames.$inferSelect;

const toDto = (f: FrameRow): FrameDto => ({
  id: f.id, code: f.code, group: f.groupSlug as GroupSlug, name: f.name, description: f.description,
  thumb_url: `/frames/${f.id}/preview/index.html`,
});

async function groupOr400(deps: Deps, slug: string | undefined) {
  if (!slug) throw validation('Bạn chưa chọn nhóm khung');
  const [g] = await deps.db.select().from(frameGroups).where(eq(frameGroups.slug, slug as GroupSlug));
  if (!g) throw validation('Nhóm khung không hợp lệ');
  return g;
}

async function nextCode(deps: Deps, slug: GroupSlug, prefix: string) {
  // BR-10: soft-deleted codes count, so a code is never reused.
  const rows = await deps.db.select({ code: frames.code }).from(frames).where(eq(frames.groupSlug, slug));
  return nextFrameCode(prefix, rows.map((r) => r.code));
}

export function frameRoutes(deps: Deps) {
  const r = new Hono();

  r.get('/frame-groups', async (c) => {
    authorize('frame.read', { kind: 'frame' });
    const rows = await deps.db.select().from(frameGroups).orderBy(asc(frameGroups.sortOrder));
    return c.json(rows.map((g): FrameGroupDto => ({ slug: g.slug, code_prefix: g.codePrefix, name_vi: g.nameVi, icon: g.icon })));
  });

  r.get('/frames', async (c) => {
    authorize('frame.read', { kind: 'frame' });
    const group = c.req.query('group');
    const groups = await deps.db.select().from(frameGroups);
    const order = new Map(groups.map((g) => [g.slug as string, g.sortOrder]));
    const where = group ? and(isNull(frames.deletedAt), eq(frames.groupSlug, group)) : isNull(frames.deletedAt);
    const rows = await deps.db.select().from(frames).where(where);
    rows.sort((a, b) => (order.get(a.groupSlug)! - order.get(b.groupSlug)!) || compareFrameCodes(a.code, b.code));
    return c.json(rows.map(toDto));
  });

  r.get('/frames/next-code', async (c) => {
    authorize('frame.manage', { kind: 'frame' });
    const g = await groupOr400(deps, c.req.query('group'));
    return c.json({ code: await nextCode(deps, g.slug, g.codePrefix) });
  });

  r.post('/frames', async (c) => {
    authorize('frame.manage', { kind: 'frame' });
    const { fields, files } = await formBody(c);
    const g = await groupOr400(deps, fields.get('group'));
    const name = (fields.get('name') ?? '').trim();
    const description = (fields.get('description') ?? '').trim();
    if (!name) throw validation('Bạn chưa đặt tên khung');
    if ([...name].length > 60) throw validation('Tên khung tối đa 60 ký tự');
    if (!description) throw validation('Bạn chưa viết mô tả ngắn cho khung');
    if ([...description].length > 160) throw validation('Mô tả tối đa 160 ký tự');
    const file = files[0];
    if (!file) throw validation('Bạn chưa chọn file khung (.zip)');
    if (file.size > MAX_FRAME_ZIP) throw new ApiError(413, 'TOO_LARGE', 'File khung tối đa 20 MB');
    if (fileExt(file.name) !== 'zip') throw new ApiError(415, 'UNSUPPORTED_TYPE', 'File khung cần là file .zip');
    let entries: Map<string, Uint8Array>;
    try {
      entries = safeUnzip(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof ZipError && e.reason === 'bad_path') throw validation('File khung có đường dẫn không hợp lệ');
      if (e instanceof ZipError && (e.reason === 'too_big' || e.reason === 'too_many')) {
        throw new ApiError(413, 'TOO_LARGE', 'File khung giải nén ra quá lớn (tối đa 200 MB, 2.000 file)');
      }
      throw validation('File khung phải có index.html');
    }
    const site = rootAtIndexHtml(entries);
    if (!site) throw validation('File khung phải có index.html');
    const id = uuidv7();
    const folderPath = `frames/${id}/`;
    for (const [path, bytes] of site) await deps.files.put(folderPath + path, bytes);
    const row: FrameRow = {
      id, groupSlug: g.slug, code: await nextCode(deps, g.slug, g.codePrefix), name, description, folderPath,
      createdAt: deps.now(), deletedAt: null,
    };
    await deps.db.insert(frames).values(row);
    return c.json(toDto(row), 201);
  });

  r.delete('/frames/:id', async (c) => {
    const id = c.req.param('id');
    authorize('frame.manage', { kind: 'frame', id });
    const [f] = await deps.db.select().from(frames).where(and(eq(frames.id, id), isNull(frames.deletedAt)));
    if (!f) throw notFound('Không tìm thấy khung');
    await deps.db.update(frames).set({ deletedAt: deps.now() }).where(eq(frames.id, id));
    return c.body(null, 204);
  });

  r.get('/frames/:id/preview/*', async (c) => {
    const id = c.req.param('id');
    authorize('frame.read', { kind: 'frame', id });
    const [f] = await deps.db.select().from(frames).where(eq(frames.id, id));
    if (!f) throw notFound('Không tìm thấy khung');
    const rest = subPath(c.req.path, `/frames/${id}/preview/`) || 'index.html';
    const bytes = await deps.files.get(f.folderPath + rest);
    if (!bytes) throw notFound('Không tìm thấy file');
    return new Response(bytes as BodyInit, { headers: { 'content-type': contentType(rest) } });
  });

  return r;
}

/** Decoded remainder of the request path after `marker`; '' when absent; throws on traversal. */
export function subPath(path: string, marker: string): string {
  const i = path.indexOf(marker);
  if (i < 0) return '';
  const rest = decodeURIComponent(path.slice(i + marker.length));
  if (rest.split('/').some((s) => s === '..')) throw notFound('Không tìm thấy file');
  return rest;
}
