/**
 * True for errors that mean the request never reached the server (Chrome "Failed to fetch",
 * Safari "Load failed", React Native "Network request failed", an Edge Function not reached,
 * timeouts).
 */
export function isNetworkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /failed to fetch|failed to send a request|network ?(request failed|error)|load failed|timed? ?out/i.test(
    msg,
  );
}

/** What to tell the user when a tap that needs the server fails: the server's own words, or that there is no connection. */
export function errorText(e: unknown): string {
  if (isNetworkError(e)) return 'That needs a connection. Are you online?';
  const msg = (e instanceof Error ? e.message : String(e)).replace(/^\w*Error: /, '').trim();
  return msg || 'Something went wrong. Try again.';
}
