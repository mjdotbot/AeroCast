// The Predict page. It asks for a new price whenever something changes.

let choices = [];     // the flights that exist on this route
let latest = null;    // the last prediction, kept so the chart can be redrawn
let request = 0;      // goes up with every request, so slow old answers are ignored

const trip = () => ({ from: $("from").value, to: $("to").value, class: $("class").value });

// Only offer combinations that exist: airline first, then departure time, then stops.
function fillChoices() {
  const unique = (list, key) => [...new Set(list.map((choice) => choice[key]))];
  const times = ["Early_Morning", "Morning", "Afternoon", "Evening", "Night", "Late_Night"];

  fillSelect($("airline"), unique(choices, "airline"));
  const byAirline = choices.filter((choice) => choice.airline === $("airline").value);
  fillSelect($("departure"), unique(byAirline, "departure").sort((a, b) => times.indexOf(a) - times.indexOf(b)));
  const byTime = byAirline.filter((choice) => choice.departure === $("departure").value);
  fillSelect($("stops"), unique(byTime, "stops").sort());
}

// Pick one flight, such as {airline: "Vistara", departure: "Morning", stops: 0}
function chooseFlight(flight) {
  for (const id of ["airline", "departure", "stops"]) {
    $(id).value = flight[id];
    fillChoices();
  }
}

async function changeRoute() {
  const mine = ++request;
  try {
    const answer = await api("choices", trip());
    if (mine !== request) return;
    const firstTime = !choices.length;
    choices = answer;
    fillChoices();
    if (firstTime) chooseFlight(choices.find((choice) => choice.stops === 0) ?? choices[0]);
    await predict();
  } catch (error) {
    if (mine === request) fail(error);
  }
}

async function predict() {
  const mine = ++request;
  $("result").classList.add("loading");
  try {
    const answer = await api("predict", { ...trip(), airline: $("airline").value,
      departure: $("departure").value, stops: $("stops").value, days: $("days").value });
    if (mine !== request) return;
    latest = answer;
    showError("");
    show();
  } catch (error) {
    if (mine === request) fail(error);
  }
  if (mine === request) $("result").classList.remove("loading");
}

function fail(error) {
  showError(error.message);
  $("result").classList.remove("loading");
}

function show() {
  const { price, low, high, level, usual, advice } = latest;
  $("route").textContent = `${$("from").value} to ${$("to").value}, ${nice($("airline").value)}, ${nice($("stops").value).toLowerCase()}, about ${hours(latest.duration)}`;
  $("price").textContent = rupees(price);
  const levels = { low: "Lower than usual", usual: "About the usual price", high: "Higher than usual" };
  $("level").textContent = `${levels[level]}. ${$("class").value} on this route is typically ${rupees(usual)}.`;

  const marker = make("span");
  marker.style.left = `${((price - low) / (high - low)) * 100}%`;
  $("range").replaceChildren(
    make("div", { className: "range-bar" }, marker),
    make("div", { className: "range-ends" }, make("span", {}, rupees(low)), make("span", {}, rupees(high))),
    make("p", { className: "hint" }, "Likely range. In testing, about 8 in 10 flights landed inside it."));

  const day = `${plural(advice.days, "day")} before departure`;
  $("advice").textContent = {
    book: (advice.days >= latest.days ? "Book now." : `Book by ${day}.`)
      + ` After that this flight usually costs more, by up to ${rupees(advice.amount)}.`,
    wait: `You could wait. It tends to be about ${rupees(advice.amount)} cheaper around ${day}.`,
    steady: latest.days === 1
      ? "It's the last day in the data, so there's nothing to gain by waiting."
      : "No rush. The price stays about the same from here to departure.",
  }[advice.action];

  drawTrend();
  barChart($("airlines"), latest.airlines.map((row) => ({
    name: row.airline, value: row.price, label: rupees(row.price),
    note: `${nice(row.departure)}, ${nice(row.stops)}`,
  })), { onClick: chooseAirline, selected: $("airline").value });
  $("similar").replaceChildren(makeTable(["Flight", "Days", "Stops", "Duration", "Price"],
    latest.similar.map((row) => [row.flight, row.days, row.stops === 2 ? "2+" : row.stops, hours(row.duration), rupees(row.price)])));
}

function drawTrend() {
  const points = latest.trend.map(({ days, price, usual }) => ({
    days, values: [price, usual],
    tip: [rupees(price), plural(days, "day") + " before", usual === null ? "No route data" : `Route typical ${rupees(usual)}`],
  }));
  daysChart($("trend"), points, { series: ["This flight", "Route typical"], day: latest.days, onClick: chooseDay });
  const key = (colour, text) => {
    const line = make("i");
    line.style.background = colour;
    return make("span", {}, line, text);
  };
  $("trend").prepend(make("div", { className: "legend" },
    key(BLUE, "This flight (predicted)"), key(GREY, "Typical for this route and class (actual)")));
}

function chooseDay(day) {
  $("days").value = day;
  $("days-shown").textContent = day;
  predict();
}

function chooseAirline(airline) {
  chooseFlight(latest.airlines.find((row) => row.airline === airline));
  predict();
}

// Stop people choosing the same city twice: the other box swaps to the old city.
let before = {};
function changeCity(changed, other) {
  if ($("from").value === $("to").value) $(other).value = before[changed];
  before = trip();
  changeRoute();
}

async function start() {
  try {
    const options = await api("options");
    fillSelect($("from"), options.cities);
    fillSelect($("to"), options.cities);
    fillSelect($("class"), options.classes);
    $("days").min = options.min_days;
    $("days").max = options.max_days;
    $("from").value = "Delhi";
    $("to").value = "Mumbai";
    $("days").value = 21;
    $("days-shown").textContent = 21;
    before = trip();
  } catch (error) {
    return fail(error);
  }

  $("from").onchange = () => changeCity("from", "to");
  $("to").onchange = () => changeCity("to", "from");
  $("class").onchange = changeRoute;
  $("swap").onclick = () => {
    [$("from").value, $("to").value] = [$("to").value, $("from").value];
    before = trip();
    changeRoute();
  };
  for (const id of ["airline", "departure", "stops"]) $(id).onchange = () => { fillChoices(); predict(); };
  $("days").oninput = () => { $("days-shown").textContent = $("days").value; };
  $("days").onchange = predict;
  $("trip").onsubmit = (event) => event.preventDefault();
  window.onresize = () => latest && drawTrend();
  await changeRoute();
}

start();
