/**
 * HeroSwarmBackdrop — Pure-SVG + CSS decentralized Nostr relay & BitTorrent swarm topology.
 * Frames the left and right flanks with architectural circuit nodes while keeping a clean
 * radial spotlight behind the hero headline and terminal widget for maximum legibility
 * in both dark and light themes. Zero external assets; respects prefers-reduced-motion.
 */
export default function HeroSwarmBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden"
    >
      {/* Subtle architectural phosphor atmosphere */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 68% 58% at 50% 42%, color-mix(in srgb, var(--ow-primary) 9%, transparent), transparent 72%)",
        }}
      />

      {/* Decentralized Relay & Swarm Mesh SVG (left & right flanks) */}
      <svg
        viewBox="0 0 1280 520"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full text-primary"
      >
        <defs>
          <radialGradient id="nf-edge-mask-grad" cx="50%" cy="46%" r="54%">
            <stop offset="0%" stopColor="black" />
            <stop offset="46%" stopColor="black" />
            <stop offset="74%" stopColor="white" stopOpacity="0.85" />
            <stop offset="100%" stopColor="white" stopOpacity="0.18" />
          </radialGradient>
          <mask id="nf-flank-mask">
            <rect width="1280" height="520" fill="url(#nf-edge-mask-grad)" />
          </mask>
        </defs>

        <g mask="url(#nf-flank-mask)">
          {/* Left Flank: Nostr Relay Mesh (signed kind:2003 broadcast) */}
          <g stroke="currentColor" strokeWidth="1" fill="none" opacity="0.28">
            <path d="M -20 96 L 112 96 L 176 164 L 288 164" />
            <path d="M 48 258 L 154 258 L 222 192 L 324 192" />
            <path d="M -10 388 L 128 388 L 194 318 L 296 318" />
            <path d="M 112 96 L 112 258" strokeDasharray="3 5" />
            <path d="M 176 164 L 194 318" strokeDasharray="3 5" />
            <path d="M 128 388 L 154 258" />
            <path d="M 222 192 L 264 96 L 348 96" strokeDasharray="2 6" />
          </g>

          {/* Animated data packets along left relay links */}
          <g stroke="currentColor" strokeWidth="1.5" fill="none" opacity="0.65">
            <path
              d="M -20 96 L 112 96 L 176 164 L 288 164"
              strokeDasharray="16 260"
              className="ow-wire-flow"
            />
            <path
              d="M -10 388 L 128 388 L 194 318 L 296 318"
              strokeDasharray="14 290"
              className="ow-wire-flow-slow"
            />
          </g>

          {/* Left nodes & crisp mono protocol tags */}
          <g fill="var(--ow-panel)" stroke="currentColor" strokeWidth="1.1" opacity="0.55">
            <rect x="106" y="90" width="12" height="12" rx="2" />
            <rect x="170" y="158" width="12" height="12" rx="2" />
            <rect x="148" y="252" width="12" height="12" rx="2" />
            <rect x="188" y="312" width="12" height="12" rx="2" />
            <rect x="122" y="382" width="12" height="12" rx="2" />
            <rect x="258" y="90" width="10" height="10" rx="2" />
          </g>
          <g fill="currentColor" opacity="0.7">
            <rect x="109.5" y="93.5" width="5" height="5" rx="0.5" />
            <rect x="173.5" y="161.5" width="5" height="5" rx="0.5" />
            <rect x="191.5" y="315.5" width="5" height="5" rx="0.5" />
          </g>
          <g
            fill="currentColor"
            opacity="0.48"
            fontFamily="var(--font-mono)"
            fontSize="10"
            letterSpacing="0.06em"
          >
            <text x="64" y="78">RELAY.01</text>
            <text x="190" y="152">KIND:2003</text>
            <text x="46" y="244">SCHNORR</text>
            <text x="146" y="408">NPUB // SIG</text>
          </g>

          {/* Right Flank: BitTorrent v1+v2 Swarm & Merkle Blocks */}
          <g stroke="currentColor" strokeWidth="1" fill="none" opacity="0.28">
            <path d="M 1300 108 L 1168 108 L 1098 176 L 988 176" />
            <path d="M 1244 268 L 1126 268 L 1062 204 L 958 204" />
            <path d="M 1296 396 L 1152 396 L 1084 328 L 984 328" />
            <path d="M 1168 108 L 1126 268" strokeDasharray="3 5" />
            <path d="M 1098 176 L 1084 328" strokeDasharray="3 5" />
            <path d="M 1152 396 L 1126 268" />
            <path d="M 1062 204 L 1018 108 L 932 108" strokeDasharray="2 6" />
          </g>

          {/* Animated piece packets along right swarm links */}
          <g stroke="currentColor" strokeWidth="1.5" fill="none" opacity="0.65">
            <path
              d="M 1300 108 L 1168 108 L 1098 176 L 988 176"
              strokeDasharray="16 270"
              className="ow-wire-flow-rev"
            />
            <path
              d="M 1244 268 L 1126 268 L 1062 204 L 958 204"
              strokeDasharray="12 240"
              className="ow-wire-flow-slow"
            />
          </g>

          {/* Right nodes (pixelated Merkle piece clusters) */}
          <g fill="var(--ow-panel)" stroke="currentColor" strokeWidth="1.1" opacity="0.55">
            <rect x="1162" y="102" width="12" height="12" rx="2" />
            <rect x="1092" y="170" width="12" height="12" rx="2" />
            <rect x="1120" y="262" width="12" height="12" rx="2" />
            <rect x="1078" y="322" width="12" height="12" rx="2" />
            <rect x="1146" y="390" width="12" height="12" rx="2" />
            <rect x="1012" y="102" width="10" height="10" rx="2" />
          </g>
          <g fill="currentColor" opacity="0.7">
            <rect x="1165.5" y="105.5" width="5" height="5" rx="0.5" />
            <rect x="1123.5" y="265.5" width="5" height="5" rx="0.5" />
            <rect x="1081.5" y="325.5" width="5" height="5" rx="0.5" />
          </g>

          {/* Decorative mini pixel piece blocks on right flank */}
          <g fill="currentColor" opacity="0.32">
            <rect x="1174" y="218" width="5" height="10" />
            <rect x="1181" y="218" width="5" height="10" />
            <rect x="1188" y="218" width="5" height="10" />
            <rect x="1195" y="218" width="5" height="10" opacity="0.45" />
            <rect x="1202" y="218" width="5" height="10" opacity="0.25" />
          </g>
          <g
            fill="currentColor"
            opacity="0.48"
            fontFamily="var(--font-mono)"
            fontSize="10"
            letterSpacing="0.06em"
          >
            <text x="1142" y="88">BEP-52 V2</text>
            <text x="1032" y="162">SHA-256</text>
            <text x="1144" y="286">SEEDER // P2P</text>
            <text x="1062" y="416">WEBSEED</text>
          </g>
        </g>
      </svg>

      {/* Clean center reading spotlight: clears grid lines directly behind hero text */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 52% 66% at 50% 42%, var(--ow-bg) 48%, transparent 100%)",
        }}
      />
    </div>
  );
}
