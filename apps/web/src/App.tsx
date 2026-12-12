/** App shell: React Router routes + shared TopNavBar + terminal grid background. */
import { Link, Route, Routes } from "react-router-dom";
import TopNavBar from "./components/TopNavBar";
import NostrFaceLogo from "./components/NostrFaceLogo";
import Home from "./pages/Home";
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
          <Route path="/" element={<Home />} />
          <Route path="/discover" element={<Discover />} />
          <Route path="/search" element={<Search />} />
          <Route path="/model/:infohash" element={<ModelDetail />} />
          <Route path="/swarm" element={<Swarm />} />
          <Route path="/publish" element={<Publish />} />
          <Route path="/cli" element={<Cli />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </div>
      <footer className="border-t border-edge bg-panel/80 mt-12">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-5 flex items-center justify-between flex-wrap gap-4 font-mono text-[11px] text-ink-faint">
          <div className="flex items-center gap-2.5">
            <NostrFaceLogo size={20} />
            <span className="font-semibold text-ink">nostrface.co</span>
            <span>· MIT Licensed · Zero central model binaries · Zero telemetry</span>
          </div>
          <nav aria-label="Footer" className="flex items-center gap-4 flex-wrap">
            <Link to="/discover" className="hover:text-primary transition-colors">
              Discover
            </Link>
            <Link to="/search" className="hover:text-primary transition-colors">
              Search
            </Link>
            <Link to="/swarm" className="hover:text-primary transition-colors">
              Swarm
            </Link>
            <Link to="/cli" className="hover:text-primary transition-colors">
              CLI / Node
            </Link>
            <Link to="/publish" className="hover:text-primary transition-colors">
              Publish
            </Link>
            <Link to="/settings" className="hover:text-primary transition-colors">
              Relays &amp; Keys
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
