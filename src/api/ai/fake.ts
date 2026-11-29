// Scripted AiProvider for tests: each step is the content of one model response, an AiError to throw,
// or a function of the request. Every request is recorded for assertions.
import { AiError, type AiBlock, type AiProvider, type AiRequest, type AiStreamEvent } from '../ports';

type StopReason = Extract<AiStreamEvent, { type: 'message' }>['stopReason'];

export type FakeStep =
  | AiBlock[]
  | AiError
  | { blocks: AiBlock[]; stopReason?: StopReason; /** throw after streaming the text deltas (mid-stream drop) */ throwAfter?: AiError }
  | ((req: AiRequest) => FakeStep);

export class FakeProvider implements AiProvider {
  readonly requests: AiRequest[] = [];
  readonly validated: string[] = [];
  validateResult: 'valid' | 'rejected' | 'unreachable' | ((key: string) => 'valid' | 'rejected' | 'unreachable') = 'valid';
  private steps: FakeStep[];

  constructor(steps: FakeStep[] = []) { this.steps = [...steps]; }

  /** Queue more scripted steps. */
  push(...steps: FakeStep[]) { this.steps.push(...steps); return this; }

  get remaining() { return this.steps.length; }

  async validateKey(apiKey: string) {
    this.validated.push(apiKey);
    return typeof this.validateResult === 'function' ? this.validateResult(apiKey) : this.validateResult;
  }

  async *stream(req: AiRequest): AsyncIterable<AiStreamEvent> {
    this.requests.push(structuredClone(req));
    let step = this.steps.shift();
    if (step === undefined) throw new Error(`FakeProvider: no scripted step for request #${this.requests.length}`);
    while (typeof step === 'function') step = step(req);
    if (step instanceof AiError) throw step;
    const spec = Array.isArray(step) ? { blocks: step } : step;
    for (const b of spec.blocks) if (b.type === 'text') yield { type: 'text_delta', text: b.text };
    if (spec.throwAfter) throw spec.throwAfter;
    const stopReason = spec.stopReason ?? (spec.blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
    yield { type: 'message', content: spec.blocks, stopReason };
  }
}

let n = 0;
export const text = (t: string): AiBlock => ({ type: 'text', text: t });
export const toolUse = (name: string, input: unknown): AiBlock => ({ type: 'tool_use', id: `toolu_${++n}`, name, input });
