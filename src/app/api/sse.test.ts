import { describe, expect, it } from 'vitest';
import { readSse } from './sse';
import type { SseEvent } from '../../shared/contract';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

async function collect(chunks: string[]): Promise<SseEvent[]> {
  const out: SseEvent[] = [];
  for await (const ev of readSse(streamOf(chunks))) out.push(ev);
  return out;
}

const wire =
  'event: text_delta\ndata: {"text":"Chào "}\n\n' +
  'event: text_delta\ndata: {"text":"bạn"}\n\n' +
  'event: approval_requested\ndata: {}\n\n' +
  'event: done\ndata: {"project":{"id":"p1"}}\n\n';

describe('readSse', () => {
  it('parses a whole stream into typed events', async () => {
    const evs = await collect([wire]);
    expect(evs.map((e) => e.event)).toEqual(['text_delta', 'text_delta', 'approval_requested', 'done']);
    expect(evs[0]).toEqual({ event: 'text_delta', data: { text: 'Chào ' } });
  });

  it('gives the same events however the bytes are chunked', async () => {
    const whole = await collect([wire]);
    const bytes = new TextEncoder().encode(wire);
    // split at every byte, including inside multi-byte UTF-8 characters
    const byteChunks: Uint8Array[] = Array.from(bytes, (b) => new Uint8Array([b]));
    const stream = new ReadableStream<Uint8Array>({
      start(c) { for (const b of byteChunks) c.enqueue(b); c.close(); },
    });
    const out: SseEvent[] = [];
    for await (const ev of readSse(stream)) out.push(ev);
    expect(out).toEqual(whole);
  });

  it('handles CRLF line endings split across chunks', async () => {
    const evs = await collect(['event: text_delta\r', '\ndata: {"text":"a"}\r\n\r', '\n']);
    expect(evs).toEqual([{ event: 'text_delta', data: { text: 'a' } }]);
  });

  it('joins multi-line data and skips comments and unknown events', async () => {
    const evs = await collect([
      ': keep-alive\n\n',
      'event: ping\ndata: {}\n\n',
      'event: error\ndata: {"code":"AI_BUSY",\ndata: "message_vi":"AI đang bận"}\n\n',
    ]);
    expect(evs).toEqual([{ event: 'error', data: { code: 'AI_BUSY', message_vi: 'AI đang bận' } }]);
  });

  it('emits a final event that has no trailing blank line', async () => {
    const evs = await collect(['event: site_updated\ndata: {"version_seq":2,"cause":"ai_draw","drawn":true}']);
    expect(evs).toEqual([{ event: 'site_updated', data: { version_seq: 2, cause: 'ai_draw', drawn: true } }]);
  });
});
