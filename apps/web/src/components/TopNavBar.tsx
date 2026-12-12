/** Shared TopNavBar (design-spec.md): brand, kind:2003 badge, nav, identity. */
import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { isNip07Available, loadOrCreateLocalKey } from "@openweights/core";
import { truncPubkey } from "../lib/format";

export default function TopNavBar() {
  const [identity, setIdentity] = useState<string | null>(null);
  const [nip07, setNip07] = useState(false);

  useEffect(() => {
    // NIP-07 extensions inject window.nostr asynchronously.
    let cancelled = false;
    const poll = setInterval(() => {
      const has = isNip07Available();
      setNip07(has);
      if (!has && !cancelled) {
        try {
          const { pubkey } = loadOrCreateLocalKey();
          if (!cancelled) setIdentity(pubkey);
        } catch {
          /* localStorage unavailable */
        }
      }
    }, 1000);
    (async () => {
      if (isNip07Available()) {
        try {
          const pk = await (globalThis as any).nostr.getPublicKey();
          if (!cancelled) setIdentity(pk);
        } catch {
          /* user rejected */
        }
      }
    })();
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, []);

  const navCls = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
      isActive ? "bg-edge text-primary" : "text-ink-dim hover:text-ink"
    }`;

  return (
    <header className="sticky top-0 z-20 border-b border-edge bg-bg/95 backdrop-blur px-6 py-3 flex items-center gap-6">
      <Link to="/" className="flex items-baseline gap-2">
        <span className="font-display text-xl font-bold text-primary">
          OpenWeights
        </span>
        <span className="rounded bg-edge px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
          kind:2003
        </span>
      </Link>
      <nav className="flex items-center gap-1">
        <NavLink to="/" end className={navCls}>
          Discover
        </NavLink>
        <NavLink to="/search" className={navCls}>
          Search
        </NavLink>
        <NavLink to="/swarm" className={navCls}>
          Swarm
        </NavLink>
        <NavLink to="/publish" className={navCls}>
          Publish
        </NavLink>
        <NavLink to="/settings" className={navCls}>
          Settings
        </NavLink>
      </nav>
      <div className="ml-auto flex items-center gap-2 font-mono text-xs text-ink-dim">
        {nip07 && (
          <span className="rounded bg-secondary/15 px-2 py-1 text-secondary">
            NIP-07
          </span>
        )}
        {identity && (
          <span title={identity}>{truncPubkey(identity)}</span>
        )}
      </div>
    </header>
  );
}