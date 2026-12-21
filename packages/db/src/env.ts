import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Loads the repo's .env if there is one. Variables that are already set win. */
export function loadEnv() {
  const path = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}
