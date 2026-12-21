#!/usr/bin/env node
// Builds the MkDocs documentation into public/wiki so Vite serves it at /wiki/.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mkdocsMaterial = process.env.MKDOCS_MATERIAL ?? "mkdocs-material==9.8.3";

try {
  execFileSync(
    "uvx",
    ["--from", mkdocsMaterial, "mkdocs", "build", "--strict", "--site-dir", "public/wiki"],
    { cwd: root, stdio: "inherit", env: { ...process.env, NO_MKDOCS_2_WARNING: "1" } },
  );
} catch (error) {
  console.error("build-docs: MkDocs build failed");
  process.exit(typeof error?.status === "number" ? error.status : 1);
}
