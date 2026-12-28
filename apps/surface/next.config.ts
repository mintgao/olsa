import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@olsa/core", "@olsa/plugins-builtin", "@olsa/gateway"],
  images: { unoptimized: true },
};

export default nextConfig;
