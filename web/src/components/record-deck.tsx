"use client";

/* The record deck: a 3D record and tonearm (three.js) at the right edge of the homepage.
   - The disc has one groove band per section, outer to inner. The stylus tracks the scroll across
     them and comes to rest near the label at the end of the page.
   - The platter turns only while the page scrolls, like a hand on it, and stops when you stop.
   - Clicking a band drops the needle there: it scrolls to that section.
   Everything is drawn in code (no image files). It renders only when something moved. */

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export const DECK_TRACKS = [
  { id: "top", name: "Intro" },
  { id: "start", name: "Get started" },
  { id: "narrow", name: "Narrow" },
  { id: "examples", name: "Examples" },
  { id: "catalog", name: "Catalog" },
  { id: "uses", name: "Use cases" },
  { id: "spotlight", name: "Spotlight" },
  { id: "docs", name: "Docs" },
] as const;

const R = 1;              // disc radius
const OUTER = 0.965;      // first groove
const INNER = 0.42;       // last groove (run-out begins inside this)
const LABEL = 0.335;
const BAND = (OUTER - INNER) / DECK_TRACKS.length;
const PIVOT = new THREE.Vector3(1.22, 0.06, -0.78);
const ARM = 1.47;         // pivot to stylus

/** Groove texture: fine rings, with smooth gaps between bands and a glossy run-out. Used as bump and roughness. */
function grooveCanvas(size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const mid = size / 2, px = mid / R;
  g.fillStyle = "#3a3a3a"; // run-out and edge: smooth
  g.fillRect(0, 0, size, size);
  for (let r = OUTER; r > INNER; r -= 1.6 / px) {
    const inBand = ((OUTER - r) % BAND) / BAND;
    const gap = inBand > 0.94 || inBand < 0.015;
    g.strokeStyle = gap ? "#2c2c2c" : Math.random() > 0.5 ? "#b8b8b8" : "#7a7a7a";
    g.lineWidth = 1;
    g.beginPath();
    g.arc(mid, mid, r * px, 0, Math.PI * 2);
    g.stroke();
  }
  return c;
}

