"""AeroCast's web server. Start here: python backend/app.py"""
import os
from pathlib import Path

from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException

import flights as data
import model as ml

FRONTEND = Path(__file__).parent.parent / "frontend"


class BadRequest(Exception):
    """Something in the request is wrong. The message is shown on the page."""


def create_app(flights, trained):
    app = Flask(__name__, static_folder=FRONTEND, static_url_path="")
    options = data.options(flights)

    # ---------- Reading what the page sends ----------

    def one_of(name, allowed, label):
        value = request.args.get(name, "")
        if value not in allowed:
            raise BadRequest(f"Choose {label} from the list.")
        return value

    def whole_number(name, low, high, label):
        value = request.args.get(name, "")
        if not (value.isascii() and value.isdigit() and low <= int(value[:9]) <= high):
            raise BadRequest(f"{label} must be a whole number from {low} to {high}.")
        return int(value)

    def read_route():
        source = one_of("from", options["cities"], "a departure city")
        destination = one_of("to", options["cities"], "an arrival city")
        travel_class = one_of("class", options["classes"], "a class")
        if source == destination:
            raise BadRequest("Choose two different cities.")
        return data.on_route(flights, source, destination, travel_class), travel_class

    # ---------- Pages ----------

    @app.get("/")
    def home():
        return app.send_static_file("index.html")

    # ---------- API ----------

    @app.get("/api/options")
    def get_options():
        return jsonify(options)

    @app.get("/api/choices")
    def get_choices():
        route, _ = read_route()
        return jsonify(data.choices(route))

    @app.get("/api/predict")
    def get_prediction():
        route, travel_class = read_route()
        airline = one_of("airline", options["airlines"], "an airline")
        departure = one_of("departure", options["times"], "a departure time")
        stops = whole_number("stops", 0, 2, "Stops")
        days = whole_number("days", data.MIN_DAYS, data.MAX_DAYS, "Days before departure")

        flight = data.typical_flight(route, airline, departure, stops)
        if flight is None:
            raise BadRequest("There's no flight like that in the data. Try another time or number of stops.")

        # The same flight, booked on every possible day
        every_day = range(data.MIN_DAYS, data.MAX_DAYS + 1)
        prices = ml.predict(trained, [(flight, day) for day in every_day])
        price = prices[days - 1]
        low, high = ml.likely_range(trained, price, travel_class)

        # Compare with what this route and class usually costs
        usual = route["price"].median()
        level = "low" if price <= 0.9 * usual else "high" if price > 1.1 * usual else "usual"

        # The chosen flight next to every other airline's most common flight on this route
        others = [{"airline": airline, "departure": departure, "stops": stops}]
        seen = {airline}
        for choice in data.choices(route):
            if choice["airline"] not in seen:
                seen.add(choice["airline"])
                others.append(choice)
        other_flights = [data.typical_flight(route, **choice) for choice in others]
        other_prices = ml.predict(trained, [(other, days) for other in other_flights])
        airlines = [
            {**choice, "price": round(other_price)} for choice, other_price in zip(others, other_prices)
        ]

        actual = route.groupby("days_left")["price"].median()
        return jsonify({
            "price": round(price),
            "low": round(low),
            "high": round(high),
            "level": level,
            "usual": round(usual),
            "days": days,
            "arrival": flight["arrival_time"],
            "duration": flight["duration"],
            "advice": ml.booking_advice(prices, days),
            "trend": [
                {"days": day, "price": round(prices[day - 1]),
                 "usual": round(actual[day]) if day in actual.index else None}
                for day in every_day
            ],
            "airlines": sorted(airlines, key=lambda row: row["price"]),
            "similar": data.similar_flights(route, flight, days),
        })

    @app.get("/api/dashboard")
    def get_dashboard():
        chosen = {"class": one_of("class", options["classes"], "a class")}
        if request.args.get("from"):
            chosen["source_city"] = one_of("from", options["cities"], "a departure city")
        if request.args.get("to"):
            chosen["destination_city"] = one_of("to", options["cities"], "an arrival city")
        if request.args.get("airline"):
            chosen["airline"] = one_of("airline", options["airlines"], "an airline")
        if request.args.get("departure"):
            chosen["departure_time"] = one_of("departure", options["times"], "a departure time")
        if request.args.get("stops"):
            chosen["stops"] = whole_number("stops", 0, 2, "Stops")
        if request.args.get("booked"):
            chosen["booked"] = one_of("booked", options["booked"], "a booking window")
        return jsonify(data.dashboard(flights, chosen))

    @app.get("/api/model")
    def get_model():
        return jsonify(trained["report"])

    # ---------- Errors ----------

    @app.errorhandler(BadRequest)
    def bad_request(error):
        return jsonify(error=str(error)), 400

    @app.errorhandler(HTTPException)
    def http_error(error):
        return jsonify(error=error.description), error.code

    @app.errorhandler(Exception)
    def crash(error):
        app.logger.exception("Something broke")
        return jsonify(error="Something went wrong on our side. Please try again."), 500

    return app


if __name__ == "__main__":
    print("Loading 300,153 flights...")
    all_flights = data.load()
    app = create_app(all_flights, ml.load_or_train(all_flights))
    port = int(os.environ.get("PORT", 5001))
    print(f"\nAeroCast is ready: open http://127.0.0.1:{port}\n")
    app.run(host="127.0.0.1", port=port, debug=False)
