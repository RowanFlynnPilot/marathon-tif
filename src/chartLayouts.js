import { moneyCompact, titleCase } from "./scorecard.js";

// Where every district goes in each of the opening chart's three forms. Each
// layout takes the districts on show and `span`, every set of districts its
// scales must fit, and returns marks as boxes: a bar, or a circle when `rx` is
// half the width. One box per district lets one form turn into another.
// Heights share a square-root scale in all three, so small outlooks stay visible.

export const CHART_H = 440;
const LABEL_CHAR = 6.7, LABEL_H = 16, NAME_GAP = 12;
const TICKS = [1e5, 1e6, 1e7, 1e8];
const TOP = 30;
// Room kept under the break-even line for "Short", even where nothing is.
const SHORT_H = 30;

export const name = (s) => `${titleCase(s.municipality)} TID ${s.tidNumber.replace(/^0+/, "")}`;
const textWidth = (text) => text.length * LABEL_CHAR;
const root = (v) => Math.sign(v) * Math.sqrt(Math.abs(v));
const held = (s) => Math.max(s.increment ?? 0, 0);
const clash = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const circle = (snap, x, y, r) =>
  ({ snap, x, y, r, left: x - r, top: y - r, w: 2 * r, h: 2 * r, rx: r });

function ticksFor(y, zero, floor) {
  return TICKS.flatMap((v) => [v, -v])
    .map((v) => ({ v, y: y(v) }))
    .filter((t) => t.y > TOP + 6 && t.y < floor - 24 && Math.abs(t.y - zero) > 26);
}

// "Short" stands at the bottom left, or the bottom right or middle where a
// district's mark is in its way.
function shortSpot(marks, floor, width) {
  const spots = [0, width - 48, width / 2 - 24].map((x) => ({ x, y: floor - 24, w: 48, h: 24 }));
  return spots.find((s) => !marks.some((m) => clash(s, { x: m.left, y: m.top, w: m.w, h: m.h }))) ?? spots[0];
}

// The scale's text and the break-even line, which names must not cover.
function takenLeft(ticks, zero, floor, width, shortAt) {
  return [
    { x: 0, y: 0, w: 60, h: 22 },
    shortAt,
    { x: 0, y: zero - 2, w: width, h: 4 },
    { x: 0, y: floor, w: width, h: CHART_H - floor },
    ...ticks.map((t) => ({ x: 0, y: t.y - 17, w: 62, h: 17 })),
  ];
}

// Name the furthest outliers and the largest districts, wherever a name fits
// without covering a circle, another name or the scale.
function placeLabels(marks, taken, width, limit, named = []) {
  const byOutlook = [...marks].sort((a, b) => a.snap.fin.surplus - b.snap.fin.surplus);
  const wanted = [...new Set([
    byOutlook[0], byOutlook.at(-1), marks[0],
    byOutlook[1], byOutlook.at(-2), marks[1], marks[2], ...byOutlook.slice(2, 5),
  ])].filter((m) => m && !named.includes(m));
  const placed = [];
  for (const m of wanted) {
    if (placed.length === limit) break;
    const text = name(m.snap);
    const w = textWidth(text);
    const spot = [
      { x: m.x + m.r + 5, y: m.y - LABEL_H / 2 },
      { x: m.x - m.r - 5 - w, y: m.y - LABEL_H / 2 },
      { x: m.x - w / 2, y: m.y - m.r - LABEL_H - 2 },
      { x: m.x - w / 2, y: m.y + m.r + 2 },
    ].map((s) => ({ ...s, w, h: LABEL_H })).find((s) =>
      s.x >= 0 && s.x + w <= width && s.y >= 0 &&
      !taken.some((t) => clash(s, t)) &&
      !placed.some((p) => clash(s, { ...p, x: p.x - 4, w: p.w + 8 })) &&
      !marks.some((o) => {
        const dx = Math.max(s.x - o.x, 0, o.x - s.x - w);
        const dy = Math.max(s.y - o.y, 0, o.y - s.y - LABEL_H);
        return Math.hypot(dx, dy) < o.r + 1;
      }));
    if (spot) placed.push({ ...spot, text });
  }
  return placed;
}

