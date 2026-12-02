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
  const GRAIN_TO_IMAGE_SCALE = 1;

  const INITIAL_BANK_SIZE = 4;
  const MAX_BANK_SIZE = 64;
  // Cap total offscreen pixel data across all bank frames (~24M RGBA pixels ≈ ~96MB worst-case, much less on small crops)
  const MAX_BANK_TOTAL_PIXELS = 24_000_000;
  // Only expand when frame draw+generation stays under this budget (ms)
  const MAX_BUILD_MS_PER_STEP = 6;

  const MED_SRC = "esbg-med.jpg";
  const HIGH_SRC = bgImg.getAttribute("src") || "esbg.jpg";

  let width = 0;
  let height = 0;
  let frameBank = [];
  let frameIndex = 0;
  let stepCounter = 0;
  let lastTime = 0;
  let rafId = null;
  let idleId = null;
  let grainReady = false;
  let activeSource = null;
  let bankCapped = false;
  let seedCounter = 0x12345678;

  function createRng(seed) {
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

  function canAddFrame() {
    if (bankCapped) return false;
    if (frameBank.length >= MAX_BANK_SIZE) {
      bankCapped = true;
      return false;
    }
    const perFramePixels = Math.max(1, width * height);
    if ((frameBank.length + 1) * perFramePixels > MAX_BANK_TOTAL_PIXELS) {
      bankCapped = true;
      return false;
    }
    return true;
  }

  function buildSingleFrame(w, h) {
    const t0 = performance.now();
    const offscreen = document.createElement("canvas");
    offscreen.width = w;
    offscreen.height = h;
    const offCtx = offscreen.getContext("2d", { alpha: false });
    const imgData = offCtx.createImageData(w, h);
    const data = imgData.data;

    seedCounter = (seedCounter + 0x85ebca6b) >>> 0;
    const nextByte = createRng(seedCounter);

    for (let i = 0; i < data.length; i += 4) {
      const v = nextByte();
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }

    offCtx.putImageData(imgData, 0, 0);
    const elapsed = performance.now() - t0;

    // If generating a single frame already takes too long, stop growing so we don't tax the device
    if (elapsed > MAX_BUILD_MS_PER_STEP && frameBank.length >= INITIAL_BANK_SIZE) {
      bankCapped = true;
    }

    return offscreen;
  }

  function initFrameBank(w, h) {
    frameBank = [];
    bankCapped = false;
    frameIndex = 0;
    stepCounter = 0;

    const initialCount = Math.min(INITIAL_BANK_SIZE, MAX_BANK_SIZE);
    for (let f = 0; f < initialCount; f++) {
      frameBank.push(buildSingleFrame(w, h));
      if (bankCapped) break;
    }
  }

  function tryGrowBank(frameDeltaMs = FRAME_INTERVAL) {
    if (!grainReady || document.hidden || reduceMotion.matches) return;
    if (!canAddFrame()) return;
    // Only grow if animation pacing is healthy (not dropping far below target FPS)
    if (frameDeltaMs > FRAME_INTERVAL * 1.35) return;

    frameBank.push(buildSingleFrame(width, height));
  }

  function scheduleIdleGrowth() {
    if (idleId || bankCapped || document.hidden || reduceMotion.matches) return;
    if (typeof requestIdleCallback === "function") {
      idleId = requestIdleCallback(
        (deadline) => {
          idleId = null;
          while (
            !bankCapped &&
            canAddFrame() &&
            !document.hidden &&
            deadline.timeRemaining() > MAX_BUILD_MS_PER_STEP
          ) {
            frameBank.push(buildSingleFrame(width, height));
          }
          if (!bankCapped && !document.hidden && !reduceMotion.matches) {
            scheduleIdleGrowth();
          }
        },
        { timeout: 1000 }
      );
    }
  }

  function cancelIdleGrowth() {
    if (idleId && typeof cancelIdleCallback === "function") {
      cancelIdleCallback(idleId);
      idleId = null;
    }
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

    if (nextW === width && nextH === height && frameBank.length > 0) {
      return;
    }

    width = nextW;
    height = nextH;
    canvas.width = width;
    canvas.height = height;
    ctx.imageSmoothingEnabled = false;
    initFrameBank(width, height);
    scheduleIdleGrowth();
  }

  function renderGrainFrame() {
    if (!grainReady || frameBank.length === 0) return;

    // Coprime-style jump through the bank so consecutive frames feel less predictable than 0,1,2...
    if (frameBank.length > 1) {
      const stride = frameBank.length % 2 === 0 ? 3 : 2;
      frameIndex = (frameIndex + stride) % frameBank.length;
    } else {
      frameIndex = 0;
    }
    stepCounter++;

    const tile = frameBank[frameIndex];
    ctx.imageSmoothingEnabled = false;

    const shiftX = (stepCounter * 17) % width;
    const shiftY = (stepCounter * 29) % height;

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
    const delta = now - lastTime;
    if (delta >= FRAME_INTERVAL) {
      lastTime = now - (delta % FRAME_INTERVAL);
      renderGrainFrame();
      tryGrowBank(delta);
    }
    rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (!grainReady || rafId || document.hidden) return;
    renderGrainFrame();
    if (!reduceMotion.matches) {
      lastTime = performance.now();
      scheduleIdleGrowth();
      rafId = requestAnimationFrame(loop);
    }
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    cancelIdleGrowth();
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