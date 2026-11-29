// Request helpers over app.request plus fixtures that put a project in a known state.
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import type { ProjectDto, SseEvent } from '../../src/shared/contract';
import { projects } from '../../src/api/db/schema';
import type { SiteFiles } from '../../src/api/domain';
import { saveVersion } from '../../src/api/services/site';
import { sampleSite } from '../domain/sample-site';
import type { TestDeps } from './deps';

export const VALID_KEY = 'sk-ant-api03-test-key-wxyz';

export async function call(t: TestDeps, method: string, path: string, body?: unknown) {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { 'content-type': 'application/json' };
  }
  const res = await t.app.request(`/api${path}`, init);
  const type = res.headers.get('content-type') ?? '';
  const json = type.includes('application/json') ? await res.json() : null;
  return { res, status: res.status, json: json as any };
}

export async function withKey(t: TestDeps, key = VALID_KEY) {
  t.ai.validateResult = 'valid';
  const r = await call(t, 'PUT', '/settings/api-key', { key });
  if (r.status !== 200) throw new Error(`key setup failed: ${r.status}`);
}

export async function newProject(t: TestDeps, origin: 'tao' | 'trien-khai' = 'tao', name?: string): Promise<ProjectDto> {
  const r = await call(t, 'POST', '/projects', name ? { origin, name } : { origin });
  if (r.status !== 201) throw new Error(`create project failed: ${r.status}`);
  return r.json;
}

/** A project whose current site is `files` (default: the AC-31 sample site), status drawn. */
export async function drawnProject(t: TestDeps, files: SiteFiles = sampleSite(), name?: string) {
  const p = await newProject(t, 'tao', name);
  await saveVersion(t.deps, p.id, files, 'ai_draw');
  await t.db.update(projects).set({ status: 'drawn' }).where(eq(projects.id, p.id));
  return p;
}

export function parseSse(body: string): SseEvent[] {
  const out: SseEvent[] = [];
  for (const raw of body.replace(/\r\n/g, '\n').split('\n\n')) {
    let event = '';
    const data: string[] = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (event && data.length) out.push({ event, data: JSON.parse(data.join('\n')) } as SseEvent);
  }
  return out;
}

/** Sends a chat message and reads the whole SSE stream. */
export async function chat(t: TestDeps, pid: string, kind: 'create_ui' | 'spec', text: string) {
  const res = await t.app.request(`/api/projects/${pid}/conversations/${kind}/messages`, {
    method: 'POST', body: JSON.stringify({ text }), headers: { 'content-type': 'application/json' },
  });
  const type = res.headers.get('content-type') ?? '';
  const events = type.includes('text/event-stream') ? parseSse(await res.text()) : [];
  const json: any = type.includes('json') ? await res.json() : null;
  return { res, status: res.status, events, json };
}

export async function retry(t: TestDeps, pid: string, kind: 'create_ui' | 'spec') {
  const res = await t.app.request(`/api/projects/${pid}/conversations/${kind}/retry`, { method: 'POST' });
  return { res, status: res.status, events: parseSse(await res.text()) };
}

export const ofType = <E extends SseEvent['event']>(events: SseEvent[], e: E) =>
  events.filter((x): x is Extract<SseEvent, { event: E }> => x.event === e);

export async function messages(t: TestDeps, pid: string, kind: 'create_ui' | 'spec') {
  return (await call(t, 'GET', `/projects/${pid}/conversations/${kind}`)).json.messages as { role: string; content: any; seq: number }[];
}

export function form(fields: Record<string, string>, files: { name: string; bytes: Uint8Array }[], field = 'files') {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  for (const f of files) fd.append(field, new File([f.bytes as BlobPart], f.name));
  return fd;
}

export const enc = (s: string) => new TextEncoder().encode(s);
export const zipOf = (files: Record<string, string | Uint8Array>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? enc(v) : v])));
export const unzipText = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));
export const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

export const FRAME_HTML = '<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro"></head><body><h1 data-id="tieu-de">Khung</h1></body></html>';

export async function uploadFrame(t: TestDeps, group: string, opts: { name?: string; description?: string; zip?: Uint8Array; fileName?: string } = {}) {
  const fd = form(
    { group, name: opts.name ?? 'Quán cà phê', description: opts.description ?? 'Menu, giỏ hàng, đặt món' },
    [{ name: opts.fileName ?? 'khung.zip', bytes: opts.zip ?? zipOf({ 'index.html': FRAME_HTML, 'css/style.css': 'body{}' }) }],
    'file',
  );
  return call(t, 'POST', '/frames', fd);
}

