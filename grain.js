(() => {
  const section = document.querySelector(".top");
  const bgImg = section?.querySelector(".bg");
  const canvas = section?.querySelector(".grain");
  if (!section || !bgImg || !canvas) return;

  const ctx = canvas.getContext("2d", { alpha: true });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const TARGET_FPS = 24;
  const FRAME_INTERVAL = 1000 / TARGET_FPS;
  const MAX_BUFFER_PIXELS = 1280 * 720;
  // 1.0 = 1 grain pixel per visible background image pixel; < 1 = coarser grain, > 1 = finer
  const GRAIN_TO_IMAGE_SCALE = 1;
  // Number of precomputed noise frames cycled in the animation loop
  const FRAME_BANK_SIZE = 6;
  const MED_SRC = "esbg-med.jpg";
  const HIGH_SRC = bgImg.getAttribute("src") || "esbg.jpg";

  let width = 0;
  let height = 0;
  let frameBank = [];
  let frameIndex = 0;
  let lastTime = 0;
  let rafId = null;
  let grainReady = false;
  let activeSource = null;

  function createRng(seed = 0x9e3779b9) {
    let state = seed >>> 0;
    return () => {
      state ^= state << 13;
      state >>>= 0;
      state ^= state >>> 17;
      state >>>= 0;
      state ^= state << 5;
      state >>>= 0;
      return state & 0xff;
    };
  }

  function getActiveMediaSource() {
    if (bgImg.naturalWidth > 0 && bgImg.naturalHeight > 0) {
      return { w: bgImg.naturalWidth, h: bgImg.naturalHeight };
    }
    if (activeSource && activeSource.naturalWidth > 0 && activeSource.naturalHeight > 0) {
      return { w: activeSource.naturalWidth, h: activeSource.naturalHeight };
    }
    return null;
  }

  function buildFrameBank(w, h) {
    const bank = [];
    for (let f = 0; f < FRAME_BANK_SIZE; f++) {
      const offscreen = document.createElement("canvas");
      offscreen.width = w;
      offscreen.height = h;
      const offCtx = offscreen.getContext("2d", { alpha: false });
      const imgData = offCtx.createImageData(w, h);
      const data = imgData.data;
      const nextByte = createRng(0x12345678 + f * 0x85ebca6b);

      for (let i = 0; i < data.length; i += 4) {
        const v = nextByte();
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }

      offCtx.putImageData(imgData, 0, 0);
      bank.push(offscreen);
    }
    return bank;
  }

  function resize() {
    if (!grainReady) return;

    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);

    const media = getActiveMediaSource();
    let grainW;
    let grainH;

    if (media) {
      const coverScale = Math.max(cssW / media.w, cssH / media.h);
      const visibleSrcW = Math.min(media.w, cssW / coverScale);
      const visibleSrcH = Math.min(media.h, cssH / coverScale);

      grainW = visibleSrcW * GRAIN_TO_IMAGE_SCALE;
      grainH = visibleSrcH * GRAIN_TO_IMAGE_SCALE;
    } else {
      grainW = cssW / 1.5;
      grainH = cssH / 1.5;
    }

    const area = grainW * grainH;
    if (area > MAX_BUFFER_PIXELS) {
      const scaleDown = Math.sqrt(MAX_BUFFER_PIXELS / area);
      grainW *= scaleDown;
      grainH *= scaleDown;
    }

    const nextW = Math.max(1, Math.round(grainW));
    const nextH = Math.max(1, Math.round(grainH));

    if (nextW === width && nextH === height && frameBank.length === FRAME_BANK_SIZE) {
      return;
    }

    width = nextW;
    height = nextH;
    canvas.width = width;
    canvas.height = height;
    ctx.imageSmoothingEnabled = false;
    frameBank = buildFrameBank(width, height);
    frameIndex = 0;
  }

  function renderGrainFrame() {
    if (!grainReady || frameBank.length === 0) return;
    const tile = frameBank[frameIndex];
    frameIndex = (frameIndex + 1) % frameBank.length;

    ctx.imageSmoothingEnabled = false;
    // Slight wrap offset on each cycle breaks static repetition without CPU noise generation
    const shiftX = (frameIndex * 17) % width;
    const shiftY = (frameIndex * 29) % height;

    if (shiftX === 0 && shiftY === 0) {
      ctx.drawImage(tile, 0, 0, width, height);
      return;
    }

    ctx.drawImage(tile, shiftX, shiftY, width - shiftX, height - shiftY, 0, 0, width - shiftX, height - shiftY);
    if (shiftX > 0) {
      ctx.drawImage(tile, 0, shiftY, shiftX, height - shiftY, width - shiftX, 0, shiftX, height - shiftY);
    }
    if (shiftY > 0) {
      ctx.drawImage(tile, shiftX, 0, width - shiftX, shiftY, 0, height - shiftY, width - shiftX, shiftY);
    }
    if (shiftX > 0 && shiftY > 0) {
      ctx.drawImage(tile, 0, 0, shiftX, shiftY, width - shiftX, height - shiftY, shiftX, shiftY);
    }
  }

  function loop(now) {
    if (document.hidden || !grainReady) {
      rafId = null;
      return;
    }
    if (reduceMotion.matches) {
      renderGrainFrame();
      rafId = null;
      return;
    }
    if (now - lastTime >= FRAME_INTERVAL) {
      lastTime = now - ((now - lastTime) % FRAME_INTERVAL);
      renderGrainFrame();
    }
    rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (!grainReady || rafId || document.hidden) return;
    renderGrainFrame();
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

  function activateOrUpdateGrain() {
    if (!grainReady) {
      grainReady = true;
      resize();
      startLoop();
      return;
    }
    resize();
    renderGrainFrame();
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
    const med = await loadAndDecode(MED_SRC);
    if (med && med.naturalWidth > 0 && bgImg.dataset.stage !== "high") {
      activeSource = med;
      section.style.setProperty("--stage-bg", `url("${MED_SRC}")`);
      section.classList.add("has-med");
      bgImg.dataset.stage = "med";
      activateOrUpdateGrain();
    }

    const high = await loadAndDecode(HIGH_SRC);
    if (high && high.naturalWidth > 0) {
      activeSource = high;
      if (bgImg.getAttribute("src") !== HIGH_SRC) {
        bgImg.src = HIGH_SRC;
      }
      bgImg.dataset.stage = "high";
      bgImg.classList.add("is-loaded");
      activateOrUpdateGrain();
    } else if (!grainReady) {
      activateOrUpdateGrain();
    }
  }

  // React if .bg src or dimensions change dynamically later
  bgImg.addEventListener("load", () => {
    if (bgImg.naturalWidth > 0) {
      activeSource = bgImg;
      activateOrUpdateGrain();
    }
  });

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (!grainReady) return;
      resize();
      renderGrainFrame();
    });
    ro.observe(canvas);
  } else {
    window.addEventListener(
      "resize",
      () => {
        if (!grainReady) return;
        resize();
        renderGrainFrame();
      },
      { passive: true }
    );
  }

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

  stageBackgrounds();
})();