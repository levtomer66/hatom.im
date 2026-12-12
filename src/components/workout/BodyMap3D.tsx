'use client';

// 3D body map for the My Body tab. A stylised mannequin built from lathe
// shells: each limb segment is split into a front and a back half so the
// front can be one muscle group (quads) and the back another (hamstrings).
// Drag to turn, tap a muscle to open it. Set counts float over the muscles
// as HTML chips, hidden when that side faces away.
//
// three.js is only loaded by this component, and the page loads this
// component with next/dynamic (ssr: false), so no other route pays for it.

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { MuscleGroupId } from '@/lib/workout-body';

export type BodySex = 'male' | 'female';

interface Props {
  sex: BodySex;
  colors: Record<MuscleGroupId, string>;
  counts: Record<MuscleGroupId, number>;
  labels: Record<MuscleGroupId, string>;
  selected: MuscleGroupId | null;
  onSelect: (g: MuscleGroupId) => void;
  frontLabel: string;
  backLabel: string;
  hint: string;
}

const NEUTRAL = '#3d434c';
const HAIR = '#1b1e23';

type G = MuscleGroupId | null;

interface Anchor { group: MuscleGroupId; obj: THREE.Object3D; normal: THREE.Vector3 | null }

interface Built {
  root: THREE.Group;
  anchors: Anchor[];
}

