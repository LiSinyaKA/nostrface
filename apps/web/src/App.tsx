/** App shell: React Router routes + shared TopNavBar (design-spec.md). */
import { Route, Routes } from "react-router-dom";
import TopNavBar from "./components/TopNavBar";
import Discover from "./pages/Discover";
import Search from "./pages/Search";
import ModelDetail from "./pages/ModelDetail";
import Publish from "./pages/Publish";
import Settings from "./pages/Settings";
import Swarm from "./pages/Swarm";

export default function App() {
  return (
    <div className="min-h-screen bg-bg text-ink font-sans">
      <TopNavBar />
      <Routes>
        <Route path="/" element={<Discover />} />
        <Route path="/search" element={<Search />} />
        <Route path="/model/:infohash" element={<ModelDetail />} />
        <Route path="/swarm" element={<Swarm />} />
        <Route path="/publish" element={<Publish />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Discover />} />
      </Routes>
    </div>
  );
}