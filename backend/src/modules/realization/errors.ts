export type RealizationErrorCode = 'VALIDATION_FAILED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'NOT_READY';

export class RealizationError extends Error {
  readonly status: number;
  
  constructor(
    readonly code: RealizationErrorCode,
    message: string,
    readonly details?: unknown
  ) {
    super(message);
    this.name = 'RealizationError';
    
    switch (code) {
      case 'VALIDATION_FAILED': this.status = 400; break;
      case 'FORBIDDEN': this.status = 403; break;
      case 'NOT_FOUND': this.status = 404; break;
      case 'CONFLICT': this.status = 409; break;
      case 'NOT_READY': this.status = 409; break;
      default: this.status = 500;
    }
  }
}