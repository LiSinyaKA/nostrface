/**
 * NIP-35 (kind 2003) model-publish events for OpenWeights.
 *
 * Tag layout (PRD §5.1):
 *   ["t", title]                    human title
 *   ["d", modelId]                  org/model identifier (HuggingFace-style)
 *   ["x", infoHashHex]              BitTorrent v1 infohash
 *   ["license", license]            e.g. apache-2.0, mit
 *   ["architecture", arch]          e.g. x86_64, arm64, cuda
 *   ["quantization", quant]          e.g. Q4_K_M, fp16
 *   ["params", paramCount]           e.g. 70B
 *   ["file", name, size]             repeatable, one per file
 *   ["sha256", name, hex]            repeatable, official SHA-256 per file
 *   ["webseed", url]                 repeatable, BEP-19 web seeds
 *   ["category", cat]               repeatable
 */

import { finalizeEvent, verifyEvent, type Event, type EventTemplate } from "nostr-tools";

export const MODEL_EVENT_KIND = 2003;

export interface ModelFile {
  name: string;
  size: number;
  /** official SHA-256 (hex), when published */
  sha256?: string;
}

export interface ModelPublishInput {
  title: string;
  /** org/model, e.g. "meta-llama/Llama-3-70B" */
  modelId: string;
  infoHashHex: string;
  license?: string;
  architecture?: string;
  quantization?: string;
  /** parameter count label, e.g. "70B" */
  params?: string;
  files: ModelFile[];
  webSeeds?: string[];
  categories?: string[];
  description?: string;
  /** reported swarm stats (PRD §5.2), optional */
  seeders?: number;
  leechers?: number;
  /** override created_at (seconds) for deterministic tests */
  createdAt?: number;
}

export function buildModelTags(input: ModelPublishInput): string[][] {
  const infoHashHex = input.infoHashHex.toLowerCase();
  if (!/^[0-9a-f]{40,64}$/.test(infoHashHex)) {
    throw new Error(`buildModelTags: invalid infohash "${input.infoHashHex}"`);
  }
  const tags: string[][] = [
    ["t", input.title],
    ["d", input.modelId],
    ["x", infoHashHex],
  ];
  if (input.license) tags.push(["license", input.license]);
  if (input.architecture) tags.push(["architecture", input.architecture]);
  if (input.quantization) tags.push(["quantization", input.quantization]);
  if (input.params) tags.push(["params", input.params]);
  for (const f of input.files) {
    tags.push(["file", f.name, String(f.size)]);
    if (f.sha256) tags.push(["sha256", f.name, f.sha256.toLowerCase()]);
  }
  for (const ws of input.webSeeds ?? []) tags.push(["webseed", ws]);
  for (const c of input.categories ?? []) tags.push(["category", c]);
  if (Number.isInteger(input.seeders)) tags.push(["seeders", String(input.seeders)]);
  if (Number.isInteger(input.leechers)) tags.push(["leechers", String(input.leechers)]);
  return tags;
}

/** Create and sign a kind-2003 event. */
export function createModelEvent(
  input: ModelPublishInput,
  secretKey: Uint8Array,
): Event {
  const template: EventTemplate = {
    kind: MODEL_EVENT_KIND,
    created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
    tags: buildModelTags(input),
    content: input.description ?? "",
  };
  return finalizeEvent(template, secretKey);
}

export interface ParsedModelEvent {
  event: Event;
  title: string;
  modelId: string;
  infoHashHex: string;
  license?: string;
  architecture?: string;
  quantization?: string;
  params?: string;
  files: { name: string; size: number; sha256?: string }[];
  webSeeds: string[];
  categories: string[];
  description: string;
}

/**
 * Verify the signature (strict, PRD §6) and extract structured fields.
 * Returns null for wrong kind, bad signature, or missing required tags.
 */
export function parseModelEvent(event: Event): ParsedModelEvent | null {
  if (!event || event.kind !== MODEL_EVENT_KIND) return null;
  if (!verifyEvent(event)) return null;

  const byTag = (name: string): string[][] =>
    event.tags.filter((t) => t[0] === name);

  const title = byTag("t")[0]?.[1];
  const modelId = byTag("d")[0]?.[1];
  const infoHashHex = byTag("x")[0]?.[1];
  if (!title || !modelId || !infoHashHex) return null;

  const sha256ByName = new Map<string, string>();
  for (const t of byTag("sha256")) {
    if (t[1] && t[2]) sha256ByName.set(t[1], t[2].toLowerCase());
  }
  const files = byTag("file").map((t) => {
    const name = t[1] ?? "";
    const size = Number(t[2] ?? "0");
    const sha256 = sha256ByName.get(name);
    return sha256 ? { name, size, sha256 } : { name, size };
  });

  return {
    event,
    title,
    modelId,
    infoHashHex: infoHashHex.toLowerCase(),
    license: byTag("license")[0]?.[1],
    architecture: byTag("architecture")[0]?.[1],
    quantization: byTag("quantization")[0]?.[1],
    params: byTag("params")[0]?.[1],
    files,
    webSeeds: byTag("webseed").map((t) => t[1]).filter(Boolean),
    categories: byTag("category").map((t) => t[1]).filter(Boolean),
    description: event.content,
  };
}