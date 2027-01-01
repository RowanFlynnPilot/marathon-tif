// Embedded in a WordPress iframe, the widget can neither size its frame nor
// scroll the story around it, so it posts both to the host page. `top` is sent
// only when a district should come into view, always with the height, since the
// frame must grow before the host can scroll that far. Neither number is
// sensitive, hence targetOrigin "*".
const embedded = window.parent !== window;

function post(top) {
  window.parent.postMessage(
    { source: "marathon-tif", height: document.documentElement.offsetHeight, ...top },
    "*"
  );
}

// ResizeObserver fires once on observe (covers load) and again whenever a
// drilldown changes the page height. Until the host answers, the frame is too
// short, and a scrollbar would narrow the page: text rewraps, and heights and
// positions measured then are wrong a moment later.
export function reportHeight() {
  if (!embedded) return;
  document.documentElement.style.scrollbarWidth = "none";
  new ResizeObserver(() => post()).observe(document.documentElement);
}

// Waits for the fonts: on load, text set in the fallback would move the target.
export async function bringIntoView(el) {
  await document.fonts.ready;
  el.scrollIntoView();
  if (embedded) post({ top: Math.round(el.getBoundingClientRect().top + window.scrollY) });
}
