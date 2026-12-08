import type { ErrorCode } from "@botsman/protocol";
import type { ValidationError } from "@earendil-works/pi-schema";

// An error the API reports to the client with a status and a stable code.
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly detail?: string;

  constructor(status: number, code: ErrorCode, message: string, detail?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export const notFound = (what: string) => new ApiError(404, "not_found", `${what} not found`);
export const badRequest = (message: string) => new ApiError(400, "bad_request", message);
export const conflict = (message: string) => new ApiError(409, "conflict", message);

// Schema errors as one line, each naming where in the value it is, such as "/schedule/time must match pattern".
export function schemaErrorText(errors: readonly ValidationError[]): string {
  return errors.map((error) => `${error.path || "/"} ${error.message}`).join("; ");
}
