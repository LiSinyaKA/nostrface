/**
 * Client-side SHA-256 verified Model Card (README.md) and Code/Config File Preview.
 *
 * Security & privacy:
 * - Zero raw HTML / dangerouslySetInnerHTML: Markdown is parsed into pure React elements.
 * - Strictly disabled on Tor `.onion` hosts so zero clearnet requests ever leak.
 * - Fetches raw file bytes through our edge-cached `/api/file-preview` proxy (allowlisted to
 *   huggingface.co /resolve/, capped at 512 KiB) and computes WebCrypto SHA-256 in-browser
 *   against the publisher's signed kind:2003 file hash.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  FileText,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ParsedModelEvent } from "@nostrface/core";
import { Badge, Button, LoadingLine } from "./ui";
import { humanSize } from "../lib/format";

export const MAX_PREVIEW_BYTES = 524_288; // 512 KiB

const PREVIEW_EXTS = new Set([
  ".md",
  ".markdown",
  ".txt",
  ".json",
  ".jsonl",
  ".yaml",
  ".yml",
  ".toml",
  ".py",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".sh",
  ".bash",
  ".jinja",
  ".jinja2",
  ".j2",
  ".cfg",
  ".ini",
  ".conf",
  ".csv",
  ".tsv",
  ".c",
  ".cpp",
  ".h",
  ".rs",
  ".go",
]);

const PREVIEW_NAMES = new Set([
  "readme",
  "license",
  "notice",
  "dockerfile",
  "modelfile",
  "makefile",
  ".gitattributes",
]);

export function isOnionBrowser(): boolean {
  return typeof window !== "undefined" && window.location.hostname.toLowerCase().endsWith(".onion");
}

export function isPreviewableFile(name: string, size: number): boolean {
  if (size <= 0 || size > MAX_PREVIEW_BYTES) return false;
  const base = (name.split("/").pop() ?? name).toLowerCase();
  if (PREVIEW_NAMES.has(base)) return true;
  const dot = base.lastIndexOf(".");
  if (dot === -1) return false;
  return PREVIEW_EXTS.has(base.slice(dot));
}

export function resolvePreviewUrl(m: ParsedModelEvent, fileName: string): string | null {
  const encPath = fileName
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  // Prefer pinned flat HF webseed published directly on the signed kind:2003 event
  for (const w of m.webSeedEntries) {
    if (!w.flat) continue;
    try {
      const u = new URL(w.url);
      if ((u.hostname === "huggingface.co" || u.hostname === "hf.co") && u.pathname.includes("/resolve/")) {
        const base = w.url.endsWith("/") ? w.url : w.url + "/";
        return base + encPath;
      }
    } catch {
      /* ignore invalid */
    }
  }

  // Fallback to canonical HF resolve URL using event revision (or main)
  if (/^[^/\s]+\/[^/\s]+$/.test(m.modelId)) {
    const prefix = m.type === "dataset" ? `datasets/${m.modelId}` : m.modelId;
    const rev = m.revision && /^[0-9a-f]{7,40}$/i.test(m.revision) ? m.revision : "main";
    return `https://huggingface.co/${prefix}/resolve/${rev}/${encPath}`;
  }
  return null;
}

export interface PreviewState {
  status: "loading" | "ready" | "error" | "onion-blocked";
  text?: string;
  byteLength?: number;
  shaStatus?: "matched" | "mismatch" | "unpinned";
  actualSha256?: string;
  error?: string;
}

const memoryPreviewCache = new Map<string, PreviewState>();

