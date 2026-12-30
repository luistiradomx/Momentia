import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const apiDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(apiDirectory, "../..");
const prismaCli = path.join(repositoryRoot, "node_modules", "prisma", "build", "index.js");

dotenv.config({ path: path.join(repositoryRoot, ".env") });

const result = spawnSync(process.execPath, [prismaCli, ...process.argv.slice(2)], {
  cwd: repositoryRoot,
  env: process.env,
  stdio: "inherit",
});

if (result.error) {
  console.error(`No se pudo iniciar Prisma: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
