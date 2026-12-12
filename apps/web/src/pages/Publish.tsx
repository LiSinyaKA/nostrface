/**
 * Publish wizard (PRD §5.2): File API multi-file input → per-file WebCrypto
 * SHA-256 → BEP-3 metainfo + v1 infohash + magnet in-browser → metadata form →
 * sign kind-2003 via NIP-07 (window.nostr) or a locally generated nsec in
 * localStorage (with a clear warning) → publish to the relay pool and show the
 * signed event JSON.
 */
import { useEffect, useMemo, useState } from "react";
import {
  buildModelTags,
  buildEventTemplate,
  signWithNip07,
  finalizeWithLocalKey,
  isNip07Available,
  loadOrCreateLocalKey,
  RelayPool,
  buildTorrentAsync,
  sha256Blob,
  createMagnet,
  detectFormats,
  resolveTrackers,
  DEFAULT_TRACKERS,
  type ModelType,
} from "@openweights/core";
import type { Event } from "nostr-tools";
import { loadRelays } from "../lib/store";
import { Badge, Button, Card, MonoInput, Segmented, inputClass } from "../components/ui";
import { humanSize } from "../lib/format";

interface HashedFile {
  name: string;
  size: number;
  sha256: string;
}

const PIECE_LENGTH = 1 << 18; // 256 KiB

