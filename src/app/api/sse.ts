import type { SseEvent } from '../../shared/contract';

const EVENTS = new Set<SseEvent['event']>([
  'text_delta', 'system_event', 'features_updated', 'site_updated',
  'approval_requested', 'spec_ready', 'error', 'done',
]);

/** Parses one SSE block ("event: x\ndata: {...}") into a typed event, or null for comments/unknown events. */
function parseBlock(block: string): SseEvent | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line === '' || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  if (!EVENTS.has(event as SseEvent['event']) || data.length === 0) return null;
  const raw = data.join('\n');
  return { event, data: raw === '' ? {} : JSON.parse(raw) } as SseEvent;
}

/** Reads an SSE response body into typed events. Handles chunk boundaries anywhere, CRLF and multi-line data. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      // A trailing "\r" may be the first half of a "\r\n" split across chunks: keep it until more data arrives.
      buffer = buffer.replace(done ? /\r\n?/g : /\r\n|\r(?!$)/g, '\n');
      let end: number;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const ev = parseBlock(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (ev) yield ev;
      }
      if (done) {
        const ev = buffer.trim() ? parseBlock(buffer) : null;
        if (ev) yield ev;
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
