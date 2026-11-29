// Site versions (BR-24): content-addressed blobs + one manifest per version, undo chain, pre-draw draft.
import { and, eq, inArray, max, notInArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Feature, SiteVersionCause } from '../../shared/contract';
import { parseFeatures, readText, type SiteFiles } from '../domain';
import { projects, siteVersions } from '../db/schema';
import { ApiError } from '../http';
import type { Deps } from '../ports';

export type Manifest = Record<string, string>;
export type SiteVersionRow = typeof siteVersions.$inferSelect;

export const UNDO_DEPTH = 50;

const blobKey = (pid: string, sha: string) => `projects/${pid}/blobs/${sha}`;
const draftKey = (pid: string) => `projects/${pid}/draft.json`;

async function sha256(bytes: Uint8Array) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function storeFiles(deps: Deps, pid: string, files: SiteFiles): Promise<Manifest> {
  const manifest: Manifest = {};
  for (const [path, bytes] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const sha = await sha256(bytes);
    manifest[path] = sha;
    await deps.files.put(blobKey(pid, sha), bytes);
  }
  return manifest;
}

export async function loadManifest(deps: Deps, pid: string, manifest: Manifest): Promise<SiteFiles> {
  const files: SiteFiles = new Map();
  for (const [path, sha] of Object.entries(manifest)) {
    const bytes = await deps.files.get(blobKey(pid, sha));
    if (bytes) files.set(path, bytes);
  }
  return files;
}

export async function getVersionById(deps: Deps, pid: string, id: string | null) {
  if (!id) return null;
  const [row] = await deps.db.select().from(siteVersions).where(and(eq(siteVersions.projectId, pid), eq(siteVersions.id, id)));
  return row ?? null;
}

async function getVersionBySeq(deps: Deps, pid: string, seq: number) {
  const [row] = await deps.db.select().from(siteVersions).where(and(eq(siteVersions.projectId, pid), eq(siteVersions.seq, seq)));
  return row ?? null;
}

export async function currentVersion(deps: Deps, project: { id: string; currentSiteVersionId: string | null }) {
  return getVersionById(deps, project.id, project.currentSiteVersionId);
}

export async function currentSiteFiles(deps: Deps, project: { id: string; currentSiteVersionId: string | null }) {
  const v = await currentVersion(deps, project);
  return v ? loadManifest(deps, project.id, v.manifest) : null;
}

export async function requireSiteFiles(deps: Deps, project: { id: string; currentSiteVersionId: string | null }) {
  const files = await currentSiteFiles(deps, project);
  if (!files) throw new ApiError(409, 'CONFLICT', 'Dự án chưa có giao diện');
  return files;
}

export async function canUndo(deps: Deps, pid: string, v: SiteVersionRow | null) {
  if (!v || v.prevSeq == null) return false;
  return (await getVersionBySeq(deps, pid, v.prevSeq)) != null;
}

/** Saves a normal version (undo target = the previous current version) and makes it current. */
export async function saveVersion(deps: Deps, pid: string, files: SiteFiles, cause: SiteVersionCause): Promise<SiteVersionRow> {
  const [project] = await deps.db.select().from(projects).where(eq(projects.id, pid));
  const cur = project ? await getVersionById(deps, pid, project.currentSiteVersionId) : null;
  const manifest = await storeFiles(deps, pid, files);
  return insertVersion(deps, pid, manifest, cause, cur ? cur.seq : null);
}

async function insertVersion(deps: Deps, pid: string, manifest: Manifest, cause: SiteVersionCause, prevSeq: number | null) {
  const [{ m }] = await deps.db.select({ m: max(siteVersions.seq) }).from(siteVersions).where(eq(siteVersions.projectId, pid));
  const row: SiteVersionRow = {
    id: uuidv7(), projectId: pid, seq: (m ?? 0) + 1, manifest, cause, prevSeq, createdAt: deps.now(),
  };
  await deps.db.insert(siteVersions).values(row);
  await deps.db.update(projects).set({ currentSiteVersionId: row.id, updatedAt: deps.now() }).where(eq(projects.id, pid));
  await prune(deps, pid, row);
  return row;
}

