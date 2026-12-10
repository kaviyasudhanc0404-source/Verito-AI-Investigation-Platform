import { useEffect, useRef } from "react";

/**
 * The site-wide backdrop: a slow noir wash (desk-lamp copper, ember red, UV cyan)
 * under a living "agent network" —
 * evidence nodes drift, nearby ones link up, and now and then an agent passes a
 * signal along a link. The cursor works like a flashlight, lighting nodes near it.
 *
 * Cheap by design: one canvas, capped at 30 fps, fewer nodes on small screens,
 * paused while the tab is hidden, and a single still frame for reduced motion.
 */

const LINK = 150; // px — nodes closer than this are linked
const PAPER = "236, 226, 205";
const UV = "120, 205, 226"; // the cursor is a forensic UV torch
// signals between agents: evidence red, UV cyan, case-file copper
const PULSE = ["232, 104, 78", "120, 205, 226", "222, 164, 104"];

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  agent: boolean;
  phase: number;
}
interface Pulse {
  a: number;
  b: number;
  t: number;
}

export function AgentField({ intensity = 1 }: { intensity?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let w = 0;
    let h = 0;
    let nodes: Node[] = [];
    let agents: number[] = [];
    const pulses: Pulse[] = [];
    const pointer = { x: -9999, y: -9999 };

    const seed = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(64, Math.max(22, (w * h) / 26000)));
      nodes = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.18,
        vy: (Math.random() - 0.5) * 0.18,
        agent: i % 7 === 0,
        phase: Math.random() * Math.PI * 2,
      }));
      agents = nodes.flatMap((n, i) => (n.agent ? [i] : []));
      pulses.length = 0; // signals in flight point at the old nodes (a resize can mean fewer)
    };

    const draw = (time: number) => {
      ctx.clearRect(0, 0, w, h);

      // links
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d > LINK) continue;
          const lit = Math.hypot((a.x + b.x) / 2 - pointer.x, (a.y + b.y) / 2 - pointer.y) < 180;
          ctx.strokeStyle = `rgba(${lit ? UV : PAPER}, ${(1 - d / LINK) * (lit ? 0.36 : 0.1) * intensity})`;
          ctx.lineWidth = lit ? 1 : 0.7;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // signals travelling between agents
      for (const p of pulses) {
        const tone = PULSE[p.a % PULSE.length];
        const a = nodes[p.a];
        const b = nodes[p.b];
        const x = a.x + (b.x - a.x) * p.t;
        const y = a.y + (b.y - a.y) * p.t;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 10);
        g.addColorStop(0, `rgba(${tone}, ${0.9 * intensity})`);
        g.addColorStop(1, `rgba(${tone}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fill();
      }

      // nodes
      for (const n of nodes) {
        const near = Math.hypot(n.x - pointer.x, n.y - pointer.y) < 160;
        const breathe = 0.5 + 0.5 * Math.sin(time / 1400 + n.phase);
        if (n.agent) {
          ctx.strokeStyle = `rgba(${PULSE[0]}, ${(0.2 + breathe * 0.35) * intensity})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(n.x, n.y, 5 + breathe * 2, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = n.agent
          ? `rgba(${PAPER}, ${0.85 * intensity})`
          : `rgba(${near ? UV : PAPER}, ${(near ? 0.95 : 0.4) * intensity})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.agent ? 2.2 : near ? 1.8 : 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const step = () => {
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < -20) n.x = w + 20;
        if (n.x > w + 20) n.x = -20;
        if (n.y < -20) n.y = h + 20;
        if (n.y > h + 20) n.y = -20;
      }
      for (let i = pulses.length - 1; i >= 0; i--) {
        pulses[i].t += 0.012;
        if (pulses[i].t >= 1) pulses.splice(i, 1);
      }
      if (pulses.length < 3 && Math.random() < 0.02) {
        const a = agents[Math.floor(Math.random() * agents.length)];
        const near = nodes
          .map((n, i) => ({ i, d: Math.hypot(n.x - nodes[a].x, n.y - nodes[a].y) }))
          .filter((x) => x.i !== a && x.d < LINK)
          .sort((p, q) => p.d - q.d)[0];
        if (near) pulses.push({ a, b: near.i, t: 0 });
      }
    };

    seed();
    if (still) {
      draw(0);
      return;
    }

    let raf = 0;
    let last = 0;
    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      if (time - last < 33) return; // ~30 fps is plenty for ambient motion
      last = time;
      step();
      draw(time);
    };
    raf = requestAnimationFrame(loop);

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(loop);
    };
    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    };
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(seed, 200);
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
    };
  }, [intensity]);

  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden>
      <div
        className="animate-aurora absolute -left-[20%] -top-[30%] h-[80vh] w-[70vw] rounded-full opacity-60 blur-3xl"
        style={{
          background: "radial-gradient(closest-side, oklch(0.55 0.1 60 / 0.22), transparent)",
        }}
      />
      <div
        className="animate-aurora absolute -right-[15%] top-[10%] h-[75vh] w-[60vw] rounded-full opacity-60 blur-3xl [animation-delay:-9s]"
        style={{
          background: "radial-gradient(closest-side, oklch(0.55 0.09 215 / 0.13), transparent)",
        }}
      />
      <div
        className="animate-aurora absolute -bottom-[35%] left-[20%] h-[70vh] w-[70vw] rounded-full opacity-50 blur-3xl [animation-delay:-17s]"
        style={{
          background: "radial-gradient(closest-side, oklch(0.45 0.15 28 / 0.18), transparent)",
        }}
      />
      <canvas ref={canvasRef} className="absolute inset-0" />
      {/* vignette keeps the edges calm */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 110% 85% at 50% 35%, transparent 50%, oklch(0.1 0.01 var(--hue) / 0.75))",
        }}
      />
    </div>
  );
}
