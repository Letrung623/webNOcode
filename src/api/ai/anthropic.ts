// AnthropicProvider (BR-01): direct fetch on the Messages API with SSE streaming.
import { AiError, type AiBlock, type AiErrorKind, type AiProvider, type AiRequest, type AiStreamEvent } from '../ports';

const API = 'https://api.anthropic.com/v1';
const WEB_SEARCH_TOOL = { type: 'web_search_20250305', name: 'web_search', max_uses: 5 };

type StopReason = Extract<AiStreamEvent, { type: 'message' }>['stopReason'];

export class AnthropicProvider implements AiProvider {
  constructor(private opts: { browser: boolean; fetch?: typeof fetch }) {}

  private get fetch() { return this.opts.fetch ?? globalThis.fetch.bind(globalThis); }

  private headers(apiKey: string): Record<string, string> {
    const h: Record<string, string> = { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
    if (this.opts.browser) h['anthropic-dangerous-direct-browser-access'] = 'true';
    return h;
  }

  async validateKey(apiKey: string): Promise<'valid' | 'rejected' | 'unreachable'> {
    try {
      const res = await this.fetch(`${API}/models?limit=1`, { headers: this.headers(apiKey) });
      if (res.ok) return 'valid';
      if (res.status === 401 || res.status === 403) return 'rejected';
      return 'unreachable';
    } catch {
      return 'unreachable';
    }
  }

  async *stream(req: AiRequest, signal?: AbortSignal): AsyncIterable<AiStreamEvent> {
    let res: Response;
    try {
      res = await this.post(req, req.webSearch === true, signal);
    } catch (e) {
      if (e instanceof AiError && e.kind === 'bad_request' && req.webSearch && /web.?search/i.test(e.message)) {
        res = await this.post(req, false, signal);
      } else throw e;
    }
    yield* parseSse(res);
  }

  private async post(req: AiRequest, webSearch: boolean, signal?: AbortSignal) {
    const tools: unknown[] = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
    if (webSearch) tools.push(WEB_SEARCH_TOOL);
    const body: Record<string, unknown> = {
      model: req.model,
      max_tokens: req.maxTokens ?? 32000,
      stream: true,
      system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
      messages: req.messages.map((m) => ({ role: m.role, content: m.content.map(toApiBlock) })),
    };
    if (tools.length) body.tools = tools;
    let res: Response;
    try {
      res = await this.fetch(`${API}/messages`, { method: 'POST', headers: this.headers(req.apiKey), body: JSON.stringify(body), signal });
    } catch (e) {
      throw new AiError('network', (e as Error).message ?? 'fetch failed');
    }
    if (!res.ok) throw await httpError(res);
    return res;
  }
}

function toApiBlock(b: AiBlock): unknown {
  switch (b.type) {
    case 'text': return { type: 'text', text: b.text };
    case 'image': return { type: 'image', source: { type: 'base64', media_type: b.mediaType, data: b.dataBase64 } };
    case 'document': return { type: 'document', source: { type: 'base64', media_type: b.mediaType, data: b.dataBase64 } };
    case 'tool_use': return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
    case 'tool_result': return { type: 'tool_result', tool_use_id: b.toolUseId, content: b.content, ...(b.isError ? { is_error: true } : {}) };
    case 'raw': return b.block;
  }
}

function kindOfErrorType(type: string | undefined, status?: number): AiErrorKind {
  if (type === 'authentication_error' || type === 'permission_error' || status === 401 || status === 403) return 'auth';
  if (type === 'overloaded_error' || type === 'rate_limit_error' || status === 429 || status === 529) return 'busy';
  if (type === 'invalid_request_error' || status === 400) return 'bad_request';
  return 'other';
}

async function httpError(res: Response) {
  let type: string | undefined;
  let message = `HTTP ${res.status}`;
  try {
    const j = (await res.json()) as { error?: { type?: string; message?: string } };
    type = j.error?.type;
    if (j.error?.message) message = j.error.message;
  } catch { /* non-JSON error body */ }
  return new AiError(kindOfErrorType(type, res.status), message, res.status);
}

interface OpenBlock { block: Record<string, unknown>; json: string }

/** Parses the Messages API SSE stream into text deltas and one final `message` event. */
export async function* parseSse(res: Response): AsyncGenerator<AiStreamEvent> {
  if (!res.body) throw new AiError('network', 'empty response body');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const blocks: OpenBlock[] = [];
  let stopReason: StopReason = 'other';
  let finished = false;
  let buf = '';

  const handle = (type: string, data: Record<string, any>): AiStreamEvent | null => {
    switch (type) {
      case 'content_block_start': {
        const block = { ...(data.content_block as Record<string, unknown>) };
        if (block.type === 'tool_use' || block.type === 'server_tool_use') block.input = {};
        blocks[data.index] = { block, json: '' };
        return null;
      }
      case 'content_block_delta': {
        const open = blocks[data.index];
        const d = data.delta as Record<string, any>;
        if (!open) return null;
        if (d.type === 'text_delta') {
          open.block.text = String(open.block.text ?? '') + d.text;
          return { type: 'text_delta', text: d.text };
        }
        if (d.type === 'input_json_delta') open.json += d.partial_json ?? '';
        else if (d.type === 'thinking_delta') open.block.thinking = String(open.block.thinking ?? '') + d.thinking;
        else if (d.type === 'signature_delta') open.block.signature = d.signature;
        else if (d.type === 'citations_delta') open.block.citations = [...((open.block.citations as unknown[]) ?? []), d.citation];
        return null;
      }
      case 'content_block_stop': {
        const open = blocks[data.index];
        if (open && (open.block.type === 'tool_use' || open.block.type === 'server_tool_use') && open.json) {
          try { open.block.input = JSON.parse(open.json); } catch { open.block.input = {}; }
        }
        return null;
      }
      case 'message_delta':
        stopReason = mapStop(data.delta?.stop_reason);
        return null;
      case 'message_stop':
        finished = true;
        return { type: 'message', content: blocks.filter(Boolean).map((b) => fromApiBlock(b.block)).filter((b): b is AiBlock => b != null), stopReason };
      case 'error': {
        const e = data.error ?? {};
        throw new AiError(kindOfErrorType(e.type), e.message ?? 'stream error');
      }
      default:
        return null;
    }
  };

  try {
    while (!finished) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (e) {
        throw new AiError('network', (e as Error).message ?? 'stream dropped');
      }
      if (chunk.done) break;
      buf += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, '\n');
      let sep: number;
      while (!finished && (sep = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        const ev = parseEvent(raw);
        if (!ev) continue;
        const out = handle(ev.type, ev.data);
        if (out) yield out;
      }
    }
  } finally {
    reader.releaseLock?.();
  }
  if (!finished) throw new AiError('network', 'stream ended before message_stop');
}

function parseEvent(raw: string): { type: string; data: Record<string, any> } | null {
  let event = '';
  const data: string[] = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (!data.length) return null;
  let parsed: Record<string, any>;
  try { parsed = JSON.parse(data.join('\n')); } catch { return null; }
  return { type: event || String(parsed.type ?? ''), data: parsed };
}

function mapStop(s: unknown): StopReason {
  return s === 'end_turn' || s === 'tool_use' || s === 'max_tokens' || s === 'pause_turn' ? s : 'other';
}

function fromApiBlock(b: Record<string, unknown>): AiBlock | null {
  if (b.type === 'text') {
    const text = String(b.text ?? '');
    return text ? { type: 'text', text } : null;
  }
  if (b.type === 'tool_use') return { type: 'tool_use', id: String(b.id), name: String(b.name), input: b.input ?? {} };
  // thinking, server_tool_use, web_search_tool_result…: round-tripped verbatim within the turn.
  return { type: 'raw', block: b };
}
