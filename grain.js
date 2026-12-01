(() => {
  const section = document.querySelector(".top");
  const bgImg = section?.querySelector(".bg");
  const canvas = section?.querySelector(".grain");
  if (!section || !bgImg || !canvas) return;

  const ctx = canvas.getContext("2d", { alpha: true });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const TILE_SIZE = 256;
  const TILE_COUNT = 6;
  const TARGET_FPS = 24;
  const FRAME_INTERVAL = 1000 / TARGET_FPS;

  let patterns = [];
  let tileIndex = 0;
  let lastTime = 0;
  let rafId = null;
  let started = false;

  function buildSharpTiles() {
    patterns = [];
    for (let t = 0; t < TILE_COUNT; t++) {
      const tileCanvas = document.createElement("canvas");
      tileCanvas.width = TILE_SIZE;
      tileCanvas.height = TILE_SIZE;
      const tCtx = tileCanvas.getContext("2d", { alpha: true });
      const imgData = tCtx.createImageData(TILE_SIZE, TILE_SIZE);
      const data = imgData.data;

      for (let i = 0; i < data.length; i += 4) {
        // Crisp high-contrast monochrome grain specks
        const r = Math.random();
        const v = r > 0.5 ? 255 : 0;
        const a = r > 0.35 && r < 0.65 ? 190 : 90;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = a;
      }

      tCtx.putImageData(imgData, 0, 0);
      const pat = ctx.createPattern(tileCanvas, "repeat");
      if (pat) patterns.push(pat);
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawFrame() {
    if (!patterns.length) return;
    const rect = canvas.getBoundingClientRect();
    const pattern = patterns[tileIndex % patterns.length];
    tileIndex = (tileIndex + 1) % patterns.length;

    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, rect.width, rect.height);
  }

  function loop(now) {
    if (document.hidden || reduceMotion.matches) {
      rafId = null;
      return;
    }

    if (now - lastTime >= FRAME_INTERVAL) {
      lastTime = now - ((now - lastTime) % FRAME_INTERVAL);
      drawFrame();
    }
    rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (rafId || document.hidden) return;
    drawFrame();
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

  async function onImageReady() {
    if (started) return;
    started = true;

    try {
      if (typeof bgImg.decode === "function") {
        await bgImg.decode();
      }
    } catch {
      // Proceed even if decode() rejects on an already-ready image
    }

    bgImg.classList.add("is-loaded");
    resize();
    if (!patterns.length) buildSharpTiles();
    startLoop();
  }

  window.addEventListener(
    "resize",
    () => {
      if (!started) return;
      resize();
      drawFrame();
    },
    { passive: true }
  );

  reduceMotion.addEventListener("change", () => {
    if (!started) return;
    stopLoop();
    startLoop();
  });

  document.addEventListener("visibilitychange", () => {
    if (!started) return;
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  });

  if (bgImg.complete && bgImg.naturalWidth > 0) {
    onImageReady();
  } else {
    bgImg.addEventListener("load", onImageReady, { once: true, passive: true });
    bgImg.addEventListener("error", onImageReady, { once: true, passive: true });
  }
})();