// Bars from break-even, furthest ahead to furthest short, as wide as their
// share of the increment.
function skyline(snaps, span, width) {
  const all = span.flat();
  const floor = CHART_H - 26;
  const up = Math.max(...all.map((s) => root(s.fin.surplus)), 0);
  const down = Math.max(...all.map((s) => -root(s.fin.surplus)), 0);
  // Names stand on both sides of the line, clear of "Ahead" and "Short", so
  // neither side may be squeezed to nothing.
  const above = 28, below = 2 * LABEL_H + SHORT_H;
  const k = Math.min(
    (floor - TOP) / (up + down || 1),
    (floor - below - TOP) / (up || 1),
    (floor - TOP - above) / (down || 1));
  const zero = up + down ? TOP + Math.max(up * k, above) : (TOP + floor) / 2;
  const y = (v) => zero - root(v) * k;

  const order = [...snaps].sort((a, b) => b.fin.surplus - a.fin.surplus || held(b) - held(a));
  // A county with a district or two gets bars, not walls.
  const used = Math.min(width, order.length * 140);
  const each = used / order.length;
  const gap = Math.min(3, each * 0.15), least = Math.min(6, each * 0.45);
  const total = order.reduce((sum, s) => sum + held(s), 0) || 1;
  const perDollar = (used + gap - order.length * (gap + least)) / total;
  let left = 0;
  const marks = order.map((snap) => {
    const v = snap.fin.surplus;
    const w = least + held(snap) * perDollar;
    const h = Math.max(Math.abs(root(v)) * k, 3);
    const top = v < 0 ? zero : zero - h;
    const mark = { snap, left, top, w, h, rx: Math.min(3, w / 3), x: left + w / 2, y: top + h / 2 };
    left += w + gap;
    return mark;
  });

  // The stair leaves the top right and bottom left empty, so text goes there.
  const ticks = ticksFor(y, zero, floor).map((t) => ({ ...t, side: t.v > 0 ? "right" : "left" }));
  const shortAt = shortSpot(marks, floor, width);
  const taken = [
    { x: width - 60, y: 0, w: 60, h: 22 },
    shortAt,
    ...ticks.map((t) => ({ x: t.v > 0 ? width - 62 : 0, y: t.y - 17, w: 62, h: 17 })),
  ];
  const boxes = marks.map((m) => ({ x: m.left, y: m.top, w: m.w, h: m.h }));
  const labels = [], named = new Set(), beside = { ahead: 0, short: 0 };
  const add = (text, x, top, sub) => {
    const spot = { x, y: top, w: sub ? Math.max(textWidth(text), textWidth(sub)) + NAME_GAP : textWidth(text), h: sub ? 2 * LABEL_H - 2 : LABEL_H };
    const fits = x >= 0 && x + spot.w <= width && ![...taken, ...boxes, ...labels].some((o) => clash(spot, o));
    if (fits) labels.push({ ...spot, text, sub });
    return fits;
  };
  for (const m of marks) {
    const town = titleCase(m.snap.municipality), tid = `TID ${m.snap.tidNumber.replace(/^0+/, "")}`;
    const w = Math.max(textWidth(town), textWidth(tid));
    const above = m.snap.fin.surplus < 0;
    if (m.w >= w - 4) {
      named.add(m);
      add(town, Math.min(Math.max(m.x - w / 2, 0), width - w - NAME_GAP), above ? zero - 2 * LABEL_H - 3 : zero + 5, tid);
    }
  }
  const most = width < 560 ? 2 : 4;
  for (const m of [...marks, ...[...marks].reverse()]) {
    const text = name(m.snap), short = m.snap.fin.surplus < 0, side = short ? "short" : "ahead";
    if (beside[side] === most || named.has(m) || m.h < 24) continue;
    const ok = short
      ? add(text, m.left - 7 - textWidth(text), m.top + m.h - LABEL_H)
      : add(text, m.left + m.w + 7, m.top);
    if (ok) beside[side] += 1;
  }
  return {
    zero, floor, shortAt, ticks, marks, labels, years: [],
    // Shrinks into the line where the district would stand.
    gone: (snap) => ({
      left: marks.find((m) => m.snap.fin.surplus < snap.fin.surplus)?.left ?? width,
      top: zero, w: 0, h: 0, rx: 0,
    }),
  };
}

