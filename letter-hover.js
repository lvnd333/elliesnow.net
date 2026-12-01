(() => {
  const heading = document.querySelector(".top h1");
  if (!heading) return;

  const text = heading.textContent;
  if (!text || !text.trim()) return;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const FADE_OUT_MS = 220;
  const FADE_IN_MS = 550;

  heading.setAttribute("aria-label", text.trim());
  heading.textContent = "";

  const fragment = document.createDocumentFragment();
  const timers = new WeakMap();

  for (const char of text) {
    if (char === " ") {
      const space = document.createElement("span");
      space.className = "letter-space";
      space.setAttribute("aria-hidden", "true");
      space.textContent = "\u00A0";
      fragment.appendChild(space);
      continue;
    }

    const span = document.createElement("span");
    span.className = "letter";
    span.setAttribute("aria-hidden", "true");
    span.textContent = char;

    span.addEventListener(
      "pointerenter",
      () => {
        if (reduceMotion.matches) return;
        const pendingTimer = timers.get(span);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          timers.delete(span);
        }
        span.style.setProperty("--fade-duration", `${FADE_OUT_MS}ms`);
        span.classList.add("is-hovered");
      },
      { passive: true }
    );

    span.addEventListener(
      "pointerleave",
      () => {
        const pendingTimer = timers.get(span);
        if (pendingTimer) clearTimeout(pendingTimer);

        span.style.setProperty("--fade-duration", `${FADE_IN_MS}ms`);
        const timerId = setTimeout(() => {
          span.classList.remove("is-hovered");
          timers.delete(span);
        }, 30);
        timers.set(span, timerId);
      },
      { passive: true }
    );

    fragment.appendChild(span);
  }

  heading.appendChild(fragment);
})();