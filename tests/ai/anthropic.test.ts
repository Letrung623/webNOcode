import { describe, expect, it } from 'vitest';
import { AnthropicProvider } from '../../src/api/ai/anthropic';
import { AiError, type AiRequest, type AiStreamEvent } from '../../src/api/ports';

const sse = (events: [string, unknown][]) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');

/** Response whose body arrives in small chunks, optionally cut off at `dropAt` bytes. */
function streamResponse(body: string, opts: { chunk?: number; dropAt?: number } = {}) {
  const bytes = new TextEncoder().encode(body);
  const chunk = opts.chunk ?? 7;
  let i = 0;
  return new Response(new ReadableStream({
    pull(ctrl) {
      if (opts.dropAt != null && i >= opts.dropAt) { ctrl.error(new TypeError('network error')); return; }
      if (i >= bytes.length) { ctrl.close(); return; }
      ctrl.enqueue(bytes.slice(i, i + chunk));
      i += chunk;
    },
  }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

interface Call { url: string; init: RequestInit; body: any }
function fakeFetch(...responses: (Response | Error)[]) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(String(init.body)) : null });
    const r = responses.shift();
    if (!r) throw new Error('no response');
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const req = (over: Partial<AiRequest> = {}): AiRequest => ({
  apiKey: 'sk-ant-x', model: 'claude-sonnet-5-5', system: 'SYS', tools: [{ name: 'read_file', description: 'đọc', inputSchema: { type: 'object' } }],
  messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image', mediaType: 'image/png', dataBase64: 'AAA' }] }], ...over,
});

async function collect(it: AsyncIterable<AiStreamEvent>) {
  const out: AiStreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const TOOL_STREAM = sse([
  ['message_start', { type: 'message_start', message: { id: 'msg_1', content: [] } }],
  ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }],
  ['content_block_stop', { type: 'content_block_stop', index: 0 }],
  ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }],
  ['ping', { type: 'ping' }],
  ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Xin ' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'chào' } }],
  ['content_block_stop', { type: 'content_block_stop', index: 1 }],
  ['content_block_start', { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: {} } }],
  ['content_block_delta', { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"path": "ind' } }],
  ['content_block_delta', { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: 'ex.html"}' } }],
  ['content_block_stop', { type: 'content_block_stop', index: 2 }],
  ['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use' } }],
  ['message_stop', { type: 'message_stop' }],
]);

