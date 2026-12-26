"""The machine learning: training the models, checking them, and predicting a price."""
from pathlib import Path

import joblib
import pandas as pd
import sklearn
from sklearn.compose import make_column_transformer
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import GroupShuffleSplit, train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder
from sklearn.tree import DecisionTreeRegressor

MODEL_FILE = Path(__file__).parent / "storage" / "model.joblib"
SEED = 42

TEXT = ["airline", "source_city", "departure_time", "arrival_time", "destination_city", "class"]
NUMBERS = ["stops", "duration", "days_left"]
INPUTS = TEXT + NUMBERS


def random_forest(trees):
    # At least 3 flights per leaf keeps the model small enough for a laptop.
    forest = RandomForestRegressor(n_estimators=trees, min_samples_leaf=3, n_jobs=-1, random_state=SEED)
    return make_pipeline(encoder(OrdinalEncoder()), forest)


def encoder(text_encoder):
    """Models only read numbers, so turn the text columns into numbers first."""
    return make_column_transformer((text_encoder, TEXT), remainder="passthrough")


def score(name, actual, predicted):
    return {
        "name": name,
        "mae": round(mean_absolute_error(actual, predicted)),
        "rmse": round(root_mean_squared_error(actual, predicted)),
        "r2": round(r2_score(actual, predicted), 4),
    }


def train(flights, trees=60):
    """Compare four models, check the best one harder, then train it on all the data."""
    X, y = flights[INPUTS], flights["price"]

    # Test 1: hide a random 20% of rows, like the original project.
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=SEED)
    models = {
        "Random Forest": random_forest(trees),
        "Gradient Boosting": make_pipeline(
            encoder(OrdinalEncoder()), HistGradientBoostingRegressor(random_state=SEED)),
        "Decision Tree": make_pipeline(
            encoder(OrdinalEncoder()),
            DecisionTreeRegressor(max_depth=10, min_samples_leaf=5, random_state=SEED)),
        "Linear Regression": make_pipeline(
            encoder(OneHotEncoder(handle_unknown="ignore")), LinearRegression()),
    }
    comparison = []
    for name, model in models.items():
        print(f"  Training {name}...", flush=True)
        model.fit(X_train, y_train)
        comparison.append(score(name, y_test, model.predict(X_test)))

    # Test 2: hide every row of 20% of the flight numbers. This is harder and more honest,
    # because in test 1 the model has already seen the same flight on other days.
    print("  Testing on flights it has never seen...", flush=True)
    splitter = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=SEED)
    seen, unseen = next(splitter.split(X, y, groups=flights["flight"]))
    model = random_forest(trees).fit(X.iloc[seen], y.iloc[seen])
    actual, predicted = y.iloc[unseen], model.predict(X.iloc[unseen])

    # The likely range: 8 in 10 of those unseen flights cost between low and high times the guess.
    ratio, travel_class = actual / predicted, X.iloc[unseen]["class"]
    margins, unseen_scores = {}, [score("All flights", actual, predicted)]
    for name in ["Economy", "Business"]:
        is_class = (travel_class == name).to_numpy()
        margins[name] = [float(ratio[is_class].quantile(q)) for q in (0.1, 0.9)]
        unseen_scores.append(score(name, actual[is_class], predicted[is_class]))

    print("  Training the final Random Forest on all the data...", flush=True)
    final = random_forest(trees).fit(X, y)
    forest = final[-1]
    forest.n_jobs = 1  # one prediction at a time is faster without extra threads
    importance = sorted(zip(INPUTS, forest.feature_importances_), key=lambda pair: -pair[1])

    return {
        "version": sklearn.__version__,
        "model": final,
        "margins": margins,
        "report": {
            "flights": len(flights),
            "comparison": sorted(comparison, key=lambda row: row["mae"]),
            "unseen": unseen_scores,
            "importance": [{"name": name, "share": round(float(share), 4)} for name, share in importance],
        },
    }


def load_or_train(flights):
    """Use the saved model, or train one on the first run (about a minute)."""
    if MODEL_FILE.exists():
        try:
            saved = joblib.load(MODEL_FILE)
            if saved["version"] == sklearn.__version__:
                return saved
        except Exception as error:  # a half-written file, or one from another version
            print(f"Couldn't read the saved model ({error}).")
    print("Training the model. This only happens once and takes a minute or two.")
    trained = train(flights)
    MODEL_FILE.parent.mkdir(exist_ok=True)
    unfinished = MODEL_FILE.with_suffix(".tmp")
    joblib.dump(trained, unfinished, compress=3)
    unfinished.replace(MODEL_FILE)
    print("Done. The model is saved in backend/storage.")
    return trained


def predict(trained, flights_and_days):
    """Predict prices. Takes a list of (flight, days before departure) pairs."""
    table = pd.DataFrame([{**flight, "days_left": days} for flight, days in flights_and_days])
    return trained["model"].predict(table[INPUTS])


def likely_range(trained, price, travel_class):
    low, high = trained["margins"][travel_class]
    return price * low, price * high


def booking_advice(prices, days):
    """Say whether to wait, or by which day to book. prices[0] is 1 day before departure.

    Averaging each day with its neighbours stops one odd day from deciding the answer.
    """
    smooth = pd.Series(prices).rolling(3, center=True, min_periods=1).mean()
    now = smooth[days - 1]
    if days > 1:
        later = smooth[: days - 1]
        saving = now - later.min()
        if saving > 0.05 * now:
            return {"action": "wait", "days": int(later.idxmin()) + 1, "amount": round(saving)}
        dearer = later.index[later > 1.05 * now]  # positions where the price has clearly gone up
        if len(dearer):
            last_good_day = int(dearer.max()) + 2  # position 0 is day 1, and we want the day before
            return {"action": "book", "days": last_good_day, "amount": round(later.max() - now)}
    return {"action": "steady", "days": days, "amount": 0}
