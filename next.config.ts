import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
      ],
    }];
  },
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["node:sqlite", "onnxruntime-node"],
  outputFileTracingIncludes: {
    "/api/photos": ["./node_modules/onnxruntime-node/bin/**/linux/**"],
  },
};

export default nextConfig;
