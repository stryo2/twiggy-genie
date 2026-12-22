import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// Locally the model keys live in the repo root's .env.local, next to the API's settings.
for (const name of ["../../.env.local", "../../.env"]) {
  const path = new URL(name, import.meta.url);
  if (existsSync(path)) process.loadEnvFile(path);
}

const config: NextConfig = {
  // The agent and core packages are TypeScript source in the monorepo, not built packages.
  transpilePackages: ["@twiggy/agent", "@twiggy/core"],
  // Next writes an AGENTS.md for coding agents unless told not to.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
