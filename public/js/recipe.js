// recipe.js — servings scaler, ingredient checkboxes, cook mode, print and share.
// No dependencies and no network calls beyond this origin. The page works without it.
(() => {
  "use strict";
  const main = document.getElementById("recipe");
  if (!main) return;

  // ---------------------------------------------------------------- scaler
  const GLYPHS = [[1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [3 / 8, "⅜"], [1 / 2, "½"], [5 / 8, "⅝"], [2 / 3, "⅔"], [3 / 4, "¾"], [7 / 8, "⅞"]];
  function nice(x) {
    if (x >= 10) return String(Math.round(x));
    let whole = Math.floor(x);
    let frac = x - whole;
    let best = ["", 0];
    let err = frac;
    for (const [v, g] of GLYPHS) if (Math.abs(frac - v) < err) [err, best] = [Math.abs(frac - v), [g, v]];
    if (1 - frac < err) return String(whole + 1);
    if (!best[0]) return String(whole || (x > 0 ? "⅛" : "0"));
    return (whole ? String(whole) : "") + best[0];
  }
  const base = Number(main.dataset.serves) || 0;
  const out = document.getElementById("serves");
  let serves = base;
  function applyScale() {
    const k = serves / base;
    for (const q of main.querySelectorAll(".q")) q.textContent = nice(Number(q.dataset.n) * k);
    main.classList.toggle("scaled", serves !== base);
    if (out) out.textContent = String(serves);
  }
  for (const b of main.querySelectorAll("[data-scale]")) {
    b.addEventListener("click", () => {
      serves = Math.min(base * 8, Math.max(1, serves + Number(b.dataset.scale)));
      applyScale();
    });
  }

  // ---------------------------------------------------------------- ingredient checkboxes
  for (const li of main.querySelectorAll(".check li")) {
    li.setAttribute("role", "checkbox");
    li.setAttribute("aria-checked", "false");
    li.tabIndex = 0;
    const flip = () => li.setAttribute("aria-checked", String(li.classList.toggle("got")));
    li.addEventListener("click", flip);
    li.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        flip();
      }
    });
  }

  // ---------------------------------------------------------------- cook mode
  const steps = [...main.querySelectorAll(".method li")];
  let current = 0;
  let lock = null;
  const cookBtn = main.querySelector('[data-act="cook"]');
  function show(i) {
    current = Math.max(0, Math.min(steps.length - 1, i));
    steps.forEach((s, n) => s.classList.toggle("now", n === current));
    steps[current]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  async function wake() {
    try {
      if ("wakeLock" in navigator && document.visibilityState === "visible") lock = await navigator.wakeLock.request("screen");
    } catch (e) {
      lock = null; // denied or unsupported: cook mode still works, the screen may sleep
      console.info("cook mode: screen wake lock unavailable:", e && e.name);
    }
  }
  function setCook(on) {
    document.body.classList.toggle("cook", on);
    cookBtn?.setAttribute("aria-pressed", String(on));
    if (on) {
      wake();
      show(current);
    } else {
      lock?.release().catch(() => {});
      lock = null;
      steps.forEach((s) => s.classList.remove("now"));
    }
  }
  cookBtn?.addEventListener("click", () => setCook(!document.body.classList.contains("cook")));
  document.addEventListener("visibilitychange", () => {
    if (document.body.classList.contains("cook") && document.visibilityState === "visible") wake();
  });
  steps.forEach((s, n) => s.addEventListener("click", () => document.body.classList.contains("cook") && show(n)));
  document.addEventListener("keydown", (e) => {
    if (!document.body.classList.contains("cook") || e.target.closest("button, a, input")) return;
    if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "j") show(current + 1);
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "k") show(current - 1);
    else if (e.key === "Escape") setCook(false);
    else return;
    e.preventDefault();
  });

  // ---------------------------------------------------------------- print and share
  main.querySelector('[data-act="print"]')?.addEventListener("click", () => window.print());
  const panel = document.getElementById("share");
  const shareBtn = main.querySelector('[data-act="share"]');
  const status = panel?.querySelector(".status");
  const say = (t) => status && (status.textContent = t);
  const url = location.origin + location.pathname;
  // Share to…: the device's share sheet where there is one; otherwise the X, Facebook and Email links.
  const shareTo = panel?.querySelector('[data-act="share-to"]');
  const targets = document.getElementById("share-to");
  shareTo?.addEventListener("click", () => {
    if (navigator.share) {
      navigator.share({ title: document.title, url }).catch((e) => e.name !== "AbortError" && say("Sharing failed. Use Copy link."));
      return;
    }
    const open = targets.hidden;
    targets.hidden = !open;
    shareTo.setAttribute("aria-expanded", String(open));
  });
  panel?.querySelector('[data-act="print-share"]')?.addEventListener("click", () => window.print());
  shareBtn?.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open;
    shareBtn.setAttribute("aria-expanded", String(open));
  });
  async function copy(text, what) {
    try {
      await navigator.clipboard.writeText(text);
      say(`${what} copied.`);
    } catch (e) {
      say(`Could not copy the ${what.toLowerCase()} (${e.name}).`);
    }
  }
  panel?.querySelector('[data-act="copy-link"]')?.addEventListener("click", () => copy(url, "Link"));
  panel?.querySelector('[data-act="copy-text"]')?.addEventListener("click", async (e) => {
    try {
      const res = await fetch(e.currentTarget.dataset.src, { credentials: "omit" });
      if (!res.ok) throw new Error(String(res.status));
      await copy(await res.text(), "Recipe text");
    } catch (err) {
      say(`Could not load the recipe text (${err.message}).`);
    }
  });
})();
