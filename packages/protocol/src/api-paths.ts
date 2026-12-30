// Every path the server serves under /api. The server registers these patterns as they are, and the apps fill in each
// `:name` part with `apiPath`. Query strings are added by the caller.
export const API = {
  health: "/api/health",
  setup: "/api/setup",
  login: "/api/auth/login",
  refresh: "/api/auth/refresh",
  logout: "/api/auth/logout",
  alertsToken: "/api/auth/alerts-token",
  sessions: "/api/auth/sessions",
  session: "/api/auth/sessions/:id",
  bots: "/api/bots",
  bot: "/api/bots/:id",
  markRead: "/api/bots/:id/read",
  freeSpace: "/api/server/free-space",
  chat: "/api/bots/:id/chat",
  chatHistory: "/api/bots/:id/chat/history",
  chatMessages: "/api/bots/:id/chat/messages",
  chatStop: "/api/bots/:id/chat/stop",
  chatCompact: "/api/bots/:id/chat/compact",
  chatClear: "/api/bots/:id/chat/clear",
  chatRetry: "/api/bots/:id/chat/retry",
  chatSettings: "/api/bots/:id/chat/settings",
  memory: "/api/bots/:id/memory",
  memoryFile: "/api/bots/:id/memory/:file",
  notes: "/api/bots/:id/notes",
  notesSearch: "/api/bots/:id/notes-search",
  note: "/api/bots/:id/notes/:name",
  approvals: "/api/approvals",
  approvalAnswer: "/api/approvals/:id/answer",
  providers: "/api/providers",
  models: "/api/models",
  provider: "/api/providers/:id",
  providerKey: "/api/providers/:id/key",
  providerModels: "/api/providers/:id/models",
  providerLogin: "/api/providers/:id/login",
  providerLoginStatus: "/api/provider-logins/:loginId",
  providerLoginAnswer: "/api/provider-logins/:loginId/answer",
  providerLoginCancel: "/api/provider-logins/:loginId/cancel",
  routines: "/api/routines",
  routine: "/api/routines/:id",
  routinePause: "/api/routines/:id/pause",
  routineResume: "/api/routines/:id/resume",
  routineRun: "/api/routines/:id/run",
  routineRuns: "/api/routines/:id/runs",
  usage: "/api/usage",
  alertSettings: "/api/settings/alerts",
  hostShell: "/api/settings/host-shell",
  socket: "/api/ws",
  alertsSocket: "/api/alerts",
} as const;

// The path the refresh cookie is sent to. It covers the refresh and logout routes and nothing else.
export const AUTH_COOKIE_PATH = "/api/auth";

// The `:name` parts of a path pattern.
type PathParams<Pattern extends string> = Pattern extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParams<`/${Rest}`>
  : Pattern extends `${string}:${infer Name}`
    ? Name
    : never;

// A pattern from `API` with each `:name` part filled in and encoded.
export function apiPath<Pattern extends string>(pattern: Pattern, params: Record<PathParams<Pattern>, string>): string {
  const values: Record<string, string> = params;
  return pattern.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(values[name]!));
}
