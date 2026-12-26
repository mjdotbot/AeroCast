"""The flight data: loading it, finding flights in it, and summing it up for the dashboard."""
from pathlib import Path

import pandas as pd

DATA_FILE = Path(__file__).parent / "data" / "flights.csv.gz"

STOPS = {"zero": 0, "one": 1, "two_or_more": 2}
TIMES = ["Early_Morning", "Morning", "Afternoon", "Evening", "Night", "Late_Night"]
CLASSES = ["Economy", "Business"]
MIN_DAYS, MAX_DAYS = 1, 49  # the data only covers this booking window

# The dashboard's "Booked" filter: name -> first and last day before departure
BOOKED = {"1-7": (1, 7), "8-15": (8, 15), "16-30": (16, 30), "31-49": (31, 49)}


def load():
    """Read the CSV. Text columns become categories, which makes filtering much faster."""
    flights = pd.read_csv(DATA_FILE)
    flights["stops"] = flights["stops"].map(STOPS)
    for column in ["airline", "flight", "source_city", "destination_city",
                   "departure_time", "arrival_time", "class"]:
        flights[column] = flights[column].astype("category")
    return flights


def options(flights):
    """Everything the page needs to fill its dropdowns."""
    return {
        "cities": sorted(flights["source_city"].unique()),
        "airlines": sorted(flights["airline"].unique()),
        "times": TIMES,
        "classes": CLASSES,
        "booked": list(BOOKED),
        "min_days": MIN_DAYS,
        "max_days": MAX_DAYS,
    }


def on_route(flights, source, destination, travel_class):
    return flights[
        (flights["source_city"] == source)
        & (flights["destination_city"] == destination)
        & (flights["class"] == travel_class)
    ]


def choices(route):
    """The airline, departure time and stops combinations that exist, most common first."""
    counts = route.groupby(["airline", "departure_time", "stops"], observed=True).size()
    counts = counts.sort_values(ascending=False)
    return [
        {"airline": airline, "departure": departure, "stops": int(stops)}
        for (airline, departure, stops) in counts.index
    ]


def typical_flight(route, airline, departure, stops):
    """Fill in the details people don't type: the usual arrival time and duration.

    Returns None if no flight like this is in the data.
    """
    matches = route[
        (route["airline"] == airline)
        & (route["departure_time"] == departure)
        & (route["stops"] == stops)
    ]
    if matches.empty:
        return None
    arrival = matches["arrival_time"].mode().iloc[0]
    duration = matches.loc[matches["arrival_time"] == arrival, "duration"].median()
    first = matches.iloc[0]
    return {
        "airline": airline,
        "source_city": first["source_city"],
        "departure_time": departure,
        "stops": int(stops),
        "arrival_time": arrival,
        "destination_city": first["destination_city"],
        "class": first["class"],
        "duration": float(duration),
    }


def similar_flights(route, flight, days, how_many=5):
    """Real flights from the data that are closest to the one being predicted."""
    same_airline = route[route["airline"] == flight["airline"]]
    distance = (
        (same_airline["days_left"] - days).abs() / 13.6  # each part is divided by its usual spread
        + (same_airline["duration"] - flight["duration"]).abs() / 7.2
        + (same_airline["stops"] - flight["stops"]).abs()
        + (same_airline["departure_time"] != flight["departure_time"]).astype(int)
    )
    nearest = same_airline.loc[distance.nsmallest(how_many).index]
    return [
        {
            "flight": row.flight,
            "departure": row.departure_time,
            "stops": int(row.stops),
            "duration": float(row.duration),
            "days": int(row.days_left),
            "price": int(row.price),
        }
        for row in nearest.itertuples()
    ]


# ---------- Dashboard ----------

def dashboard(flights, chosen):
    """Every number on the dashboard.

    chosen holds the filters, for example {"class": "Economy", "airline": "Vistara"}.
    Each chart ignores its own filter, so clicking one bar still shows the others.
    """
    filters = {}
    for name in ["class", "source_city", "destination_city", "airline", "departure_time", "stops"]:
        if name in chosen:
            filters[name] = flights[name] == chosen[name]
    if "booked" in chosen:
        first, last = BOOKED[chosen["booked"]]
        filters["booked"] = flights["days_left"].between(first, last)

    def rows(*ignore):
        keep = pd.Series(True, index=flights.index)
        for name, matches in filters.items():
            if name not in ignore:
                keep &= matches
        return flights[keep]

    def medians(column, data):
        groups = data.groupby(column, observed=True)["price"].agg(["median", "size"])
        return [
            {"name": name, "price": round(row["median"]), "flights": int(row["size"])}
            for name, row in groups.iterrows()
        ]

    selected = rows()
    any_day = rows("booked")
    late = any_day.loc[any_day["days_left"] <= 3, "price"].median()
    early = any_day.loc[any_day["days_left"] >= 21, "price"].median()

    routes = rows("source_city", "destination_city")
    routes = routes.groupby(["source_city", "destination_city"], observed=True)["price"]

    return {
        "flights": len(selected),
        "median": None if selected.empty else round(selected["price"].median()),
        "cheapest": None if selected.empty else int(selected["price"].min()),
        "late_vs_early": None if pd.isna(late) or pd.isna(early) else round(late / early, 2),
        "by_days": medians("days_left", any_day),
        "by_airline": sorted(medians("airline", rows("airline")), key=lambda bar: bar["price"]),
        "by_departure": sorted(medians("departure_time", rows("departure_time")),
                               key=lambda bar: TIMES.index(bar["name"])),
        "by_stops": medians("stops", rows("stops")),
        "by_route": [
            {"from": source, "to": destination, "price": round(row["median"]), "flights": int(row["size"])}
            for (source, destination), row in routes.agg(["median", "size"]).iterrows()
        ],
        "spread": price_spread(selected["price"]),
    }


def price_spread(prices, bars=20):
    """Count flights in equal price steps. The top 1% of prices go into the last bar."""
    if prices.empty:
        return []
    low, high = prices.min(), prices.quantile(0.99)
    step = next(s for s in [100, 250, 500, 1000, 2500, 5000, 10000] if (high - low) / s <= bars)
    start = int(low // step * step)
    last = int(max(high - 1, low) // step * step)
    steps = (prices // step * step).clip(upper=last).value_counts()
    return [
        {"from": edge, "to": None if edge == last else edge + step, "flights": int(steps.get(edge, 0))}
        for edge in range(start, last + step, step)
    ]
