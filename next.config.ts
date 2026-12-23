import type { NextConfig } from "next";

const config: NextConfig = {
  async headers() {
    return [
      {
        source: "/data/2026/:name.geojson.br",
        headers: [
          { key: "Content-Type", value: "application/geo+json" },
          { key: "Content-Encoding", value: "br" },
        ],
      },
    ];
  },
  turbopack: { root: process.cwd() },
  // Use the TypeScript compiler API with TypeScript 5.9.
  experimental: { useTypeScriptCli: false },
};

export default config;
