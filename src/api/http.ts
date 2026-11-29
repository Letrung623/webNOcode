// HTTP-level helpers shared by every route: typed API errors, authorization hook, body parsing.
import type { Context } from 'hono';
import type { ErrorCode } from '../shared/contract';

export class ApiError extends Error {
  constructor(public status: number, public code: ErrorCode, public messageVi: string) {
    super(messageVi);
    this.name = 'ApiError';
  }
}

export const notFound = (what = 'Không tìm thấy') => new ApiError(404, 'NOT_FOUND', what);
export const validation = (msg: string) => new ApiError(400, 'VALIDATION', msg);

// ---- Authorization (spec §3). v1: single local user, everything allowed. ----
export type Actor = { kind: 'user'; id: string | null };
export type Action =
  | 'settings.manage' | 'frame.read' | 'frame.manage'
  | 'project.create' | 'project.read' | 'project.update' | 'project.delete'
  | 'part.read';
export type Resource = { kind: 'app' } | { kind: 'project'; id: string; ownerId: string | null } | { kind: 'frame'; id?: string };

export const LOCAL_USER: Actor = { kind: 'user', id: null };

export function can(_actor: Actor, _action: Action, _resource: Resource): boolean {
  return true;
}

export function authorize(action: Action, resource: Resource, actor: Actor = LOCAL_USER) {
  if (!can(actor, action, resource)) throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền làm việc này');
}

export async function jsonBody<T = Record<string, unknown>>(c: Context): Promise<T> {
  try {
    const body = await c.req.json();
    if (!body || typeof body !== 'object') throw new Error('not an object');
    return body as T;
  } catch {
    throw validation('Dữ liệu gửi lên không hợp lệ');
  }
}

export interface FormInput { fields: Map<string, string>; files: File[] }

export async function formBody(c: Context): Promise<FormInput> {
  let fd: FormData;
  try {
    fd = await c.req.raw.formData();
  } catch {
    throw validation('Dữ liệu gửi lên không hợp lệ');
  }
  const fields = new Map<string, string>();
  const files: File[] = [];
  for (const [k, v] of fd.entries()) {
    if (typeof v === 'string') fields.set(k, v);
    else files.push(v as File);
  }
  return { fields, files };
}

export const fileExt = (name: string) => {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
};

export const MB = 1024 * 1024;

/** RFC 6266 attachment header that survives non-ASCII names. */
export function attachment(fileName: string) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
