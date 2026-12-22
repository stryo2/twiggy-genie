import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Loads the repo's .env.local (written by the Neon CLI) and .env. Variables that are already set win. */
export function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    const path = fileURLToPath(new URL(`../../../${name}`, import.meta.url));
    if (existsSync(path)) process.loadEnvFile(path);
  }
}
