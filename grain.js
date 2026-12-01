(() => {
  const section = document.querySelector(".top");
  const bgImg = section?.querySelector(".bg");
  const canvas = section?.querySelector(".grain");
  if (!section || !bgImg || !canvas) return;

  const ctx = canvas.getContext("2d", { alpha: true });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const targetFps = 24;
  const frameInterval = 1000 / targetFps;
  const maxBufferPixels = 1920 * 1080;

  let width = 0;
  let height = 0;
  let imageData = null;
  let lastTime = 0;
  let rafId = null;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);

    let grainW = cssW;
    let grainH = cssH;

    if (bgImg.naturalWidth > 0 && bgImg.naturalHeight > 0) {
      const natW = bgImg.naturalWidth;
      const natH = bgImg.naturalHeight;
      const coverScale = Math.max(cssW / natW, cssH / natH);
      grainW = cssW / coverScale;
      grainH = cssH / coverScale;
    }

    const totalPixels = grainW * grainH;
    if (totalPixels > maxBufferPixels) {
      const clampFactor = Math.sqrt(maxBufferPixels / totalPixels);
      grainW *= clampFactor;
      grainH *= clampFactor;
    }

    width = Math.max(1, Math.round(grainW));
    height = Math.max(1, Math.round(grainH));
    canvas.width = width;
    canvas.height = height;
    imageData = ctx.createImageData(width, height);
  }

  function renderNoise() {
    if (!imageData) return;
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = (Math.random() * 256) | 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
  }

  function loop(now) {
    if (reduceMotion.matches) {
      renderNoise();
      return;
    }

    if (now - lastTime >= frameInterval) {
      lastTime = now - ((now - lastTime) % frameInterval);
      renderNoise();
    }
    rafId = requestAnimationFrame(loop);
  }

  function start() {
    if (rafId) cancelAnimationFrame(rafId);
    resize();
    renderNoise();
    if (!reduceMotion.matches) {
      rafId = requestAnimationFrame(loop);
    }
  }

  bgImg.addEventListener("load", resize, { passive: true });
  window.addEventListener("resize", resize, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
    } else if (!reduceMotion.matches && !rafId) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  });

  if (bgImg.complete) {
    start();
  } else {
    start();
  }
})();
