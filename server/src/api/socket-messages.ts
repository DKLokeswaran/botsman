import type { Services } from "../services.ts";

const SESSION_CHECK_MS = 60_000;

// A message read from a socket, or undefined when it isn't JSON or doesn't match the schema.
export function parseMessage<T>(check: { check(value: unknown): value is T }, text: string): T | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return check.check(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

// Calls `onSignedOut` once the session ends, so a revoked device loses its socket within a minute. Returns the stop.
export function watchSession(services: Services, sessionId: string, onSignedOut: () => void): () => void {
  const timer = setInterval(() => {
    if (!services.auth.sessionLive(sessionId)) onSignedOut();
  }, SESSION_CHECK_MS);
  return () => clearInterval(timer);
}
