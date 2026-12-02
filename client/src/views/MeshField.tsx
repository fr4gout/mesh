import { useEffect, useRef } from 'react';

// The login backdrop, all canvas, no packages:
//  - a 3D wire "mesh" floor in perspective that rolls like a slow sea and bends under the pointer
//  - the house logo as a clean constellation that draws itself in, with light pulses running round it
//  - three depth layers of drifting dust that parallax with the pointer
//  - a spotlight that follows the pointer and a shockwave on click
// Respects prefers-reduced-motion (one still frame) and pauses when the tab is hidden.

type Dust = { x: number; y: number; z: number; vx: number; vy: number; ph: number };
type LNode = { x: number; y: number; vx: number; vy: number; hx: number; hy: number; d: number };
type Wave = { x: number; y: number; t0: number };

/** Logo outline in unit space (-1..1), as two strokes plus the dot. */
const STROKES: [number, number][][] = [
  [[-1, 1], [-1, -0.15], [0, -1], [1, -0.15], [1, 1]],
  [[-0.58, 1], [-0.58, 0.05], [0, 0.5], [0.58, 0.05], [0.58, 1]],
];
function samplePath(line: [number, number][], step: number) {
  const pts: [number, number][] = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(len / step));
    for (let j = 0; j < k; j++) pts.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  pts.push(line[line.length - 1]);
  return pts;
}

