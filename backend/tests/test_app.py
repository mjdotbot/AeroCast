"""Run with: python -m pytest backend/tests"""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

import flights as data
import model as ml
from app import create_app

TRIP = {"from": "Delhi", "to": "Mumbai", "class": "Economy", "airline": "Vistara",
        "departure": "Morning", "stops": 0, "days": 20}


@pytest.fixture(scope="session")
def flights():
    return data.load()


@pytest.fixture(scope="session")
def trained(flights):
    # A small, quick model. The real one is trained when the app starts.
    return ml.train(flights.sample(30_000, random_state=1), trees=10)


@pytest.fixture(scope="session")
def client(flights, trained):
    return create_app(flights, trained).test_client()


def get(client, path, **params):
    response = client.get(path, query_string=params)
    return response.status_code, response.get_json()


def test_the_data_is_complete(flights):
    assert len(flights) == 300_153
    assert flights.notna().all().all()
    assert set(flights["stops"]) == {0, 1, 2}


def test_pages_load(client):
    for page in ["/", "/dashboard.html", "/model.html"]:
        assert client.get(page).status_code == 200


def test_backend_files_are_private(client):
    for path in ["/backend/app.py", "/app.py", "/../backend/app.py", "/..%2fbackend/app.py"]:
        assert client.get(path).status_code == 404


def test_prediction(client):
    status, result = get(client, "/api/predict", **TRIP)
    assert status == 200
    assert 1000 < result["low"] < result["price"] < result["high"] < 30_000
    assert [point["days"] for point in result["trend"]] == list(range(1, 50))
    assert result["trend"][19]["price"] == result["price"]
    assert result["level"] in {"low", "usual", "high"}
    assert len(result["similar"]) == 5
    prices = {row["airline"]: row["price"] for row in result["airlines"]}
    assert prices["Vistara"] == result["price"]
    assert {row["airline"] for row in result["airlines"]} >= {"Vistara", "Air_India", "Indigo"}


def test_business_costs_more(client):
    economy = get(client, "/api/predict", **TRIP)[1]["price"]
    business = get(client, "/api/predict", **{**TRIP, "class": "Business"})[1]["price"]
    assert business > 3 * economy


@pytest.mark.parametrize("change", [
    {"to": "Delhi"}, {"from": "Pune"}, {"class": "First"}, {"airline": "Nobody"},
    {"departure": "Noon"}, {"stops": 3}, {"days": 0}, {"days": 50}, {"days": "ten"},
    {"days": "²"}, {"days": ""}, {"airline": "Indigo", "class": "Business"},
])
def test_bad_trips_get_a_clear_error(client, change):
    status, result = get(client, "/api/predict", **{**TRIP, **change})
    assert status == 400
    assert result["error"]


def test_every_choice_can_be_predicted(client):
    status, choices = get(client, "/api/choices", **{"from": "Chennai", "to": "Kolkata", "class": "Business"})
    assert status == 200 and choices
    for choice in choices:
        trip = {"from": "Chennai", "to": "Kolkata", "class": "Business", "days": 10, **choice}
        assert get(client, "/api/predict", **trip)[0] == 200


def test_dashboard_matches_the_data(client, flights):
    result = get(client, "/api/dashboard", **{"class": "Economy", "airline": "Vistara"})[1]
    rows = flights[(flights["class"] == "Economy") & (flights["airline"] == "Vistara")]
    assert result["flights"] == len(rows)
    assert result["median"] == round(rows["price"].median())
    assert result["cheapest"] == rows["price"].min()
    assert sum(bar["flights"] for bar in result["spread"]) == len(rows)
    assert len(result["by_airline"]) == 6  # the airline chart ignores the airline filter
    assert len(result["by_route"]) == 30


def test_dashboard_with_no_matching_flights(client):
    status, result = get(client, "/api/dashboard", **{"class": "Business", "airline": "Indigo"})
    assert status == 200
    assert result["flights"] == 0 and result["median"] is None and result["spread"] == []


def test_dashboard_bad_filter(client):
    assert get(client, "/api/dashboard", **{"class": "Economy", "booked": "never"})[0] == 400
    assert get(client, "/api/dashboard")[0] == 400


def test_model_report(client):
    report = get(client, "/api/model")[1]
    names = [row["name"] for row in report["comparison"]]
    assert set(names) == {"Random Forest", "Gradient Boosting", "Decision Tree", "Linear Regression"}
    assert abs(sum(row["share"] for row in report["importance"]) - 1) < 0.01


def test_booking_advice():
    falling = list(range(1000, 1049))        # cheaper closer to departure
    rising = [5000] * 7 + [2000] * 42        # jumps in the last week
    assert ml.booking_advice([p * 1.0 for p in [500] * 10 + falling[:39]], 30)["action"] == "wait"
    advice = ml.booking_advice(rising, 20)
    assert advice == {"action": "book", "days": 9, "amount": 3000}
    assert ml.booking_advice([3000] * 49, 20)["action"] == "steady"
    assert ml.booking_advice([3000] * 49, 1)["action"] == "steady"