// The skyline of a county that has only ever had one district: a bar for each
// report year through `step`, as wide as its share of the increment. Every year
// keeps its place from the start, so a new bar never moves the others.
export function yearly(span, width, step) {
  const all = span.flat();
  const floor = CHART_H - 34, top = 44; // amounts stand between "Ahead" and the bars
  const up = Math.max(...all.map((s) => root(s.fin.surplus)), 0);
  const down = Math.max(...all.map((s) => -root(s.fin.surplus)), 0);
  const k = (floor - LABEL_H - SHORT_H - top) / (up + down || 1);
  const zero = top + up * k;

  const gap = 3, each = (width - gap * (all.length - 1)) / all.length;
  const least = Math.min(each, Math.max(each * 0.6, 36));
  const total = all.reduce((sum, s) => sum + held(s), 0) || 1;
  const spare = (each - least) * all.length;
  let left = 0;
  const bars = all.map((snap) => {
    const v = snap.fin.surplus;
    const w = least + (held(snap) / total) * spare;
    const h = Math.max(Math.abs(root(v)) * k, 3);
    const y = v < 0 ? zero : zero - h;
    const bar = { key: snap.fin.year, snap, left, top: y, w, h, rx: 3, x: left + w / 2, y: y + h / 2 };
    left += w + gap;
    return bar;
  });
  const marks = bars.slice(0, step + 1);
  const text = name(all[0]);
  return {
    zero, floor, marks, ticks: [], shortAt: { x: 0, y: floor - 24, w: 48, h: 24 },
    labels: [{ text, x: width - textWidth(text), y: 4 }],
    amounts: marks.map((m) => ({
      size: each < 46 ? 10.5 : 12, year: m.key, x: m.x, text: moneyCompact(Math.abs(m.snap.fin.surplus)),
      y: m.snap.fin.surplus < 0 ? m.top + m.h + 14 : m.top - 6,
    })),
    years: bars.map((b, i) => ({ year: b.key, x: b.x, on: i === step })),
    // Flat on the line until its year comes.
    gone: (snap) => ({ ...bars.find((b) => b.snap === snap), top: zero, h: 0 }),
  };
}

// Circles by scheduled end, each resting on its outlook: an ahead one wholly
// above the line, a short one wholly below it.
function bubbles(snaps, span, width) {
  const narrow = width < 560;
  const all = span.flat();
  const floor = CHART_H - 34;
  const maxR = (narrow ? 32 : 52) * Math.min(1, Math.sqrt(40 / Math.max(...span.map((set) => set.length))));
  const biggest = Math.max(...all.map(held), 1);
  const size = (s) => Math.max(4, Math.sqrt(held(s) / biggest) * maxR);
  const reach = (k, sign) => Math.max(0, ...all
    .filter((s) => (s.fin.surplus < 0 ? -1 : 1) === sign)
    .map((s) => Math.abs(root(s.fin.surplus)) * k + 2 * size(s)));
  // The steepest scale that fits both sides, circles included.
  const room = floor - TOP - 8;
  let lo = 0, hi = room;
  for (let i = 0; i < 40; i++) {
    const k = (lo + hi) / 2;
    if (reach(k, 1) + Math.max(reach(k, -1), SHORT_H) > room) hi = k; else lo = k;
  }
  const flat = all.every((s) => s.fin.surplus === 0);
  const k = flat ? 0 : lo;
  const zero = flat ? (TOP + floor) / 2 : TOP + 4 + reach(k, 1);
  const y = (v) => zero - root(v) * k;

  // Fraction of a year matters: many districts end in the same one.
  const endYear = (s) =>
    s.termYear + (new Date(s.terminationDate) - new Date(`${s.termYear}-01-01`)) / (365.25 * 864e5);
  const ends = all.map(endYear);
  const mid = (Math.min(...ends) + Math.max(...ends)) / 2;
  const half = Math.max((Math.max(...ends) - Math.min(...ends)) / 2, 2);
  const x = (year) => width / 2 + ((year - mid) / half) * (width / 2 - maxR - 4);
  const place = (snap, r) => circle(snap, x(endYear(snap)), y(snap.fin.surplus) + (snap.fin.surplus < 0 ? r : -r), r);

  const marks = snaps.map((s) => place(s, size(s))).sort((a, b) => b.r - a.r);
  spread(marks, width);

  const step = half * 2 > (narrow ? 14 : 24) ? 10 : half * 2 > 6 ? 5 : 1;
  const years = [];
  for (let year = Math.ceil((mid - half) / step) * step; year <= mid + half; year += step) {
    years.push({ year, x: x(year) });
  }
  const ticks = ticksFor(y, zero, floor);
  // Names go inside the circles that can hold them, on two lines, unless a
  // circle on top would touch the text.
  const shortAt = shortSpot(marks, floor, width);
  const scaleText = [shortAt, ...ticks.map((t) => ({ x: 0, y: t.y - 17, w: 52, h: 17 }))];
  const inside = marks.filter((m, i) => {
    const half = textWidth(titleCase(m.snap.municipality)) / 2;
    const text = { x: m.x - half, y: m.y - 14, w: 2 * half, h: 2 * LABEL_H };
    return Math.hypot(half, 15) < m.r - 2 && !scaleText.some((t) => clash(text, t)) && !marks.slice(i + 1).some((o) => {
      const dx = Math.max(Math.abs(o.x - m.x) - half, 0);
      const dy = Math.max(Math.abs(o.y - m.y) - 16, 0);
      return Math.hypot(dx, dy) < o.r + 2;
    });
  });
  const stems = marks.map((m) => ({
    id: m.snap.id, verdict: m.snap.verdict, x: m.x,
    top: Math.min(zero, y(m.snap.fin.surplus)), h: Math.abs(y(m.snap.fin.surplus) - zero),
  }));
  const taken = [
    ...takenLeft(ticks, zero, floor, width, shortAt),
    ...stems.map((t) => ({ x: t.x - 3, y: t.top, w: 6, h: t.h })),
  ];
  return {
    zero, floor, shortAt, ticks, marks, years, stems,
    inside: inside.map((m) => ({
      x: m.x, y: m.y, town: titleCase(m.snap.municipality), tid: name(m.snap).split(" TID ")[1],
    })),
    labels: placeLabels(marks, taken, width, narrow ? 4 : 8, inside),
    gone: (snap) => place(snap, 0),
  };
}

