import type { NextConfig } from "next";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["exceljs"],
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
        child_process: false,
        path: false,
        crypto: false,
        os: false,
      };
      config.resolve.alias = {
        ...config.resolve.alias,
        buffer: require.resolve("buffer/"),
        stream: require.resolve("readable-stream"),
      };
    }
    return config;
  },
};

export default nextConfig;