export function MeshField({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!; const ctx = cv.getContext('2d')!;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, dpr = 1, raf = 0, wide = true;
    let dust: Dust[] = [], strokes: LNode[][] = [], dot: LNode | null = null;
    const waves: Wave[] = [];
    const mouse = { x: -1, y: -1, tx: -1, ty: -1, on: false, px: 0, py: 0 };
    const start = performance.now();
    let ink = '242,242,242', bgDark = true, bgColor = 'rgba(12,12,12,1)';

    const readInk = () => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#f2f2f2';
      document.body.appendChild(probe);
      const m = /(\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(probe).color); probe.remove();
      if (m) { ink = `${m[1]},${m[2]},${m[3]}`; bgDark = +m[1] > 128; }
      // the page colour, for fading the floor into the horizon
      const bgp = document.createElement('span'); bgp.style.color = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || (bgDark ? '#0c0c0c' : '#f3f3f2');
      document.body.appendChild(bgp); bgColor = getComputedStyle(bgp).color; bgp.remove();
    };

    // ------------------------------------------------------------ layout
    let logo = { cx: 0, cy: 0, s: 0 };
    const build = () => {
      const r = cv.getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      wide = W > 900;
      // logo sits above and right of the wordmark on desktop, top-centre on phones
      logo = wide ? { cx: W * 0.36, cy: H * 0.3, s: Math.min(W * 0.085, H * 0.15, 130) } : { cx: W / 2, cy: Math.min(H * 0.16, 130), s: Math.min(W * 0.16, 70) };
      const old = strokes;
      strokes = STROKES.map((line, si) => samplePath(line, wide ? 0.11 : 0.16).map(([ux, uy], i) => {
        const o = old[si]?.[i];
        const a = Math.random() * 6.283, d = Math.max(W, H) * 0.7;
        return { x: o ? o.x : W / 2 + Math.cos(a) * d, y: o ? o.y : H / 2 + Math.sin(a) * d, vx: 0, vy: 0, hx: logo.cx + ux * logo.s, hy: logo.cy + uy * logo.s, d: Math.random() };
      }));
      dot = { x: dot?.x ?? logo.cx, y: dot?.y ?? logo.cy + 0.78 * logo.s, vx: 0, vy: 0, hx: logo.cx, hy: logo.cy + 0.78 * logo.s, d: 0 };
      const n = Math.round((W * H) / (wide ? 9000 : 7000));
      if (dust.length !== n) dust = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.75, z: Math.random(), vx: (Math.random() - 0.5) * 0.12, vy: (Math.random() - 0.5) * 0.08, ph: Math.random() * 6.283 }));
    };

    // ------------------------------------------------------------ the floor: a perspective grid that rolls
    const COLS = 34, ROWS = 22;
    const floorPoint = (c: number, r: number, t: number) => {
      // world: x across (-1..1 widened), z depth 0 (near) .. 1 (far)
      const z = r / (ROWS - 1), x = (c / (COLS - 1) - 0.5) * (2.6 + z * 2.2);
      let h = Math.sin(x * 2.1 + t * 0.55) * 0.05 + Math.sin(z * 7 - t * 0.8) * 0.045 + Math.sin((x + z) * 4.3 + t * 0.35) * 0.025;
      const horizon = H * (wide ? 0.5 : 0.62), near = H * 1.12;
      const persp = 1 / (1 + z * 3.2);
      let sx = W / 2 + x * W * (wide ? 0.42 : 0.7) * persp - mouse.px * 30 * persp;
      let sy = horizon + (near - horizon) * persp - h * H * 0.35 * persp;
      // pointer bends the floor
      if (mouse.on) {
        const dx = sx - mouse.x, dy = sy - mouse.y, dd = dx * dx + dy * dy;
        if (dd < 220 * 220) { const f = 1 - Math.sqrt(dd) / 220; sy += f * f * 18 * persp; h -= f * 0.05; }
      }
      // click shockwaves
      for (const w of waves) {
        const age = (t - w.t0), rad = age * 520, dx = sx - w.x, dy = (sy - w.y) * 1.6, dist = Math.sqrt(dx * dx + dy * dy);
        const band = Math.exp(-(((dist - rad) / 60) ** 2)) * Math.max(0, 1 - age / 1.6);
        sy -= band * 22 * persp;
      }
      return [sx, sy, persp, h] as const;
    };

    // ------------------------------------------------------------ frame
    const frame = (now: number) => {
      const t = Math.max(0, (now - start) / 1000); // the first frame's clock can be a hair before start
      const intro = Math.min(1, t / 2.2), ease = 1 - (1 - intro) ** 3;
      // smooth pointer
      mouse.x += (mouse.tx - mouse.x) * 0.12; mouse.y += (mouse.ty - mouse.y) * 0.12;
      const tpx = mouse.on ? (mouse.tx / W - 0.5) : 0, tpy = mouse.on ? (mouse.ty / H - 0.5) : 0;
      mouse.px += (tpx - mouse.px) * 0.05; mouse.py += (tpy - mouse.py) * 0.05;
      while (waves.length && t - waves[0].t0 > 1.7) waves.shift();

      ctx.clearRect(0, 0, W, H);

      // spotlight
      if (mouse.on) {
        const g = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 340);
        g.addColorStop(0, `rgba(${ink},${bgDark ? 0.07 : 0.05})`); g.addColorStop(1, `rgba(${ink},0)`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }

      // floor
      const pts: (readonly [number, number, number, number])[][] = [];
      for (let r = 0; r < ROWS; r++) { const row = []; for (let c = 0; c < COLS; c++) row.push(floorPoint(c, r, t)); pts.push(row); }
      const reveal = ease; // rows fade in from near to far
      ctx.lineWidth = 1;
      const seg = (a: readonly [number, number, number, number], b: readonly [number, number, number, number], depthA: number) => {
        // near rows bright, far rows melt away; rows appear near-to-far during the intro
        let al = (0.04 + a[2] * 0.24) * (1 - depthA) ** 1.6 * Math.max(0, Math.min(1, (reveal * ROWS - depthA * ROWS) / 3));
        if (al <= 0) return;
        if (mouse.on) { const d = Math.hypot((a[0] + b[0]) / 2 - mouse.x, (a[1] + b[1]) / 2 - mouse.y); if (d < 260) al += (1 - d / 260) * 0.35; }
        al += Math.max(0, a[3]) * 1.2 * (1 - depthA); // crests catch the light
        ctx.strokeStyle = `rgba(${ink},${Math.min(0.7, al)})`;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      };
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const p = pts[r][c], dz = r / (ROWS - 1);
        if (c + 1 < COLS) seg(p, pts[r][c + 1], dz);
        if (r + 1 < ROWS) seg(p, pts[r + 1][c], dz);
      }
      // sparks running along the floor rows
      for (let k = 0; k < 4; k++) {
        const r = (k * 5 + 3) % (ROWS - 2) + 1, u = ((t * (0.07 + k * 0.02) + k * 0.31) % 1) * (COLS - 1);
        const c0 = Math.floor(u), f = u - c0, a = pts[r][c0], b = pts[r][Math.min(COLS - 1, c0 + 1)];
        const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 10 * a[2] + 3);
        g.addColorStop(0, `rgba(${ink},${0.8 * reveal * (1 - r / ROWS)})`); g.addColorStop(1, `rgba(${ink},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 10 * a[2] + 3, 0, 6.283); ctx.fill();
      }
      // dust in three depth layers, parallax with the pointer
      for (const p of dust) {
        p.x += p.vx * (0.4 + p.z); p.y += p.vy * (0.4 + p.z);
        if (p.x < -10) p.x = W + 10; if (p.x > W + 10) p.x = -10; if (p.y < -10) p.y = H * 0.75; if (p.y > H * 0.75) p.y = -10;
        let x = p.x - mouse.px * 40 * (0.3 + p.z), y = p.y - mouse.py * 26 * (0.3 + p.z);
        for (const w of waves) { const age = t - w.t0, dx = x - w.x, dy = y - w.y, dist = Math.hypot(dx, dy) || 1, band = Math.exp(-(((dist - age * 520) / 70) ** 2)) * Math.max(0, 1 - age / 1.6); x += (dx / dist) * band * 16; y += (dy / dist) * band * 16; }
        let al = (0.12 + p.z * 0.35) * (0.6 + Math.sin(t * 1.4 + p.ph) * 0.4) * ease;
        if (mouse.on) { const d = Math.hypot(x - mouse.x, y - mouse.y); if (d < 160) al += (1 - d / 160) * 0.5; }
        ctx.fillStyle = `rgba(${ink},${al})`;
        ctx.beginPath(); ctx.arc(x, y, 0.5 + p.z * 1.3, 0, 6.283); ctx.fill();
      }
      // a few links between near dust, close to the pointer only (keeps it calm)
      if (mouse.on) {
        ctx.lineWidth = 0.7;
        const near = dust.filter(p => Math.abs(p.x - mouse.x) < 170 && Math.abs(p.y - mouse.y) < 170);
        for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
          const a = near[i], b = near[j], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 90) { ctx.strokeStyle = `rgba(${ink},${(1 - d / 90) * 0.22})`; ctx.beginPath(); ctx.moveTo(a.x - mouse.px * 40 * (0.3 + a.z), a.y - mouse.py * 26 * (0.3 + a.z)); ctx.lineTo(b.x - mouse.px * 40 * (0.3 + b.z), b.y - mouse.py * 26 * (0.3 + b.z)); ctx.stroke(); }
        }
      }

      // logo constellation
      const k = 0.02 + 0.05 * ease, damp = 0.84;
      const all = dot ? [...strokes.flat(), dot] : strokes.flat();
      for (const n of all) {
        // the whole outline breathes together (a slow wave through it), so lines stay clean
        const tx = n.hx + Math.sin(t * 0.8 + n.hy * 0.03) * 1.6 - mouse.px * 14, ty = n.hy + Math.sin(t * 0.9 + n.hx * 0.025) * 2.2 - mouse.py * 10;
        n.vx += (tx - n.x) * k; n.vy += (ty - n.y) * k;
        if (mouse.on) { const dx = n.x - mouse.x, dy = n.y - mouse.y, dd = dx * dx + dy * dy; if (dd < 120 * 120) { const d = Math.sqrt(dd) || 1, f = (1 - d / 120) * 2.2; n.vx += (dx / d) * f; n.vy += (dy / d) * f; } }
        for (const w of waves) { const age = t - w.t0, dx = n.x - w.x, dy = n.y - w.y, dist = Math.hypot(dx, dy) || 1, band = Math.exp(-(((dist - age * 520) / 60) ** 2)) * Math.max(0, 1 - age / 1.6); n.vx += (dx / dist) * band * 3; n.vy += (dy / dist) * band * 3; }
        n.vx *= damp; n.vy *= damp; n.x += n.vx; n.y += n.vy;
      }
      // the outline draws itself in, then glows
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const line of strokes) {
        const shown = Math.max(2, Math.floor(line.length * Math.min(1, Math.max(0, (t - 0.4) / 1.6))));
        for (const [lw, al] of [[7, 0.06], [3, 0.12], [1.4, 0.75]] as const) {
          ctx.lineWidth = lw; ctx.strokeStyle = `rgba(${ink},${al})`;
          ctx.beginPath(); ctx.moveTo(line[0].x, line[0].y);
          for (let i = 1; i < shown; i++) ctx.lineTo(line[i].x, line[i].y);
          ctx.stroke();
        }
        for (let i = 0; i < shown; i++) { const n = line[i]; ctx.fillStyle = `rgba(${ink},${0.55 + Math.sin(t * 2 + n.d * 9) * 0.3})`; ctx.beginPath(); ctx.arc(n.x, n.y, 1.5, 0, 6.283); ctx.fill(); }
        // pulses running along the stroke
        if (t > 2) for (let q = 0; q < 2; q++) {
          const u = ((t * 0.22 + q * 0.5 + (line === strokes[1] ? 0.25 : 0)) % 1) * (line.length - 1), i0 = Math.floor(u), f = u - i0;
          const a = line[i0], b = line[Math.min(line.length - 1, i0 + 1)], x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
          const g = ctx.createRadialGradient(x, y, 0, x, y, 16); g.addColorStop(0, `rgba(${ink},0.95)`); g.addColorStop(0.3, `rgba(${ink},0.35)`); g.addColorStop(1, `rgba(${ink},0)`);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 16, 0, 6.283); ctx.fill();
        }
      }
      if (dot && t > 1.6) {
        const pop = Math.min(1, (t - 1.6) / 0.5), r = 4.5 * (pop < 1 ? 1 + Math.sin(pop * Math.PI) * 0.6 : 1 + Math.sin(t * 2.4) * 0.12);
        const g = ctx.createRadialGradient(dot.x, dot.y, 0, dot.x, dot.y, 26); g.addColorStop(0, `rgba(${ink},${0.35 * pop})`); g.addColorStop(1, `rgba(${ink},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(dot.x, dot.y, 26, 0, 6.283); ctx.fill();
        ctx.fillStyle = `rgba(${ink},${pop})`; ctx.beginPath(); ctx.arc(dot.x, dot.y, r, 0, 6.283); ctx.fill();
      }

      if (!reduce) raf = requestAnimationFrame(frame);
    };

    readInk(); build();
    const still = () => { for (const n of [...strokes.flat(), ...(dot ? [dot] : [])]) { n.x = n.hx; n.y = n.hy; } frame(start + 6000); };
    if (reduce) still(); else raf = requestAnimationFrame(frame);

    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect(); mouse.tx = e.clientX - r.left; mouse.ty = e.clientY - r.top;
      if (!mouse.on) { mouse.x = mouse.tx; mouse.y = mouse.ty; } mouse.on = true;
    };
    const onDown = (e: PointerEvent) => {
      onMove(e);
      if (reduce) return;
      if ((e.target as Element)?.closest?.('form, button, input, a, label')) return; // not when using the form
      waves.push({ x: mouse.tx, y: mouse.ty, t0: (performance.now() - start) / 1000 });
    };
    const onLeave = () => { mouse.on = false; };
    const onResize = () => { build(); if (reduce) still(); };
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && !reduce) raf = requestAnimationFrame(frame); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerdown', onDown);
    document.documentElement.addEventListener('pointerleave', onLeave); window.addEventListener('blur', onLeave);
    window.addEventListener('resize', onResize); document.addEventListener('visibilitychange', onVis);
    const mq = window.matchMedia('(prefers-color-scheme: dark)'); const onScheme = () => readInk(); mq.addEventListener?.('change', onScheme);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerdown', onDown);
      document.documentElement.removeEventListener('pointerleave', onLeave); window.removeEventListener('blur', onLeave);
      window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVis);
      mq.removeEventListener?.('change', onScheme);
    };
  }, []);
  return <canvas ref={ref} className={'mesh-field ' + className} aria-hidden="true" />;
}
