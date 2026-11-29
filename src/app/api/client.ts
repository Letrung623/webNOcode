import type {
  AiEditBody, ApiErrorBody, BuiltinPartDto, BusinessFileDto, BusinessFileKind, ConversationDto, ConversationKind,
  CreateProjectBody, CustomPartDto, EditOp, ErrorCode, FrameDto, GroupSlug, PatchProjectBody, ProjectCardDto,
  ProjectDto, SettingsDto, SseEvent, VersionDto,
} from '../../shared/contract';
import { readSse } from './sse';
import { t } from '../strings';

export class ApiError extends Error {
  constructor(public status: number, public code: ErrorCode | 'NETWORK', message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/** True for the errors that mean "no usable AI key" (BR-04): open the shared popup. */
export function isKeyError(e: unknown): boolean {
  return e instanceof ApiError && (e.code === 'NO_VALID_KEY' || e.code === 'KEY_REJECTED');
}

/** Sends one request to the API, in-page (browser host) or over the network (remote host). */
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (import.meta.env.VITE_API_MODE === 'remote') {
    return fetch(`${import.meta.env.VITE_API_BASE ?? ''}/api${path}`, init);
  }
  const { browserApi } = await import('../../hosts/browser');
  return (await browserApi()).fetch(new Request(location.origin + '/api' + path, init));
}

async function toError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as ApiErrorBody;
    if (body?.error?.code) return new ApiError(res.status, body.error.code, body.error.message_vi);
  } catch { /* not JSON */ }
  return new ApiError(res.status, 'NETWORK', t.common.loiChung);
}

/** Request that must succeed; throws ApiError otherwise. */
async function call(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await apiFetch(path, init);
  } catch {
    throw new ApiError(0, 'NETWORK', t.common.loiMang);
  }
  if (!res.ok) throw await toError(res);
  return res;
}

const json = async <T>(path: string, init?: RequestInit): Promise<T> => (await call(path, init)).json() as Promise<T>;
const blob = async (path: string): Promise<Blob> => (await call(path)).blob();
const send = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: body === undefined ? undefined : { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const p = (id: string) => `/projects/${encodeURIComponent(id)}`;

/** POSTs a streaming turn. Throws ApiError before the stream starts (e.g. 424 NO_VALID_KEY). */
async function stream(path: string, body?: unknown): Promise<AsyncGenerator<SseEvent>> {
  const res = await call(path, send('POST', body));
  if (!res.body) throw new ApiError(res.status, 'NETWORK', t.common.loiChung);
  return readSse(res.body);
}

export const api = {
  // A-01..A-03
  settings: () => json<SettingsDto>('/settings'),
  saveKey: (key: string) => json<SettingsDto>('/settings/api-key', send('PUT', { key })),
  removeKey: () => call('/settings/api-key', send('DELETE')).then(() => undefined),
  // A-04..A-08
  frames: (group?: GroupSlug) => json<FrameDto[]>(group ? `/frames?group=${group}` : '/frames'),
  nextFrameCode: (group: GroupSlug) => json<{ code: string }>(`/frames/next-code?group=${group}`),
  createFrame: (form: FormData) => json<FrameDto>('/frames', { method: 'POST', body: form }),
  deleteFrame: (id: string) => call(`/frames/${encodeURIComponent(id)}`, send('DELETE')).then(() => undefined),
  // A-09..A-14
  projects: () => json<ProjectCardDto[]>('/projects'),
  createProject: (body: CreateProjectBody) => json<ProjectDto>('/projects', send('POST', body)),
  project: (id: string) => json<ProjectDto>(p(id)),
  patchProject: (id: string, body: PatchProjectBody) => json<ProjectDto>(p(id), send('PATCH', body)),
  deleteProject: (id: string) => call(p(id), send('DELETE')).then(() => undefined),
  uploadLogo: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return json<{ logo_url: string }>(`${p(id)}/logo`, { method: 'POST', body: form });
  },
  // A-15..A-17
  conversation: (id: string, kind: ConversationKind) => json<ConversationDto>(`${p(id)}/conversations/${kind}`),
  sendMessage: (id: string, kind: ConversationKind, text: string) =>
    stream(`${p(id)}/conversations/${kind}/messages`, { text }),
  retry: (id: string, kind: ConversationKind) => stream(`${p(id)}/conversations/${kind}/retry`),
  // A-18..A-23
  siteFile: (id: string, path: string) => call(`${p(id)}/site/${path}`),
  edit: (id: string, op: EditOp) => json<VersionDto>(`${p(id)}/site/edits`, send('POST', op)),
  aiEdit: (id: string, body: AiEditBody) => json<VersionDto>(`${p(id)}/site/ai-edit`, send('POST', body)),
  undo: (id: string) => json<VersionDto>(`${p(id)}/site/undo`, send('POST')),
  deleteFeature: (id: string, featureId: string) =>
    json<VersionDto>(`${p(id)}/features/${encodeURIComponent(featureId)}`, send('DELETE')),
  exportZip: (id: string) => blob(`${p(id)}/site/export.zip`),
  // A-24..A-28
  builtinParts: () => json<BuiltinPartDto[]>('/builtin-parts'),
  parts: (id: string) => json<CustomPartDto[]>(`${p(id)}/parts`),
  createPartAi: (id: string, description: string) => json<CustomPartDto>(`${p(id)}/parts/ai`, send('POST', { description })),
  downloadPart: (id: string, partId: string) => blob(`${p(id)}/parts/${encodeURIComponent(partId)}/download`),
  importPart: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return json<CustomPartDto>(`${p(id)}/parts/import`, { method: 'POST', body: form });
  },
  // A-29..A-33
  files: (id: string) => json<BusinessFileDto[]>(`${p(id)}/files`),
  uploadFiles: (id: string, kind: BusinessFileKind, files: File[]) => {
    const form = new FormData();
    form.append('kind', kind);
    for (const f of files) form.append('files', f, f.name);
    return json<BusinessFileDto[]>(`${p(id)}/files`, { method: 'POST', body: form });
  },
  attachSite: (id: string) => json<BusinessFileDto>(`${p(id)}/files/attach-site`, send('POST')),
  removeFile: (id: string, fileId: string) =>
    call(`${p(id)}/files/${encodeURIComponent(fileId)}`, send('DELETE')).then(() => undefined),
  downloadSpec: (id: string, specId: string) => blob(`${p(id)}/specs/${encodeURIComponent(specId)}/download`),
  /** GET any API path as a Blob (logo_url, thumb_url assets). */
  blob,
};

/** Saves a Blob as a file through a temporary link. */
export function saveBlob(data: Blob, fileName: string): void {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
