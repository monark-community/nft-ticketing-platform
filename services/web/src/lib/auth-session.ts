// The API session is a cookie, so it can still belong to the previous wallet after an account
// switch in MetaMask. A profile only counts as signed in for the wallet that is connected now.
export function isSessionForWallet(
  profile: { wallet_address: string } | null | undefined,
  address: string | undefined,
): boolean {
  if (!profile || !address) return false;
  return profile.wallet_address.toLowerCase() === address.toLowerCase();
}

// The tabs of the app tell each other when someone signs in or out, so they all show the same
// thing and only one of them asks for a signature (#478). The cookie is shared; this is only news.
export const SESSION_CHANNEL = "nftokenpass:session";

export type SessionMessage = { type: "signed-in"; wallet: string } | { type: "signed-out" };

export function isSessionMessage(data: unknown): data is SessionMessage {
  const message = data as { type?: unknown; wallet?: unknown } | null;
  if (!message || typeof message !== "object") return false;
  if (message.type === "signed-out") return true;
  return message.type === "signed-in" && typeof message.wallet === "string";
}

// How long until the sign-in ends (the API's session_expires_at), or null when it doesn't say
export function msUntilSessionEnds(
  profile: { session_expires_at?: string | null } | null | undefined,
  now = Date.now(),
): number | null {
  const ends = profile?.session_expires_at ? Date.parse(profile.session_expires_at) : NaN;
  return Number.isFinite(ends) ? Math.max(0, ends - now) : null;
}

// Re-reading the profile (on coming back to a tab) keeps the same object when nothing changed,
// so pages that depend on it don't run again
export function sameProfile<T extends object>(a: T | null, b: T | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => (a as Record<string, unknown>)[key] === (b as Record<string, unknown>)[key]);
}

interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

// One sign-in at a time across the app's tabs (the Web Locks API): a tab that waited then finds the
// session the other tab made instead of asking for a second signature. Without the API, it just runs.
export function oneSignInAtATime<T>(
  run: () => Promise<T>,
  locks: LockManagerLike | undefined = typeof navigator !== "undefined" ? (navigator as { locks?: LockManagerLike }).locks : undefined,
): Promise<T> {
  return locks ? locks.request("nftokenpass:sign-in", run) : run();
}