function buildBody(sex: BodySex, mats: Record<MuscleGroupId, THREE.MeshStandardMaterial>): Built {
  const f = sex === 'female';
  const P = f
    ? { sh: 0.195, chest: 0.172, waist: 0.132, hip: 0.198, arm: 0.84, leg: 1.06, legX: 0.103 }
    : { sh: 0.235, chest: 0.2, waist: 0.155, hip: 0.18, arm: 1, leg: 1, legX: 0.1 };

  const root = new THREE.Group();
  const anchors: Anchor[] = [];
  const neutral = new THREE.MeshStandardMaterial({ color: NEUTRAL, roughness: 0.7, metalness: 0.05 });
  const hair = new THREE.MeshStandardMaterial({ color: HAIR, roughness: 0.9 });
  const mat = (g: G) => (g ? mats[g] : neutral);

  const tag = (m: THREE.Mesh, g: G) => { m.userData.group = g; return m; };

  // A lathe shell from [radius, y] points; front and back halves can belong
  // to different groups and bulge differently (zf / zb scale the depth).
  const shell = (pts: [number, number][], front: G, back: G, zf = 0.62, zb = 0.62, k = 1) => {
    const v = pts.map(([r, y]) => new THREE.Vector2(r * k, y));
    const grp = new THREE.Group();
    if (front === back && zf === zb) {
      const m = tag(new THREE.Mesh(new THREE.LatheGeometry(v, 36), mat(front)), front);
      m.scale.z = zf;
      grp.add(m);
    } else {
      const a = tag(new THREE.Mesh(new THREE.LatheGeometry(v, 18, -Math.PI / 2, Math.PI), mat(front)), front);
      a.scale.z = zf;
      const b = tag(new THREE.Mesh(new THREE.LatheGeometry(v, 18, Math.PI / 2, Math.PI), mat(back)), back);
      b.scale.z = zb;
      grp.add(a, b);
    }
    return grp;
  };

  const ball = (r: number, g: G, m?: THREE.Material) =>
    tag(new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), m ?? mat(g)), g);

  const anchor = (parent: THREE.Object3D, group: MuscleGroupId, pos: [number, number, number], normal: [number, number, number] | null) => {
    const o = new THREE.Object3D();
    o.position.set(...pos);
    parent.add(o);
    anchors.push({ group, obj: o, normal: normal ? new THREE.Vector3(...normal) : null });
  };

  // Torso: pelvis (glutes behind), abdomen (abs / lower back), chest (chest / back).
  const { chest, waist, hip } = P;
  root.add(shell([[hip * 0.65, 0.84], [hip * 0.95, 0.88], [hip, 0.94], [waist * 1.1, 1.0]], null, 'glutes', 0.62, f ? 0.86 : 0.8));
  root.add(shell([[waist * 1.1, 1.0], [waist, 1.08], [waist * 1.05, 1.15], [chest * 0.9, 1.22]], 'abs', 'back', 0.62, 0.6));
  root.add(shell([[chest * 0.9, 1.22], [chest, 1.3], [chest * 1.04, 1.38], [chest, 1.44], [chest * 0.75, 1.5], [0.06, 1.53]], 'chest', 'back', 0.64, 0.58));
  if (f) {
    for (const s of [-1, 1]) {
      const b = ball(0.056, 'chest');
      b.position.set(s * 0.07, 1.335, chest * 0.46);
      b.scale.set(1, 0.95, 0.8);
      root.add(b);
    }
  }
  anchor(root, 'chest', [0.09, 1.37, chest * 0.66], [0, 0, 1]);
  anchor(root, 'abs', [0, 1.1, waist * 0.68], [0, 0, 1]);
  anchor(root, 'back', [0, 1.3, -chest * 0.6], [0, 0, -1]);
  anchor(root, 'glutes', [0.08, 0.92, -hip * (f ? 0.88 : 0.82)], [0, 0, -1]);

  // Neck + head
  const neck = tag(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.13, 20), neutral), null);
  neck.position.y = 1.56;
  root.add(neck);
  const head = ball(0.1, null);
  head.position.y = 1.7;
  head.scale.set(0.85, 1.05, 0.95);
  root.add(head);
  const cap = tag(new THREE.Mesh(new THREE.SphereGeometry(0.104, 24, 12, 0, Math.PI * 2, 0, Math.PI * (f ? 0.62 : 0.42)), hair), null);
  cap.position.set(0, 1.715, -0.008);
  cap.scale.set(0.88, 1.05, 0.98);
  cap.rotation.x = -0.35;
  root.add(cap);
  if (f) {
    const tail = ball(0.05, null, hair);
    tail.position.set(0, 1.64, -0.11);
    tail.scale.set(0.75, 1.6, 0.75);
    root.add(tail);
  }

  for (const s of [-1, 1]) {
    // Legs
    const x = s * P.legX;
    const thigh = shell([[0.06, 0.48], [0.07, 0.56], [0.085, 0.7], [0.095, 0.82], [0.092, 0.9]], 'quads', 'hamstrings', 0.95, 0.95, P.leg);
    thigh.position.x = x;
    const knee = ball(0.058, null); knee.position.set(x, 0.48, 0);
    const shin = shell([[0.04, 0.08], [0.045, 0.14], [0.06, 0.3], [0.066, 0.36], [0.058, 0.48]], null, 'calves', 0.9, 1.12);
    shin.position.x = x;
    const foot = ball(0.05, null); foot.position.set(x, 0.04, 0.035); foot.scale.set(1, 0.5, 2.2);
    root.add(thigh, knee, shin, foot);

    // Arms: shoulder ball, upper arm (biceps / triceps), forearm, hand.
    const delt = ball(0.078 * P.arm, 'shoulders');
    delt.position.set(s * P.sh, 1.43, 0);
    delt.scale.set(1, 0.95, 1);
    root.add(delt);
    const upper = new THREE.Group();
    upper.position.set(s * (P.sh + 0.015), 1.41, 0);
    upper.rotation.z = s * 0.12;
    upper.add(shell([[0.042, -0.3], [0.05, -0.24], [0.06, -0.14], [0.058, -0.05], [0.05, 0]], 'biceps', 'triceps', 0.95, 0.95, P.arm));
    const elbow = ball(0.044 * P.arm, null); elbow.position.y = -0.3;
    upper.add(elbow);
    const fore = new THREE.Group();
    fore.position.y = -0.3;
    fore.rotation.z = s * 0.05;
    fore.add(shell([[0.03, -0.27], [0.035, -0.24], [0.048, -0.1], [0.046, -0.03], [0.043, 0]], 'forearms', 'forearms', 0.9, 0.9, P.arm));
    const hand = ball(0.04, null); hand.position.y = -0.31; hand.scale.set(0.8, 1.3, 0.5);
    fore.add(hand);
    upper.add(fore);
    root.add(upper);

    if (s === 1) {
      anchor(root, 'shoulders', [P.sh + 0.075, 1.46, 0], null);
      anchor(upper, 'biceps', [0, -0.15, 0.06 * P.arm], [0, 0, 1]);
      anchor(upper, 'triceps', [0, -0.15, -0.06 * P.arm], [0, 0, -1]);
      anchor(fore, 'forearms', [0.04, -0.12, 0], null);
      anchor(root, 'quads', [x, 0.68, 0.085 * P.leg], [0, 0, 1]);
      anchor(root, 'hamstrings', [x, 0.68, -0.085 * P.leg], [0, 0, -1]);
      anchor(root, 'calves', [x, 0.33, -0.075], [0, 0, -1]);
    }
  }

  return { root, anchors };
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    if (c instanceof THREE.Mesh) c.geometry.dispose();
  });
}

