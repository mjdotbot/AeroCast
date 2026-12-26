// Helpers used by every page.

const $ = (id) => document.getElementById(id);

// Names as they appear in the data -> names people know
const NAMES = {
  Air_India: "Air India", GO_FIRST: "Go First", Indigo: "IndiGo",
  Early_Morning: "4 am to 8 am", Morning: "8 am to 12 pm", Afternoon: "12 pm to 4 pm",
  Evening: "4 pm to 8 pm", Night: "8 pm to 12 am", Late_Night: "12 am to 4 am",
  0: "Non-stop", 1: "1 stop", 2: "2+ stops",
  source_city: "From", destination_city: "To", departure_time: "Departure time",
  arrival_time: "Arrival time", days_left: "Days before departure",
  airline: "Airline", class: "Class", stops: "Stops", duration: "Flight duration",
};
const nice = (name) => NAMES[name] ?? String(name);

const count = (number) => number.toLocaleString("en-IN");
const rupees = (number) => "₹" + Math.round(number).toLocaleString("en-IN");
const shortRupees = (number) => "₹" + (number >= 1000 ? Number((number / 1000).toFixed(1)) + "k" : number);
const plural = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;
const hours = (number) => {
  const minutes = Math.round(number * 60);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

// Make an element: make("p", {className: "hint"}, "text", otherElement).
// Text is added as plain text, never as HTML.
function make(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

// Ask the backend for data. Throws an Error with a message we can show.
async function api(path, params = {}) {
  let response;
  try {
    response = await fetch(`/api/${path}?${new URLSearchParams(params)}`);
  } catch {
    throw new Error("Can't reach the app. Check it's still running in the terminal.");
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function showError(message) {
  $("error").textContent = message;
  $("error").hidden = !message;
}

// Fill a dropdown, keeping the current choice if it's still there.
function fillSelect(select, values, firstOption) {
  const before = select.value;
  select.replaceChildren(...values.map((value) => make("option", { value }, nice(value))));
  if (firstOption) select.prepend(make("option", { value: "" }, firstOption));
  select.value = before;
  if (select.selectedIndex < 0) select.selectedIndex = 0;
}

function makeTable(headings, rows) {
  const head = make("tr", {}, ...headings.map((text) => make("th", { scope: "col" }, text)));
  const body = rows.map((row) => make("tr", {}, ...row.map((cell) => make("td", {}, String(cell)))));
  return make("table", {}, make("thead", {}, head), make("tbody", {}, ...body));
}

// The menu
const links = [["index.html", "Predict"], ["dashboard.html", "Dashboard"], ["model.html", "How it works"]];
const here = location.pathname.split("/").pop() || "index.html";
const nav = make("nav", {}, make("a", { href: "index.html", className: "brand" }, "AeroCast"));
for (const [href, text] of links) {
  const link = make("a", { href }, text);
  if (href === here) link.setAttribute("aria-current", "page");
  nav.append(link);
}
$("menu").append(nav);
