// Express's `trust proxy` setting for the proxies in front of the API (#447).
//
// In the client demo the browser calls the web app's own /api paths, Vercel forwards them to the
// API on Render, and Render forwards them to this server. The visitor is therefore two hops away:
// set TRUST_PROXY=2 there, so req.ip (and the rate limiters) see the visitor's address instead of
// Vercel's or Render's proxy.
//
// Unset, empty or "false" trusts no proxy: right for local development and for a direct connection.
// Express also accepts subnet names such as "loopback" or a comma-separated list, which pass through.
export function trustProxySetting(value = process.env.TRUST_PROXY): boolean | number | string {
  const setting = value?.trim();
  if (!setting || setting.toLowerCase() === 'false') return false;

  // Explicitly trusting every proxy is possible but not recommended: the Render API is public, so
  // anyone could spoof X-Forwarded-For. Prefer the number of hops instead.
  if (setting.toLowerCase() === 'true') return true;

  const hops = Number(setting);
  if (Number.isInteger(hops) && hops >= 0) return hops;

  return setting;
}
