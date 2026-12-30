// A small live Mesh in the page: a field of dots that leans away from the pointer and ripples
// where you click or tap. Colors follow Mesh's icon, gold at the top to magenta at the bottom.
// Draws only while on screen; holds still when the reader asks for reduced motion.
(() => {
  const canvas = document.getElementById("mesh-demo");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const still = window.pageStill || matchMedia("(prefers-reduced-motion: reduce)");
  let w = 0, h = 0, dpr = 1, dots = [], gap = 22;
  let pointer = { x: -1e4, y: -1e4, on: false };
  const ripples = [];
  let visible = true, frame = 0, t0 = performance.now();

  const top = [232, 170, 40], bottom = [196, 24, 200];
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));

  function layout() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gap = w < 520 ? 18 : 24;
    dots = [];
    const cols = Math.floor(w / gap), rows = Math.floor(h / gap);
    const ox = (w - (cols - 1) * gap) / 2, oy = (h - (rows - 1) * gap) / 2;
    for (let j = 0; j < rows; j++) {
      const c = mix(top, bottom, rows > 1 ? j / (rows - 1) : 0);
      for (let i = 0; i < cols; i++) dots.push({ x: ox + i * gap, y: oy + j * gap, c: `rgb(${c[0]},${c[1]},${c[2]})` });
    }
    draw(performance.now());
  }

  function draw(now) {
    const t = (now - t0) / 1000;
    ctx.clearRect(0, 0, w, h);
    const reach = gap * 5;
    for (let k = ripples.length - 1; k >= 0; k--) if (t - ripples[k].t > 2.2) ripples.splice(k, 1);
    for (const d of dots) {
      let dx = 0, dy = 0, s = 1;
      if (!still.matches) {
        // a slow swell so the field feels alive at rest
        s += 0.18 * Math.sin(t * 1.3 + d.x * 0.018 + d.y * 0.011);
        if (pointer.on) {
          const px = d.x - pointer.x, py = d.y - pointer.y, dist = Math.hypot(px, py);
          if (dist < reach && dist > 0.01) {
            const f = (1 - dist / reach) ** 2;
            dx += (px / dist) * f * gap * 0.9; dy += (py / dist) * f * gap * 0.9;
            s += f * 0.9;
          }
        }
        for (const r of ripples) {
          const age = t - r.t, ring = age * 260, px = d.x - r.x, py = d.y - r.y, dist = Math.hypot(px, py);
          const band = Math.exp(-((dist - ring) ** 2) / (2 * 22 * 22)) * Math.max(0, 1 - age / 2.2);
          if (band > 0.01 && dist > 0.01) { dx += (px / dist) * band * gap * 0.6; dy += (py / dist) * band * gap * 0.6; s += band * 1.1; }
        }
      }
      ctx.fillStyle = d.c;
      ctx.beginPath();
      ctx.arc(d.x + dx, d.y + dy, Math.max(0.6, gap * 0.17 * s), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop(now) {
    frame = 0;
    draw(now);
    if (visible && !still.matches) frame = requestAnimationFrame(loop);
  }
  function start() { if (!frame && visible && !still.matches) frame = requestAnimationFrame(loop); }

  const toLocal = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener("pointermove", (e) => { Object.assign(pointer, toLocal(e), { on: true }); start(); });
  canvas.addEventListener("pointerleave", () => { pointer.on = false; });
  canvas.addEventListener("pointerdown", (e) => { const p = toLocal(e); ripples.push({ x: p.x, y: p.y, t: (performance.now() - t0) / 1000 }); start(); });

  new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) start(); }).observe(canvas);
  new ResizeObserver(layout).observe(canvas);
  still.addEventListener("change", () => { draw(performance.now()); start(); });
  layout(); start();
})();
