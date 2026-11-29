// STUB — owned by the backend worker.
import type { AiProvider, AiRequest, AiStreamEvent } from '../ports';

export class AnthropicProvider implements AiProvider {
  constructor(private opts: { browser: boolean; fetch?: typeof fetch }) {}
  async validateKey(_apiKey: string): Promise<'valid' | 'rejected' | 'unreachable'> { return 'unreachable'; }
  async *stream(_req: AiRequest): AsyncIterable<AiStreamEvent> { throw new Error('not implemented'); }
}
