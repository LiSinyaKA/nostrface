/**
 * Swarm3D (`/swarm/3d`) — Interactive WebGL 3D Orbital Swarm Explorer.
 *
 * Pure Three.js + OrbitControls (lazy-loaded in its own code-split chunk so the
 * main app bundle grows by 0 KB). Draws the top matching archives as interactive
 * glowing orbital nodes sized by log(bytes) and colored by swarm health, plus
 * the remaining catalog as a deep-space starfield. Clicking any node focuses the
 * camera and opens an in-app inspector with `nf pull` / `nf run` and direct
 * `/model/:infohash` navigation.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  List,
  Pause,
  Play,
  RotateCcw,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { HEALTH_THRESHOLDS, type ParsedModelEvent } from "@nostrface/core";
import { useModelFeed, useSwarmHealth } from "../lib/feed";
import { resolveHealth, type ModelHealth } from "../lib/health";
import { loadMutes } from "../lib/store";
import { downloadCommandFor, humanSize } from "../lib/format";
import { Badge, Chip, LoadingLine } from "../components/ui";
import { TypeBadge } from "../components/HealthBadge";

type HealthFilter = "all" | "immortal" | "vulnerable" | "endangered" | "webseed";
type FormatFilter = "all" | "gguf" | "safetensors" | "parquet" | "other";

interface SwarmNode {
  m: ParsedModelEvent;
  health: ModelHealth;
  bucket: Exclude<HealthFilter, "all">;
  position: THREE.Vector3;
  radius: number;
  orbitRadius: number;
  orbitSpeed: number;
  angle: number;
  yOffset: number;
}

const BUCKET_COLORS: Record<Exclude<HealthFilter, "all">, number> = {
  immortal: 0x22c55e,
  vulnerable: 0xf59e0b,
  endangered: 0xef4444,
  webseed: 0x38bdf8,
};

const BUCKET_HEX: Record<Exclude<HealthFilter, "all">, string> = {
  immortal: "#22c55e",
  vulnerable: "#f59e0b",
  endangered: "#ef4444",
  webseed: "#38bdf8",
};

const BUCKET_LABEL: Record<Exclude<HealthFilter, "all">, string> = {
  immortal: "Immortal",
  vulnerable: "Vulnerable",
  endangered: "Endangered",
  webseed: "WebSeed",
};

const MAX_INTERACTIVE_NODES = 120;

function classifyBucket(seeders: number): Exclude<HealthFilter, "all"> {
  if (seeders >= HEALTH_THRESHOLDS.immortal) return "immortal";
  if (seeders >= HEALTH_THRESHOLDS.vulnerable) return "vulnerable";
  if (seeders >= 1) return "endangered";
  return "webseed";
}

/** Deterministic 32-bit FNV-1a hash for stable orbital placement per infohash. */
function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function seededUnit(str: string, salt: number): number {
  return (hash32(`${str}:${salt}`) % 100_000) / 100_000;
}

function matchesFormat(m: ParsedModelEvent, fmt: FormatFilter): boolean {
  if (fmt === "all") return true;
  if (fmt === "other") {
    return (
      m.formats.length === 0 ||
      m.formats.every((f) => f !== "gguf" && f !== "safetensors" && f !== "parquet")
    );
  }
  return m.formats.includes(fmt);
}

/** Create a soft radial glow texture for node sprites (zero external image assets). */
function createGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.22, "rgba(255,255,255,0.75)");
    grad.addColorStop(0.55, "rgba(255,255,255,0.16)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function supportsWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    return false;
  }
}