/** Undo from C restores C.prev's content as a new version whose own undo target is C.prev.prev. */
export async function undo(deps: Deps, pid: string, currentId: string | null): Promise<SiteVersionRow> {
  const cur = await getVersionById(deps, pid, currentId);
  const target = cur?.prevSeq != null ? await getVersionBySeq(deps, pid, cur.prevSeq) : null;
  if (!target) throw new ApiError(409, 'NOTHING_TO_UNDO', 'Không còn gì để hoàn tác');
  return insertVersion(deps, pid, target.manifest, 'undo', target.prevSeq);
}

/** Keeps the current version plus the UNDO_DEPTH versions reachable through prev_seq; drops orphan blobs. */
async function prune(deps: Deps, pid: string, current: SiteVersionRow) {
  const all = await deps.db.select().from(siteVersions).where(eq(siteVersions.projectId, pid));
  const bySeq = new Map(all.map((v) => [v.seq, v]));
  const keep = new Set<number>([current.seq]);
  let p = current.prevSeq;
  while (p != null && keep.size <= UNDO_DEPTH) {
    const v = bySeq.get(p);
    if (!v || keep.has(p)) break;
    keep.add(p);
    p = v.prevSeq;
  }
  const drop = all.filter((v) => !keep.has(v.seq));
  if (drop.length === 0) return;
  await deps.db.delete(siteVersions).where(and(eq(siteVersions.projectId, pid), notInArray(siteVersions.seq, [...keep])));
  await collectBlobs(deps, pid, all.filter((v) => keep.has(v.seq)).map((v) => v.manifest));
}

async function collectBlobs(deps: Deps, pid: string, live: Manifest[]) {
  const draft = await readDraftManifest(deps, pid);
  if (draft) live = [...live, draft];
  const used = new Set(live.flatMap((m) => Object.values(m)));
  const prefix = `projects/${pid}/blobs/`;
  for (const key of await deps.files.list(prefix)) {
    if (!used.has(key.slice(prefix.length))) await deps.files.delete(key);
  }
}

// ---- Pre-draw working copy ----
async function readDraftManifest(deps: Deps, pid: string): Promise<Manifest | null> {
  const raw = await deps.files.get(draftKey(pid));
  return raw ? (JSON.parse(new TextDecoder().decode(raw)) as Manifest) : null;
}

export async function readDraft(deps: Deps, pid: string): Promise<SiteFiles | null> {
  const m = await readDraftManifest(deps, pid);
  return m ? loadManifest(deps, pid, m) : null;
}

export async function writeDraft(deps: Deps, pid: string, files: SiteFiles) {
  const manifest = await storeFiles(deps, pid, files);
  await deps.files.put(draftKey(pid), new TextEncoder().encode(JSON.stringify(manifest)));
  await deps.db.update(projects).set({ updatedAt: deps.now() }).where(eq(projects.id, pid));
}

export async function deleteDraft(deps: Deps, pid: string) {
  await deps.files.delete(draftKey(pid));
}

/** Current version files, else the draft, else null. */
export async function workingFiles(deps: Deps, project: { id: string; currentSiteVersionId: string | null }) {
  return (await currentSiteFiles(deps, project)) ?? (await readDraft(deps, project.id));
}

export function featuresOf(files: SiteFiles | null): Feature[] {
  if (!files) return [];
  const raw = readText(files, 'features.json');
  if (raw == null) return [];
  try {
    return parseFeatures(raw);
  } catch {
    return [];
  }
}

export async function versionsOf(deps: Deps, pids: string[]) {
  if (pids.length === 0) return [];
  return deps.db.select().from(siteVersions).where(inArray(siteVersions.projectId, pids));
}
