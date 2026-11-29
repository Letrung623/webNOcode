// Business files of a project (UC-18, BR-23).
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { BusinessFileDto, BusinessFileKind } from '../../shared/contract';
import { convertToText } from '../convert';
import { businessFiles } from '../db/schema';
import { contentType } from '../mime';
import type { Deps } from '../ports';
import { rootAtIndexHtml, safeUnzip } from '../zip';

export type BusinessFileRow = typeof businessFiles.$inferSelect;

export const toFileDto = (f: BusinessFileRow): BusinessFileDto => ({
  id: f.id, file_name: f.fileName, mime: f.mime, size_bytes: f.sizeBytes, kind: f.kind,
  created_at: f.createdAt.toISOString(), sent_to_ai: f.sentToAiAt != null,
});

export async function activeFiles(deps: Deps, pid: string) {
  return deps.db.select().from(businessFiles)
    .where(and(eq(businessFiles.projectId, pid), isNull(businessFiles.removedAt)))
    .orderBy(asc(businessFiles.createdAt), asc(businessFiles.id));
}

export const isUiKind = (k: BusinessFileKind) => k === 'ui_zip' || k === 'ui_folder';

/** Stores one file (original bytes + cached conversion) and returns its row. */
export async function storeBusinessFile(
  deps: Deps, pid: string, fileName: string, bytes: Uint8Array, kind: BusinessFileKind,
): Promise<BusinessFileRow> {
  const id = uuidv7();
  const path = `projects/${pid}/files/${id}/original`;
  await deps.files.put(path, bytes);
  let convertedPath: string | null = null;
  if (kind === 'business') {
    const text = convertToText(fileName, bytes);
    if (text != null) {
      convertedPath = `projects/${pid}/files/${id}/converted.md`;
      await deps.files.put(convertedPath, new TextEncoder().encode(text));
    }
  }
  if (isUiKind(kind)) {
    // A new UI file replaces the previous one (UC-18).
    const previous = (await activeFiles(deps, pid)).filter((f) => isUiKind(f.kind));
    if (previous.length) {
      await deps.db.update(businessFiles).set({ removedAt: deps.now() }).where(inArray(businessFiles.id, previous.map((f) => f.id)));
    }
  }
  const row: BusinessFileRow = {
    id, projectId: pid, fileName, mime: contentType(fileName), sizeBytes: bytes.length, path, convertedPath, kind,
    sentToAiAt: null, createdAt: deps.now(), removedAt: null,
  };
  await deps.db.insert(businessFiles).values(row);
  return row;
}

export async function readConverted(deps: Deps, f: BusinessFileRow) {
  if (!f.convertedPath) return null;
  const b = await deps.files.get(f.convertedPath);
  return b ? new TextDecoder().decode(b) : null;
}

/** Files of the current UI zip, rooted at its index.html when wrapped in one folder. */
export async function uiFiles(deps: Deps, f: BusinessFileRow | undefined): Promise<Map<string, Uint8Array>> {
  if (!f) return new Map();
  const bytes = await deps.files.get(f.path);
  if (!bytes) return new Map();
  try {
    const all = safeUnzip(bytes);
    return rootAtIndexHtml(all) ?? all;
  } catch {
    return new Map();
  }
}

export async function markSent(deps: Deps, ids: string[]) {
  if (!ids.length) return;
  await deps.db.update(businessFiles).set({ sentToAiAt: deps.now() }).where(inArray(businessFiles.id, ids));
}
