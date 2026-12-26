// The Dashboard page. The dropdowns hold the filters, and clicking a chart just changes a dropdown.

const FILTERS = ["class", "booked", "from", "to", "airline", "departure", "stops"];
const AIRPORTS = { Bangalore: "BLR", Chennai: "MAA", Delhi: "DEL", Hyderabad: "HYD", Kolkata: "CCU", Mumbai: "BOM" };

let latest = null;
let cities = [];
let request = 0;

async function refresh() {
  const mine = ++request;
  $("charts").classList.add("loading");
  const chosen = {};
  for (const id of FILTERS) if ($(id).value !== "") chosen[id] = $(id).value;
  $("clear").disabled = Object.keys(chosen).length === 1;  // only the class is chosen
  history.replaceState(null, "", "?" + new URLSearchParams(chosen));  // so a view can be shared or reloaded
  try {
    const answer = await api("dashboard", chosen);
    if (mine !== request) return;
    latest = answer;
    showError("");
    show();
  } catch (error) {
    if (mine === request) showError(error.message);
  }
  if (mine === request) $("charts").classList.remove("loading");
}

// Click once to filter, click again to clear
function toggle(id, value) {
  $(id).value = $(id).value === String(value) ? "" : value;
  refresh();
}

function show() {
  $("median").textContent = latest.median === null ? "-" : rupees(latest.median);
  $("cheapest").textContent = latest.cheapest === null ? "-" : rupees(latest.cheapest);
  $("late").textContent = latest.late_vs_early === null ? "-" : `${latest.late_vs_early}x`;
  $("count").textContent = count(latest.flights);

  drawCharts();
  for (const [id, key] of [["airline", "by_airline"], ["departure", "by_departure"], ["stops", "by_stops"]]) {
    const bars = latest[key].map((row) => ({ name: row.name, value: row.price, label: rupees(row.price),
      note: `${count(row.flights)} flights` }));
    barChart($(key.replace("_", "-")), bars, { selected: $(id).value, onClick: (name) => toggle(id, name) });
  }
  drawRoutes();
}

// These two depend on the width of the page, so they're redrawn when it changes
function drawCharts() {
  daysChart($("by-days"), latest.by_days.map((row) => ({ days: row.name, values: [row.price],
    tip: [rupees(row.price), `${plural(row.name, "day")} before`, `${count(row.flights)} flights`] })),
  { series: ["Typical price"] });
  columnChart($("spread"), latest.spread);
}

function drawRoutes() {
  const prices = latest.by_route.map((route) => route.price);
  const low = Math.min(...prices), high = Math.max(...prices);
  const cityName = (city) => [make("span", { className: "long" }, city),
    make("abbr", { className: "short", title: city }, AIRPORTS[city] ?? city)];

  const head = make("tr", {}, make("th", { scope: "col" }, "From / to"),
    ...cities.map((city) => make("th", { scope: "col" }, ...cityName(city))));
  const rows = cities.map((from) => make("tr", {}, make("th", { scope: "row" }, ...cityName(from)),
    ...cities.map((to) => {
      const route = latest.by_route.find((row) => row.from === from && row.to === to);
      if (!route) return make("td", {}, from === to ? "" : "-");
      const chosen = $("from").value === from && $("to").value === to;
      const cell = make("button", { type: "button", title: `${count(route.flights)} flights` }, shortRupees(route.price));
      cell.setAttribute("aria-label", `${from} to ${to}, ${rupees(route.price)}`);
      cell.setAttribute("aria-pressed", chosen);
      Object.assign(cell.style, shade(high === low ? 0 : (route.price - low) / (high - low)));
      cell.onclick = () => {
        $("from").value = chosen ? "" : from;
        $("to").value = chosen ? "" : to;
        refresh();
      };
      return make("td", {}, cell);
    })));
  updateButtons($("by-route"), [make("table", { className: "routes" }, make("thead", {}, head), make("tbody", {}, ...rows))]);
}

async function start() {
  try {
    const options = await api("options");
    cities = options.cities;
    fillSelect($("class"), options.classes);
    fillSelect($("from"), cities, "Any city");
    fillSelect($("to"), cities, "Any city");
    fillSelect($("airline"), options.airlines, "Any airline");
    fillSelect($("departure"), options.times, "Any time");
    fillSelect($("stops"), [0, 1, 2], "Any");
    fillSelect($("booked"), options.booked, "Any day");
    for (const option of $("booked").options) if (option.value) option.textContent = `${option.value} days ahead`;
  } catch (error) {
    return showError(error.message);
  }

  // Filters in the page address, such as ?class=Business
  for (const [id, value] of new URLSearchParams(location.search)) {
    if (FILTERS.includes(id) && [...$(id).options].some((option) => option.value === value)) $(id).value = value;
  }
  for (const id of FILTERS) $(id).onchange = refresh;
  $("filters").onsubmit = (event) => event.preventDefault();
  $("clear").onclick = () => {
    for (const id of FILTERS.slice(1)) $(id).value = "";
    refresh();
  };
  window.onresize = () => latest && drawCharts();
  await refresh();
}

start();
