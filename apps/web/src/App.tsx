/** App shell: React Router routes + shared TopNavBar + terminal grid background. */
import { Route, Routes } from "react-router-dom";
import TopNavBar from "./components/TopNavBar";
import Discover from "./pages/Discover";
import Search from "./pages/Search";
import ModelDetail from "./pages/ModelDetail";
import Publish from "./pages/Publish";
import Settings from "./pages/Settings";
import Swarm from "./pages/Swarm";
import Cli from "./pages/Cli";

export default function App() {
  return (
    <div className="min-h-screen bg-grid-terminal text-ink font-sans flex flex-col">
      <TopNavBar />
      <div className="flex-1">
        <Routes>
          <Route path="/" element={<Discover />} />
          <Route path="/search" element={<Search />} />
          <Route path="/model/:infohash" element={<ModelDetail />} />
          <Route path="/swarm" element={<Swarm />} />
          <Route path="/publish" element={<Publish />} />
          <Route path="/cli" element={<Cli />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Discover />} />
        </Routes>
      </div>
      <footer className="border-t border-edge bg-panel/80 mt-12">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-4 flex items-center justify-between flex-wrap gap-3 font-mono text-[11px] text-ink-faint">
          <span>NOSTRFACE.CO // UNCENSORABLE OPEN-WEIGHT AI ARCHIVE · BITTORRENT V1+V2 + NOSTR</span>
          <span>ZERO CENTRAL STORAGE · ZERO TELEMETRY · MIRRORABLE BY ANYONE</span>
        </div>
      </footer>
    </div>
  );
}
