/**
 * Pure helpers that the workflow body may import.
 *
 * eve bundles the `"use workflow"` body separately and rejects Node.js builtins
 * there, so anything reachable from the body has to stay side-effect free. The
 * file-backed registry lives in `rounds-store.ts` and is only reached from
 * `"use step"` functions.
 */

/**
 * The hook token for a group's taste round.
 *
 * Deterministic so the HTTP route can resume the hook with nothing but the group
 * id. Never start a token with `eve:` — eve reserves that prefix for its own hooks.
 */
export function tasteHookToken(groupId: string): string {
  return `rp-taste-${groupId}`;
}

export function groupIdFromSessionId(sessionId: string): string {
  return `grp_${sessionId.replace(/[^a-zA-Z0-9]/g, "").slice(-12)}`;
}

export function formUrlFor(baseUrl: string, groupId: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/f/${groupId}?t=${encodeURIComponent(token)}`;
}

/** The web board for a finished round. */
export function resultsUrlFor(baseUrl: string, groupId: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/r/${groupId}`;
}
