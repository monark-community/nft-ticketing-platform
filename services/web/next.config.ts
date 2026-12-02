import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // React's view transitions: an event card's picture grows into the event page's hero (#363).
  // Only navigations that use them are affected. Experimental in Next 16.1.
  experimental: { viewTransition: true },
};

export default nextConfig;