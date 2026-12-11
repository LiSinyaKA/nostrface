/**
 * E2E smoke test (no external network): start the local relay, publish a
 * signed kind-2003 model event through the RelayPool, query it back, and
 * verify the parsed structure — the core user story of PRD §10 minus the
 * BitTorrent transport itself.
 */

import { generateSecretKey } from "nostr-tools";
import { createModelEvent, parseModelEvent, RelayPool } from "@openweights/core";
import { startRelay } from "@openweights/relay";

async function main(): Promise<void> {
  const relay = await startRelay(0);
  const pool = new RelayPool([relay.url], { timeoutMs: 5000 });
  await pool.connect();

  const secretKey = generateSecretKey();
  const event = createModelEvent(
    {
      title: "e2e-model-7b-q4",
      modelId: "e2e/org",
      infoHashHex: "d".repeat(40),
      license: "mit",
      quantization: "Q4_K_M",
      params: "7B",
      files: [{ name: "model.bin", size: 1234, sha256: "e".repeat(64) }],
      webSeeds: ["http://seed.local/model.bin"],
      categories: ["language-model"],
    },
    secretKey,
  );

  const publishResult = await pool.publish(event);
  const found = await pool.query({ kinds: [2003] });
  const parsed = found.map(parseModelEvent).filter((p): p is NonNullable<typeof p> => p !== null);

  pool.close();
  await relay.close();

  const report = {
    ok:
      publishResult.accepted &&
      parsed.length >= 1 &&
      parsed.some((p) => p.event.id === event.id) &&
      parsed.some((p) => p.modelId === "e2e/org" && p.infoHashHex === "d".repeat(40)),
    relayAccepted: publishResult.accepted,
    relayUrl: relay.url,
    eventsFound: found.length,
    parsedModelEvents: parsed.length,
    relayStoredEvents: relay.eventCount(),
  };
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (!report.ok) process.exitCode = 1;
}

main().catch((err) => {
  process.stderr.write(String(err?.message ?? err) + "\n");
  process.exitCode = 1;
});