// search.js — Pagefind search with filters on the home page. Loads the index from this origin
// only. Without JavaScript the page lists the newest recipes and links to All recipes.
const form = document.getElementById("search");
const input = document.getElementById("q");
const results = document.getElementById("results");
const newest = document.getElementById("newest");
const count = document.getElementById("count");
let pagefind = null;
let seq = 0;

async function load() {
  if (pagefind) return pagefind;
  const pf = await import("/pagefind/pagefind.js");
  await pf.options({ excerptLength: 24 });
  pagefind = pf; // only once ready, so a failed load is retried on the next search
  return pagefind;
}

/** Pagefind excerpts carry <mark>; keep the text and the marks, nothing else. */
function excerpt(html) {
  const doc = new DOMParser().parseFromString(`<p>${html}</p>`, "text/html");
  const p = document.createElement("p");
  for (const n of doc.body.firstChild.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) p.append(n.textContent);
    else if (n.nodeName === "MARK") {
      const m = document.createElement("mark");
      m.textContent = n.textContent;
      p.append(m);
    } else p.append(n.textContent);
  }
  return p;
}

function chosen() {
  const f = {};
  for (const s of form.querySelectorAll("select[data-filter]")) if (s.value) f[s.dataset.filter] = s.value;
  return f;
}

const cats = [...document.querySelectorAll(".cats button[data-facet]")];
const selectFor = (facet) => form.querySelector(`select[data-filter="${CSS.escape(facet)}"]`);

/** Category buttons mirror the filter selects; the URL carries both, so a filtered view can be shared.
    They stand after a #, which a browser never sends, so the host does not learn the words. */
function sync(q, filters) {
  for (const b of cats) b.setAttribute("aria-pressed", String(filters[b.dataset.facet] === b.dataset.value));
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  for (const [k, v] of Object.entries(filters)) p.set(k, v);
  const s = p.toString();
  history.replaceState(null, "", location.pathname + (s ? `#${s}` : ""));
}

for (const b of cats) {
  b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") === "true";
    for (const s of form.querySelectorAll("select[data-filter]")) s.value = "";
    const s = selectFor(b.dataset.facet);
    if (s && !on) s.value = b.dataset.value;
    run();
  });
}

async function run() {
  const my = ++seq;
  const q = input.value.trim();
  const filters = chosen();
  sync(q, filters);
  if (!q && !Object.keys(filters).length) {
    results.hidden = true;
    newest.hidden = false;
    count.textContent = "";
    return;
  }
  try {
    const pf = await load();
    const res = await pf.search(q || null, { filters });
    if (my !== seq) return;
    const items = await Promise.all(res.results.slice(0, 60).map((r) => r.data()));
    if (my !== seq) return;
    results.replaceChildren(
      ...items.map((d) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        // Same-origin paths only.
        a.href = typeof d.url === "string" && d.url.startsWith("/") && !d.url.startsWith("//") ? d.url : "/";
        a.textContent = d.meta?.title ?? d.url;
        li.append(a);
        if (q && d.excerpt) li.append(excerpt(d.excerpt));
        if (d.meta?.total) {
          const m = document.createElement("span");
          m.className = "meta";
          m.textContent = d.meta.total;
          li.append(m);
        }
        return li;
      }),
    );
    const n = res.results.length;
    count.textContent = n === 0 ? "No recipes match." : `${n} recipe${n === 1 ? "" : "s"}${n > 60 ? "; showing the first 60" : ""}.`;
    results.hidden = false;
    newest.hidden = true;
  } catch (e) {
    if (my !== seq) return;
    count.textContent = "Search is unavailable right now; All recipes lists every one.";
    results.hidden = true;
    newest.hidden = false;
    console.error("search: failed", e);
  }
}

let timer;
input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(run, 150);
});
form.addEventListener("change", run);
form.addEventListener("submit", (e) => {
  e.preventDefault();
  run();
});
/** A shared link restores its search and filters; values not offered by a select are ignored.
    Links made before the words moved after the # have them after a ?, and still work. */
function restore() {
  const params = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of new URLSearchParams(location.search)) if (!params.has(k)) params.set(k, v);
  input.value = params.get("q") ?? "";
  let restored = Boolean(input.value);
  for (const s of form.querySelectorAll("select[data-filter]")) {
    const v = params.get(s.dataset.filter);
    s.value = v && [...s.options].some((o) => o.value === v) ? v : "";
    if (s.value) restored = true;
  }
  if (!restored) return false;
  // A restored filter with no button in view would be set but unseen, so open the filters.
  const more = form.querySelector("details.filters");
  if (more && Object.entries(chosen()).some(([k, v]) => !cats.some((b) => !more.contains(b) && b.dataset.facet === k && b.dataset.value === v))) more.open = true;
  run();
  return true;
}
restore();
// A shared link opened in a tab that already shows this page changes only the part after the #.
// "#content" from the skip link is a place on the page, not a search.
window.addEventListener("hashchange", () => {
  if (location.hash && !location.hash.includes("=")) return;
  if (!restore()) run();
});
