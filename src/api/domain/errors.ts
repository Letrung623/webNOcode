import type { ErrorCode } from '../../shared/contract';

export type DomainErrorCode = ErrorCode | 'OUT_OF_SCOPE';

export class DomainError extends Error {
  constructor(public code: DomainErrorCode, public message_vi: string) {
    super(message_vi);
    this.name = 'DomainError';
  }
}
