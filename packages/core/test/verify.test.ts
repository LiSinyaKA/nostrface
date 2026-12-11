import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  sha256File,
  verifyFile,
  verifyModelFiles,
  allVerified,
} from "../src/verify.js";

let dir: string;
const goodContent = Buffer.from("open-weights model shard contents\n".repeat(1000));
const goodHash = createHash("sha256").update(goodContent).digest("hex");

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ow-verify-"));
  writeFileSync(join(dir, "good.bin"), goodContent);
  writeFileSync(join(dir, "tampered.bin"), Buffer.concat([goodContent.subarray(0, -1), Buffer.from("X")]));
  // note: tampered.bin has the same length as good.bin but a changed last byte
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("SHA-256 verification", () => {
  it("computes the expected hash of a pristine file", async () => {
    expect(await sha256File(join(dir, "good.bin"))).toBe(goodHash);
  });

  it("verifyFile reports verified for pristine, tampered for modified", async () => {
    const ok = await verifyFile(join(dir, "good.bin"), goodHash);
    expect(ok.status).toBe("verified");
    const bad = await verifyFile(join(dir, "tampered.bin"), goodHash);
    expect(bad.status).toBe("tampered");
    expect(bad.expected).toBe(goodHash);
    expect(bad.actual).toMatch(/^[0-9a-f]{64}$/);
    expect(bad.actual).not.toBe(goodHash);
  });

  it("verifyModelFiles catches tampering across a file list and flags missing files", async () => {
    const results = await verifyModelFiles(
      dir,
      [
        { name: "good.bin", sha256: goodHash },
        { name: "tampered.bin", sha256: goodHash },
        { name: "does-not-exist.bin", sha256: goodHash },
        { name: "no-hash.bin" },
      ],
      (name) => join(dir, name),
    );
    expect(results.map((r) => r.status)).toEqual([
      "verified",
      "tampered",
      "missing",
      "no-hash-published",
    ]);
    expect(allVerified(results)).toBe(false);
  });

  it("allVerified is true only when every file verifies", async () => {
    const results = await verifyModelFiles(
      dir,
      [{ name: "good.bin", sha256: goodHash }],
      (name) => join(dir, name),
    );
    expect(allVerified(results)).toBe(true);
  });
});