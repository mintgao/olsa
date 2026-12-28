import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@olsa/core", "@olsa/plugins-builtin"],
  images: { unoptimized: true },
};

export default nextConfig;
