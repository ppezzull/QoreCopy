import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Pages visited or preloaded in the last 30 s open from the browser's router cache, so switching back
    // and forth is instant. The live parts (block, feed, status) keep updating over the stream either way.
    staleTimes: { dynamic: 30, static: 180 },
  },
};

export default nextConfig;
