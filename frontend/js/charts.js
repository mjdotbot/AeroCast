// Small charts, drawn without a library.

const BLUE = "#1f5fbf";
const GREY = "#8c8c85";

function svg(tag, attributes, text) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const name in attributes) element.setAttribute(name, attributes[name]);
  if (text !== undefined) element.textContent = text;
  return element;
}

// Round steps for the up-down axis: 0, 2000, 4000 ...
function axisSteps(highest) {
  const rough = highest / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough);
  const steps = [0];
  while (steps.at(-1) < highest) steps.push(steps.at(-1) + step);
  return steps;
}

// Horizontal bars. bars: [{name, value, label, note}]
// If onClick is given, each bar is a button. selected is the name of the chosen bar.
function barChart(box, bars, { onClick, selected = "" } = {}) {
  const highest = Math.max(...bars.map((bar) => bar.value));
  box.className = selected === "" ? "bars" : "bars filtered";
  const rows = bars.map((bar) => {
    const fill = make("span", { className: "fill" });
    fill.style.width = `${(bar.value / highest) * 100}%`;
    const row = make(onClick ? "button" : "div", { className: "bar", title: bar.note ?? "" },
      make("span", {}, nice(bar.name)), fill, make("span", { className: "value" }, bar.label));
    if (onClick) {
      row.type = "button";
      row.setAttribute("aria-pressed", String(bar.name) === String(selected));
      row.onclick = () => onClick(bar.name);
    }
    return row;
  });
  updateButtons(box, rows);
  if (!bars.length) box.append(make("p", { className: "hint" }, "No flights match these filters."));
}

// Replace what's in the box, but keep keyboard focus on the same button.
function updateButtons(box, content) {
  const focused = [...box.querySelectorAll("button")].indexOf(document.activeElement);
  box.replaceChildren(...content);
  if (focused >= 0) box.querySelectorAll("button")[focused]?.focus({ preventScroll: true });
}

// The shared part of the line and column charts: axes, hover label and "Show as table".
// points: [{x, label, values: [..], tip: [first line, second line]}]
function drawChart(box, points, { series, format, marks, axisTitle, onClick, selected, tickEvery }) {
  box.className = onClick ? "chart clickable" : "chart";
  const tableWasOpen = box.querySelector("details")?.open;
  if (!points.length) {
    box.replaceChildren(make("p", { className: "hint" }, "No flights match these filters."));
    return;
  }

  const width = box.clientWidth, height = 260;
  const left = 52, right = width - 14, top = 14, bottom = height - 44;
  const steps = axisSteps(Math.max(...points.flatMap((point) => point.values.filter((v) => v !== null))));
  const slot = (right - left) / points.length;
  const x = (index) => left + slot * (index + 0.5);
  const y = (value) => bottom - (value / steps.at(-1)) * (bottom - top);

  const drawing = svg("svg", { viewBox: `0 0 ${width} ${height}`, height, role: "img",
    "aria-label": `${axisTitle}. The same numbers are in the table below.` });
  for (const step of steps) {
    drawing.append(svg("line", { class: "grid", x1: left, x2: right, y1: y(step), y2: y(step) }));
    drawing.append(svg("text", { x: left - 8, y: y(step) + 4, "text-anchor": "end" }, format(step)));
  }
  points.forEach((point, index) => {
    if (tickEvery(index, width)) {
      drawing.append(svg("text", { x: x(index), y: bottom + 18, "text-anchor": "middle" }, point.label));
    }
  });
  drawing.append(svg("text", { x: (left + right) / 2, y: height - 6, "text-anchor": "middle" }, axisTitle));

  marks(drawing, { x, y, bottom, slot });

  // Hover: snap to the nearest point and show its numbers
  const guide = svg("line", { class: "guide", y1: top, y2: bottom, visibility: "hidden" });
  drawing.append(guide);
  const tip = make("div", { className: "tip", hidden: true });
  const nearest = (event) => {
    const across = event.clientX - drawing.getBoundingClientRect().left;
    return Math.min(points.length - 1, Math.max(0, Math.floor((across - left) / slot)));
  };
  drawing.onpointermove = (event) => {
    const index = nearest(event);
    guide.setAttribute("x1", x(index));
    guide.setAttribute("x2", x(index));
    guide.setAttribute("visibility", "visible");
    const [first, ...others] = points[index].tip;
    tip.replaceChildren(make("strong", {}, first), ...others.map((line) => make("div", {}, line)));
    tip.hidden = false;
    tip.style.left = `${Math.min(Math.max(0, x(index) + 10), width - tip.offsetWidth)}px`;
    if (x(index) + 10 + tip.offsetWidth > width) {
      tip.style.left = `${Math.max(0, x(index) - 10 - tip.offsetWidth)}px`;
    }
  };
  drawing.onpointerleave = () => {
    tip.hidden = true;
    guide.setAttribute("visibility", "hidden");
  };
  if (onClick) drawing.onclick = (event) => onClick(points[nearest(event)]);

  // The choice the person has made, such as "20 days"
  if (selected !== undefined && points[selected]) {
    drawing.append(svg("circle", { cx: x(selected), cy: y(points[selected].values[0]), r: 6,
      fill: "#1d1d1b", stroke: "#fff", "stroke-width": 2 }));
  }

  const rows = points.map((point) => [point.rowName ?? point.label,
    ...point.values.map((value) => (value === null ? "-" : format(value, true)))]);
  const table = make("details", { open: Boolean(tableWasOpen) }, make("summary", {}, "Show as table"),
    make("div", { className: "scroll", tabIndex: 0 }, makeTable([axisTitle, ...series], rows)));
  box.replaceChildren(drawing, tip, table);
}