export default function BodyMap3D(props: Props) {
  const { sex, colors, counts, labels, selected, onSelect, frontLabel, backLabel, hint } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chipRefs = useRef<Partial<Record<MuscleGroupId, HTMLButtonElement | null>>>({});
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Everything the render loop reads, kept off React state so dragging
  // doesn't re-render.
  const st = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    body?: Built;
    mats?: Record<MuscleGroupId, THREE.MeshStandardMaterial>;
    rot: number;
    target: number;
    selected: MuscleGroupId | null;
  }>({ rot: 0, target: 0, selected: null });

  // Scene, renderer, loop and input: once.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const s = st.current;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      wrap.dataset.nogl = '1';
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 0.95, 4.1);
    camera.lookAt(0, 0.92, 0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1a1a1a, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 4);
    const rim = new THREE.DirectionalLight(0xffffff, 1.2);
    rim.position.set(-2, 2, -3);
    scene.add(key, rim);

    const mats = {} as Record<MuscleGroupId, THREE.MeshStandardMaterial>;
    Object.assign(s, { renderer, scene, camera, mats });

    const resize = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    let raf = 0;
    const tick = (time: number) => {
      raf = requestAnimationFrame(tick);
      if (!s.body) return;
      s.rot = reduce ? s.target : s.rot + (s.target - s.rot) * 0.15;
      s.body.root.rotation.y = s.rot;
      const pulse = 0.25 + 0.15 * Math.sin(time / 260);
      for (const [g, m] of Object.entries(s.mats!) as [MuscleGroupId, THREE.MeshStandardMaterial][]) {
        m.emissive.set(g === s.selected ? m.color : 0x000000);
        m.emissiveIntensity = g === s.selected ? pulse : 0;
      }
      renderer.render(scene, camera);
      s.body.root.updateMatrixWorld();
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      for (const a of s.body.anchors) {
        const el = chipRefs.current[a.group];
        if (!el) continue;
        a.obj.getWorldPosition(v).project(camera);
        const facing = a.normal ? n.copy(a.normal).applyQuaternion(s.body.root.quaternion).z : 1;
        // Front/back chips fade out as their side turns away, so a side view
        // doesn't stack both sides' numbers.
        const show = facing > 0.3;
        el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
        el.style.opacity = show ? '1' : '0';
        el.style.pointerEvents = show ? 'auto' : 'none';
      }
    };
    raf = requestAnimationFrame(tick);

    // Drag to turn; a press that barely moves is a tap → pick a muscle.
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down: { x: number; y: number; rot: number; id: number } | null = null;
    let moved = 0;
    const pick = (cx: number, cy: number): MuscleGroupId | null => {
      if (!s.body) return null;
      const r = canvas.getBoundingClientRect();
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(s.body.root, true)[0];
      return (hit?.object.userData.group as MuscleGroupId | null) ?? null;
    };
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, rot: s.target, id: e.pointerId };
      moved = 0;
    };
    const onMove = (e: PointerEvent) => {
      if (down && e.pointerId === down.id) {
        const dx = e.clientX - down.x;
        moved = Math.max(moved, Math.abs(dx), Math.abs(e.clientY - down.y));
        if (Math.abs(dx) > 4) {
          if (!canvas.hasPointerCapture(e.pointerId)) canvas.setPointerCapture(e.pointerId);
          s.target = down.rot + dx * 0.012;
          s.rot = s.target;
        }
      } else if (e.pointerType === 'mouse') {
        canvas.style.cursor = pick(e.clientX, e.clientY) ? 'pointer' : 'grab';
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      down = null;
      if (moved < 6) {
        const g = pick(e.clientX, e.clientY);
        if (g) onSelectRef.current(g);
      }
    };
    const onCancel = () => { down = null; };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      if (s.body) disposeTree(s.body.root);
      for (const m of Object.values(mats)) m.dispose();
      renderer.dispose();
      s.body = undefined;
    };
  }, []);

  // (Re)build the mannequin when the sex changes.
  useEffect(() => {
    const s = st.current;
    if (!s.scene || !s.mats) return;
    for (const g of Object.keys(colors) as MuscleGroupId[]) {
      if (!s.mats[g]) s.mats[g] = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
      s.mats[g].color.set(colors[g]);
    }
    if (s.body) { s.scene.remove(s.body.root); disposeTree(s.body.root); }
    s.body = buildBody(sex, s.mats);
    s.scene.add(s.body.root);
    // colors is applied below as well; only the sex triggers a rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sex]);

  useEffect(() => {
    const mats = st.current.mats;
    if (!mats) return;
    for (const g of Object.keys(colors) as MuscleGroupId[]) mats[g]?.color.set(colors[g]);
  }, [colors]);

  useEffect(() => { st.current.selected = selected; }, [selected]);

  const turnTo = (goal: number) => {
    const s = st.current;
    const k = Math.round((s.target - goal) / (Math.PI * 2));
    s.target = goal + k * Math.PI * 2;
  };

  return (
    <div className="body-map">
      <div className="body-map-stage" ref={wrapRef}>
        <canvas ref={canvasRef} className="body-map-canvas" aria-label={hint} />
        {(Object.keys(counts) as MuscleGroupId[]).map((g) => (
          <button
            key={g}
            type="button"
            ref={(el) => { chipRefs.current[g] = el; }}
            className={`body-chip${selected === g ? ' is-selected' : ''}`}
            style={{ borderColor: colors[g], opacity: 0 }}
            onClick={() => onSelect(g)}
            aria-label={`${labels[g]}: ${counts[g]}`}
          >
            {counts[g]}
          </button>
        ))}
      </div>
      <div className="body-map-controls">
        <button type="button" className="body-seg" onClick={() => turnTo(0)}>{frontLabel}</button>
        <span className="body-map-hint">{hint}</span>
        <button type="button" className="body-seg" onClick={() => turnTo(Math.PI)}>{backLabel}</button>
      </div>
    </div>
  );
}
