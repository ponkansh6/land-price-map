import type { NextConfig } from "next";

const config: NextConfig = {
  turbopack: { root: process.cwd() },
  // Use the TypeScript compiler API with TypeScript 5.9.
  experimental: { useTypeScriptCli: false },
};

export default config;
