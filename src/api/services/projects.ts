import { eq } from 'drizzle-orm';
import type { ProjectDto } from '../../shared/contract';
import { frames, projects } from '../db/schema';
import { authorize, notFound, type Action } from '../http';
import type { Deps } from '../ports';
import { canUndo, currentVersion, featuresOf, loadManifest, readDraft } from './site';

export type ProjectRow = typeof projects.$inferSelect;

/** Loads a project for a /projects/:id/* handler (404 otherwise) and runs the can() hook. */
export async function loadProject(deps: Deps, id: string, action: Action = 'project.read'): Promise<ProjectRow> {
  const [row] = await deps.db.select().from(projects).where(eq(projects.id, id));
  if (!row) throw notFound('Không tìm thấy dự án');
  authorize(action, { kind: 'project', id: row.id, ownerId: row.ownerId });
  return row;
}

export async function reloadProject(deps: Deps, id: string) {
  const [row] = await deps.db.select().from(projects).where(eq(projects.id, id));
  return row;
}

export async function updateProject(deps: Deps, id: string, patch: Partial<ProjectRow>) {
  await deps.db.update(projects).set({ ...patch, updatedAt: deps.now() }).where(eq(projects.id, id));
}

/** BR-05: any change inside a project bumps updated_at. */
export const touchProject = (deps: Deps, id: string) => updateProject(deps, id, {});

/** "Dự án dd/mm/yyyy HH:mm" in Vietnam time (UTC+7, no DST). */
export function defaultProjectName(now: Date) {
  const t = new Date(now.getTime() + 7 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `Dự án ${p(t.getUTCDate())}/${p(t.getUTCMonth() + 1)}/${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}

export const logoUrl = (p: ProjectRow) => (p.logoPath ? `/projects/${p.id}/logo` : null);

export async function frameCodeOf(deps: Deps, p: ProjectRow) {
  if (p.frameCodeSnapshot) return p.frameCodeSnapshot;
  if (!p.frameId) return null;
  const [f] = await deps.db.select({ code: frames.code }).from(frames).where(eq(frames.id, p.frameId));
  return f?.code ?? null;
}

export async function toProjectDto(deps: Deps, p: ProjectRow): Promise<ProjectDto> {
  const v = await currentVersion(deps, p);
  const files = v ? await loadManifest(deps, p.id, v.manifest) : await readDraft(deps, p.id);
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    status: p.status,
    last_screen: p.lastScreen,
    frame_id: p.frameId,
    frame_code: await frameCodeOf(deps, p),
    logo_url: logoUrl(p),
    has_site: v != null,
    site_version_seq: v?.seq ?? null,
    can_undo: await canUndo(deps, p.id, v),
    features: featuresOf(files),
    created_at: p.createdAt.toISOString(),
    updated_at: p.updatedAt.toISOString(),
  };
}

export async function projectDtoById(deps: Deps, id: string) {
  return toProjectDto(deps, await reloadProject(deps, id));
}
