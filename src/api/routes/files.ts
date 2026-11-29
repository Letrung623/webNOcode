import { and, desc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import type { BusinessFileKind, SpecDto } from '../../shared/contract';
import { ALLOWED_BUSINESS_EXT, classify } from '../convert';
import { slugify } from '../domain';
import { businessFiles, specDocuments } from '../db/schema';
import { ApiError, attachment, fileExt, formBody, MB, notFound, validation } from '../http';
import type { Deps } from '../ports';
import { findConversation, listMessages, postSystemChip } from '../services/conversations';
import { activeFiles, storeBusinessFile, toFileDto, type BusinessFileRow } from '../services/files';
import { loadProject, updateProject, type ProjectRow } from '../services/projects';
import { exportZipName, siteZip } from './site';

export const MAX_FILE_BYTES = 25 * MB;
export const MAX_BUSINESS_FILES = 20;
const KINDS: BusinessFileKind[] = ['ui_zip', 'ui_folder', 'business'];

/** True once the user has sent a spec message, so file changes are announced mid-conversation (UC-19). */
async function specChatStarted(deps: Deps, pid: string) {
  const conv = await findConversation(deps, pid, 'spec');
  return !!conv && (await listMessages(deps, conv.id)).some((m) => m.role === 'user');
}

/** §5: first file added in Triển khai moves draft/interviewing_ui/drawn into spec_interview. */
async function afterFilesAdded(deps: Deps, p: ProjectRow, added: BusinessFileRow[]) {
  if (p.status === 'draft' || p.status === 'interviewing_ui' || p.status === 'drawn') await updateProject(deps, p.id, { status: 'spec_interview' });
  else await updateProject(deps, p.id, {});
  if (added.length && (await specChatStarted(deps, p.id))) {
    await postSystemChip(deps, p.id, 'spec', { text: `📎 Đã thêm ${added.map((f) => f.fileName).join(', ')}` });
  }
}

export function fileRoutes(deps: Deps) {
  const r = new Hono();

  r.get('/projects/:id/files', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    return c.json((await activeFiles(deps, p.id)).map(toFileDto));
  });

  r.post('/projects/:id/files', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const { fields, files } = await formBody(c);
    const kind = (fields.get('kind') ?? 'business') as BusinessFileKind;
    if (!KINDS.includes(kind)) throw validation('kind không hợp lệ');
    if (!files.length) throw validation('Bạn chưa chọn file');
    for (const f of files) {
      if (f.size > MAX_FILE_BYTES) throw new ApiError(413, 'TOO_LARGE', `File ${f.name} quá lớn, tối đa 25 MB`);
    }
    if (kind === 'business') {
      for (const f of files) {
        if (!classify(f.name)) {
          throw new ApiError(415, 'UNSUPPORTED_TYPE', `File ${f.name} không đọc được. Chỉ nhận: ${ALLOWED_BUSINESS_EXT.join(', ')}`);
        }
      }
      const existing = (await activeFiles(deps, p.id)).filter((f) => f.kind === 'business').length;
      if (existing + files.length > MAX_BUSINESS_FILES) {
        throw new ApiError(409, 'TOO_MANY_FILES', `Mỗi dự án tối đa ${MAX_BUSINESS_FILES} file nghiệp vụ`);
      }
    } else {
      if (files.length !== 1) throw validation('Chỉ chọn một file giao diện');
      if (fileExt(files[0].name) !== 'zip') throw new ApiError(415, 'UNSUPPORTED_TYPE', `File ${files[0].name} không phải .zip`);
    }
    // UC-18: a new Triển khai project takes its default name from the first UI zip.
    if (kind !== 'business' && !p.nameIsCustom && !p.currentSiteVersionId && !(await activeFiles(deps, p.id)).length) {
      const name = [...files[0].name.replace(/\.zip$/i, '').trim()].slice(0, 80).join('');
      if (name) await updateProject(deps, p.id, { name, slug: slugify(name) });
    }
    const added: BusinessFileRow[] = [];
    for (const f of files) added.push(await storeBusinessFile(deps, p.id, f.name, new Uint8Array(await f.arrayBuffer()), kind));
    await afterFilesAdded(deps, p, added);
    return c.json(added.map(toFileDto), 201);
  });

  r.post('/projects/:id/files/attach-site', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const row = await storeBusinessFile(deps, p.id, exportZipName(p), await siteZip(deps, p), 'ui_zip');
    await afterFilesAdded(deps, p, [row]);
    return c.json(toFileDto(row), 201);
  });

  r.delete('/projects/:id/files/:fileId', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const [f] = await deps.db.select().from(businessFiles).where(and(
      eq(businessFiles.projectId, p.id), eq(businessFiles.id, c.req.param('fileId')), isNull(businessFiles.removedAt),
    ));
    if (!f) throw notFound('Không tìm thấy file');
    await deps.db.update(businessFiles).set({ removedAt: deps.now() }).where(eq(businessFiles.id, f.id));
    await updateProject(deps, p.id, {});
    if (await specChatStarted(deps, p.id)) await postSystemChip(deps, p.id, 'spec', { text: `Đã bỏ ${f.fileName}` });
    return c.body(null, 204);
  });

  r.get('/projects/:id/specs', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    const rows = await deps.db.select().from(specDocuments).where(eq(specDocuments.projectId, p.id)).orderBy(desc(specDocuments.createdAt));
    return c.json(rows.map((s): SpecDto => ({ id: s.id, file_name: s.fileName, created_at: s.createdAt.toISOString() })));
  });

  r.get('/projects/:id/specs/:specId/download', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    const [s] = await deps.db.select().from(specDocuments).where(and(eq(specDocuments.projectId, p.id), eq(specDocuments.id, c.req.param('specId'))));
    if (!s) throw notFound('Không tìm thấy đặc tả');
    return new Response(s.content, {
      headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': attachment(s.fileName) },
    });
  });

  return r;
}