/** Anisotropy map: the highlight runs along the grooves (tangential), which is what makes vinyl look like vinyl. */
function anisotropyCanvas(size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size - 0.5, v = 0.5 - y / size;
      const d = Math.hypot(u, v) || 1e-6, r = (d * 2) / R;
      const i = (y * size + x) * 4;
      img.data[i] = ((-v / d) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((u / d) * 0.5 + 0.5) * 255;
      img.data[i + 2] = r > INNER && r < OUTER ? 255 : 60;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** The label: off-black paper with the mark in the middle and a printed ring of text. */
function labelCanvas(size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const m = size / 2;
  const grad = g.createRadialGradient(m, m, 0, m, m, m);
  grad.addColorStop(0, "#232326");
  grad.addColorStop(1, "#18181a");
  g.fillStyle = grad;
  g.beginPath(); g.arc(m, m, m, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(240,236,228,0.18)"; g.lineWidth = size * 0.006;
  g.beginPath(); g.arc(m, m, m * 0.93, 0, Math.PI * 2); g.stroke();
  // ring text
  const text = "OPEN VINYL  ·  SIDE A  ·  33⅓ RPM  ·  OPEN VINYL  ·  SIDE A  ·  33⅓ RPM  ·  ";
  g.fillStyle = "rgba(240,236,228,0.62)";
  g.font = `${Math.round(size * 0.045)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  g.textAlign = "center"; g.textBaseline = "middle";
  const step = (Math.PI * 2) / text.length;
  for (let i = 0; i < text.length; i++) {
    g.save();
    g.translate(m, m);
    g.rotate(i * step);
    g.translate(0, -m * 0.78);
    g.fillText(text[i], 0, 0);
    g.restore();
  }
  // the mark: outer ring, faint groove, spindle dot
  g.strokeStyle = "rgba(240,236,228,0.85)"; g.lineWidth = size * 0.012;
  g.beginPath(); g.arc(m, m, m * 0.36, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(240,236,228,0.35)"; g.lineWidth = size * 0.006;
  g.beginPath(); g.arc(m, m, m * 0.22, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "rgba(240,236,228,0.9)";
  g.font = `600 ${Math.round(size * 0.05)}px ui-sans-serif, system-ui, sans-serif`;
  g.fillText("open vinyl", m, m + m * 0.55);
  return c;
}

/** Arm angle (around the pivot, in the XZ plane) that puts the stylus at radius r. Law of cosines. */
function armAngle(r: number) {
  const dx = -PIVOT.x, dz = -PIVOT.z, d = Math.hypot(dx, dz);
  const base = Math.atan2(dz, dx);
  const phi = Math.acos(Math.min(1, Math.max(-1, (ARM * ARM + d * d - r * r) / (2 * ARM * d))));
  return base - phi; // the solution that sweeps across the side facing the viewer
}

export function RecordDeck() {
  const holder = useRef<HTMLDivElement>(null);
  const [caption, setCaption] = useState<string | null>(null);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return; // no WebGL: the page works without the deck
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-1.5, 3, 2);
    scene.add(key);

    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    // Pulled back so the whole disc and the arm sit inside the frame; the screen edge does the cropping.
    camera.position.set(-0.6, 4.7, 5.1);
    camera.lookAt(-0.14, -0.1, -0.3);

    // Everything on the turntable lives in one group, so it can dock after the hero.
    const deck = new THREE.Group();
    scene.add(deck);

    // Platter, then the record on it.
    const platter = new THREE.Mesh(
      new THREE.CylinderGeometry(R * 1.035, R * 1.035, 0.06, 160),
      new THREE.MeshStandardMaterial({ color: 0x16161a, metalness: 0.75, roughness: 0.38 }),
    );
    platter.position.y = -0.04;
    deck.add(platter);

    const disc = new THREE.Group();
    deck.add(disc);
    const grooves = new THREE.CanvasTexture(grooveCanvas(2048));
    grooves.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const aniso = new THREE.CanvasTexture(anisotropyCanvas(512));
    aniso.colorSpace = THREE.NoColorSpace;
    const vinyl = new THREE.MeshPhysicalMaterial({
      color: 0x060607, metalness: 0, roughness: 0.42, roughnessMap: grooves,
      bumpMap: grooves, bumpScale: 0.6, clearcoat: 1, clearcoatRoughness: 0.18,
      anisotropy: 1, anisotropyMap: aniso, specularIntensity: 1,
    });
    const edge = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.3 });
    const record = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.016, 200, 1), [edge, vinyl, vinyl]);
    disc.add(record);
    const label = new THREE.Mesh(
      new THREE.CircleGeometry(LABEL, 96),
      new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(labelCanvas(1024)), roughness: 0.75 }),
    );
    (label.material as THREE.MeshStandardMaterial).map!.colorSpace = THREE.SRGBColorSpace;
    label.rotation.x = -Math.PI / 2;
    label.position.y = 0.0085;
    disc.add(label);
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.07, 24),
      new THREE.MeshStandardMaterial({ color: 0xcfcac0, metalness: 1, roughness: 0.2 }));
    spindle.position.y = 0.03;
    deck.add(spindle);

    // Tonearm: base, chrome tube, headshell with stylus, counterweight. Built along +x from the pivot.
    const chrome = new THREE.MeshStandardMaterial({ color: 0xd9d5cc, metalness: 1, roughness: 0.16 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1f, metalness: 0.6, roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.1, 48), dark);
    base.position.copy(PIVOT).setY(0.0);
    deck.add(base);
    const arm = new THREE.Group();
    arm.position.copy(PIVOT).setY(0.075);
    deck.add(arm);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, ARM * 0.86, 24), chrome);
    tube.rotation.z = Math.PI / 2;
    tube.position.x = (ARM * 0.86) / 2;
    arm.add(tube);
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.022, 0.07), dark);
    shell.position.set(ARM - 0.05, -0.015, 0);
    arm.add(shell);
    const stylus = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.045, 12), chrome);
    stylus.rotation.z = Math.PI;
    stylus.position.set(ARM, -0.045, 0);
    arm.add(stylus);
    const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.11, 32), chrome);
    weight.rotation.z = Math.PI / 2;
    weight.position.x = -0.16;
    arm.add(weight);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.04, 24, 16), chrome);
    arm.add(hub);

    // Sizing.
    const resize = () => {
      const { width, height } = el.getBoundingClientRect();
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      dirty = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    // Where the stylus belongs for the current scroll position.
    const sections = () => DECK_TRACKS.map((t) => document.getElementById(t.id));
    let els = sections();
    const stylusRadius = () => {
      const mid = window.scrollY + window.innerHeight / 2;
      let i = 0, t = 0;
      els.forEach((s, k) => {
        if (!s) return;
        const top = s.getBoundingClientRect().top + window.scrollY;
        if (mid >= top) { i = k; t = Math.min(1, (mid - top) / Math.max(1, s.offsetHeight)); }
      });
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) { i = DECK_TRACKS.length - 1; t = 1; }
      return OUTER - (i + t) * BAND;
    };

    // Docking: full size in the hero, then smaller and parked at the right edge for the rest of the page.
    const DOCK = { x: 0.72, y: 0, z: 0.3, s: 0.5 };
    const wide = window.matchMedia("(min-width: 1024px)"); // phones: the deck scrolls away with the hero instead
    let dock = -1;
    const docked = () => {
      const hero = document.getElementById("top");
      const h = hero ? hero.offsetHeight : window.innerHeight;
      if (!wide.matches) return 0;
      const t = Math.min(1, Math.max(0, window.scrollY / (h * 0.7)));
      return t * t * (3 - 2 * t); // smoothstep
    };

    let dirty = true, frame = 0, lastY = window.scrollY, angle = armAngle(stylusRadius());
    const loop = () => {
      const d = docked();
      if (Math.abs(d - dock) > 1e-4) {
        dock = d;
        deck.position.set(DOCK.x * d, DOCK.y * d, DOCK.z * d);
        deck.scale.setScalar(1 + (DOCK.s - 1) * d);
        dirty = true;
      }
      const target = armAngle(stylusRadius());
      const next = angle + (target - angle) * 0.18;
      if (Math.abs(next - angle) > 1e-5) { angle = next; dirty = true; }
      const dy = window.scrollY - lastY;
      lastY = window.scrollY;
      if (dy !== 0 && !reduce) { disc.rotation.y -= dy * 0.0042; dirty = true; }
      if (dirty) {
        arm.rotation.y = -angle;
        renderer.render(scene, camera);
        dirty = false;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    // Needle drop: click a band to jump to its section.
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const bandAt = (e: PointerEvent) => {
      const b = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(record, false)[0];
      if (!hit) return -1;
      const local = deck.worldToLocal(hit.point.clone());
      const r = Math.hypot(local.x, local.z);
      if (r > OUTER || r < INNER) return -1;
      return Math.min(DECK_TRACKS.length - 1, Math.floor((OUTER - r) / BAND));
    };
    const move = (e: PointerEvent) => {
      const k = bandAt(e);
      const overContent = (e.target as Element).closest("a, button, input, code, p, h1, h2, h3, li, .panel");
      document.documentElement.style.cursor = k >= 0 && !overContent ? "pointer" : "";
      setCaption(k >= 0 ? DECK_TRACKS[k].name : null);
    };
    const click = (e: PointerEvent) => {
      const k = bandAt(e);
      // Only a click on the record itself, not on page content scrolling over it.
      if (k >= 0 && !(e.target as Element).closest("a, button, input, code, p, h1, h2, h3, li, .panel")) document.getElementById(DECK_TRACKS[k].id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    };
    const leave = () => setCaption(null);
    // The canvas is wider than the record and lets clicks through to the page; bands are hit-tested here.
    window.addEventListener("pointermove", move);
    window.addEventListener("click", click as EventListener);
    document.addEventListener("pointerleave", leave);
    const refresh = () => { els = sections(); };
    window.addEventListener("load", refresh);
    const late = setTimeout(refresh, 1500);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(late);
      ro.disconnect();
      window.removeEventListener("load", refresh);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("click", click as EventListener);
      document.removeEventListener("pointerleave", leave);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
      grooves.dispose(); aniso.dispose(); pmrem.dispose(); renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <nav className="record-deck" aria-label="Sections">
      <div ref={holder} className="record-deck__canvas" />
      <p className="record-deck__caption" aria-hidden="true">{caption ?? ""}</p>
      <ul className="sr-only">
        {DECK_TRACKS.map((t) => <li key={t.id}><a href={`#${t.id}`}>{t.name}</a></li>)}
      </ul>
    </nav>
  );
}
