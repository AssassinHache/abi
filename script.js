(() => {
  "use strict";

  const canvas = document.getElementById("galaxy");
  const button = document.getElementById("ver");
  if (!(canvas instanceof HTMLCanvasElement)) return;
  if (!(button instanceof HTMLButtonElement)) return;

  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;

  const state = {
    dpr: 1,
    width: 0,
    height: 0,
    cx: 0,
    cy: 0,
    t0: performance.now(),
    last: performance.now(),
    mouseX: 0,
    mouseY: 0,
    mouseActive: false,
    mode: "free", // free | text
    sequence: null,
  };

  function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
  }

  function resize() {
    state.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const rect = canvas.getBoundingClientRect();
    state.width = Math.max(1, Math.floor(rect.width * state.dpr));
    state.height = Math.max(1, Math.floor(rect.height * state.dpr));
    canvas.width = state.width;
    canvas.height = state.height;
    state.cx = state.width * 0.5;
    state.cy = state.height * 0.5;
  }

  // --- Starfield (optimizado con arrays tipados) ---
  const field = {
    count: 0,
    x: null,
    y: null,
    vx: null,
    vy: null,
    depth: null,
    size: null,
    baseA: null,
    phase: null,
    tw: null,
    tx: null,
    ty: null,
    cr: null,
    cg: null,
    cb: null,
  };

  function makeField() {
    const area = state.width * state.height;
    const target = clamp(Math.floor(area / (3600 * state.dpr)), 1800, 9000);

    field.count = target;
    field.x = new Float32Array(target);
    field.y = new Float32Array(target);
    field.vx = new Float32Array(target);
    field.vy = new Float32Array(target);
    field.depth = new Float32Array(target);
    field.size = new Float32Array(target);
    field.baseA = new Float32Array(target);
    field.phase = new Float32Array(target);
    field.tw = new Float32Array(target);
    field.tx = new Float32Array(target);
    field.ty = new Float32Array(target);
    field.cr = new Uint16Array(target);
    field.cg = new Uint16Array(target);
    field.cb = new Uint16Array(target);

    for (let i = 0; i < target; i++) {
      field.x[i] = Math.random() * state.width;
      field.y[i] = Math.random() * state.height;
      // Base casi estática; el mouse “activa” el movimiento local.
      field.vx[i] = (Math.random() - 0.5) * 0.35;
      field.vy[i] = (Math.random() - 0.5) * 0.35;
      const d = Math.random();
      field.depth[i] = d;
      field.size[i] = (0.6 + d * 1.9) * state.dpr;
      field.baseA[i] = 0.18 + d * 0.62;
      field.phase[i] = Math.random() * Math.PI * 2;
      field.tw[i] = 0.6 + Math.random() * 1.1;
      field.tx[i] = field.x[i];
      field.ty[i] = field.y[i];

      field.cr[i] = 255;
      field.cg[i] = 255;
      field.cb[i] = 255;
    }
  }

  function setAllStarColor(r, g, b) {
    for (let i = 0; i < field.count; i++) {
      field.cr[i] = r;
      field.cg[i] = g;
      field.cb[i] = b;
    }
  }

  function clearBackground() {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, state.width, state.height);
    const g = ctx.createRadialGradient(state.cx, state.cy, 0, state.cx, state.cy, Math.max(state.width, state.height) * 0.75);
    g.addColorStop(0, "rgba(10, 12, 40, 0.0)");
    g.addColorStop(0.5, "rgba(6, 8, 28, 0.18)");
    g.addColorStop(1, "rgba(0, 0, 0, 0.85)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, state.width, state.height);
  }

  function updateFree(dt) {
    // La mayoría queda casi quieta; cerca del mouse son repelidas (evitan el área).
    const mx = state.mouseActive ? state.mouseX : state.cx;
    const my = state.mouseActive ? state.mouseY : state.cy;
    const radius = Math.min(state.width, state.height) * 0.07;
    const r2 = radius * radius;
    const pushBase = 520; // px/s^2 aprox (se escala con dt)

    for (let i = 0; i < field.count; i++) {
      let x = field.x[i];
      let y = field.y[i];

      // Drift mínimo para evitar que se “congele” completamente.
      x += field.vx[i] * dt;
      y += field.vy[i] * dt;

      if (state.mouseActive) {
        const dx = x - mx;
        const dy = y - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2) {
          // Repulsión radial para vaciar el área del cursor
          const d = field.depth[i];
          const dist = Math.sqrt(d2) + 1e-6;
          const nx = dx / dist;
          const ny = dy / dist;
          const strength = (1 - dist / radius) * (0.35 + d);
          const push = pushBase * strength;

          // Empuje tipo aceleración + un snap mínimo para evitar que queden “dentro”
          field.vx[i] += nx * push * dt;
          field.vy[i] += ny * push * dt;

          const minDist = radius * 0.98;
          if (dist < minDist) {
            const corr = (minDist - dist) * 0.9;
            x += nx * corr;
            y += ny * corr;
          }
        }
      }

      if (x < 0) x += state.width;
      if (x >= state.width) x -= state.width;
      if (y < 0) y += state.height;
      if (y >= state.height) y -= state.height;

      field.x[i] = x;
      field.y[i] = y;
      field.tx[i] = x;
      field.ty[i] = y;
    }
  }

  function updateText(dt) {
    // Spring hacia el texto
    const k = 10.5; // rigidez
    const damp = 0.86;
    for (let i = 0; i < field.count; i++) {
      const dx = field.tx[i] - field.x[i];
      const dy = field.ty[i] - field.y[i];
      field.vx[i] = (field.vx[i] + dx * k * dt) * damp;
      field.vy[i] = (field.vy[i] + dy * k * dt) * damp;
      field.x[i] += field.vx[i] * dt;
      field.y[i] += field.vy[i] * dt;
    }
  }

  function draw(time) {
    clearBackground();

    const alphaMul = state.mode === "text" ? 0.55 : 1.0;
    const haloMul = state.mode === "text" ? 0.55 : 1.0;

    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < field.count; i++) {
      const d = field.depth[i];
      const px = field.x[i];
      const py = field.y[i];
      const twinkle = 0.78 + 0.22 * Math.sin(time * (0.9 + field.tw[i]) + field.phase[i]);
      const a = clamp(field.baseA[i] * twinkle * alphaMul, 0, 1);

      const rC = field.cr[i] | 0;
      const gC = field.cg[i] | 0;
      const bC = field.cb[i] | 0;

      // Estrellas muy pequeñas como rect
      const r = field.size[i];
      if (r <= 1.15 * state.dpr) {
        ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, ${a})`;
        ctx.fillRect(px, py, 1, 1);
      } else {
        ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, ${a})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        if (d > 0.85) {
          ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, ${a * 0.12 * haloMul})`;
          ctx.beginPath();
          ctx.arc(px, py, r * 3.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // --- Texto: "quieres" ---
  const textCanvas = document.createElement("canvas");
  const textCtx = textCanvas.getContext("2d");

  function fitFontSize(ctx2d, text, startSize, maxWidth) {
    let size = startSize;
    while (size > 12) {
      ctx2d.font = `800 ${size}px system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Noto Sans, Helvetica, Arial`;
      const w = ctx2d.measureText(text).width;
      if (w <= maxWidth) break;
      size = Math.floor(size * 0.92);
    }
    return size;
  }

  function drawHeartMask(ctx2d) {
    const s = Math.min(state.width, state.height);
    const size = s * 0.24;
    const x = state.width / 2;
    const y = state.height / 2;

    function heartPath(c) {
      c.beginPath();
      // Corazón basado en curvas bezier (coordenadas normalizadas)
      c.moveTo(0, -0.2);
      c.bezierCurveTo(0.55, -0.75, 1.3, -0.05, 0, 1.05);
      c.bezierCurveTo(-1.3, -0.05, -0.55, -0.75, 0, -0.2);
      c.closePath();
    }

    // Contornos concéntricos finos (sin relleno)
    ctx2d.save();
    ctx2d.translate(x, y);
    ctx2d.lineJoin = "round";
    ctx2d.lineCap = "round";
    ctx2d.strokeStyle = "#fff";

    const rings = 4;
    for (let i = 0; i < rings; i++) {
      const k = 1 - i * 0.12;
      ctx2d.save();
      ctx2d.scale(size * k, size * k);
      heartPath(ctx2d);
      // Grosor fino (en unidades normalizadas)
      ctx2d.lineWidth = 0.045;
      ctx2d.stroke();
      ctx2d.restore();
    }

    ctx2d.restore();
  }

  function computeMaskTargets(drawMaskFn) {
    if (!textCtx) return;

    textCanvas.width = state.width;
    textCanvas.height = state.height;

    // Fondo transparente: así el alpha solo existe donde se dibuja la máscara.
    textCtx.clearRect(0, 0, state.width, state.height);
    textCtx.fillStyle = "#fff";
    drawMaskFn(textCtx);

    const img = textCtx.getImageData(0, 0, state.width, state.height);
    const data = img.data;

    const points = [];
    // Más denso para capturar detalles finos (p. ej. la punta del corazón)
    const step = clamp(Math.floor(2 * state.dpr), 2, 4);
    for (let y = 0; y < state.height; y += step) {
      for (let x = 0; x < state.width; x += step) {
        const idx = (y * state.width + x) * 4;
        if (data[idx + 3] > 10) points.push([x, y]);
      }
    }

    if (points.length === 0) return;

    // Distribuir por toda la lista para no “cortar” arriba cuando hay más puntos que estrellas.
    for (let i = 0; i < field.count; i++) {
      const idx = Math.floor((i / Math.max(1, field.count - 1)) * (points.length - 1));
      const p = points[idx];
      const jitter = (Math.random() - 0.5) * step * 0.25;
      field.tx[i] = p[0] + jitter;
      field.ty[i] = p[1] + jitter;
    }
  }

  function computeTextTargets(word) {
    if (!textCtx) return;

    textCanvas.width = state.width;
    textCanvas.height = state.height;

    // Fondo transparente: alpha 0 fuera del texto
    textCtx.clearRect(0, 0, state.width, state.height);

    const startSize = Math.floor(Math.min(state.width, state.height) * 0.18);
    const fontSize = fitFontSize(textCtx, word, startSize, state.width * 0.86);

    textCtx.font = `800 ${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Noto Sans, Helvetica, Arial`;
    textCtx.textAlign = "center";
    textCtx.textBaseline = "middle";
    textCtx.fillStyle = "#fff";
    textCtx.fillText(word, state.width / 2, state.height / 2);

    const img = textCtx.getImageData(0, 0, state.width, state.height);
    const data = img.data;

    // Sampleo de puntos del texto
    const points = [];
    // Más denso para que las letras salgan completas
    const step = clamp(Math.floor(2 * state.dpr), 2, 4);
    for (let y = 0; y < state.height; y += step) {
      for (let x = 0; x < state.width; x += step) {
        const idx = (y * state.width + x) * 4;
        if (data[idx + 3] > 10) points.push([x, y]);
      }
    }

    if (points.length === 0) return;

    // Distribuir por toda la lista para no “cortar” la parte de abajo/derecha.
    for (let i = 0; i < field.count; i++) {
      const idx = Math.floor((i / Math.max(1, field.count - 1)) * (points.length - 1));
      const p = points[idx];
      const jitter = (Math.random() - 0.5) * step * 0.25;
      field.tx[i] = p[0] + jitter;
      field.ty[i] = p[1] + jitter;
    }
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - state.last) / 1000);
    state.last = now;
    const t = (now - state.t0) / 1000;

    // Secuencia del botón
    if (state.sequence && state.sequence.active && now >= state.sequence.nextAt) {
      state.sequence.index++;
      if (state.sequence.index >= state.sequence.steps.length) {
        state.sequence.active = false;
      } else {
        applySequenceStep(state.sequence.steps[state.sequence.index]);
        state.sequence.nextAt = now + state.sequence.stepMs;
      }
    }

    if (state.mode === "free") updateFree(dt);
    else updateText(dt);

    draw(t);
    requestAnimationFrame(tick);
  }

  function applySequenceStep(step) {
    if (step.kind === "text") {
      state.mode = "text";
      setAllStarColor(255, 255, 255);
      computeTextTargets(step.value);
      return;
    }
    if (step.kind === "heart") {
      state.mode = "text";
      // Corazón rojo
      setAllStarColor(255, 60, 90);
      computeMaskTargets((ctx2d) => {
        ctx2d.fillStyle = "#fff";
        drawHeartMask(ctx2d);
      });
    }
  }

  // Eventos
  window.addEventListener("resize", () => {
    resize();
    makeField();
    if (state.mode === "text") {
      // Recalcular targets del paso actual si hay secuencia
      if (state.sequence && state.sequence.active) {
        applySequenceStep(state.sequence.steps[state.sequence.index]);
      }
    }
  });

  window.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    state.mouseX = (e.clientX - rect.left) * state.dpr;
    state.mouseY = (e.clientY - rect.top) * state.dpr;
    state.mouseActive = true;
  });

  canvas.addEventListener("pointerleave", () => {
    state.mouseActive = false;
  });

  button.addEventListener("click", () => {
    // Secuencia: quieres -> ser -> mi -> san valentin ? -> corazón
    button.disabled = true;
    button.style.display = "none";

    const steps = [
      { kind: "text", value: "quieres" },
      { kind: "text", value: "ser" },
      { kind: "text", value: "mi" },
      { kind: "text", value: "san valentin ?" },
      { kind: "heart" },
    ];

    state.sequence = {
      active: true,
      steps,
      index: 0,
      stepMs: 5000,
      nextAt: performance.now() + 5000,
    };

    applySequenceStep(steps[0]);
  });

  // Init
  resize();
  makeField();
  requestAnimationFrame(tick);
})();
