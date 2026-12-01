(() => {
  const section = document.querySelector(".top");
  const bgImg = section?.querySelector(".bg");
  const canvas = section?.querySelector(".grain");
  if (!section || !bgImg || !canvas) return;

  const ctx = canvas.getContext("2d", { alpha: true });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const TARGET_FPS = 24;
  const FRAME_INTERVAL = 1000 / TARGET_FPS;
  const MAX_BUFFER_PIXELS = 1600 * 900;
  // Target ~1 grain cell per ~1.5 CSS pixels so grain stays fine and consistent across screen/image sizes
  const GRAIN_SCALE = 1 / 1.5;
  const MED_SRC = "esbg-med.jpg";
  const HIGH_SRC = bgImg.getAttribute("src") || "esbg.jpg";

  let width = 0;
  let height = 0;
  let imageData = null;
  let pixels32 = null;
  let lastTime = 0;
  let rafId = null;
  let grainReady = false;

  const isLittleEndian = (() => {
    const buf = new ArrayBuffer(4);
    new Uint8Array(buf)[0] = 0x01;
    return new Uint32Array(buf)[0] === 0x01;
  })();

  function packGrayPixel(value, alpha = 255) {
    if (isLittleEndian) {
      return ((alpha & 0xff) << 24) | ((value & 0xff) << 16) | ((value & 0xff) << 8) | (value & 0xff);
    }
    return ((value & 0xff) << 24) | ((value & 0xff) << 16) | ((value & 0xff) << 8) | (alpha & 0xff);
  }

  function resize() {
    if (!grainReady) return;

    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);

    // Keep grain scale tied to viewport dimensions rather than dividing by coverScale
    let grainW = cssW * GRAIN_SCALE;
    let grainH = cssH * GRAIN_SCALE;

    const area = grainW * grainH;
    if (area > MAX_BUFFER_PIXELS) {
      const scaleDown = Math.sqrt(MAX_BUFFER_PIXELS / area);
      grainW *= scaleDown;
      grainH *= scaleDown;
    }

    const nextW = Math.max(1, Math.round(grainW));
    const nextH = Math.max(1, Math.round(grainH));

    if (nextW === width && nextH === height && imageData && pixels32) {
      return;
    }

    width = nextW;
    height = nextH;
    canvas.width = width;
    canvas.height = height;
    imageData = ctx.createImageData(width, height);
    pixels32 = new Uint32Array(imageData.data.buffer);
  }

  function renderPerPixelNoise() {
    if (!grainReady || !imageData || !pixels32) return;
    for (let i = 0; i < pixels32.length; i++) {
      const v = (Math.random() * 256) | 0;
      pixels32[i] = packGrayPixel(v, 255);
    }
    ctx.putImageData(imageData, 0, 0);
  }

  function loop(now) {
    if (document.hidden || !grainReady) {
      rafId = null;
      return;
    }
    if (reduceMotion.matches) {
      renderPerPixelNoise();
      rafId = null;
      return;
    }
    if (now - lastTime >= FRAME_INTERVAL) {
      lastTime = now - ((now - lastTime) % FRAME_INTERVAL);
      renderPerPixelNoise();
    }
    rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (!grainReady || rafId || document.hidden) return;
    renderPerPixelNoise();
    if (!reduceMotion.matches) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function activateGrainOnceScaleKnown() {
    if (!grainReady) {
      grainReady = true;
      resize();
      startLoop();
      return;
    }
    resize();
    renderPerPixelNoise();
  }

  function loadAndDecode(src) {
    return new Promise((resolve) => {
      const loader = new Image();
      loader.decoding = "async";
      loader.onload = async () => {
        try {
          if (typeof loader.decode === "function") {
            await loader.decode();
          }
        } catch {
          // Ignore decode rejection if already decoded
        }
        resolve(loader);
      };
      loader.onerror = () => resolve(null);
      loader.src = src;
    });
  }

  async function stageBackgrounds() {
    // Stage 1: medium-res intermediate image; start grain once dimensions & scale are known
    const med = await loadAndDecode(MED_SRC);
    if (med && med.naturalWidth > 0 && bgImg.dataset.stage !== "high") {
      section.style.setProperty("--stage-bg", `url("${MED_SRC}")`);
      section.classList.add("has-med");
      bgImg.dataset.stage = "med";
      activateGrainOnceScaleKnown();
    }

    // Stage 2: full-resolution image quietly loaded & decoded, then faded in
    const high = await loadAndDecode(HIGH_SRC);
    if (high) {
      if (bgImg.src !== high.src) {
        bgImg.src = HIGH_SRC;
      }
      bgImg.dataset.stage = "high";
      bgImg.classList.add("is-loaded");
      activateGrainOnceScaleKnown();
    } else if (!grainReady) {
      // Fallback if both med and high fail so grain isn't stuck forever
      activateGrainOnceScaleKnown();
    }
  }

  window.addEventListener(
    "resize",
    () => {
      if (!grainReady) return;
      resize();
      renderPerPixelNoise();
    },
    { passive: true }
  );

  reduceMotion.addEventListener("change", () => {
    stopLoop();
    startLoop();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  });

  // Do not start grain until esbg-med.jpg (or esbg.jpg) finishes loading with known dimensions
  stageBackgrounds();
})();