const priceFormat = (value, full) => (full ? rupees(value) : shortRupees(value));

// Price for each day. points: [{days, values: [..], tip}], 1 day first.
// It's drawn with day 1 on the right, so time runs left to right towards departure.
function daysChart(box, points, options) {
  const ordered = [...points].reverse().map((point) => ({ ...point, label: String(point.days) }));
  const colours = [BLUE, GREY];
  drawChart(box, ordered, {
    format: priceFormat,
    axisTitle: "Days before departure",
    tickEvery: (index) => ordered[index].days === 1 || ordered[index].days % 7 === 0,
    ...options,
    selected: ordered.findIndex((point) => point.days === options.day),
    onClick: options.onClick && ((point) => options.onClick(point.days)),
    marks(drawing, { x, y }) {
      for (const which of ordered[0].values.keys()) {
        let path = "";
        ordered.forEach((point, index) => {
          if (point.values[which] !== null) path += `${path ? "L" : "M"}${x(index)} ${y(point.values[which])}`;
        });
        drawing.insertBefore(svg("path", { d: path, fill: "none", stroke: colours[which],
          "stroke-width": 2, "stroke-linejoin": "round" }), drawing.querySelector("path"));
      }
    },
  });
}

// How many flights fall in each price step. steps: [{from, to, flights}]
function columnChart(box, steps) {
  const points = steps.map((step) => {
    const name = step.to === null ? `${rupees(step.from)} or more` : `${rupees(step.from)} to ${rupees(step.to)}`;
    return { label: shortRupees(step.from), rowName: name, values: [step.flights],
      tip: [`${count(step.flights)} flights`, name] };
  });
  drawChart(box, points, {
    series: ["Flights"],
    format: (value, full) => (full || value < 10000 ? count(value) : `${Number((value / 1000).toFixed(1))}k`),
    axisTitle: "Price",
    tickEvery: (index, width) => index % Math.ceil(points.length / (width / 60)) === 0,
    marks(drawing, { x, y, bottom, slot }) {
      const wide = Math.min(24, slot - 2);
      points.forEach((point, index) => {
        const height = bottom - y(point.values[0]);
        const round = Math.min(4, height, wide / 2);
        const start = x(index) - wide / 2;
        drawing.append(svg("path", { fill: BLUE,
          d: `M${start} ${bottom}v${round - height}q0 ${-round} ${round} ${-round}h${wide - 2 * round}q${round} 0 ${round} ${round}v${height - round}z` }));
      });
    },
  });
}

// Light blue for cheap, dark blue for expensive
function shade(share) {
  const light = [222, 233, 248], dark = [16, 56, 122];
  const colour = light.map((from, i) => Math.round(from + (dark[i] - from) * share));
  return { background: `rgb(${colour})`, color: share > 0.62 ? "#fff" : "#1d1d1b" };
}
