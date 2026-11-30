import type { NextConfig } from "next";

// The public origin of the API on Render (https://<api>.onrender.com). Server-side only: the
// browser talks to the web app's own /api paths, and this rewrite forwards them to Render (#447).
const API_ORIGIN = process.env.API_ORIGIN?.replace(/\/$/, "");

const nextConfig: NextConfig = {
  // React's view transitions: an event card's picture grows into the event page's hero (#363).
  // Only navigations that use them are affected. Experimental in Next 16.1.
  experimental: { viewTransition: true },
  // Pinax's keyless RPC answers with "Access-Control-Allow-Origin: *,*", which browsers reject (#277).
  // Going through our own origin makes the request same-origin, so that header no longer matters.
  // Remove once Pinax fixes the header and point the frontend back at Pinax directly.
  //
  // The API goes through the web app's origin too (#447): the login cookie then belongs to the web
  // app's domain, so it works in every browser (iPhones included), and CORS never sees a cross-site
  // request. In production NEXT_PUBLIC_API_URL is the web app's own origin, not the Render address.
  async rewrites() {
    const rewrites = [{ source: "/rpc/sepolia", destination: "https://sepolia.rpc.pinax.network" }];
    if (API_ORIGIN) {
      rewrites.push({ source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` });
    }
    return rewrites;
  },
};

export default nextConfig;
