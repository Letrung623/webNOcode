import { and, desc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { uuidv7 } from 'uuidv7';
import type { CreateProjectBody, LastScreen, PatchProjectBody, ProjectCardDto } from '../../shared/contract';
import { slugify, validateProjectName } from '../domain';
import { frames, projects } from '../db/schema';
import { ApiError, authorize, fileExt, formBody, jsonBody, MB, validation } from '../http';
import { contentType } from '../mime';
import type { Deps } from '../ports';
import {
  defaultProjectName, frameCodeOf, loadProject, projectDtoById, reloadProject, toProjectDto, updateProject, type ProjectRow,
} from '../services/projects';
import { featuresOf, loadManifest, readDraft, saveVersion, versionsOf, workingFiles, writeDraft } from '../services/site';

const LOGO_EXT = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
const LOGO_ERROR = 'Logo cần là ảnh, tối đa 5 MB';
const SCREENS: LastScreen[] = ['tao-giao-dien', 'ban-lam-viec', 'trien-khai'];

const nameOf = (raw: unknown) => {
  if (typeof raw !== 'string') throw validation('Tên dự án cần 1–80 ký tự');
  return validateProjectName(raw);
};

export function projectRoutes(deps: Deps) {
  const r = new Hono();

  r.get('/projects', async (c) => {
    authorize('project.read', { kind: 'app' });
    const rows = await deps.db.select().from(projects).orderBy(desc(projects.updatedAt), desc(projects.id));
    const versions = new Map((await versionsOf(deps, rows.map((p) => p.id))).map((v) => [v.id, v]));
    const cards: ProjectCardDto[] = [];
    for (const p of rows) {
      const v = p.currentSiteVersionId ? versions.get(p.currentSiteVersionId) : undefined;
      const files = v ? await loadManifest(deps, p.id, pick(v.manifest, 'features.json')) : await readDraft(deps, p.id);
      cards.push({
        id: p.id, name: p.name, frame_code: await frameCodeOf(deps, p), feature_count: featuresOf(files).length,
        updated_at: p.updatedAt.toISOString(), last_screen: p.lastScreen, status: p.status,
        thumb_url: v ? `/projects/${p.id}/site/index.html` : null,
      });
    }
    return c.json(cards);
  });

  r.post('/projects', async (c) => {
    authorize('project.create', { kind: 'app' });
    const body = await jsonBody<Partial<CreateProjectBody>>(c);
    if (body.origin !== 'tao' && body.origin !== 'trien-khai') throw validation('origin cần là "tao" hoặc "trien-khai"');
    const now = deps.now();
    const custom = body.name != null;
    const name = custom ? nameOf(body.name) : defaultProjectName(now);
    const row: ProjectRow = {
      id: uuidv7(), ownerId: null, name, slug: slugify(name), nameIsCustom: custom, frameId: null, frameCodeSnapshot: null,
      frameChosenByAi: false, logoPath: null, logoPending: false, palette: null, status: 'draft',
      lastScreen: body.origin === 'tao' ? 'tao-giao-dien' : 'trien-khai', currentSiteVersionId: null, createdAt: now, updatedAt: now,
    };
    await deps.db.insert(projects).values(row);
    return c.json(await toProjectDto(deps, row), 201);
  });

  r.get('/projects/:id', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    return c.json(await toProjectDto(deps, p));
  });

  r.patch('/projects/:id', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const body = await jsonBody<PatchProjectBody>(c);
    const patch: Partial<ProjectRow> = {};
    if (body.name !== undefined) {
      const name = nameOf(body.name);
      Object.assign(patch, { name, slug: slugify(name), nameIsCustom: true });
    }
    if (body.frame_id !== undefined) {
      // BR-11: the frame is locked once the site is drawn.
      if (p.status === 'drawn' || p.currentSiteVersionId != null) {
        throw new ApiError(409, 'FRAME_LOCKED', 'Giao diện đã vẽ xong, không đổi khung được nữa');
      }
      if (body.frame_id === null) Object.assign(patch, { frameId: null, frameCodeSnapshot: null, frameChosenByAi: false });
      else {
        const [f] = await deps.db.select().from(frames).where(and(eq(frames.id, String(body.frame_id)), isNull(frames.deletedAt)));
        if (!f) throw validation('Khung không còn trong kho');
        Object.assign(patch, { frameId: f.id, frameCodeSnapshot: f.code, frameChosenByAi: false });
      }
    }
    if (body.last_screen !== undefined) {
      if (!SCREENS.includes(body.last_screen)) throw validation('last_screen không hợp lệ');
      patch.lastScreen = body.last_screen;
      // §5: back to Bàn làm việc of a project that has a site.
      if (body.last_screen === 'ban-lam-viec' && p.currentSiteVersionId && (p.status === 'spec_interview' || p.status === 'spec_ready')) {
        patch.status = 'drawn';
      }
    }
    await updateProject(deps, p.id, patch);
    return c.json(await projectDtoById(deps, p.id));
  });

  r.delete('/projects/:id', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.delete');
    await deps.db.delete(projects).where(eq(projects.id, p.id));
    await deps.files.deletePrefix(`projects/${p.id}/`);
    return c.body(null, 204);
  });

  r.post('/projects/:id/logo', async (c) => {
    const p = await loadProject(deps, c.req.param('id'), 'project.update');
    const { files } = await formBody(c);
    const file = files[0];
    if (!file) throw validation('Bạn chưa chọn logo');
    const ext = fileExt(file.name);
    if (!LOGO_EXT.includes(ext)) throw new ApiError(415, 'UNSUPPORTED_TYPE', LOGO_ERROR);
    if (file.size > 5 * MB) throw new ApiError(413, 'TOO_LARGE', LOGO_ERROR);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const storeKey = `projects/${p.id}/logo.${ext}`;
    if (p.logoPath && p.logoPath !== storeKey) await deps.files.delete(p.logoPath);
    await deps.files.put(storeKey, bytes);
    await updateProject(deps, p.id, { logoPath: storeKey, logoPending: true });
    await copyLogoIntoSite(deps, await reloadProject(deps, p.id), ext, bytes);
    return c.json({ logo_url: `/projects/${p.id}/logo` });
  });

  r.get('/projects/:id/logo', async (c) => {
    const p = await loadProject(deps, c.req.param('id'));
    const bytes = p.logoPath ? await deps.files.get(p.logoPath) : null;
    if (!bytes || !p.logoPath) throw new ApiError(404, 'NOT_FOUND', 'Dự án chưa có logo');
    return new Response(bytes as BodyInit, { headers: { 'content-type': contentType(p.logoPath), 'cache-control': 'no-store' } });
  });

  return r;
}

const pick = (m: Record<string, string>, ...keys: string[]) => Object.fromEntries(keys.filter((k) => k in m).map((k) => [k, m[k]]));

/** Keeps the site's assets/logo.<ext> in step with the uploaded logo (UC-06); never re-runs AI. */
async function copyLogoIntoSite(deps: Deps, p: ProjectRow, ext: string, bytes: Uint8Array) {
  const files = await workingFiles(deps, p);
  if (!files) return;
  files.set(`assets/logo.${ext}`, bytes);
  if (p.currentSiteVersionId) await saveVersion(deps, p.id, files, 'manual_edit');
  else await writeDraft(deps, p.id, files);
}
