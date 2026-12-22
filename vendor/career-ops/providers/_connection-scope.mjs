// Sprintflare supplies timeouts on every request at the broker boundary.
// Workday is import-only; no session or live request is created.
export function currentAbortSignal() { return undefined; }