describe('AnthropicProvider', () => {
  it('sends the Messages API request: version header, cached system, mapped tools and blocks', async () => {
    const f = fakeFetch(streamResponse(TOOL_STREAM));
    await collect(new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req()));
    const { url, init, body } = f.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const h = init.headers as Record<string, string>;
    expect(h['anthropic-version']).toBe('2023-06-01');
    expect(h['x-api-key']).toBe('sk-ant-x');
    expect(h['anthropic-dangerous-direct-browser-access']).toBeUndefined();
    expect(body).toMatchObject({
      model: 'claude-sonnet-5-5', stream: true,
      system: [{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }],
      tools: [{ name: 'read_file', description: 'đọc', input_schema: { type: 'object' } }],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } }] }],
    });
  });

  it('browser mode adds the direct browser access header', async () => {
    const f = fakeFetch(streamResponse(TOOL_STREAM));
    await collect(new AnthropicProvider({ browser: true, fetch: f.fn }).stream(req()));
    expect((f.calls[0].init.headers as Record<string, string>)['anthropic-dangerous-direct-browser-access']).toBe('true');
  });

  it('parses SSE across chunk boundaries: text deltas, tool input JSON, thinking kept raw, stop reason', async () => {
    const f = fakeFetch(streamResponse(TOOL_STREAM, { chunk: 5 }));
    const events = await collect(new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req()));
    expect(events.filter((e) => e.type === 'text_delta').map((e: any) => e.text)).toEqual(['Xin ', 'chào']);
    expect(events.at(-1)).toEqual({
      type: 'message', stopReason: 'tool_use',
      content: [
        { type: 'raw', block: { type: 'thinking', thinking: 'hmm', signature: 'sig' } },
        { type: 'text', text: 'Xin chào' },
        { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: { path: 'index.html' } },
      ],
    });
  });

  it('round-trips raw blocks and tool results verbatim', async () => {
    const f = fakeFetch(streamResponse(TOOL_STREAM));
    const raw = { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', url: 'https://x' }] };
    await collect(new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req({
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
        { role: 'assistant', content: [{ type: 'raw', block: raw }, { type: 'tool_use', id: 't1', name: 'read_file', input: { path: 'a' } }] },
        { role: 'user', content: [{ type: 'tool_result', toolUseId: 't1', content: 'nope', isError: true }] },
      ],
    })));
    const m = f.calls[0].body.messages;
    expect(m[1].content[0]).toEqual(raw);
    expect(m[2].content[0]).toEqual({ type: 'tool_result', tool_use_id: 't1', content: 'nope', is_error: true });
  });

  it('webSearch adds the server web search tool and keeps server blocks raw', async () => {
    const body = sse([
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: {} } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"giá cà phê"}' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] } }],
      ['content_block_stop', { type: 'content_block_stop', index: 1 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' } }],
      ['message_stop', { type: 'message_stop' }],
    ]);
    const f = fakeFetch(streamResponse(body));
    const events = await collect(new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req({ webSearch: true })));
    expect(f.calls[0].body.tools.at(-1)).toEqual({ type: 'web_search_20250305', name: 'web_search', max_uses: 5 });
    expect((events.at(-1) as any).content).toEqual([
      { type: 'raw', block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'giá cà phê' } } },
      { type: 'raw', block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [] } },
    ]);
  });

  it('a 400 about web search is retried once without the tool', async () => {
    const bad = Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'web_search tool is not enabled' } }, { status: 400 });
    const f = fakeFetch(bad, streamResponse(TOOL_STREAM));
    await collect(new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req({ webSearch: true })));
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1].body.tools.map((t: any) => t.name)).toEqual(['read_file']);
  });

  it.each([
    [401, 'authentication_error', 'auth'], [403, 'permission_error', 'auth'], [429, 'rate_limit_error', 'busy'],
    [529, 'overloaded_error', 'busy'], [400, 'invalid_request_error', 'bad_request'], [500, 'api_error', 'other'],
  ])('HTTP %i (%s) → AiError %s', async (status, type, kind) => {
    const f = fakeFetch(Response.json({ type: 'error', error: { type, message: 'm' } }, { status }));
    const err = await collect(new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req())).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe(kind);
  });

  it('an error event mid-stream maps overloaded_error to busy', async () => {
    const body = sse([
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'a' } }],
      ['error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }],
    ]);
    const f = fakeFetch(streamResponse(body));
    const seen: AiStreamEvent[] = [];
    const err = await (async () => { for await (const e of new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req())) seen.push(e); })().catch((e) => e);
    expect(seen).toEqual([{ type: 'text_delta', text: 'a' }]);
    expect(err.kind).toBe('busy');
  });

  it('fetch failure and a mid-stream drop are network errors', async () => {
    const f = fakeFetch(new TypeError('fetch failed'));
    expect((await collect(new AnthropicProvider({ browser: false, fetch: f.fn }).stream(req())).catch((e) => e)).kind).toBe('network');
    const g = fakeFetch(streamResponse(TOOL_STREAM, { dropAt: 300 }));
    expect((await collect(new AnthropicProvider({ browser: false, fetch: g.fn }).stream(req())).catch((e) => e)).kind).toBe('network');
    const cut = TOOL_STREAM.slice(0, TOOL_STREAM.indexOf('event: message_stop'));
    const h = fakeFetch(streamResponse(cut));
    expect((await collect(new AnthropicProvider({ browser: false, fetch: h.fn }).stream(req())).catch((e) => e)).kind).toBe('network');
  });

  it('validateKey: GET /v1/models → valid / rejected / unreachable', async () => {
    const ok = fakeFetch(Response.json({ data: [] }));
    expect(await new AnthropicProvider({ browser: false, fetch: ok.fn }).validateKey('k')).toBe('valid');
    expect(ok.calls[0].url).toBe('https://api.anthropic.com/v1/models?limit=1');
    expect((ok.calls[0].init.method ?? 'GET')).toBe('GET');
    for (const [status, verdict] of [[401, 'rejected'], [403, 'rejected'], [500, 'unreachable']] as const) {
      const f = fakeFetch(new Response('{}', { status }));
      expect(await new AnthropicProvider({ browser: false, fetch: f.fn }).validateKey('k')).toBe(verdict);
    }
    const down = fakeFetch(new TypeError('offline'));
    expect(await new AnthropicProvider({ browser: false, fetch: down.fn }).validateKey('k')).toBe('unreachable');
  });
});