// Eases overlapping circles apart sideways, never far: heights stay exact.
function spread(marks, width) {
  const home = marks.map((m) => m.x), most = width * 0.035;
  for (let pass = 0; pass < 50; pass++) {
    for (let i = 0; i < marks.length; i++) {
      for (let j = i + 1; j < marks.length; j++) {
        const a = marks[i], b = marks[j];
        const need = a.r + b.r + 2, dy = Math.abs(a.y - b.y);
        if (dy >= need) continue;
        const short = Math.sqrt(need * need - dy * dy) - Math.abs(a.x - b.x);
        if (short <= 0) continue;
        const way = a.x === b.x ? 1 : Math.sign(b.x - a.x);
        const part = a.r / (a.r + b.r); // the smaller one gives more ground
        a.x -= way * short * (1 - part) * 0.5;
        b.x += way * short * part * 0.5;
      }
    }
    marks.forEach((m, i) => {
      m.x = Math.min(Math.max(m.x, home[i] - most, m.r), home[i] + most, width - m.r);
    });
  }
  marks.forEach((m) => { m.left = m.x - m.r; });
}

// One line per district across every year, with its circle at the year on show.
function paths(snaps, span, width, step) {
  const narrow = width < 560;
  const all = span.flat();
  const floor = CHART_H - 34;
  const left = 62, right = narrow ? 24 : 136;
  const up = Math.max(...all.map((s) => root(s.fin.surplus)), 0);
  const down = Math.max(...all.map((s) => -root(s.fin.surplus)), 0);
  const k = Math.min((floor - TOP - 16) / (up + down || 1), (floor - TOP - 8 - SHORT_H) / (up || 1));
  const zero = up + down ? TOP + 8 + up * k : (TOP + floor) / 2;
  const y = (v) => zero - root(v) * k;
  const x = (i) => left + (i / (span.length - 1)) * (width - left - right);
  const biggest = Math.max(...all.map(held), 1);
  const thick = (s) => 1.25 + Math.sqrt(held(s) / biggest) * (narrow ? 3 : 5);

  const lines = snaps.map((snap) => {
    const points = span.flatMap((set, i) => {
      const s = set.find((o) => o.id === snap.id);
      return s ? [{ x: x(i), y: y(s.fin.surplus) }] : [];
    });
    return { id: snap.id, verdict: snap.verdict, points, width: thick(snap), d: points.map(curve).join("") };
  });
  const marks = snaps
    .map((s) => circle(s, x(step), y(s.fin.surplus), Math.max(3.5, thick(s))))
    .sort((a, b) => b.r - a.r);
  const ticks = ticksFor(y, zero, floor);
  const shortAt = shortSpot(marks, floor, width);
  return {
    zero, floor, shortAt, ticks, marks, lines, now: x(step),
    years: span.map((set, i) => ({ year: set[0].fin.year, x: x(i), on: i === step }))
      .filter((_, i) => !narrow || (span.length - 1 - i) % 2 === 0),
    labels: placeLabels(marks, takenLeft(ticks, zero, floor, width, shortAt), width, narrow ? 4 : 7),
    gone: (snap) => circle(snap, x(step), y(snap.fin.surplus), 0),
  };
}

