/**
 * SHA-256 file verification with tamper detection (PRD §5.3, §6 Security,
 * §10 success criteria: "Hash verification catches tampered files").
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

/** Streaming SHA-256 of a file, lowercase hex. */
export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

export interface FileVerifyResult {
  name: string;
  expected?: string;
  actual?: string;
  status: "verified" | "tampered" | "missing" | "no-hash-published" | "read-error";
}

export async function verifyFile(
  path: string,
  expectedHex: string,
): Promise<FileVerifyResult> {
  const actual = await sha256File(path);
  return {
    name: path,
    expected: expectedHex.toLowerCase(),
    actual,
    status: actual.toLowerCase() === expectedHex.toLowerCase() ? "verified" : "tampered",
  };
}

/**
 * Verify every file of a downloaded model against the hashes published in
 * the kind-2003 event. `dir` is the download directory; each entry's `name`
 * is resolved relative to it.
 */
export async function verifyModelFiles(
  dir: string,
  files: { name: string; sha256?: string }[],
  resolvePath: (name: string) => string,
): Promise<FileVerifyResult[]> {
  const results: FileVerifyResult[] = [];
  for (const f of files) {
    const path = resolvePath(f.name);
    if (!f.sha256) {
      results.push({ name: f.name, status: "no-hash-published" });
      continue;
    }
    try {
      // Report the published relative name, not the resolved absolute path.
      results.push({ ...(await verifyFile(path, f.sha256)), name: f.name });
    } catch {
      results.push({ name: f.name, expected: f.sha256, status: "missing" });
    }
  }
  return results;
}

export function allVerified(results: FileVerifyResult[]): boolean {
  return (
    results.length > 0 &&
    results.every((r) => r.status === "verified")
  );
}