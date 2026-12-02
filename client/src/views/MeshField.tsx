import { useEffect, useRef } from 'react';

// A living mesh of dots: they fly in, gather into the house logo, breathe,
// and push away from the pointer. Pure canvas, no packages.

type Node = { x: number; y: number; vx: number; vy: number; hx: number; hy: number; shape: boolean; ph: number; r: number };

/** Logo outline in unit space (-1..1): the house roof with the M inside. */
const LOGO: [number, number][][] = [
  [[-1, 1], [-1, -0.15], [0, -1], [1, -0.15], [1, 1]],
  [[-0.58, 1], [-0.58, 0.05], [0, 0.5], [0.58, 0.05], [0.58, 1]],
];
function sampleLogo(n: number) {
  const segs: [number, number, number, number, number][] = [];
  let total = 0;
  for (const line of LOGO) for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push([a[0], a[1], b[0], b[1], len]); total += len;
  }
  const pts: [number, number][] = [];
  for (const [x1, y1, x2, y2, len] of segs) {
    const k = Math.max(2, Math.round((len / total) * n));
    for (let i = 0; i < k; i++) { const t = i / k; pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]); }
  }
  pts.push([0, 0.78]); // the dot
  return pts;
}

export function MeshField({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!; const ctx = cv.getContext('2d')!;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, dpr = 1, raf = 0, nodes: Node[] = [];
    const mouse = { x: -9999, y: -9999, on: false };
    const start = performance.now();
    let ink = '242,242,242';

    const readInk = () => {
      const c = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim();
      const probe = document.createElement('span'); probe.style.color = c || '#f2f2f2'; document.body.appendChild(probe);
      const m = /(\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(probe).color); probe.remove();
      if (m) ink = `${m[1]},${m[2]},${m[3]}`;
    };

    const build = () => {
      const rect = cv.getBoundingClientRect(); W = rect.width; H = rect.height; dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const wide = W > 900;
      const cx = wide ? W * 0.3 : W / 2, cy = wide ? H * 0.5 : Math.min(H * 0.22, 190);
      const s = wide ? Math.min(W * 0.14, H * 0.24, 190) : Math.min(W * 0.2, 90);
      const logo = sampleLogo(wide ? 110 : 70);
      const free = Math.round((W * H) / (wide ? 16000 : 12000));
      const old = nodes; nodes = [];
      const spawn = (i: number) => {
        const o = old[i]; if (o) return { x: o.x, y: o.y };
        const a = Math.random() * Math.PI * 2, d = Math.max(W, H) * (0.6 + Math.random() * 0.4);
        return { x: W / 2 + Math.cos(a) * d, y: H / 2 + Math.sin(a) * d };
      };
      logo.forEach(([ux, uy], i) => { const p = spawn(i); nodes.push({ ...p, vx: 0, vy: 0, hx: cx + ux * s, hy: cy + uy * s, shape: true, ph: Math.random() * 6.28, r: i === logo.length - 1 ? 3.2 : 1.6 }); });
      for (let i = 0; i < free; i++) { const p = spawn(logo.length + i); nodes.push({ ...p, vx: 0, vy: 0, hx: Math.random() * W, hy: Math.random() * H, shape: false, ph: Math.random() * 6.28, r: 0.6 + Math.random() * 1.1 }); }
    };

    const step = (now: number) => {
      const t = (now - start) / 1000;
      const intro = Math.min(1, t / 1.8);                 // formation strength ramps in
      const k = 0.012 + 0.03 * intro * intro, damp = 0.86;
      ctx.clearRect(0, 0, W, H);
      for (const n of nodes) {
        const wob = n.shape ? 2.2 : 14;
        const tx = n.hx + Math.sin(t * 0.6 + n.ph) * wob, ty = n.hy + Math.cos(t * 0.5 + n.ph * 1.3) * wob;
        n.vx += (tx - n.x) * k; n.vy += (ty - n.y) * k;
        if (mouse.on) {
          const dx = n.x - mouse.x, dy = n.y - mouse.y, d2 = dx * dx + dy * dy, R = 130;
          if (d2 < R * R) { const d = Math.sqrt(d2) || 1, f = (1 - d / R) * 2.6; n.vx += (dx / d) * f; n.vy += (dy / d) * f; }
        }
        n.vx *= damp; n.vy *= damp; n.x += n.vx; n.y += n.vy;
      }
      // links
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j], max = a.shape && b.shape ? 46 : 105;
          const dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
          if (d2 > max * max) continue;
          const al = (1 - Math.sqrt(d2) / max) * (a.shape && b.shape ? 0.55 * intro : 0.14);
          ctx.strokeStyle = `rgba(${ink},${al})`; ctx.lineWidth = a.shape && b.shape ? 1 : 0.7;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      // pointer glow lines
      if (mouse.on) for (const n of nodes) {
        const dx = n.x - mouse.x, dy = n.y - mouse.y, d = Math.hypot(dx, dy);
        if (d < 170) { ctx.strokeStyle = `rgba(${ink},${(1 - d / 170) * 0.22})`; ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke(); }
      }
      for (const n of nodes) {
        const tw = n.shape ? 0.75 + Math.sin(t * 2 + n.ph) * 0.25 : 0.35 + Math.sin(t * 1.3 + n.ph) * 0.2;
        ctx.fillStyle = `rgba(${ink},${tw})`;
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.283); ctx.fill();
      }
      if (!reduce) raf = requestAnimationFrame(step);
    };

    readInk(); build();
    if (reduce) { for (const n of nodes) { n.x = n.hx; n.y = n.hy; } step(start + 5000); }
    else raf = requestAnimationFrame(step);

    const onMove = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.on = true; };
    const onLeave = () => { mouse.on = false; };
    const onResize = () => { build(); if (reduce) { for (const n of nodes) { n.x = n.hx; n.y = n.hy; } step(start + 5000); } };
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && !reduce) raf = requestAnimationFrame(step); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerdown', onMove);
    document.addEventListener('pointerleave', onLeave); window.addEventListener('blur', onLeave);
    window.addEventListener('resize', onResize); document.addEventListener('visibilitychange', onVis);
    const mq = window.matchMedia('(prefers-color-scheme: dark)'); const onScheme = () => readInk(); mq.addEventListener?.('change', onScheme);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerdown', onMove);
      document.removeEventListener('pointerleave', onLeave); window.removeEventListener('blur', onLeave);
      window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVis);
      mq.removeEventListener?.('change', onScheme);
    };
  }, []);
  return <canvas ref={ref} className={'mesh-field ' + className} aria-hidden="true" />;
}