export default function Publish() {
  const [files, setFiles] = useState<File[]>([]);
  const [hashed, setHashed] = useState<HashedFile[]>([]);
  const [hashing, setHashing] = useState(false);
  const [hashError, setHashError] = useState<string | null>(null);

  const [itemType, setItemType] = useState<ModelType>("model");
  const [title, setTitle] = useState("");
  const [modelId, setModelId] = useState("");
  const [license, setLicense] = useState("MIT");
  const [architecture, setArchitecture] = useState("transformer");
  const [quantization, setQuantization] = useState("Q4_K_M");
  const [params, setParams] = useState("");
  const [webSeedsText, setWebSeedsText] = useState("");
  const [description, setDescription] = useState("");
  const [trackersText, setTrackersText] = useState(DEFAULT_TRACKERS.join("\n"));
  const [revision, setRevision] = useState("");
  const [upstream, setUpstream] = useState("");

  const [metainfo, setMetainfo] = useState<{
    infoHashHex: string;
    magnet: string;
    torrentBytes: Uint8Array;
  } | null>(null);
  const [computing, setComputing] = useState(false);

  const [nip07] = useState(() => isNip07Available());
  const [signedEvent, setSignedEvent] = useState<Event | null>(null);
  const [publishLog, setPublishLog] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const webSeeds = useMemo(
    () =>
      webSeedsText
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [webSeedsText],
  );
  const trackers = useMemo(
    () => resolveTrackers({ trackers: trackersText.split(/[\s,]+/), noDefaultTrackers: true }),
    [trackersText],
  );
  const formats = useMemo(
    () => detectFormats(hashed.map((h) => h.name), itemType),
    [hashed, itemType],
  );
  const totalSize = useMemo(() => hashed.reduce((n, h) => n + h.size, 0), [hashed]);

  const onFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const arr = Array.from(list);
    setFiles(arr);
    setHashed([]);
    setHashError(null);
    setMetainfo(null);
    setSignedEvent(null);
    setPublishLog([]);
    setHashing(true);
    try {
      const out: HashedFile[] = [];
      for (const f of arr) {
        // Streaming WebCrypto SHA-256 per file (core's browser crypto).
        const sha256 = await sha256Blob(f);
        out.push({ name: f.name, size: f.size, sha256 });
        setHashed([...out]);
      }
      if (!title) setTitle(arr[0].name.replace(/\.[^.]+$/, ""));
    } catch (err) {
      setHashError(err instanceof Error ? err.message : String(err));
    } finally {
      setHashing(false);
    }
  };

  const computeTorrent = async () => {
    if (files.length === 0) return;
    setComputing(true);
    setMetainfo(null);
    try {
      const built = await buildTorrentAsync({
        name: modelId || title || files[0].name,
        files: files.map((f) => ({ path: f.name, length: f.size })),
        pieceLength: PIECE_LENGTH,
        urlList: webSeeds.length > 0 ? webSeeds : undefined,
        comment: `OpenWeights publish: ${modelId || title}`,
      });
      let magnet = built.magnet;
      try {
        magnet = createMagnet({
          infoHashHex: built.infoHashHex,
          name: modelId || title || files[0].name,
          trackers: trackers.length > 0 ? trackers : undefined,
          webSeeds: webSeeds.length > 0 ? webSeeds : undefined,
          length: files.reduce((n, f) => n + f.size, 0),
        });
      } catch {
        /* keep the tracker-less magnet */
      }
      setMetainfo({
        infoHashHex: built.infoHashHex,
        magnet,
        torrentBytes: built.metainfo,
      });
    } catch (err) {
      setHashError(err instanceof Error ? err.message : String(err));
    } finally {
      setComputing(false);
    }
  };

  const publishInput = useMemo(
    () => ({
      title: title || modelId || "untitled",
      modelId: modelId || "unknown/unknown",
      infoHashHex: metainfo?.infoHashHex ?? "",
      type: itemType,
      formats: formats.length > 0 ? formats : undefined,
      totalSize: totalSize > 0 ? totalSize : undefined,
      trackers: trackers.length > 0 ? trackers : undefined,
      revision: revision.trim() || undefined,
      upstream: upstream.trim() || undefined,
      license,
      architecture: itemType === "model" ? architecture || undefined : undefined,
      quantization: itemType === "model" ? quantization || undefined : undefined,
      params: itemType === "model" ? params || undefined : undefined,
      files: hashed.map((h) => ({ name: h.name, size: h.size, sha256: h.sha256 })),
      webSeeds: webSeeds.length > 0 ? webSeeds : undefined,
      description,
    }),
    [title, modelId, metainfo, itemType, formats, totalSize, trackers, revision, upstream, license, architecture, quantization, params, hashed, webSeeds, description],
  );

  const canPublish =
    metainfo !== null &&
    /^[0-9a-z/_-]+\/[0-9a-z._-]+$/i.test(publishInput.modelId) &&
    publishInput.files.length > 0;

  const signAndPublish = async () => {
    if (!canPublish) return;
    setPublishing(true);
    setPublishError(null);
    setPublishLog([]);
    try {
      const tags = buildModelTags(publishInput);
      const template = buildEventTemplate(tags, description);

      let signed: Event;
      if (isNip07Available()) {
        signed = await signWithNip07(template);
        setPublishLog((l) => [...l, "signed via NIP-07 extension (key never left the extension)"]);
      } else {
        const { secretKey } = loadOrCreateLocalKey();
        signed = finalizeWithLocalKey(template, secretKey);
        setPublishLog((l) => [
          ...l,
          "signed with the local nsec stored in localStorage — back it up, it never leaves this browser",
        ]);
      }
      setSignedEvent(signed);

      const relays = loadRelays();
      const pool = new RelayPool(relays, { timeoutMs: 5000 });
      setPublishLog((l) => [...l, `connecting to ${relays.length} relay(s): ${relays.join(", ")}`]);
      try {
        await pool.connect();
      } catch {
        setPublishLog((l) => [...l, "warning: some relays did not connect"]);
      }
      if (pool.connectedRelays.length === 0) {
        throw new Error("no relay reachable — add one in Settings");
      }
      setPublishLog((l) => [...l, `publishing to ${pool.connectedRelays.length} connected relay(s)...`]);
      const result = await pool.publish(signed);
      pool.close();
      if (result.accepted) {
        setPublishLog((l) => [
          ...l,
          `accepted by: ${result.acceptedBy.join(", ")}`,
          ...(result.rejectedBy.length
            ? [`rejected by: ${result.rejectedBy.join(", ")}`]
            : []),
        ]);
      } else {
        setPublishLog((l) => [...l, "no relay accepted the event (rejected or timed out)"]);
      }
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishing(false);
    }
  };

  // Poll for NIP-07 injection (extensions add window.nostr after load).
  useEffect(() => {
    if (nip07) return;
    const t = setInterval(() => {
      if (isNip07Available()) {
        setPublishLog((l) => (l.includes("NIP-07 detected") ? l : [...l, "NIP-07 detected"]));
      }
    }, 2000);
    return () => clearInterval(t);
  }, [nip07]);

  const downloadTorrent = () => {
    if (!metainfo) return;
    const blob = new Blob([metainfo.torrentBytes as BlobPart], {
      type: "application/x-bittorrent",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(modelId || title || "model").replace(/[^\w.-]+/g, "_")}.torrent`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="mx-auto max-w-5xl px-6 py-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Publish a model or dataset</h1>
        <p className="text-sm text-ink-dim mt-1">
          Hash your files locally, build the BEP-3 metainfo + v1 infohash in your
          browser, sign a kind-2003 event, and publish it to the relay pool.
        </p>
      </div>

      {!nip07 && (
        <Card className="p-4 text-sm border-warn/40 text-warn">
          No NIP-07 extension detected — a signing key will be generated and kept
          in this browser's localStorage. It never leaves your device, but anyone
          with access to this browser profile can sign as you. Export it in
          Settings.
        </Card>
      )}

      {/* Step 1: source files */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">1 · Source files</h2>
        <input
          type="file"
          multiple
          onChange={(e) => onFiles(e.target.files)}
          className="block w-full text-sm text-ink-dim file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-semibold file:text-bg hover:file:bg-cyan-300"
        />
        {hashing && (
          <p className="font-mono text-xs text-ink-dim">
            hashing {hashed.length}/{files.length} files (WebCrypto SHA-256)...
          </p>
        )}
        {hashError && <p className="text-xs text-danger font-mono">{hashError}</p>}
        {hashed.length > 0 && (
          <table className="w-full text-left text-xs">
            <thead className="text-ink-faint">
              <tr>
                <th className="py-1 pr-3 font-medium">file</th>
                <th className="py-1 pr-3 font-medium">size</th>
                <th className="py-1 font-medium">sha256</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {hashed.map((h) => (
                <tr key={h.name} className="border-t border-edge">
                  <td className="py-1.5 pr-3">{h.name}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{humanSize(h.size)}</td>
                  <td className="py-1.5 break-all text-secondary">{h.sha256}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* Step 2: metadata */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-sm font-semibold">2 · Metadata</h2>
          <Segmented<ModelType>
            value={itemType}
            onChange={setItemType}
            options={[
              { value: "model", label: "Model" },
              { value: "dataset", label: "Dataset" },
            ]}
          />
        </div>
        {hashed.length > 0 && (
          <p className="font-mono text-[11px] text-ink-faint">
            type={itemType} · formats={formats.join(", ") || "—"} · size={humanSize(totalSize)}
          </p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs text-ink-dim space-y-1">
            title
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="text-xs text-ink-dim space-y-1">
            {itemType === "dataset" ? "dataset id (org/name)" : "model id (org/model)"}
            <MonoInput
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              placeholder="meta-llama/Llama-3-70B"
            />
          </label>
          <label className="text-xs text-ink-dim space-y-1">
            license
            <select
              className={inputClass}
              value={license}
              onChange={(e) => setLicense(e.target.value)}
            >
              {["MIT", "Apache-2.0", "Llama Community", "Other"].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          {itemType === "model" && (
            <>
          <label className="text-xs text-ink-dim space-y-1">
            architecture
            <input
              className={inputClass}
              value={architecture}
              onChange={(e) => setArchitecture(e.target.value)}
            />
          </label>
          <label className="text-xs text-ink-dim space-y-1">
            quantization
            <input
              className={inputClass}
              value={quantization}
              onChange={(e) => setQuantization(e.target.value)}
            />
          </label>
          <label className="text-xs text-ink-dim space-y-1">
            parameter count
            <input
              className={inputClass}
              value={params}
              onChange={(e) => setParams(e.target.value)}
              placeholder="70B"
            />
          </label>
            </>
          )}
        </div>
        <label className="block text-xs text-ink-dim space-y-1">
          webseed URLs (BEP-19, one per line, optional)
          <textarea
            className={`${inputClass} font-mono text-xs`}
            rows={2}
            value={webSeedsText}
            onChange={(e) => setWebSeedsText(e.target.value)}
            placeholder="https://mirror.example.com/model.gguf"
          />
        </label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs text-ink-dim space-y-1">
            upstream revision (optional, e.g. HF commit sha)
            <MonoInput value={revision} onChange={(e) => setRevision(e.target.value)} placeholder="a1b2c3d…" />
          </label>
          <label className="text-xs text-ink-dim space-y-1">
            upstream URL (optional)
            <MonoInput
              value={upstream}
              onChange={(e) => setUpstream(e.target.value)}
              placeholder="https://huggingface.co/org/name"
            />
          </label>
        </div>
        <label className="block text-xs text-ink-dim space-y-1">
          trackers (one per line; defaults pre-filled — trackers see announcing IPs)
          <textarea
            className={`${inputClass} font-mono text-xs`}
            rows={3}
            value={trackersText}
            onChange={(e) => setTrackersText(e.target.value)}
          />
        </label>
        <label className="block text-xs text-ink-dim space-y-1">
          description
          <textarea
            className={inputClass}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
      </Card>

      {/* Step 3: metainfo / infohash / magnet */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold">3 · Metainfo &amp; magnet</h2>
        <Button
          variant="secondary"
          disabled={files.length === 0 || computing}
          onClick={computeTorrent}
        >
          {computing ? "computing infohash..." : "Compute BEP-3 metainfo + infohash"}
        </Button>
        {metainfo && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-faint font-mono">v1 infohash</span>
              <MonoInput readOnly value={metainfo.infoHashHex} className="max-w-sm" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-faint font-mono">magnet</span>
              <MonoInput readOnly value={metainfo.magnet} className="flex-1 text-[11px]" />
            </div>
            <Button variant="ghost" onClick={downloadTorrent}>
              Download .torrent
            </Button>
          </div>
        )}
      </Card>

      {/* Step 4: sign & publish */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">4 · Sign &amp; publish</h2>
          <Badge tone={isNip07Available() ? "verified" : "unverified"}>
            {isNip07Available() ? "NIP-07 extension" : "local nsec (localStorage)"}
          </Badge>
        </div>
        <Button disabled={!canPublish || publishing} onClick={signAndPublish}>
          {publishing ? "signing + publishing..." : "Sign & publish kind-2003"}
        </Button>
        {!canPublish && (
          <p className="text-xs text-ink-faint">
            {files.length === 0
              ? "pick files first"
              : !metainfo
                ? "compute the metainfo first"
                : "model id must look like org/model"}
          </p>
        )}
        {publishError && (
          <p className="text-xs text-danger font-mono">{publishError}</p>
        )}
        {publishLog.length > 0 && (
          <ul className="font-mono text-xs text-ink-dim space-y-1">
            {publishLog.map((l, i) => (
              <li key={i}>› {l}</li>
            ))}
          </ul>
        )}
        {signedEvent && (
          <div>
            <p className="text-xs text-ink-faint font-mono mb-1">signed event JSON</p>
            <pre className="rounded-lg border border-edge bg-bg p-3 text-[11px] font-mono text-ink-dim overflow-x-auto max-h-72">
              {JSON.stringify(signedEvent, null, 2)}
            </pre>
          </div>
        )}
      </Card>
    </main>
  );
}