async function sha256HexBrowser(buf: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function fetchVerifiedPreview(
  hfUrl: string,
  expectedSha256?: string,
): Promise<PreviewState> {
  if (isOnionBrowser()) {
    return { status: "onion-blocked" };
  }
  const cacheKey = `${hfUrl}::${expectedSha256 ?? ""}`;
  const hit = memoryPreviewCache.get(cacheKey);
  if (hit) return hit;

  try {
    const endpoint = import.meta.env.DEV
      ? hfUrl
      : `/api/file-preview?url=${encodeURIComponent(hfUrl)}`;
    const res = await fetch(endpoint);
    if (!res.ok) {
      return {
        status: "error",
        error:
          res.status === 404
            ? "File not found at upstream mirror"
            : res.status === 413
              ? "File exceeds 512 KiB preview cap"
              : `Preview fetch failed (HTTP ${res.status})`,
      };
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_PREVIEW_BYTES) {
      return { status: "error", error: "File exceeds 512 KiB preview cap" };
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    let shaStatus: "matched" | "mismatch" | "unpinned" = "unpinned";
    let actualSha256: string | undefined;
    if (expectedSha256 && /^[0-9a-f]{64}$/i.test(expectedSha256)) {
      const actual = await sha256HexBrowser(buf);
      if (actual) {
        actualSha256 = actual;
        shaStatus = actual.toLowerCase() === expectedSha256.toLowerCase() ? "matched" : "mismatch";
      }
    }
    const state: PreviewState = {
      status: "ready",
      text,
      byteLength: buf.byteLength,
      shaStatus,
      actualSha256,
    };
    memoryPreviewCache.set(cacheKey, state);
    return state;
  } catch (err) {
    return {
      status: "error",
      error: err instanceof Error ? err.message : "Network error loading preview",
    };
  }
}

/** Strip YAML frontmatter (`--- ... ---`) commonly found at the top of HF README.md files. */
function stripFrontmatter(md: string): { frontmatter: Record<string, string>; body: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { frontmatter: {}, body: md };
  const fm: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
    if (kv && !kv[2].startsWith("[") && !kv[2].startsWith("{")) {
      fm[kv[1]] = kv[2].replace(/^["']|["']$/g, "").trim();
    }
  }
  return { frontmatter: fm, body: md.slice(m[0].length) };
}

/** Render inline markdown tokens safely (bold, inline code, safe https:// links). */
function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const tok = match[0];
    if (tok.startsWith("`")) {
      nodes.push(
        <code
          key={k++}
          className="rounded border border-edge bg-panel-subtle px-1 py-0.5 font-mono text-[11px] text-primary"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**")) {
      nodes.push(
        <strong key={k++} className="font-semibold text-ink">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith("[")) {
      const label = tok.slice(1, tok.indexOf("]("));
      const href = match[2];
      nodes.push(
        <a
          key={k++}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline break-words"
        >
          {label}
        </a>,
      );
    }
    last = match.index + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** Lightweight, 100% XSS-safe Markdown renderer (zero raw HTML injection). */
export function SafeMarkdown({ text }: { text: string }) {
  const { body } = useMemo(() => stripFrontmatter(text), [text]);
  const lines = useMemo(() => body.split(/\r?\n/), [body]);

  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip raw HTML block tags or HF badges/divs so markdown stays clean
    if (/^\s*<\/?(div|p|img|a|br|hr|table|tr|td|th|details|summary|center|span|picture|source)\b/i.test(line)) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```([a-zA-Z0-9_+-]*)/);
    if (fence) {
      const lang = fence[1];
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <div key={key++} className="rounded border border-edge bg-panel-subtle overflow-hidden my-3">
          {lang && (
            <div className="px-3 py-1 border-b border-edge bg-panel font-mono text-[10px] uppercase tracking-widest text-ink-faint">
              {lang}
            </div>
          )}
          <pre className="p-3 font-mono text-xs text-ink overflow-x-auto leading-relaxed">
            {codeLines.join("\n")}
          </pre>
        </div>,
      );
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const lvl = heading[1].length;
      const content = heading[2].replace(/\s*#+\s*$/, "");
      const cls =
        lvl === 1
          ? "font-display text-xl font-bold text-ink mt-5 mb-2 pb-1.5 border-b border-edge"
          : lvl === 2
            ? "font-display text-lg font-bold text-ink mt-5 mb-2"
            : "font-display text-sm font-bold text-ink mt-4 mb-1.5";
      blocks.push(
        <div key={key++} className={cls}>
          {renderInline(content)}
        </div>,
      );
      i++;
      continue;
    }

    // GFM Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]+\s*$/.test(lines[i + 1])
    ) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={key++} className="table-wrapper rounded border border-edge my-3">
          <table className="w-full text-left border-collapse font-mono text-xs">
            <thead>
              <tr className="border-b border-edge bg-panel-subtle text-[10px] uppercase tracking-wider text-ink-faint">
                {headers.map((h, idx) => (
                  <th key={idx} className="py-2 px-3">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-edge/60">
              {rows.map((r, rIdx) => (
                <tr key={rIdx}>
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="py-2 px-3 text-ink-dim">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key++} className="list-disc list-inside space-y-1 text-sm text-ink-dim my-2.5 pl-1">
          {items.map((it, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(it)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Blockquote
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="border-l-2 border-primary/60 pl-3 py-1 my-2.5 text-sm text-ink-dim italic"
        >
          {renderInline(quoteLines.join(" "))}
        </blockquote>,
      );
      continue;
    }

    if (line.trim() === "") {
      i++;
      continue;
    }

    // Paragraph (coalesce consecutive plain lines)
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,4}\s|```|\s*[-*+]\s|>|\s*<\/?(div|img|table|details)\b)/i.test(lines[i])
    ) {
      para.push(lines[i].trim());
      i++;
    }
    if (para.length > 0) {
      blocks.push(
        <p key={key++} className="text-sm text-ink-dim leading-relaxed my-2">
          {renderInline(para.join(" "))}
        </p>,
      );
    }
  }

  return <div className="max-w-none">{blocks}</div>;
}

function ShaBadge({ state }: { state: PreviewState }) {
  if (state.shaStatus === "matched") {
    return (
      <Badge tone="verified">
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        SHA-256 matched
      </Badge>
    );
  }
  if (state.shaStatus === "mismatch") {
    return (
      <Badge tone="danger">
        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
        SHA-256 mismatch
      </Badge>
    );
  }
  return <Badge tone="info">Unpinned</Badge>;
}

/** Inline SHA-256 verified code/config file viewer for the Files tab. */
export function CodeFileViewer({
  model,
  file,
  onClose,
}: {
  model: ParsedModelEvent;
  file: { name: string; size: number; sha256?: string };
  onClose: () => void;
}) {
  const [state, setState] = useState<PreviewState>({ status: "loading" });
  const [prettyJson, setPrettyJson] = useState(true);
  const [copied, setCopied] = useState(false);

  const hfUrl = useMemo(() => resolvePreviewUrl(model, file.name), [model, file.name]);
  const isJson = file.name.toLowerCase().endsWith(".json");

  useEffect(() => {
    if (!hfUrl) {
      setState({ status: "error", error: "No HTTPS WebSeed mirror available for this file." });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    fetchVerifiedPreview(hfUrl, file.sha256).then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [hfUrl, file.sha256]);

  const renderedText = useMemo(() => {
    if (state.status !== "ready" || !state.text) return "";
    if (isJson && prettyJson) {
      try {
        return JSON.stringify(JSON.parse(state.text), null, 2);
      } catch {
        return state.text;
      }
    }
    return state.text;
  }, [state, isJson, prettyJson]);

  const lines = useMemo(() => renderedText.split("\n"), [renderedText]);

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(renderedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* denied */
    }
  };

  return (
    <div className="rounded border border-primary/40 bg-panel-subtle overflow-hidden">
      <div className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2.5 border-b border-edge bg-panel">
        <div className="flex items-center gap-2 min-w-0">
          <Code2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold text-ink truncate" title={file.name}>
            {file.name}
          </span>
          <span className="font-mono text-[11px] text-ink-faint shrink-0">
            {humanSize(file.size)}
          </span>
          {state.status === "ready" && <ShaBadge state={state} />}
        </div>
        <div className="flex items-center gap-1.5">
          {isJson && state.status === "ready" && (
            <button
              type="button"
              onClick={() => setPrettyJson((v) => !v)}
              className="rounded border border-edge bg-panel-subtle px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary cursor-pointer"
            >
              {prettyJson ? "Raw" : "Pretty"}
            </button>
          )}
          {state.status === "ready" && (
            <button
              type="button"
              onClick={copyText}
              className="inline-flex items-center gap-1 rounded border border-edge bg-panel-subtle px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-dim hover:border-primary hover:text-primary cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-ok" /> : <Copy className="w-3 h-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded border border-edge bg-panel-subtle p-1 text-ink-dim hover:border-edge-strong hover:text-ink cursor-pointer"
            aria-label="Close file preview"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {state.status === "loading" && (
        <div className="p-4">
          <LoadingLine text={`Fetching & SHA-256 verifying ${file.name}…`} />
        </div>
      )}

      {state.status === "onion-blocked" && (
        <div className="p-4 font-mono text-xs text-ink-dim">
          Remote file preview is disabled on <code className="text-ink">.onion</code> to prevent clearnet leaks. Pull locally via <code className="text-primary">nf pull {model.modelId}</code>.
        </div>
      )}

      {state.status === "error" && (
        <div className="p-4 font-mono text-xs text-warn">{state.error}</div>
      )}

      {state.status === "ready" && (
        <>
          {state.shaStatus === "mismatch" && (
            <div className="px-3.5 py-2 bg-danger-tint border-b border-danger/40 font-mono text-[11px] text-danger">
              Warning: upstream bytes ({state.actualSha256?.slice(0, 12)}…) differ from the publisher&apos;s signed kind-2003 SHA-256 ({file.sha256?.slice(0, 12)}…).
            </div>
          )}
          <div className="max-h-[460px] overflow-auto font-mono text-xs leading-relaxed">
            <table className="w-full border-collapse">
              <tbody>
                {lines.map((ln, idx) => (
                  <tr key={idx} className="hover:bg-panel-elevated/40">
                    <td className="select-none text-right pr-3 pl-3 py-0.5 text-ink-faint/60 border-r border-edge/50 align-top tabular-nums w-10">
                      {idx + 1}
                    </td>
                    <td className="pl-3 pr-4 py-0.5 text-ink whitespace-pre">{ln}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/** Model Card tab: renders signed Nostr event description + SHA-256 verified README.md + config quick-links. */
export function ModelCardViewer({
  model,
  onSelectFile,
}: {
  model: ParsedModelEvent;
  onSelectFile: (file: { name: string; size: number; sha256?: string }) => void;
}) {
  const readmeFile = useMemo(
    () =>
      model.files.find(
        (f) => f.name.toLowerCase() === "readme.md" || f.name.toLowerCase().endsWith("/readme.md"),
      ) ?? null,
    [model.files],
  );

  const quickFiles = useMemo(() => {
    const priority = ["config.json", "tokenizer_config.json", "generation_config.json", "chat_template.jinja"];
    return model.files
      .filter((f) => isPreviewableFile(f.name, f.size) && f.name !== readmeFile?.name)
      .sort((a, b) => {
        const ai = priority.indexOf(a.name.toLowerCase());
        const bi = priority.indexOf(b.name.toLowerCase());
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 5);
  }, [model.files, readmeFile]);

  const readmeUrl = useMemo(
    () => (readmeFile ? resolvePreviewUrl(model, readmeFile.name) : null),
    [model, readmeFile],
  );

  const [state, setState] = useState<PreviewState>(() =>
    readmeUrl ? { status: "loading" } : { status: "error", error: "No README.md listed in manifest." },
  );

  useEffect(() => {
    if (!readmeFile || !readmeUrl) {
      setState({ status: "error", error: "No README.md listed in this manifest." });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    fetchVerifiedPreview(readmeUrl, readmeFile.sha256).then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [readmeFile, readmeUrl]);

  const signedContent = model.event.content?.trim();

  return (
    <div className="space-y-4">
      {/* Signed Nostr manifest summary */}
      {signedContent && (
        <div className="rounded border border-edge bg-panel-subtle p-4 space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
            Signed Nostr kind-2003 description
          </div>
          <p className="font-mono text-xs text-ink whitespace-pre-wrap leading-relaxed">
            {signedContent}
          </p>
        </div>
      )}

      {/* Quick config/code preview buttons */}
      {quickFiles.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-[10px] uppercase tracking-widest text-ink-faint">
            Inspect files:
          </span>
          {quickFiles.map((f) => (
            <button
              key={f.name}
              type="button"
              onClick={() => onSelectFile(f)}
              className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1 font-mono text-[11px] text-ink hover:border-primary hover:text-primary transition-colors cursor-pointer"
            >
              <Code2 className="w-3 h-3 text-primary" aria-hidden="true" />
              {f.name}
            </button>
          ))}
        </div>
      )}

      {/* Verified README.md Model Card */}
      {readmeFile && (
        <div className="rounded border border-edge bg-panel-subtle overflow-hidden">
          <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-2.5 border-b border-edge bg-panel">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold text-ink">{readmeFile.name}</span>
              <span className="font-mono text-[11px] text-ink-faint">
                {humanSize(readmeFile.size)}
              </span>
              {state.status === "ready" && <ShaBadge state={state} />}
            </div>
            <Button variant="ghost" size="sm" onClick={() => onSelectFile(readmeFile)}>
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              View Raw
            </Button>
          </div>

          <div className="p-4 sm:p-5">
            {state.status === "loading" && (
              <LoadingLine text="Fetching & SHA-256 verifying README.md…" />
            )}
            {state.status === "onion-blocked" && (
              <p className="font-mono text-xs text-ink-dim">
                Remote README.md preview is disabled on <code className="text-ink">.onion</code> to guarantee zero clearnet leaks.
              </p>
            )}
            {state.status === "error" && (
              <p className="font-mono text-xs text-ink-faint">{state.error}</p>
            )}
            {state.status === "ready" && state.text && <SafeMarkdown text={state.text} />}
          </div>
        </div>
      )}

      {!readmeFile && !signedContent && (
        <p className="font-mono text-xs text-ink-faint">
          No README.md or description text published in this manifest. Check the Files tab to inspect config files.
        </p>
      )}
    </div>
  );
}
