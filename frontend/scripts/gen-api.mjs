#!/usr/bin/env node
/**
 * Regenerate `types/api.generated.ts` from the backend's Pydantic models.
 *
 * Pipeline:
 *   1. Spawn `uv run python scripts/dump_openapi.py` in ../backend.
 *   2. Pipe stdout (the OpenAPI 3.1 JSON) into `openapi-typescript`.
 *   3. Write the generated TypeScript into `types/api.generated.ts`.
 *
 * Run via `pnpm gen-api`. The backend dev server does NOT need to be running.
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import openapiTS, { astToString } from "openapi-typescript";

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = resolve(here, "..", "..", "backend");
const outFile = resolve(here, "..", "types", "api.generated.ts");

function dumpSchema() {
  return new Promise((resolve, reject) => {
    const proc = spawn("uv", ["run", "python", "scripts/dump_openapi.py"], {
      cwd: backendDir,
      shell: process.platform === "win32",
    });
    let out = "";
    let err = "";
    proc.stdout.on("data", (chunk) => (out += chunk.toString("utf8")));
    proc.stderr.on("data", (chunk) => (err += chunk.toString("utf8")));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`dump_openapi.py exited ${code}\n${err}`));
        return;
      }
      try {
        resolve(JSON.parse(out));
      } catch (parseErr) {
        reject(new Error(`Failed to parse OpenAPI JSON: ${parseErr.message}\nstdout head:\n${out.slice(0, 400)}`));
      }
    });
  });
}

const schema = await dumpSchema();
const ast = await openapiTS(schema);
const ts = `/* eslint-disable */
// AUTO-GENERATED from backend Pydantic models via \`pnpm gen-api\`. Do not edit by hand.
${astToString(ast)}`;
await writeFile(outFile, ts, "utf8");
console.log(`✓ wrote ${outFile}`);
