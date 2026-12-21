import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../src/lib/examples";
import { validateProject } from "../../src/lib/project/schema";

describe("bundled live examples", () => {
  it("lists examples whose project files exist and validate", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    expect(EXAMPLES.length).toBeGreaterThan(0);
    for (const example of EXAMPLES) {
      const file = path.join(root, "public", example.file);
      expect(fs.existsSync(file), `${example.file} should exist`).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      const result = validateProject(parsed);
      if (!result.ok) throw new Error(`${example.file}: ${result.errors.join("; ")}`);
      expect(result.project.name).toBe(example.title);
      expect(example.description.length).toBeGreaterThan(20);
    }
  });

  it("has no project files without a manifest entry", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    const files = fs
      .readdirSync(path.join(root, "public", "examples"))
      .filter((name) => name.endsWith(".myogproj"))
      .sort();
    expect(files).toEqual(EXAMPLES.map((example) => path.basename(example.file)).sort());
  });
});
