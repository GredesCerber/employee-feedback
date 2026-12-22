/**
 * Demo mode: choosing a demo identity without a password (X-Demo-User), the published demo password,
 * the public account list, the data reset and the demo bot. Outside it only password sessions work.
 */
export function explicitDemoMode(): boolean | undefined {
  const value = process.env.DEMO_MODE?.trim();
  if (!value) return undefined;
  if (value !== 'true' && value !== 'false') throw new Error('DEMO_MODE must be true or false');
  return value === 'true';
}

/** An empty HOST makes Node listen on every interface, so it does not count as local. */
export function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

/** For a server: DEMO_MODE decides; unset means on only for a local run outside production. */
export function serverDemoMode(host: string): boolean {
  return explicitDemoMode() ?? (process.env.NODE_ENV !== 'production' && isLoopback(host));
}
