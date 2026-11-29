// Interfaces the API depends on. Each host (browser, worker, tests) supplies implementations.
import type { Db } from './db/client';

/** Key-value byte store (spec FileStore). Keys are "/"-separated, no leading slash. */
export interface FileStore {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, bytes: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  /** Delete every key starting with prefix. */
  deletePrefix(prefix: string): Promise<void>;
  /** List keys starting with prefix. */
  list(prefix: string): Promise<string[]>;
}

// ---- AI provider (spec BR-01 AiProvider) ----
export type AiBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; dataBase64: string }
  | { type: 'document'; mediaType: 'application/pdf'; dataBase64: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean }
  /** Provider-native block kept verbatim inside one turn (e.g. server web search results). */
  | { type: 'raw'; block: unknown };

export interface AiMessage { role: 'user' | 'assistant'; content: AiBlock[] }

export interface AiToolDef { name: string; description: string; inputSchema: Record<string, unknown> }

export interface AiRequest {
  apiKey: string;
  model: string;
  /** Sent as the system prompt with prompt caching. */
  system: string;
  messages: AiMessage[];
  tools: AiToolDef[];
  /** Enable the provider's server-side web search tool (spec U-2). */
  webSearch?: boolean;
  maxTokens?: number;
}

export type AiStreamEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'message'; content: AiBlock[]; stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'pause_turn' | 'other' };

export type AiErrorKind = 'auth' | 'busy' | 'network' | 'bad_request' | 'other';
export class AiError extends Error {
  constructor(public kind: AiErrorKind, message: string, public status?: number) {
    super(message);
    this.name = 'AiError';
  }
}

export interface AiProvider {
  /** U-1: cheapest authenticated call. */
  validateKey(apiKey: string): Promise<'valid' | 'rejected' | 'unreachable'>;
  /** One model step. Yields text deltas, then exactly one `message` event. Throws AiError. */
  stream(req: AiRequest, signal?: AbortSignal): AsyncIterable<AiStreamEvent>;
}

/** Encrypts the API key at rest (AES-256-GCM). */
export interface Secrets {
  encrypt(plain: string): Promise<string>;
  decrypt(cipher: string): Promise<string>;
}

/** Static files shipped with the app (spec §11). */
export interface Assets {
  promptCreateUi: string; // prompts/grill-ideas-fe.md, verbatim
  promptSpec: string; // prompts/grill-ideas.md, verbatim
  siteBaseCss: string; // site-template/base.css
  siteHanhViJs: string; // site-template/hanh-vi.js (BR-15 compares against this)
  builtinParts: { id: string; name: string; icon: string; html: string }[];
}

export interface Deps {
  db: Db;
  files: FileStore;
  ai: AiProvider;
  secrets: Secrets;
  assets: Assets;
  now: () => Date;
}
