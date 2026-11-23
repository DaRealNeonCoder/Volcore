import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [{ source: "/AGENTS.md", destination: "/join.txt" }];
  },
};

export default nextConfig;