// Level at each year, so a line never strays past the amounts filed.
function curve(p, i, points) {
  if (i === 0) return `M${p.x} ${p.y}`;
  const mid = (points[i - 1].x + p.x) / 2;
  return `C${mid} ${points[i - 1].y} ${mid} ${p.y} ${p.x} ${p.y}`;
}

function heightAt(points, px) {
  const i = points.findIndex((p) => p.x >= px);
  if (i < 1) return i === 0 && points[0].x - px < 1 ? points[0].y : null;
  const a = points[i - 1], b = points[i], share = (px - a.x) / (b.x - a.x);
  let lo = 0, hi = 1;
  for (let n = 0; n < 12; n++) {
    const t = (lo + hi) / 2;
    if (1.5 * t * (1 - t) + t ** 3 < share) lo = t; else hi = t;
  }
  return a.y + (b.y - a.y) * lo * lo * (3 - 2 * lo);
}

export const markKey = (m) => m.key ?? m.snap.id;

export const LAYOUTS = { skyline, paths, bubbles };

// The mark under the pointer: its district, or its year where one district has a
// bar for each. Near misses count, so small ones can be hit
// with a thumb.
export function pick(view, plot, px, py) {
  if (view === "skyline") {
    const mark = plot.marks.find((m) => px <= m.left + m.w + 3);
    return mark ? markKey(mark) : null;
  }
  let id = null, best = Infinity;
  for (const m of plot.marks) {
    const gap = Math.hypot(px - m.x, py - m.y) - m.r;
    const score = gap > 0 ? 1000 + gap : m.r;
    if (gap <= 12 && score < best) { best = score; id = m.snap.id; }
  }
  if (id || view !== "paths" || px > plot.now) return id;
  best = 14;
  for (const line of plot.lines) {
    const y = heightAt(line.points, px);
    if (y !== null && Math.abs(py - y) < best) { best = Math.abs(py - y); id = line.id; }
  }
  return id;
}

// Tiles filling a w by h box, each as large as its amount, kept as square as
// they can be (a squarified treemap). Expects amounts largest first.
export function tiles(items, w, h) {
  const scale = (w * h) / items.reduce((s, i) => s + i.amount, 0);
  const placed = [];
  let x = 0, y = 0, rest = items.map((i) => ({ ...i, area: i.amount * scale }));
  const sum = (row) => row.reduce((s, i) => s + i.area, 0);
  // The least square tile in a row laid along a side of this length.
  const worst = (row, side) => {
    const depth = sum(row) / side;
    return Math.max(...row.map((i) => Math.max(depth / (i.area / depth), i.area / depth / depth)));
  };
  while (rest.length > 0) {
    const across = w - x < h - y; // lay the row along the shorter side
    const side = across ? w - x : h - y;
    let n = 1;
    while (n < rest.length && worst(rest.slice(0, n + 1), side) <= worst(rest.slice(0, n), side)) n++;
    const row = rest.slice(0, n), depth = sum(row) / side;
    let at = across ? x : y;
    for (const i of row) {
      const len = i.area / depth;
      placed.push(across ? { ...i, x: at, y, w: len, h: depth } : { ...i, x, y: at, w: depth, h: len });
      at += len;
    }
    if (across) y += depth; else x += depth;
    rest = rest.slice(n);
  }
  return placed;
}
