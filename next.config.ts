import type { NextConfig } from 'next';

/** Served from https://<user>.github.io/stocky-replay/, so every path lives under this prefix; empty for local development. */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const config: NextConfig = {
  reactStrictMode: true,
  // A static site: no server runs, so GitHub Pages can host it.
  output: 'export',
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  // Workspace packages ship TypeScript source rather than build output.
  transpilePackages: ['@stocky/core', '@stocky/indicators', '@stocky/db'],
};

export default config;
