// "What it does", played rather than described: every feature gets a small live Mesh.
// Each square is a grid of dots on ink, the way Mesh sits on a dark desktop. They draw only
// while on screen, hold still under Reduce Motion (they still answer the pointer), and send
// nothing anywhere: the clock and the moon come from this device's clock, and the beat is
// synthesized in the browser and played only when someone presses Play.
(() => {
  "use strict";
  const still = window.pageStill || matchMedia("(prefers-reduced-motion: reduce)");

  // Mesh's own 5 × 7 dot font (Mesh/Machine/DotFont.swift): seven rows of five bits, top first.
  const FONT = {"A":[14,17,17,17,31,17,17],"B":[30,17,17,30,17,17,30],"C":[14,17,16,16,16,17,14],"D":[28,18,17,17,17,18,28],"E":[31,16,16,30,16,16,31],"F":[31,16,16,30,16,16,16],"G":[14,17,16,23,17,17,15],"H":[17,17,17,31,17,17,17],"I":[14,4,4,4,4,4,14],"J":[7,2,2,2,2,18,12],"K":[17,18,20,24,20,18,17],"L":[16,16,16,16,16,16,31],"M":[17,27,21,21,17,17,17],"N":[17,17,25,21,19,17,17],"O":[14,17,17,17,17,17,14],"P":[30,17,17,30,16,16,16],"Q":[14,17,17,17,21,18,13],"R":[30,17,17,30,20,18,17],"S":[15,16,16,14,1,1,30],"T":[31,4,4,4,4,4,4],"U":[17,17,17,17,17,17,14],"V":[17,17,17,17,17,10,4],"W":[17,17,17,21,21,21,10],"X":[17,17,10,4,10,17,17],"Y":[17,17,17,10,4,4,4],"Z":[31,1,2,4,8,16,31],"0":[14,17,19,21,25,17,14],"1":[4,12,4,4,4,4,14],"2":[14,17,1,2,4,8,31],"3":[31,2,4,2,1,17,14],"4":[2,6,10,18,31,2,2],"5":[31,16,30,1,1,17,14],"6":[6,8,16,30,17,17,14],"7":[31,1,2,4,8,8,8],"8":[14,17,17,14,17,17,14],"9":[14,17,17,15,1,2,12]," ":[0,0,0,0,0,0,0],".":[0,0,0,0,0,12,12],",":[0,0,0,0,12,4,8],":":[0,12,12,0,12,12,0],"-":[0,0,0,31,0,0,0],"·":[0,0,0,4,0,0,0]};
  // The set of lit cells a string makes, as "x,y" keys, with its width in cells.
  function lit(text) {
    const on = new Set();
    [...text].forEach((ch, k) => (FONT[ch] || FONT[" "]).forEach((bits, y) => {
      for (let b = 0; b < 5; b++) if (bits & (16 >> b)) on.add(`${k * 6 + b},${y}`);
    }));
    return { on, width: text.length * 6 - 1 };
  }

  // Color: the gold and magenta of Mesh's icon.
  const GOLD = [236, 182, 34], MAG = [198, 28, 204], CYAN = [40, 196, 226], PAPER = [245, 243, 235];
  const lerp = (a, b, k) => a + (b - a) * k;
  const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
  const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const wrap = (v) => ((v % 1) + 1) % 1;
  const ramp = (v) => { v = wrap(v); return v < 0.5 ? mix(GOLD, MAG, v * 2) : mix(MAG, GOLD, (v - 0.5) * 2); };
  const hue = (h) => { // a plain rainbow, for the Rainbow style
    const f = (n) => { const k = (n + h * 12) % 12; return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  };

  // A tile: one canvas, one grid of dots, its pointer, and its own clock.
  const tiles = [];
  function tile(id, spec) {
    const canvas = document.getElementById(id);
    if (!canvas || !canvas.getContext) return null;
    const T = Object.assign({
      canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, gap: 16, cols: 0, rows: 0, cells: [],
      p: { x: 0, y: 0, on: false, down: false }, t: 0, visible: false, dirty: true, lastInput: -1e9,
      state: {}, live: () => false, gapFor: () => 16, setup() {}, paint() {}, press() {}, release() {},
    }, spec);
    T.layout = () => {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      T.w = r.width; T.h = r.height;
      canvas.width = Math.round(T.w * dpr); canvas.height = Math.round(T.h * dpr);
      T.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      T.gap = T.gapFor(T.w, T.h);
      T.cols = Math.max(1, Math.floor(T.w / T.gap)); T.rows = Math.max(1, Math.floor(T.h / T.gap));
      const ox = (T.w - (T.cols - 1) * T.gap) / 2, oy = (T.h - (T.rows - 1) * T.gap) / 2;
      T.cells = [];
      for (let j = 0; j < T.rows; j++) for (let i = 0; i < T.cols; i++)
        T.cells.push({ i, j, x: ox + i * T.gap, y: oy + j * T.gap, ox: 0, oy: 0, vx: 0, vy: 0, e: 0 });
      T.setup(T);
      T.dirty = true; wake();
    };
    // Where the pointer is, or, when nobody is touching it, a slow ghost tracing a figure eight.
    T.aim = () => {
      if (T.p.on) return T.p;
      if (still.matches) return null;
      return { x: T.w * (0.5 + 0.34 * Math.sin(T.t * 0.62)), y: T.h * (0.5 + 0.3 * Math.sin(T.t * 1.24 + 0.6)), ghost: true };
    };
    T.idle = () => performance.now() - T.lastInput > 2600;
    T.dot = (x, y, r, color, a = 1) => {
      if (r <= 0.15 || a <= 0.01) return;
      T.ctx.fillStyle = rgba(color, Math.min(1, a));
      T.ctx.beginPath(); T.ctx.arc(x, y, r, 0, Math.PI * 2); T.ctx.fill();
    };
    const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const touched = () => { T.lastInput = performance.now(); T.dirty = true; wake(); };
    canvas.addEventListener("pointermove", (e) => { Object.assign(T.p, local(e), { on: true }); touched(); });
    canvas.addEventListener("pointerleave", () => { T.p.on = false; T.p.down = false; touched(); });
    canvas.addEventListener("pointercancel", () => { T.p.on = false; T.p.down = false; touched(); });
    canvas.addEventListener("pointerdown", (e) => { Object.assign(T.p, local(e), { on: true, down: true }); T.press(T, T.p); touched(); });
    canvas.addEventListener("pointerup", () => { T.p.down = false; T.release(T); touched(); });
    new ResizeObserver(T.layout).observe(canvas);
    new IntersectionObserver(([en]) => { T.visible = en.isIntersecting; if (T.visible) { T.dirty = true; wake(); } }).observe(canvas);
    // Chips and sliders that belong to this tile write into its state.
    document.querySelectorAll(`[data-tile="${id}"]`).forEach((group) => {
      const key = group.dataset.key;
      group.querySelectorAll("button[data-value]").forEach((b) => {
        if (b.getAttribute("aria-pressed") === "true") T.state[key] = b.dataset.value;
        b.addEventListener("click", () => {
          group.querySelectorAll("button[data-value]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
          T.state[key] = b.dataset.value; T.lastInput = performance.now(); T.dirty = true; wake();
        });
      });
    });
    tiles.push(T);
    return T;
  }

  // A springy follow: each dot chases its target and overshoots a little, which is the wake.
  function spring(c, tx, ty, dt) {
    if (still.matches) { c.ox = tx; c.oy = ty; return; }
    c.vx += ((tx - c.ox) * 140 - c.vx * 12) * dt;
    c.vy += ((ty - c.oy) * 140 - c.vy * 12) * dt;
    c.ox += c.vx * dt; c.oy += c.vy * dt;
  }
  const rowColor = (T, c) => mix(GOLD, MAG, T.rows > 1 ? c.j / (T.rows - 1) : 0);

  // One frame loop for every tile on screen.
  let raf = 0, last = 0;
  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    let again = false;
    for (const T of tiles) {
      if (!T.visible || !T.cells.length) continue;
      const moving = !still.matches || T.live();
      if (!moving && !T.dirty) continue;
      T.dirty = false;
      if (moving) T.t += dt;
      T.ctx.clearRect(0, 0, T.w, T.h);
      T.paint(T, T.t, moving ? dt : 1);
      if (moving) again = true;
    }
    if (again && !document.hidden) raf = requestAnimationFrame(frame); else last = 0;
  }
  function wake() { if (!raf) raf = requestAnimationFrame(frame); }
  document.addEventListener("visibilitychange", wake);
  still.addEventListener("change", () => { tiles.forEach((T) => T.layout()); wake(); });
  // Under Reduce Motion nothing animates, but the clock still tells the time.
  setInterval(() => { if (still.matches) { tiles.forEach((T) => (T.dirty = true)); wake(); } }, 1000);

  // ── Your pointer: Repel, Attract, Swirl, Magnify, with a trail and a springy wake.
  tile("f-pointer", {
    state: { mode: "repel" },
    gapFor: (w) => (w < 420 ? 13 : 16),
    paint(T, t, dt) {
      const p = T.aim(), reach = T.gap * 5.5, mode = T.state.mode;
      for (const c of T.cells) {
        let tx = 0, ty = 0, f = 0, grow = 0;
        if (p) {
          const vx = c.x - p.x, vy = c.y - p.y, d = Math.hypot(vx, vy);
          if (d < reach && d > 0.01) {
            f = (1 - d / reach) ** 2;
            const ux = vx / d, uy = vy / d;
            if (mode === "repel") { tx = ux * f * T.gap * 1.4; ty = uy * f * T.gap * 1.4; }
            else if (mode === "attract") { const m = Math.min(f * T.gap * 1.6, d * 0.8); tx = -ux * m; ty = -uy * m; }
            else if (mode === "swirl") { tx = (-uy * 1.3 - ux * 0.2) * f * T.gap; ty = (ux * 1.3 - uy * 0.2) * f * T.gap; }
            else { tx = ux * f * T.gap * 0.7; ty = uy * f * T.gap * 0.7; grow = f * 2.2; } // magnify: a lens
          }
          const near = clamp(1 - d / (T.gap * 1.8));
          c.e = Math.max(c.e * Math.exp(-dt * 2.2), near);
        } else c.e = 0;
        spring(c, tx, ty, dt);
        const r = T.gap * 0.16 * (1 + f * 0.6 + grow + c.e * 0.35);
        T.dot(c.x + c.ox, c.y + c.oy, r, mix(rowColor(T, c), PAPER, c.e * 0.45), 0.5 + 0.5 * clamp(f * 2 + c.e));
      }
    },
  });

  // ── Clicks and drags: a click sends a ring; holding and dragging pulls the dots like a magnet.
  tile("f-clicks", {
    gapFor: (w) => (w < 420 ? 13 : 16),
    setup(T) { T.ripples = T.ripples || []; T.auto = 0; },
    press(T, p) { T.ripples.push({ x: p.x, y: p.y, t: T.t, still: still.matches }); },
    paint(T, t, dt) {
      if (!still.matches && T.idle() && t - T.auto > 1.6) {
        T.auto = t;
        T.ripples.push({ x: T.w * (0.2 + 0.6 * Math.random()), y: T.h * (0.2 + 0.6 * Math.random()), t });
      }
      T.ripples = T.ripples.filter((r) => r.still || t - r.t < 2.4).slice(-6);
      const reach = T.gap * 7;
      for (const c of T.cells) {
        let tx = 0, ty = 0, glow = 0;
        for (const r of T.ripples) {
          const age = r.still ? 0.45 : t - r.t, ring = age * T.gap * 16;
          const vx = c.x - r.x, vy = c.y - r.y, d = Math.hypot(vx, vy);
          const band = Math.exp(-((d - ring) ** 2) / (2 * (T.gap * 1.3) ** 2)) * clamp(1 - age / 2.4);
          if (band > 0.01 && d > 0.01) { tx += (vx / d) * band * T.gap * 0.8; ty += (vy / d) * band * T.gap * 0.8; glow += band; }
        }
        if (T.p.down) { // the magnet
          const vx = T.p.x - c.x, vy = T.p.y - c.y, d = Math.hypot(vx, vy);
          if (d < reach && d > 0.01) { const f = (1 - d / reach) ** 1.5, m = Math.min(f * T.gap * 2.4, d * 0.85); tx += (vx / d) * m; ty += (vy / d) * m; glow += f * 0.6; }
        }
        spring(c, tx, ty, dt);
        glow = clamp(glow);
        T.dot(c.x + c.ox, c.y + c.oy, T.gap * 0.16 * (1 + glow * 0.9), mix(rowColor(T, c), PAPER, glow * 0.4), 0.45 + 0.55 * glow);
      }
      if (still.matches) T.ripples = [];
    },
  });

  // ── Music: a spectrum and a pulse on every beat, read from real audio. Press Play and the
  // browser synthesizes a short groove; Mesh's dots read it through an analyser, as the app does.
  const beat = { ctx: null, analyser: null, data: null, timer: 0, kicks: [] };
  const music = tile("f-music", {
    gapFor: (w) => (w < 420 ? 12 : 14),
    live: () => !!beat.ctx,
    setup(T) { T.levels = new Array(T.cols).fill(0); T.peaks = new Array(T.cols).fill(0); T.pulse = 0; },
    paint(T, t, dt) {
      const n = T.cols;
      let heard = false;
      if (beat.ctx && beat.analyser) {
        beat.analyser.getByteFrequencyData(beat.data);
        heard = beat.data.some((v) => v > 0);
      }
      if (heard) {
        const bins = beat.data.length;
        for (let i = 0; i < n; i++) {
          const lo = Math.floor(2 * Math.pow(bins * 0.55 / 2, i / n)), hi = Math.max(lo + 1, Math.floor(2 * Math.pow(bins * 0.55 / 2, (i + 1) / n)));
          let s = 0; for (let b = lo; b < hi; b++) s += beat.data[b];
          T.levels[i] = clamp(Math.pow(s / (hi - lo) / 255, 1.35) * 1.15);
        }
      } else {
        // Waiting to be played: a quiet idle shimmer, so the field is clearly listening.
        for (let i = 0; i < n; i++) T.levels[i] = still.matches ? 0.12 + 0.1 * Math.sin(i * 0.7) ** 2
          : 0.08 + 0.07 * (Math.sin(t * 1.7 + i * 0.45) * 0.5 + 0.5) + 0.05 * (Math.sin(t * 3.1 - i * 0.8) * 0.5 + 0.5);
      }
      if (beat.ctx) {
        const now = beat.ctx.currentTime;
        while (beat.kicks.length && beat.kicks[0] <= now) { beat.kicks.shift(); T.pulse = 1; }
      }
      T.pulse *= Math.exp(-dt * 7);
      for (let i = 0; i < n; i++) T.peaks[i] = Math.max(T.levels[i], T.peaks[i] - dt * 0.35);
      for (const c of T.cells) {
        const fromBottom = T.rows - 1 - c.j, height = T.levels[c.i] * T.rows, peakRow = Math.floor(T.peaks[c.i] * T.rows);
        const on = clamp(height - fromBottom), k = T.rows > 1 ? fromBottom / (T.rows - 1) : 0;
        const color = mix(MAG, GOLD, k);
        if (on > 0.02) T.dot(c.x, c.y, T.gap * 0.19 * (1 + T.pulse * 0.4), color, 0.35 + 0.65 * on);
        else if (fromBottom === peakRow && peakRow > 0 && beat.ctx) T.dot(c.x, c.y, T.gap * 0.17, mix(color, PAPER, 0.5), 0.9);
        else T.dot(c.x, c.y, T.gap * 0.1 * (1 + T.pulse * 0.8), color, 0.16 + T.pulse * 0.22);
      }
    },
  });
  const playButton = document.getElementById("f-music-play");
  function noise(ac) {
    const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function startBeat() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ac = new AC();
    if (ac.state !== "running") ac.resume();
    const out = ac.createGain(), comp = ac.createDynamicsCompressor(), an = ac.createAnalyser();
    an.fftSize = 512; an.smoothingTimeConstant = 0.7;
    out.gain.setValueAtTime(0, ac.currentTime); out.gain.linearRampToValueAtTime(0.32, ac.currentTime + 0.3);
    out.connect(comp); comp.connect(an); an.connect(ac.destination);
    const hiss = noise(ac);
    const env = (node, t, peak, decay) => { node.gain.setValueAtTime(peak, t); node.gain.exponentialRampToValueAtTime(0.0008, t + decay); };
    const kick = (t) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
      env(g, t, 1, 0.38); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4);
      beat.kicks.push(t);
    };
    const hiss1 = (t, freq, peak, decay) => {
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = hiss; f.type = "highpass"; f.frequency.value = freq;
      env(g, t, peak, decay); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5, decay + 0.05);
    };
    const tone = (t, freq, type, peak, decay, cutoff) => {
      const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = type; o.frequency.value = freq; f.type = "lowpass"; f.frequency.value = cutoff; f.Q.value = 4;
      env(g, t, peak, decay); o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + decay + 0.05);
    };
    // Two bars at 104 BPM, A minor then F to G, sixteen steps a bar.
    const step = 60 / 104 / 4;
    const K = [1,0,0,0, 0,0,0,0, 1,0,1,0, 0,0,0,0], S = [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,1];
    const roots = [[55, 55], [43.65, 49]], chords = [[220, 261.6, 329.6, 440], [174.6, 220, 261.6, 349.2], [196, 246.9, 293.7, 392]];
    const arp = [0, 2, 1, 3, 2, 1, 3, 2];
    let n = 0, next = ac.currentTime + 0.08;
    beat.timer = setInterval(() => {
      while (next < ac.currentTime + 0.14) {
        const s = n % 16, bar = Math.floor(n / 16) % 2;
        if (K[s]) kick(next);
        if (S[s]) { hiss1(next, 1400, 0.5, 0.17); tone(next, 190, "triangle", 0.22, 0.09, 2000); }
        if (s % 2 === 0) hiss1(next, 7000, s === 14 ? 0.2 : 0.11, s === 14 ? 0.24 : 0.05);
        if (s % 4 === 0 || s === 3 || s === 11) tone(next, roots[bar][s < 8 ? 0 : 1], "sawtooth", 0.42, 0.24, 420);
        const chord = bar === 0 ? chords[0] : s < 8 ? chords[1] : chords[2];
        tone(next, chord[arp[s % 8]] * 2, "square", 0.05, 0.2, 2600);
        next += step; n++;
      }
    }, 25);
    Object.assign(beat, { ctx: ac, analyser: an, data: new Uint8Array(an.frequencyBinCount), out, kicks: [] });
    return true;
  }
  function stopBeat() {
    if (!beat.ctx) return;
    const ac = beat.ctx;
    clearInterval(beat.timer);
    beat.out.gain.cancelScheduledValues(ac.currentTime);
    beat.out.gain.setValueAtTime(beat.out.gain.value, ac.currentTime);
    beat.out.gain.linearRampToValueAtTime(0, ac.currentTime + 0.2);
    setTimeout(() => ac.close(), 300);
    Object.assign(beat, { ctx: null, analyser: null, kicks: [] });
  }
  function setPlaying(on) {
    if (!playButton) return;
    playButton.setAttribute("aria-pressed", String(on));
    playButton.textContent = on ? "Stop" : "Play a beat";
  }
  if (playButton && music) {
    playButton.addEventListener("click", () => {
      if (beat.ctx) stopBeat(); else { startBeat(); document.dispatchEvent(new CustomEvent("mesh-sound", { detail: "beat" })); }
      setPlaying(!!beat.ctx); music.dirty = true; wake();
    });
    // One sound at a time: the track in "Hears the room" stops the beat, and the beat stops it.
    document.addEventListener("mesh-sound", (e) => { if (e.detail !== "beat" && beat.ctx) { stopBeat(); setPlaying(false); music.dirty = true; wake(); } });
    document.addEventListener("visibilitychange", () => { if (document.hidden && beat.ctx) { stopBeat(); setPlaying(false); } });
  }

  // ── The sky: the light of the hour, the moon in tonight's real phase, rain and snow.
  const SYNODIC = 29.530588853, NEW_MOON = Date.UTC(2000, 0, 6, 18, 14) / 864e5;
  function moonPhase(date) { return wrap((date.getTime() / 864e5 - NEW_MOON) / SYNODIC); }
  function phaseName(p) {
    const names = ["new moon", "waxing crescent", "first quarter", "waxing gibbous", "full moon", "waning gibbous", "last quarter", "waning crescent"];
    return names[Math.floor(wrap(p + 1 / 16) * 8)];
  }
  // Sky color at the top and the horizon through the day (hour → color), cycled.
  const SKY_TOP = [[0, [64, 82, 186]], [5.5, [120, 80, 170]], [7, [236, 150, 120]], [10, [110, 180, 240]], [16, [120, 186, 240]], [18.5, [236, 140, 60]], [20, [190, 50, 150]], [21.5, [64, 82, 186]], [24, [64, 82, 186]]];
  const SKY_LOW = [[0, [36, 40, 110]], [5.5, [236, 120, 140]], [7, [250, 196, 90]], [10, [200, 226, 250]], [16, [210, 230, 250]], [18.5, [250, 110, 50]], [20, [236, 70, 110]], [21.5, [36, 40, 110]], [24, [36, 40, 110]]];
  const skyAt = (keys, hour) => {
    for (let k = 1; k < keys.length; k++) if (hour <= keys[k][0]) {
      const [h0, c0] = keys[k - 1], [h1, c1] = keys[k];
      return mix(c0, c1, (hour - h0) / (h1 - h0));
    }
    return keys[0][1];
  };
  const daylight = (hour) => clamp(Math.min((hour - 5.5) / 2.5, (20.5 - hour) / 2.5));
  const timeInput = document.getElementById("f-sky-time"), timeOut = document.getElementById("f-sky-time-out"), moonNote = document.getElementById("f-sky-moon");
  const minutesNow = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const timeFormat = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" });
  const sky = tile("f-sky", {
    state: { weather: "rain" },
    gapFor: (w) => (w < 420 ? 12 : 15),
    setup(T) { T.drops = []; T.touchedTime = T.touchedTime || false; },
    paint(T, t, dt) {
      const minutes = T.touchedTime && timeInput ? Number(timeInput.value) : minutesNow();
      if (!T.touchedTime && timeInput && Number(timeInput.value) !== minutes) { timeInput.value = minutes; showTime(minutes, false); }
      const hour = minutes / 60, day = daylight(hour), top = skyAt(SKY_TOP, hour), low = skyAt(SKY_LOW, hour);
      // Weather: drops or flakes falling through the grid light the dots they pass.
      const weather = T.state.weather, want = weather === "rain" ? Math.round(T.cols * 0.7) : weather === "snow" ? Math.round(T.cols * 0.9) : 0;
      if (T.drops.length > want) T.drops.length = want;
      while (T.drops.length < want) T.drops.push({ x: Math.random() * T.w, y: Math.random() * T.h, s: 0.6 + Math.random() * 0.6, ph: Math.random() * 6.28 });
      const field = new Float32Array(T.cells.length);
      for (const d of T.drops) {
        if (still.matches) { /* hold the weather where it is */ }
        else if (weather === "rain") { d.y += T.h * 1.5 * d.s * dt; d.x -= T.h * 0.25 * d.s * dt; }
        else { d.y += T.h * 0.13 * d.s * dt; d.x += Math.sin(t * 1.3 + d.ph) * T.gap * 0.9 * dt; }
        if (!still.matches && d.y > T.h + T.gap) { d.y = -T.gap * Math.random() * 3; d.x = Math.random() * (T.w + T.h * 0.3); }
        if (d.x < -T.gap) d.x += T.w + T.gap * 2;
        const ci = Math.round((d.x - T.cells[0].x) / T.gap), cj = Math.round((d.y - T.cells[0].y) / T.gap);
        const light = (i, j, v) => { if (i >= 0 && i < T.cols && j >= 0 && j < T.rows) { const k = j * T.cols + i; field[k] = Math.max(field[k], v); } };
        light(ci, cj, 1);
        if (weather === "rain") { light(ci + 1, cj - 1, 0.55); light(ci + 1, cj - 2, 0.25); }
      }
      // The moon: in dots, in the corner, lit as it is tonight.
      const phase = moonPhase(new Date()), mr = Math.max(2.6, Math.min(T.rows, T.cols) * 0.2);
      const mx = T.cols - mr - 2.2, my = mr + 1.6, cosP = Math.cos(phase * Math.PI * 2);
      for (let k = 0; k < T.cells.length; k++) {
        const c = T.cells[k], dx = c.i - mx, dy = c.j - my, inMoon = dx * dx + dy * dy <= mr * mr;
        if (still.matches) c.e = field[k]; else c.e = Math.max(c.e * Math.exp(-dt * (weather === "snow" ? 3 : 10)), field[k]);
        if (inMoon) {
          const half = Math.sqrt(Math.max(0, mr * mr - dy * dy)), edge = half * cosP;
          const isLit = phase < 0.5 ? dx >= edge : dx <= -edge;
          T.dot(c.x, c.y, T.gap * (isLit ? 0.3 : 0.14), [246, 240, 214], isLit ? 0.95 - day * 0.45 : 0.14);
          continue;
        }
        const base = mix(top, low, T.rows > 1 ? c.j / (T.rows - 1) : 0);
        const color = c.e > 0.02 ? mix(base, weather === "snow" ? [255, 255, 255] : [200, 225, 255], c.e) : base;
        T.dot(c.x, c.y, T.gap * (0.14 + c.e * 0.12), color, 0.3 + day * 0.35 + c.e * 0.5);
      }
      if (moonNote && moonNote.dataset.phase !== phaseName(phase)) {
        moonNote.dataset.phase = phaseName(phase);
        moonNote.textContent = `The moon is tonight's, from your clock: ${phaseName(phase)}, ${Math.round((1 - cosP) * 50)}% lit.`;
      }
    },
  });
  function showTime(minutes, chosen) {
    if (!timeOut) return;
    const d = new Date(); d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    timeOut.textContent = timeFormat.format(d) + (chosen ? "" : " (now)");
  }
  if (timeInput && sky) {
    timeInput.value = minutesNow(); showTime(minutesNow(), false);
    timeInput.addEventListener("input", () => { sky.touchedTime = true; showTime(Number(timeInput.value), true); sky.dirty = true; wake(); });
  }

  // ── Clock and looks: this device's time in Mesh's dot font, under each of Mesh's color motions.
  const hour12 = (() => { try { return /h1[12]/.test(new Intl.DateTimeFormat([], { hour: "numeric" }).resolvedOptions().hourCycle || ""); } catch (e) { return false; } })();
  tile("f-clock", {
    state: { motion: "sweep" },
    gapFor: (w) => Math.min(15, w / 34),
    paint(T, t, dt) {
      const now = new Date(), h = now.getHours(), m = now.getMinutes(), sec = now.getSeconds();
      const hh = hour12 ? String(h % 12 || 12) : String(h).padStart(2, "0");
      const colon = still.matches || sec % 2 === 0 ? ":" : " ";
      const text = `${hh}${colon}${String(m).padStart(2, "0")}`, glyph = lit(text);
      const x0 = Math.floor((T.cols - glyph.width) / 2), y0 = Math.floor((T.rows - 7) / 2) - 1;
      const barY = y0 + 9, barLit = Math.round(((sec + now.getMilliseconds() / 1000) / 60) * glyph.width);
      const cx = (T.cols - 1) / 2, cy = (T.rows - 1) / 2, maxd = Math.hypot(cx, cy), motion = T.state.motion, s = still.matches ? 0 : t;
      for (const c of T.cells) {
        let v;
        if (motion === "still") v = (T.rows > 1 ? c.j / (T.rows - 1) : 0) * 0.5;
        else if (motion === "cycle") v = s * 0.09;
        else if (motion === "sweep") v = c.i / T.cols * 0.9 - s * 0.16;
        else if (motion === "radial") v = Math.hypot(c.i - cx, c.j - cy) / maxd * 0.9 - s * 0.2;
        else if (motion === "vortex") v = Math.atan2(c.j - cy, c.i - cx) / (Math.PI * 2) + Math.hypot(c.i - cx, c.j - cy) / maxd * 0.25 - s * 0.12;
        else v = 0.5 + 0.22 * Math.sin(c.i * 0.33 + s) + 0.18 * Math.sin(c.j * 0.47 - s * 1.3) + 0.14 * Math.sin((c.i + c.j) * 0.21 + s * 0.7);
        const color = motion === "still" ? mix(GOLD, MAG, v * 2) : ramp(v);
        const on = glyph.on.has(`${c.i - x0},${c.j - y0}`);
        const bar = c.j === barY && c.i >= x0 && c.i < x0 + glyph.width;
        if (on) T.dot(c.x, c.y, T.gap * 0.36, color, 1);
        else if (bar) T.dot(c.x, c.y, T.gap * (c.i - x0 < barLit ? 0.2 : 0.1), color, c.i - x0 < barLit ? 0.85 : 0.2);
        else T.dot(c.x, c.y, T.gap * 0.13, color, 0.24);
      }
    },
  });

  // ── Reveal: the dots stay hidden so the wallpaper shows, until the pointer wakes them.
  tile("f-reveal", {
    gapFor: (w) => (w < 420 ? 13 : 16),
    press(T, p) { T.ring = { x: p.x, y: p.y, t: T.t }; },
    paint(T, t, dt) {
      const p = T.aim(), reach = T.gap * 4.2;
      for (const c of T.cells) {
        let want = 0;
        if (p) {
          const vx = c.x - p.x, vy = c.y - p.y, d = Math.hypot(vx, vy), a = Math.atan2(vy, vx);
          // An organic edge: the reach breathes with the angle and time, never a perfect circle.
          const edge = reach * (0.8 + 0.14 * Math.sin(a * 3 + t * 1.9) + 0.09 * Math.sin(a * 5 - t * 1.3) + 0.06 * Math.sin(c.i * 1.7 + c.j * 2.3));
          want = clamp((edge - d) / (T.gap * 1.6));
        }
        if (T.ring) {
          const age = still.matches ? 0.5 : t - T.ring.t, d = Math.hypot(c.x - T.ring.x, c.y - T.ring.y);
          want = Math.max(want, Math.exp(-((d - age * T.gap * 14) ** 2) / (2 * (T.gap * 1.2) ** 2)) * clamp(1 - age / 2.5));
        }
        c.e = still.matches ? want : Math.max(want, c.e - dt * 0.45);
        if (c.e > 0.01) T.dot(c.x, c.y, T.gap * 0.17 * (0.55 + 0.45 * c.e), mix(rowColor(T, c), PAPER, 0.15), c.e);
      }
      if (T.ring && (still.matches || t - T.ring.t > 2.5)) T.ring = null;
    },
  });

  // ── Settings: a few of Mesh's controls, with the live preview beside them.
  const knobs = { spacing: document.getElementById("f-tune-spacing"), size: document.getElementById("f-tune-size"), wave: document.getElementById("f-tune-wave") };
  const tune = tile("f-tune", {
    state: { style: "dual" },
    gapFor: () => (knobs.spacing ? Number(knobs.spacing.value) : 18),
    paint(T, t, dt) {
      const size = knobs.size ? Number(knobs.size.value) / 100 : 0.35, wave = knobs.wave ? Number(knobs.wave.value) / 100 : 0.4;
      const p = T.aim(), reach = T.gap * 4, style = T.state.style, s = still.matches ? 0 : t;
      for (const c of T.cells) {
        const k = (c.i + c.j) / (T.cols + T.rows);
        const color = style === "mono" ? GOLD : style === "dual" ? rowColor(T, c)
          : style === "tri" ? (k < 0.5 ? mix(GOLD, MAG, k * 2) : mix(MAG, CYAN, (k - 0.5) * 2)) : hue(wrap(k + s * 0.05));
        let tx = 0, ty = 0;
        if (p && !p.ghost) {
          const vx = c.x - p.x, vy = c.y - p.y, d = Math.hypot(vx, vy);
          if (d < reach && d > 0.01) { const f = (1 - d / reach) ** 2; tx = (vx / d) * f * T.gap; ty = (vy / d) * f * T.gap; }
        }
        spring(c, tx, ty, dt);
        const swell = 1 + wave * 0.6 * Math.sin(s * 1.6 + c.i * 0.38 + c.j * 0.24);
        T.dot(c.x + c.ox, c.y + c.oy, Math.max(0.6, T.gap * size * 0.5 * swell), color, 0.92);
      }
    },
  });
  Object.entries(knobs).forEach(([name, input]) => {
    if (!input || !tune) return;
    const out = document.getElementById(`${input.id}-out`);
    const show = () => { if (out) out.textContent = name === "spacing" ? `${input.value} px` : `${input.value}%`; };
    show();
    input.addEventListener("input", () => { show(); if (name === "spacing") tune.layout(); tune.dirty = true; wake(); });
  });

  // ── Asks for nothing: Mesh's dot font on a little sign.
  const SIGN = "NO ACCOUNT · NO TRACKING · NOTHING ON UNTIL YOU SAY SO, EXCEPT A DAILY UPDATE CHECK · ";
  const signText = lit(SIGN), signWords = ["NO ACCOUNT", "NO TRACKING", "ALL OFF", "BUT UPDATES"].map(lit);
  tile("f-nothing", {
    gapFor: (w, h) => (still.matches ? Math.min(h / 11, w / 68) : h / 13),
    paint(T, t) {
      const y0 = Math.floor((T.rows - 7) / 2), loop = signText.width + 1;
      let glyph = signText, shift = Math.floor(t * 11);
      if (still.matches) { glyph = signWords[Math.floor(Date.now() / 3000) % signWords.length]; shift = -Math.floor((T.cols - glyph.width) / 2); }
      for (const c of T.cells) {
        const gx = still.matches ? c.i + shift : (c.i + shift) % loop;
        const on = glyph.on.has(`${gx},${c.j - y0}`);
        const color = ramp(c.i / T.cols * 0.6 - t * 0.05);
        T.dot(c.x, c.y, T.gap * (on ? 0.36 : 0.13), color, on ? 1 : 0.16);
      }
    },
  });
})();
