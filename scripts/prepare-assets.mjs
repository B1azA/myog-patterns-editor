#!/usr/bin/env node
// Builds the myog-patterns wheel and stages the Pyodide runtime as static assets.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const libraryDir = path.resolve(process.env.LIBRARY_DIR ?? path.join(root, "..", "myog-patterns"));
const publicDir = path.join(root, "public");
const pyodideSrc = path.join(root, "node_modules", "pyodide");
const cacheDir = path.join(root, ".cache");

function fail(message) {
  console.error(`prepare-assets: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(libraryDir)) fail(`library directory not found: ${libraryDir}`);
if (!fs.existsSync(pyodideSrc)) fail("node_modules/pyodide is missing; run npm install first");

const pyodidePkg = JSON.parse(fs.readFileSync(path.join(pyodideSrc, "package.json"), "utf8"));
const pyodideVersion = pyodidePkg.version;
const lockfile = JSON.parse(fs.readFileSync(path.join(pyodideSrc, "pyodide-lock.json"), "utf8"));

// ---- myog-patterns wheel ---------------------------------------------------
const pyproject = fs.readFileSync(path.join(libraryDir, "pyproject.toml"), "utf8");
const versionMatch = pyproject.match(/^version\s*=\s*"([^"]+)"/m);
if (!versionMatch) fail("could not read version from the library pyproject.toml");
const libraryVersion = versionMatch[1];

const wheelCache = path.join(cacheDir, "wheels");
fs.rmSync(wheelCache, { recursive: true, force: true });
fs.mkdirSync(wheelCache, { recursive: true });
try {
  execFileSync("uv", ["build", "--wheel", "--out-dir", wheelCache], {
    cwd: libraryDir,
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch (error) {
  const details = error?.stderr?.toString?.() || error?.stdout?.toString?.() || String(error);
  fail(`uv build failed in ${libraryDir}:\n${details}`);
}
const wheelName = fs.readdirSync(wheelCache).find((name) => name.endsWith(".whl"));
if (!wheelName) fail("uv build did not produce a wheel");
const wheelsDest = path.join(publicDir, "wheels");
fs.rmSync(wheelsDest, { recursive: true, force: true });
fs.mkdirSync(wheelsDest, { recursive: true });
fs.copyFileSync(path.join(wheelCache, wheelName), path.join(wheelsDest, wheelName));
fs.writeFileSync(
  path.join(wheelsDest, "manifest.json"),
  JSON.stringify({ version: libraryVersion, filename: wheelName }, null, 2) + "\n",
);

// ---- Pyodide runtime -------------------------------------------------------
const pyodideDest = path.join(publicDir, "pyodide");
fs.rmSync(pyodideDest, { recursive: true, force: true });
fs.mkdirSync(pyodideDest, { recursive: true });
const coreFiles = [
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "pyodide.mjs",
  "pyodide-lock.json",
  "python_stdlib.zip",
  "package.json",
];
for (const name of coreFiles) {
  const src = path.join(pyodideSrc, name);
  if (!fs.existsSync(src)) fail(`missing Pyodide file: ${name}`);
  fs.copyFileSync(src, path.join(pyodideDest, name));
}

// Copy the Python wheels that loadPackage() needs for numpy, svgwrite and micropip.
// They are cached under .cache/pyodide/<version>/ and fetched from the pinned
// jsDelivr directory on the first run so the deployed site is fully self-hosted.
const neededPackages = ["numpy", "svgwrite", "micropip"];
const pyodideCache = path.join(cacheDir, "pyodide", pyodideVersion);
fs.mkdirSync(pyodideCache, { recursive: true });
for (const packageName of neededPackages) {
  const info = lockfile.packages?.[packageName];
  if (!info?.file_name) fail(`package ${packageName} is not listed in pyodide-lock.json`);
  const fileName = info.file_name;
  const cached = path.join(pyodideCache, fileName);
  if (!fs.existsSync(cached)) {
    const url = `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/${fileName}`;
    const response = await fetch(url);
    if (!response.ok) fail(`failed to download ${url}: HTTP ${response.status}`);
    fs.writeFileSync(cached, Buffer.from(await response.arrayBuffer()));
  }
  fs.copyFileSync(cached, path.join(pyodideDest, fileName));
}

console.log(
  `prepare-assets: myog-patterns ${libraryVersion} (${wheelName}) + Pyodide ${pyodideVersion} staged in public/`,
);
