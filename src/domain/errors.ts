import type { ErrorCode } from "./types";

// The one error type services throw; tools turn it into a typed tool error.
export class DomainError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public hint?: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
