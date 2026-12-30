// "Hears the room. Hears your Mac.": Mesh's two spectrums, the way the app lays them out.
// The microphone hangs from the top and the Mac's own sound rises from the bottom, 64 bands
// from 40 Hz to 8 kHz in VU green, yellow and red, each bar holding its peak for half a second,
// and every kick moves the dots one of the app's two ways: a ring out from the middle (Ripple),
// or a curved wave in from the left and right edges (Surge).
//
// The bottom half plays a CC0 track ("Techno 4" by Pro Sensory, via OpenGameArt). Its spectrum
// and kicks are baked into audio/techno-4.spectrum and .json, so it runs muted with no click and
// no audio work in the page; "Sound on" plays the same track in step. The microphone is used only
// after "Try my microphone" is pressed and the browser allows it. It becomes levels here, in the
// page, and is never recorded or sent. Under Reduce Motion nothing moves until one is turned on.
(() => {
  "use strict";
  const canvas = document.getElementById("listen");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const still = window.pageStill || matchMedia("(prefers-reduced-motion: reduce)");
  const micButton = document.getElementById("listen-mic");
  const soundButton = document.getElementById("listen-sound");
  const status = document.getElementById("listen-status");
  const micTag = document.getElementById("listen-mic-tag");
  const macTag = document.getElementById("listen-mac-tag");
  const bassButtons = [...document.querySelectorAll("#listen-bass button")];
  let surge = false;
  const TRACK = "audio/techno-4";
  const BANDS = 64, HOLD = 0.5, LO = 40, HI = 8000;

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const GREEN = "rgb(13,242,38)", YELLOW = "rgb(255,217,0)", RED = "rgb(255,26,13)";
  const vu = (frac) => (frac < 0.7 ? GREEN : frac < 0.85 ? YELLOW : RED); // Shaders.metal vuColor
  const GOLD = [236, 182, 34], MAG = [198, 28, 204];

  let w = 0, h = 0, dpr = 1, gap = 14, cols = 0, rows = 0, half = 0, ox = 0, oy = 0;
  let heldMac = [], heldMic = [];
  const pointer = { x: -1e4, y: -1e4, on: false };
  const ripples = [];

  // ── The track: baked spectrum, kicks, and a clock that runs whether or not it's heard.
  const track = { data: null, meta: null, base: 0, since: performance.now(), audio: null, kick: 0, last: 0 };
  function trackTime(now) {
    const m = track.meta;
    if (!m) return 0;
    const a = track.audio;
    if (a && !a.paused && a.readyState >= 2) return a.currentTime % m.duration;
    return (track.base + (now - track.since) / 1000) % m.duration;
  }
  function trackBands(t, out) {
    const m = track.meta, d = track.data;
    const f = t * m.fps, i0 = Math.min(m.frames - 1, Math.floor(f)), i1 = (i0 + 1) % m.frames, k = f - Math.floor(f);
    for (let b = 0; b < BANDS; b++) out[b] = (d[i0 * BANDS + b] * (1 - k) + d[i1 * BANDS + b] * k) / 255;
  }
  let loading = null;
  function load() {
    if (loading) return loading;
    loading = Promise.all([
      fetch(TRACK + ".json").then((r) => r.json()),
      fetch(TRACK + ".spectrum").then((r) => r.arrayBuffer()),
    ]).then(([meta, buf]) => {
      track.meta = meta; track.data = new Uint8Array(buf);
      // Under Reduce Motion the still frame shows the track mid-song, not its quiet start.
      track.base = still.matches ? 30 : 0; track.since = performance.now();
      wake();
    }).catch(() => { loading = null; });
    return loading;
  }

  // ── The microphone: a live analyser, each band measured above its own noise floor.
  const mic = { ctx: null, stream: null, an: null, buf: null, floor: new Float32Array(BANDS).fill(-90), on: false };
  let binsFor = null;
  async function startMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      say("This browser can't share a microphone with this page."); return;
    }
    micButton.disabled = true; micButton.textContent = "Asking…";
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state !== "running") await ac.resume();
      const an = ac.createAnalyser();
      an.fftSize = 4096; an.smoothingTimeConstant = 0.55; an.minDecibels = -110; an.maxDecibels = -10;
      ac.createMediaStreamSource(stream).connect(an); // to the analyser only: nothing is played back
      Object.assign(mic, { ctx: ac, stream, an, buf: new Float32Array(an.frequencyBinCount), on: true });
      mic.floor.fill(-90);
      const hz = ac.sampleRate / an.fftSize, edges = [];
      for (let b = 0; b <= BANDS; b++) edges.push(LO * Math.pow(HI / LO, b / BANDS));
      binsFor = edges.slice(0, BANDS).map((e, b) => [Math.max(1, Math.floor(e / hz)), Math.max(1, Math.ceil(edges[b + 1] / hz))]);
      say("Listening. Your microphone is heard only on this page, as levels; nothing is recorded or sent.");
    } catch (e) {
      if (stream) stream.getTracks().forEach((t) => t.stop());   // allowed, but unusable: let go of it
      say(e && e.name === "NotAllowedError"
        ? "Your browser said no. To try it, allow the microphone for this site in the browser's settings."
        : "No microphone was found to listen to.");
    }
    micButton.disabled = false; setMic(mic.on);
  }
  function stopMic() {
    if (mic.stream) mic.stream.getTracks().forEach((t) => t.stop());
    if (mic.ctx) mic.ctx.close();
    Object.assign(mic, { ctx: null, stream: null, an: null, on: false });
    say("Microphone off.");
    setMic(false);
  }
  function micBands(dt, out) {
    mic.an.getFloatFrequencyData(mic.buf);
    for (let b = 0; b < BANDS; b++) {
      const [a, z] = binsFor[b];
      let db = -140;
      for (let i = a; i <= z && i < mic.buf.length; i++) if (mic.buf[i] > db) db = mic.buf[i];
      // The floor drops at once and creeps up 4 dB a second, so a quiet room reads as quiet.
      mic.floor[b] = db < mic.floor[b] ? db : mic.floor[b] + 4 * dt;
      out[b] = clamp((db - mic.floor[b] - 4) / 32) ** 1.2;
    }
  }

  // ── Bars, the app's way: each column lerps into the bands; a bar jumps up and decays over HOLD.
  function hold(src, held, dt) {
    const decay = Math.exp((-4.6 * dt) / HOLD);
    for (let c = 0; c < cols; c++) {
      const f = cols > 1 ? (c * (BANDS - 1)) / (cols - 1) : 0, i = Math.min(BANDS - 2, Math.floor(f)), k = f - i;
      const v = src ? src[i] * (1 - k) + src[i + 1] * k : 0;
      held[c] = v >= held[c] ? v : Math.max(v, held[c] * decay);
    }
  }

  function layout() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gap = w < 560 ? 9 : w < 900 ? 12 : 14;
    cols = Math.max(8, Math.floor(w / gap));
    rows = Math.max(9, Math.floor(h / gap)); if (rows % 2 === 0) rows--; // an odd count leaves a seam row
    half = (rows - 1) / 2;
    ox = (w - (cols - 1) * gap) / 2; oy = (h - (rows - 1) * gap) / 2;
    heldMac = new Array(cols).fill(0); heldMic = new Array(cols).fill(0);
    dirty = true; wake();
  }

  const macNow = new Float32Array(BANDS), micNow = new Float32Array(BANDS);
  let frame = 0, visible = false, dirty = true, prev = performance.now();
  function live() { return !still.matches || mic.on || (track.audio && !track.audio.paused); }

  function draw(now) {
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    const sec = now / 1000;
    const moving = live();
    // The Mac's sound, from the baked track; a ring on every kick it passes.
    if (track.meta) {
      const t = trackTime(now);
      if (t < track.last - 1) track.kick = 0; // looped
      const kicks = track.meta.kicks;
      if (Math.abs(t - track.last) > 1) { track.kick = 0; while (track.kick < kicks.length && kicks[track.kick] < t) track.kick++; }
      while (track.kick < kicks.length && kicks[track.kick] <= t) {
        if (moving && !still.matches) ripples.push({ t: sec, surge });
        track.kick++;
      }
      track.last = t;
      trackBands(t, macNow);
      hold(macNow, heldMac, moving ? dt : 1);
    }
    if (mic.on && mic.an) { micBands(dt, micNow); hold(micNow, heldMic, dt); } else hold(null, heldMic, dt);
    for (let k = ripples.length - 1; k >= 0; k--) if (sec - ripples[k].t > 1.6) ripples.splice(k, 1);

    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, reach = gap * 6, speed = Math.hypot(w, h) * 0.42, roll = w * 0.42, base = gap * 0.2;
    for (let j = 0; j < rows; j++) {
      const top = j < half, seam = j === half;
      // How far into its half this row sits, measured from that half's own edge (0 at the edge).
      const frac = top ? j / (half - 1 || 1) : (rows - 1 - j) / (half - 1 || 1);
      const y0 = oy + j * gap;
      for (let c = 0; c < cols; c++) {
        let x = ox + c * gap, y = y0, s = 1, ring = 0;
        if (!still.matches) {
          for (const r of ripples) {
            const age = sec - r.t;
            if (r.surge) {
              // Surge: from each side at once, the middle of the wave leading and its corners behind.
              const lag = ((j / (rows - 1) - 0.5) * 2) ** 2 * gap * 5, fade = 1 - age / 1.6;
              for (const side of [1, -1]) {
                const into = side > 0 ? x : w - x, wave = Math.exp(-((into + lag - age * roll) ** 2) / (2 * (gap * 2.6) ** 2)) * fade;
                if (wave > 0.01) { x += side * wave * gap * 0.55; ring = Math.max(ring, wave); }
              }
              continue;
            }
            const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
            const band = Math.exp(-((d - age * speed) ** 2) / (2 * (gap * 2.2) ** 2)) * (1 - age / 1.6);
            if (band > 0.01) { x += (dx / d) * band * gap * 0.55; y += (dy / d) * band * gap * 0.55; ring = Math.max(ring, band); }
          }
          if (pointer.on) {
            const dx = x - pointer.x, dy = y - pointer.y, d = Math.hypot(dx, dy);
            if (d < reach && d > 0.01) { const f = (1 - d / reach) ** 2; x += (dx / d) * f * gap * 0.8; y += (dy / d) * f * gap * 0.8; s += f * 0.7; }
          }
        }
        const fill = seam ? 0 : top ? heldMic[c] : heldMac[c];
        if (!seam && frac < fill) {
          ctx.fillStyle = vu(frac);
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(x, y, base * 1.9 * s + ring * gap * 0.12, 0, 6.2832); ctx.fill();
        } else {
          // A resting dot; the bass ring lights it in Mesh's gold and magenta as it passes.
          const k = (c / cols + sec * 0.05) % 1, g = k < 0.5 ? k * 2 : 2 - k * 2;
          const rgb = ring > 0.02 ? [GOLD[0] + (MAG[0] - GOLD[0]) * g, GOLD[1] + (MAG[1] - GOLD[1]) * g, GOLD[2] + (MAG[2] - GOLD[2]) * g] : [245, 243, 235];
          ctx.fillStyle = `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
          ctx.globalAlpha = clamp((seam ? 0.2 : 0.13) + ring * 0.85);
          ctx.beginPath(); ctx.arc(x, y, base * s * (1 + ring * 0.9), 0, 6.2832); ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function loop(now) {
    frame = 0;
    if (!visible) return;
    draw(now); dirty = false;
    if (live()) frame = requestAnimationFrame(loop);
  }
  function wake() {
    if (frame || !visible) return;
    if (live() || dirty) frame = requestAnimationFrame(loop);
  }

  // ── Buttons and the words beside them.
  function say(text) { if (status) status.textContent = text; }
  function setMic(on) {
    micButton.setAttribute("aria-pressed", String(on));
    micButton.textContent = on ? "Stop my microphone" : "Try my microphone";
    if (micTag) micTag.textContent = on ? "Microphone · listening" : "Microphone · off";
    dirty = true; wake();
  }
  function setSound(on) {
    soundButton.setAttribute("aria-pressed", String(on));
    if (macTag) macTag.textContent = on ? "Your Mac · sound on" : "Your Mac · playing, muted";
    dirty = true; wake();
  }
  async function soundOn() {
    await load();
    if (!track.meta) return;
    if (!track.audio) { track.audio = new Audio(TRACK + ".mp3"); track.audio.loop = true; track.audio.preload = "auto"; }
    track.audio.currentTime = trackTime(performance.now()); // pick up where the muted clock is
    try { await track.audio.play(); } catch (e) { say("The browser wouldn't play the sound."); return; }
    document.dispatchEvent(new CustomEvent("mesh-sound", { detail: "listen" }));
    setSound(true);
  }
  function soundOff() {
    if (!track.audio || track.audio.paused) { setSound(false); return; }
    track.base = track.audio.currentTime; track.since = performance.now();
    track.audio.pause();
    setSound(false);
  }
  bassButtons.forEach((b) => b.addEventListener("click", () => {
    surge = b.dataset.value === "surge";
    bassButtons.forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
    ripples.length = 0; // show the new one at once, not at the next kick
    if (!still.matches) ripples.push({ t: performance.now() / 1000, surge });
    dirty = true; wake();
  }));
  if (micButton) micButton.addEventListener("click", () => (mic.on ? stopMic() : startMic()));
  if (soundButton) soundButton.addEventListener("click", () => (track.audio && !track.audio.paused ? soundOff() : soundOn()));
  // One sound at a time: the beat in "What it does" stops this, and this stops it.
  document.addEventListener("mesh-sound", (e) => { if (e.detail !== "listen") soundOff(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { soundOff(); if (mic.on) stopMic(); } });

  const toLocal = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener("pointermove", (e) => { Object.assign(pointer, toLocal(e), { on: true }); dirty = true; wake(); });
  canvas.addEventListener("pointerleave", () => { pointer.on = false; dirty = true; wake(); });

  new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible) { load(); prev = performance.now(); dirty = true; wake(); }
  }, { rootMargin: "200px 0px" }).observe(canvas);
  new ResizeObserver(layout).observe(canvas);
  still.addEventListener("change", () => { dirty = true; wake(); });
  layout();
})();