export default function Swarm3D() {
  const { models, status } = useModelFeed();
  const { index } = useSwarmHealth();
  const [mutes] = useState<string[]>(() => loadMutes());

  const [query, setQuery] = useState("");
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("all");
  const [formatFilter, setFormatFilter] = useState<FormatFilter>("all");
  const [autoOrbit, setAutoOrbit] = useState(() => {
    if (typeof window === "undefined") return true;
    return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  });
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{
    node: SwarmNode;
    x: number;
    y: number;
  } | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : false,
  );
  const [copied, setCopied] = useState<string | null>(null);
  const [webglOk] = useState<boolean>(() => (typeof window !== "undefined" ? supportsWebGL() : true));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const focusTargetRef = useRef<THREE.Vector3 | null>(null);
  const nodePositionsRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const autoOrbitRef = useRef(autoOrbit);
  autoOrbitRef.current = autoOrbit;
  const selectedHashRef = useRef(selectedHash);
  selectedHashRef.current = selectedHash;

  // Deduplicated catalog rows sorted by seeders desc, then size desc
  const allRows = useMemo(() => {
    const muteSet = new Set(mutes);
    const seen = new Set<string>();
    const out: { m: ParsedModelEvent; health: ModelHealth; bucket: Exclude<HealthFilter, "all"> }[] = [];
    for (const m of models) {
      if (muteSet.has(m.event.pubkey)) continue;
      const h = m.infoHashHex.toLowerCase();
      if (seen.has(h)) continue;
      seen.add(h);
      const health = resolveHealth(m, index);
      out.push({ m, health, bucket: classifyBucket(health.seeders) });
    }
    out.sort(
      (a, b) =>
        b.health.seeders - a.health.seeders ||
        b.health.leechers - a.health.leechers ||
        b.m.totalSize - a.m.totalSize,
    );
    return out;
  }, [models, index, mutes]);

  const counts = useMemo(() => {
    const c = { immortal: 0, vulnerable: 0, endangered: 0, webseed: 0, bytes: 0, seeders: 0, leechers: 0 };
    for (const r of allRows) {
      c[r.bucket] += 1;
      c.bytes += r.m.totalSize;
      c.seeders += r.health.seeders;
      c.leechers += r.health.leechers;
    }
    return c;
  }, [allRows]);

  // Filtered rows
  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((r) => {
      if (healthFilter !== "all" && r.bucket !== healthFilter) return false;
      if (!matchesFormat(r.m, formatFilter)) return false;
      if (q) {
        const hay = `${r.m.title} ${r.m.modelId} ${r.m.infoHashHex} ${r.m.architecture ?? ""} ${r.m.quantization ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, query, healthFilter, formatFilter]);

  // Deterministic 3D coordinates for top interactive nodes
  const nodes: SwarmNode[] = useMemo(() => {
    return filteredRows.slice(0, MAX_INTERACTIVE_NODES).map((r, idx) => {
      const h = r.m.infoHashHex.toLowerCase();
      const u1 = seededUnit(h, 1);
      const u2 = seededUnit(h, 2);
      const u3 = seededUnit(h, 3);

      // Concentric orbital bands by swarm health
      const [rMin, rMax] =
        r.bucket === "immortal"
          ? [6.5, 13.5]
          : r.bucket === "vulnerable"
            ? [14.5, 22.5]
            : r.bucket === "endangered"
              ? [23.5, 33]
              : [34.5, 44.5];

      const orbitRadius = rMin + u1 * (rMax - rMin);
      const angle = (idx * 2.399963229728653 + u2 * Math.PI * 2) % (Math.PI * 2); // golden angle spread
      const tilt = r.bucket === "immortal" ? 2.6 : r.bucket === "vulnerable" ? 4.4 : 6.5;
      const yOffset = (u3 - 0.5) * 2 * tilt;

      // Logarithmic node radius by archive bytes (100 MB -> 0.28, 700 GB -> 1.05)
      const gb = Math.max(0.05, r.m.totalSize / 1e9);
      const sizeFactor = Math.min(1, Math.max(0, Math.log10(gb + 1) / 3.0));
      const seederBoost = Math.min(0.24, Math.log10(r.health.seeders + 1) * 0.12);
      const radius = 0.26 + sizeFactor * 0.62 + seederBoost;

      const orbitSpeed = (0.015 + (1 - orbitRadius / 50) * 0.035) * (u2 > 0.5 ? 1 : -1);

      const position = new THREE.Vector3(
        Math.cos(angle) * orbitRadius,
        yOffset,
        Math.sin(angle) * orbitRadius,
      );

      return {
        ...r,
        position,
        radius,
        orbitRadius,
        orbitSpeed,
        angle,
        yOffset,
      };
    });
  }, [filteredRows]);

  const selectedNode = useMemo(
    () => (selectedHash ? nodes.find((n) => n.m.infoHashHex.toLowerCase() === selectedHash) ?? null : null),
    [nodes, selectedHash],
  );

  // Build & animate Three.js WebGL scene
  useEffect(() => {
    if (!webglOk || !containerRef.current) return;
    const container = containerRef.current;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050807);
    scene.fog = new THREE.FogExp2(0x050807, 0.0085);

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 320);
    camera.position.set(0, 22, 46);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 6;
    controls.maxDistance = 120;
    controls.autoRotate = autoOrbitRef.current;
    controls.autoRotateSpeed = 0.45;
    controlsRef.current = controls;

    // Lighting
    scene.add(new THREE.AmbientLight(0xd8f5e6, 0.65));
    const coreLight = new THREE.PointLight(0x22c55e, 3.2, 85, 1.5);
    scene.add(coreLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.7);
    rimLight.position.set(30, 40, 25);
    scene.add(rimLight);

    const glowTexture = createGlowTexture();
    const disposables: { dispose: () => void }[] = [glowTexture];

    // Central Nostr Relay Mesh Core
    const coreGeo = new THREE.IcosahedronGeometry(2.1, 1);
    const coreWireMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      wireframe: true,
      transparent: true,
      opacity: 0.48,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreWireMat);
    scene.add(coreMesh);

    const innerGeo = new THREE.IcosahedronGeometry(1.15, 2);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.78,
    });
    const innerCore = new THREE.Mesh(innerGeo, innerMat);
    scene.add(innerCore);

    const coreHaloMat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0x22c55e,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreHalo = new THREE.Sprite(coreHaloMat);
    coreHalo.scale.set(11, 11, 1);
    scene.add(coreHalo);
    disposables.push(coreGeo, coreWireMat, innerGeo, innerMat, coreHaloMat);

    // Concentric orbital guide rings
    const ringConfigs = [
      { r: 10, color: 0x22c55e, opacity: 0.22 },
      { r: 18.5, color: 0xf59e0b, opacity: 0.16 },
      { r: 28.5, color: 0xef4444, opacity: 0.13 },
      { r: 39.5, color: 0x38bdf8, opacity: 0.12 },
    ];
    for (const rc of ringConfigs) {
      const pts: THREE.Vector3[] = [];
      const segs = 96;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * rc.r, 0, Math.sin(a) * rc.r));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({
        color: rc.color,
        transparent: true,
        opacity: rc.opacity,
      });
      scene.add(new THREE.Line(g, m));
      disposables.push(g, m);
    }

    // Background deep-space starfield representing the full 1,250+ catalog halo
    const starCount = Math.max(400, allRows.length);
    const starPos = new Float32Array(starCount * 3);
    const starCols = new Float32Array(starCount * 3);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < starCount; i++) {
      const r = 46 + ((i * 7919) % 1000) / 1000 * 65;
      const theta = ((i * 2654435761) % 3600) * (Math.PI / 1800);
      const phi = Math.acos(2 * (((i * 1597334677) % 1000) / 1000) - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) * 0.55;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const row = allRows[i];
      tmpCol.setHex(row ? BUCKET_COLORS[row.bucket] : 0x38bdf8);
      starCols[i * 3] = tmpCol.r;
      starCols[i * 3 + 1] = tmpCol.g;
      starCols[i * 3 + 2] = tmpCol.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starCols, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.42,
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    scene.add(new THREE.Points(starGeo, starMat));
    disposables.push(starGeo, starMat);

    // Interactive archive nodes + filaments to core + orbiting seeder satellites
    const sphereGeo = new THREE.SphereGeometry(1, 20, 20);
    const satGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const satMat = new THREE.MeshBasicMaterial({ color: 0x86efac });
    disposables.push(sphereGeo, satGeo, satMat);

    interface MeshEntry {
      node: SwarmNode;
      group: THREE.Group;
      mesh: THREE.Mesh;
      halo: THREE.Sprite;
      satellites: { mesh: THREE.Mesh; radius: number; speed: number; phase: number }[];
    }

    const entries: MeshEntry[] = [];
    const pickableMeshes: THREE.Object3D[] = [];
    const filamentPositions = new Float32Array(nodes.length * 6);
    const filamentColors = new Float32Array(nodes.length * 6);
    let filamentCount = 0;

    for (const node of nodes) {
      const hex = BUCKET_COLORS[node.bucket];
      const group = new THREE.Group();
      group.position.copy(node.position);

      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: node.bucket === "immortal" ? 0.65 : 0.42,
        roughness: 0.35,
        metalness: 0.25,
      });
      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.scale.setScalar(node.radius);
      mesh.userData = { hash: node.m.infoHashHex.toLowerCase(), node };
      group.add(mesh);
      pickableMeshes.push(mesh);

      const haloMat = new THREE.SpriteMaterial({
        map: glowTexture,
        color: hex,
        transparent: true,
        opacity: node.bucket === "immortal" ? 0.55 : 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(node.radius * 4.4);
      group.add(halo);
      disposables.push(mat, haloMat);

      // Orbiting seeder satellites around Immortal swarms
      const satellites: MeshEntry["satellites"] = [];
      if (node.bucket === "immortal") {
        const satCount = Math.min(4, Math.max(2, Math.floor(Math.log2(node.health.seeders))));
        for (let s = 0; s < satCount; s++) {
          const sm = new THREE.Mesh(satGeo, satMat);
          group.add(sm);
          satellites.push({
            mesh: sm,
            radius: node.radius + 0.55 + s * 0.22,
            speed: 1.2 + s * 0.45,
            phase: (s / satCount) * Math.PI * 2,
          });
        }
      }

      scene.add(group);
      entries.push({ node, group, mesh, halo, satellites });

      // Filament to central relay core for active P2P swarms
      if (node.health.seeders > 0) {
        const base = filamentCount * 6;
        filamentPositions[base] = 0;
        filamentPositions[base + 1] = 0;
        filamentPositions[base + 2] = 0;
        filamentPositions[base + 3] = node.position.x;
        filamentPositions[base + 4] = node.position.y;
        filamentPositions[base + 5] = node.position.z;

        tmpCol.setHex(hex);
        filamentColors[base] = tmpCol.r * 0.4;
        filamentColors[base + 1] = tmpCol.g * 0.4;
        filamentColors[base + 2] = tmpCol.b * 0.4;
        filamentColors[base + 3] = tmpCol.r;
        filamentColors[base + 4] = tmpCol.g;
        filamentColors[base + 5] = tmpCol.b;
        filamentCount++;
      }
    }

    let filamentGeo: THREE.BufferGeometry | null = null;
    if (filamentCount > 0) {
      filamentGeo = new THREE.BufferGeometry();
      filamentGeo.setAttribute(
        "position",
        new THREE.BufferAttribute(filamentPositions.subarray(0, filamentCount * 6), 3),
      );
      filamentGeo.setAttribute(
        "color",
        new THREE.BufferAttribute(filamentColors.subarray(0, filamentCount * 6), 3),
      );
      const filamentMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
      });
      scene.add(new THREE.LineSegments(filamentGeo, filamentMat));
      disposables.push(filamentGeo, filamentMat);
    }

    // Selection reticle ring
    const reticleGeo = new THREE.RingGeometry(1.35, 1.52, 32);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const reticle = new THREE.Mesh(reticleGeo, reticleMat);
    reticle.visible = false;
    scene.add(reticle);
    disposables.push(reticleGeo, reticleMat);

    // Raycasting for hover & click
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickableMeshes, false);
      if (hits.length > 0) {
        const hitNode = hits[0].object.userData.node as SwarmNode;
        renderer.domElement.style.cursor = "pointer";
        setHovered({ node: hitNode, x: ev.clientX, y: ev.clientY });
      } else {
        renderer.domElement.style.cursor = "grab";
        setHovered(null);
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      downPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dx = ev.clientX - downPos.x;
      const dy = ev.clientY - downPos.y;
      if (dx * dx + dy * dy > 36) return; // drag orbit, not click
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickableMeshes, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const hitNode = hitObj.userData.node as SwarmNode;
        const hash = hitNode.m.infoHashHex.toLowerCase();
        setSelectedHash(hash);
        const worldPos = new THREE.Vector3();
        hitObj.getWorldPosition(worldPos);
        focusTargetRef.current = worldPos;
      }
    };

    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    // Animation loop
    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      coreMesh.rotation.y = t * 0.22;
      coreMesh.rotation.x = t * 0.11;
      const pulse = 1 + Math.sin(t * 2.1) * 0.06;
      innerCore.scale.setScalar(pulse);
      coreHalo.scale.set(11 * pulse, 11 * pulse, 1);

      let filIdx = 0;
      const filAttr = filamentGeo?.getAttribute("position") as THREE.BufferAttribute | undefined;
      const activeHash = selectedHashRef.current;
      let reticleMatched = false;

      for (const e of entries) {
        const a = e.node.angle + (autoOrbitRef.current ? t * e.node.orbitSpeed : 0);
        const x = Math.cos(a) * e.node.orbitRadius;
        const y = e.node.yOffset + Math.sin(t * 0.8 + e.node.angle) * 0.18;
        const z = Math.sin(a) * e.node.orbitRadius;
        e.group.position.set(x, y, z);

        const hashKey = e.node.m.infoHashHex.toLowerCase();
        let trackedPos = nodePositionsRef.current.get(hashKey);
        if (!trackedPos) {
          trackedPos = new THREE.Vector3();
          nodePositionsRef.current.set(hashKey, trackedPos);
        }
        trackedPos.set(x, y, z);

        for (const sat of e.satellites) {
          const sa = t * sat.speed + sat.phase;
          sat.mesh.position.set(
            Math.cos(sa) * sat.radius,
            Math.sin(sa * 0.7) * 0.35,
            Math.sin(sa) * sat.radius,
          );
        }

        if (e.node.health.seeders > 0 && filAttr) {
          filAttr.setXYZ(filIdx * 2 + 1, x, y, z);
          filIdx++;
        }

        if (activeHash && hashKey === activeHash) {
          reticleMatched = true;
          reticle.visible = true;
          reticle.position.set(x, y, z);
          reticle.scale.setScalar(e.node.radius);
          reticle.lookAt(camera.position);
        }
      }

      if (filAttr) filAttr.needsUpdate = true;
      if (!reticleMatched) reticle.visible = false;

      if (focusTargetRef.current) {
        controls.target.lerp(focusTargetRef.current, 0.08);
        if (controls.target.distanceTo(focusTargetRef.current) < 0.08) {
          focusTargetRef.current = null;
        }
      }

      controls.autoRotate = autoOrbitRef.current;
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, [webglOk, nodes, allRows]);

  const resetCamera = () => {
    setSelectedHash(null);
    focusTargetRef.current = new THREE.Vector3(0, 0, 0);
    if (cameraRef.current) {
      cameraRef.current.position.set(0, 22, 46);
    }
  };

  const focusNode = (node: SwarmNode) => {
    const h = node.m.infoHashHex.toLowerCase();
    setSelectedHash(h);
    const livePos = nodePositionsRef.current.get(h);
    focusTargetRef.current = (livePos ?? node.position).clone();
    if (window.innerWidth < 1024) setCatalogOpen(false);
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      /* denied */
    }
  };

  if (!webglOk) {
    return (
      <main className="mx-auto max-w-[760px] px-4 py-16 space-y-4">
        <div className="rounded border border-edge bg-panel p-6 space-y-3 font-mono text-xs">
          <div className="text-primary font-semibold uppercase tracking-widest">
            WEBGL UNAVAILABLE
          </div>
          <p className="text-ink-dim leading-relaxed">
            Your browser has WebGL disabled (standard in Tor Browser Safest mode). Use the full
            text/CSS Swarm dashboard instead — zero WebGL required.
          </p>
          <Link to="/swarm" className="inline-flex items-center gap-1.5 text-primary hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Swarm Dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="relative h-[calc(100dvh-56px)] min-h-[560px] w-full overflow-hidden bg-[#050807] text-ink select-none">
      {/* WebGL Canvas Container */}
      <div ref={containerRef} className="absolute inset-0 touch-none" />

      {/* Floating Top HUD */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2.5 p-3 sm:p-4">
        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <Link
              to="/swarm"
              className="inline-flex items-center gap-1.5 rounded border border-edge-strong bg-panel/85 backdrop-blur-md px-2.5 py-1.5 font-mono text-xs text-ink-dim hover:border-primary hover:text-primary transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Swarm
            </Link>
            <div className="rounded border border-edge bg-panel/85 backdrop-blur-md px-3 py-1.5">
              <div className="font-mono text-[9px] uppercase tracking-widest text-primary">
                NostrFace 3D Galaxy
              </div>
              <h1 className="font-display text-sm sm:text-base font-bold leading-tight text-ink">
                Live Swarm Topology
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 font-mono text-[11px] tabular-nums">
            <div className="rounded border border-edge bg-panel/85 backdrop-blur-md px-2.5 py-1.5">
              <span className="text-ink-faint mr-1.5">ARCHIVES</span>
              <span className="font-semibold text-ink">{allRows.length.toLocaleString()}</span>
            </div>
            <div className="rounded border border-edge bg-panel/85 backdrop-blur-md px-2.5 py-1.5">
              <span className="text-ink-faint mr-1.5">SIZE</span>
              <span className="font-semibold text-ink">{humanSize(counts.bytes)}</span>
            </div>
            <div className="rounded border border-edge bg-panel/85 backdrop-blur-md px-2.5 py-1.5">
              <span className="text-ink-faint mr-1.5">SEEDERS</span>
              <span className="font-semibold text-ok">{counts.seeders.toLocaleString()}</span>
            </div>
            <div className="hidden sm:block rounded border border-edge bg-panel/85 backdrop-blur-md px-2.5 py-1.5">
              <span className="text-ink-faint mr-1.5">LEECHERS</span>
              <span className="font-semibold text-warn">{counts.leechers.toLocaleString()}</span>
            </div>
          </div>
        </div>

        {/* Search + Health + Format Controls */}
        <div className="pointer-events-auto flex flex-col lg:flex-row gap-2">
          <label className="flex items-center gap-2 rounded border border-edge-strong bg-panel/85 backdrop-blur-md px-3 py-1.5 flex-1 max-w-md focus-within:border-primary">
            <Search className="w-3.5 h-3.5 text-ink-faint shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search model, org, quant, or infohash…"
              className="w-full bg-transparent font-mono text-xs text-ink placeholder:text-ink-faint focus:outline-none"
              aria-label="Filter 3D swarm nodes"
            />
          </label>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            {(
              [
                { id: "all", label: `All ${allRows.length}`, cls: "text-ink" },
                { id: "immortal", label: `Immortal ${counts.immortal}`, cls: "text-ok" },
                { id: "vulnerable", label: `Vulnerable ${counts.vulnerable}`, cls: "text-warn" },
                { id: "endangered", label: `Endangered ${counts.endangered}`, cls: "text-danger" },
                { id: "webseed", label: `WebSeed ${counts.webseed}`, cls: "text-info" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setHealthFilter(opt.id)}
                className={`rounded border px-2.5 py-1 transition-colors cursor-pointer backdrop-blur-md ${
                  healthFilter === opt.id
                    ? `border-primary bg-primary/15 ${opt.cls} font-semibold`
                    : `border-edge bg-panel/80 ${opt.cls} opacity-80 hover:opacity-100 hover:border-edge-strong`
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Format & Camera Controls */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          {(["all", "gguf", "safetensors", "parquet", "other"] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormatFilter(fmt)}
              className={`rounded border px-2 py-0.5 uppercase tracking-wider transition-colors cursor-pointer backdrop-blur-md ${
                formatFilter === fmt
                  ? "border-primary bg-primary/15 text-primary font-semibold"
                  : "border-edge bg-panel/80 text-ink-dim hover:border-edge-strong hover:text-ink"
              }`}
            >
              {fmt === "all" ? "Any format" : fmt}
            </button>
          ))}

          <span className="mx-1 text-edge-strong">|</span>

          <button
            type="button"
            onClick={() => setAutoOrbit((v) => !v)}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-0.5 transition-colors cursor-pointer backdrop-blur-md ${
              autoOrbit
                ? "border-primary/60 bg-primary/10 text-primary"
                : "border-edge bg-panel/80 text-ink-dim hover:text-ink"
            }`}
          >
            {autoOrbit ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            Orbit {autoOrbit ? "On" : "Off"}
          </button>

          <button
            type="button"
            onClick={resetCamera}
            className="inline-flex items-center gap-1 rounded border border-edge bg-panel/80 backdrop-blur-md px-2.5 py-0.5 text-ink-dim hover:border-edge-strong hover:text-ink transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Reset
          </button>

          <button
            type="button"
            onClick={() => setCatalogOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-0.5 transition-colors cursor-pointer backdrop-blur-md ${
              catalogOpen
                ? "border-primary bg-primary/15 text-primary"
                : "border-edge bg-panel/80 text-ink-dim hover:text-ink"
            }`}
          >
            <List className="w-3 h-3" aria-hidden="true" />
            Catalog ({filteredRows.length})
          </button>
        </div>
      </header>

      {/* Loading banner */}
      {status === "connecting" && allRows.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="rounded border border-edge bg-panel/90 px-4 py-3 backdrop-blur-md">
            <LoadingLine text="Mapping live NostrFace swarm topology…" />
          </div>
        </div>
      )}

      {/* Hover Tooltip */}
      {hovered && (
        <div
          className="pointer-events-none fixed z-30 rounded border border-edge-strong bg-panel/95 px-3 py-2 shadow-xl backdrop-blur-md max-w-xs"
          style={{
            left: Math.min(hovered.x + 14, window.innerWidth - 260),
            top: Math.max(hovered.y - 68, 70),
          }}
        >
          <div className="flex items-center gap-1.5 font-mono text-[10px]">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: BUCKET_HEX[hovered.node.bucket] }}
            />
            <span className="uppercase tracking-wider text-ink-faint">
              {BUCKET_LABEL[hovered.node.bucket]}
            </span>
            <span className="text-ink-faint">·</span>
            <span className="text-ok font-semibold">{hovered.node.health.seeders} S</span>
            <span className="text-warn">{hovered.node.health.leechers} L</span>
            <span className="text-ink-faint">· {humanSize(hovered.node.m.totalSize)}</span>
          </div>
          <div className="font-display text-xs font-bold text-ink truncate mt-0.5">
            {hovered.node.m.title}
          </div>
          <div className="font-mono text-[10px] text-ink-faint truncate">
            {hovered.node.m.modelId}
          </div>
        </div>
      )}

      {/* Selected Archive Inspector Card (Bottom Left) */}
      {selectedNode && (
        <aside className="absolute left-3 right-3 sm:right-auto bottom-3 sm:left-4 sm:bottom-4 z-20 sm:w-[400px] rounded border border-primary/50 bg-panel/95 p-4 shadow-2xl backdrop-blur-md space-y-3 select-text">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap mb-1">
                <TypeBadge type={selectedNode.m.type} />
                <Badge
                  tone={
                    selectedNode.bucket === "immortal"
                      ? "verified"
                      : selectedNode.bucket === "vulnerable"
                        ? "claimed"
                        : selectedNode.bucket === "endangered"
                          ? "danger"
                          : "info"
                  }
                >
                  {BUCKET_LABEL[selectedNode.bucket]}
                </Badge>
              </div>
              <h2 className="font-display text-base font-bold text-ink truncate">
                {selectedNode.m.title}
              </h2>
              <div className="font-mono text-[11px] text-ink-faint truncate">
                {selectedNode.m.modelId}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedHash(null)}
              className="rounded border border-edge bg-panel-subtle p-1 text-ink-dim hover:text-ink cursor-pointer"
              aria-label="Close inspector"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Chip>{humanSize(selectedNode.m.totalSize)}</Chip>
            <Chip tone="primary">{selectedNode.health.seeders} seeders</Chip>
            <Chip tone="warn">{selectedNode.health.leechers} leechers</Chip>
            {selectedNode.m.quantization && (
              <Chip tone="primary">{selectedNode.m.quantization}</Chip>
            )}
            {selectedNode.m.formats.map((f) => (
              <Chip key={f}>{f}</Chip>
            ))}
          </div>

          {/* Quick CLI commands */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => copyText("pull", downloadCommandFor(selectedNode.m, true))}
              className="w-full flex items-center justify-between gap-2 rounded border border-edge-strong bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] text-ink hover:border-primary transition-colors cursor-pointer text-left"
              title="Copy nf pull --seed command"
            >
              <span className="truncate">
                <span className="text-primary mr-1.5">$</span>
                {downloadCommandFor(selectedNode.m, true)}
              </span>
              {copied === "pull" ? (
                <Check className="w-3.5 h-3.5 text-ok shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-ink-faint shrink-0" />
              )}
            </button>

            {selectedNode.m.type !== "dataset" && (
              <button
                type="button"
                onClick={() =>
                  copyText(
                    "run",
                    `nf run ${selectedNode.m.modelId}${selectedNode.m.revision ? ` --revision ${selectedNode.m.revision}` : ""}`,
                  )
                }
                className="w-full flex items-center justify-between gap-2 rounded border border-edge bg-panel-subtle px-2.5 py-1.5 font-mono text-[11px] text-ink-dim hover:border-primary hover:text-ink transition-colors cursor-pointer text-left"
                title="Copy nf run command"
              >
                <span className="truncate inline-flex items-center gap-1.5">
                  <Terminal className="w-3 h-3 text-primary shrink-0" />
                  nf run {selectedNode.m.modelId}
                </span>
                {copied === "run" ? (
                  <Check className="w-3.5 h-3.5 text-ok shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-ink-faint shrink-0" />
                )}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <Link
              to={`/model/${selectedNode.m.infoHashHex}`}
              className="ow-btn-primary inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-on-primary hover:bg-primary-hover"
            >
              Open Model Page
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </Link>
            <span className="font-mono text-[10px] text-ink-faint">
              btih:{selectedNode.m.infoHashHex.slice(0, 10)}…
            </span>
          </div>
        </aside>
      )}

      {/* Collapsible Catalog Sidebar (Bottom Right) */}
      {catalogOpen && (
        <aside className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4 z-20 flex w-[min(calc(100%-1.5rem),21rem)] max-h-[55dvh] lg:max-h-[calc(100dvh-13rem)] flex-col overflow-hidden rounded border border-edge bg-panel/92 shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 border-b border-edge px-3.5 py-2.5">
            <div>
              <div className="font-display text-xs font-bold text-ink">
                Swarm Nodes ({nodes.length} drawn)
              </div>
              <div className="font-mono text-[10px] text-ink-faint">
                Top {MAX_INTERACTIVE_NODES} matching · {allRows.length} total in halo
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCatalogOpen(false)}
              className="rounded border border-edge bg-panel-subtle p-1 text-ink-dim hover:text-ink cursor-pointer"
              aria-label="Hide catalog sidebar"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <ul className="min-h-0 flex-1 overflow-y-auto divide-y divide-edge/60">
            {nodes.length === 0 ? (
              <li className="px-3.5 py-6 font-mono text-xs text-ink-faint text-center">
                No archives match that filter.
              </li>
            ) : (
              nodes.map((node) => {
                const isSel = selectedHash === node.m.infoHashHex.toLowerCase();
                return (
                  <li key={node.m.infoHashHex}>
                    <button
                      type="button"
                      onClick={() => focusNode(node)}
                      className={`w-full px-3.5 py-2 text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isSel ? "bg-primary/15" : "hover:bg-panel-elevated/70"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: BUCKET_HEX[node.bucket] }}
                          />
                          <span className="font-display text-xs font-semibold text-ink truncate">
                            {node.m.title}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-ink-faint truncate pl-3.5">
                          {humanSize(node.m.totalSize)}
                          {node.m.formats[0] ? ` · ${node.m.formats[0]}` : ""}
                        </div>
                      </div>
                      <span
                        className="font-mono text-[11px] font-semibold tabular-nums shrink-0"
                        style={{ color: BUCKET_HEX[node.bucket] }}
                      >
                        {node.health.seeders > 0 ? `${node.health.seeders} S` : "WS"}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </aside>
      )}

      {/* Subtle Controls Hint */}
      {!selectedNode && (
        <div className="pointer-events-none absolute bottom-3 left-4 z-10 hidden sm:block font-mono text-[11px] text-ink-faint">
          Drag to orbit · Scroll to zoom · Click any node to inspect &amp; pull
        </div>
      )}
    </main>
  );
}
