import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // No test may touch public trackers/DHT: the BitTorrent engine is off
    // unless a test opts in (vi.stubEnv("OW_ENGINE", "webtorrent")) with a
    // local tracker and DHT disabled.
    env: { OW_ENGINE: "none" },
  },
});
