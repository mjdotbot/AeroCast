# AeroCast

Predicts what a flight between six Indian cities should cost, says when to book, and has an interactive dashboard of 300,153 real fares. It works on phones and laptops.

It's a student project. The fares are for flights between 11 February and 31 March 2022, so predictions are not live quotes.

## Run it

You need [Python](https://www.python.org/downloads/) 3.11 or newer. Open this folder in VS Code, then open **Terminal > New Terminal** and run these one at a time.

**Windows**

```
python -m venv .venv
.venv\Scripts\python -m pip install -r backend/requirements.txt
.venv\Scripts\python backend/app.py
```

**Mac or Linux**

```
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python backend/app.py
```

The first start trains the model, which takes a minute or two. When it says it's ready, open http://127.0.0.1:5001. Press Ctrl+C in the terminal to stop. Next time, only the last command is needed and it starts in seconds.

## What's where

```
aerocast/
  frontend/               What people see
    index.html            Predict a price (home page)
    dashboard.html        The interactive dashboard
    model.html            How it works, and how accurate it is
    css/styles.css        All colours and layout
    js/shared.js          Menu and helpers used by every page
    js/charts.js          Draws the charts
    js/predict.js ...     One script per page
  backend/                What does the work
    app.py                Start here: the web server and every /api route
    flights.py            Loads the data and sums it up for the dashboard
    model.py              Trains, tests and uses the prediction model
    data/flights.csv.gz   The fares (a zipped CSV)
    storage/              The trained model, made on the first start
    tests/                Automatic checks
```

The pages ask the backend for data through addresses that start with `/api`. For example, `/api/predict` returns a price and `/api/dashboard` returns the numbers behind the charts.

## How accurate is it?

Random Forest did best of the four models. MAE is the average miss in rupees.

| Test | MAE | RMSE | R² |
|---|---|---|---|
| Random 20% of rows held back | ₹1,135 | ₹2,702 | 0.986 |
| Flight numbers the model never saw | ₹3,030 | ₹5,561 | 0.939 |
| The same, Economy only | ₹1,263 | ₹2,009 | 0.689 |
| The same, Business only | ₹7,068 | ₹9,611 | 0.433 |

The second test is the fairer one, because in the first the model has usually seen the same flight on another day.

The original project's Random Forest scored MAE 857.08, RMSE 2373.68 and R² 0.9891 on the first kind of test, and running its code on this data gives the same numbers. It also used the flight number as an input. This app leaves that out, because people don't know the flight number when they ask for a price.

## Train it again

Stop the app, delete `backend/storage`, and start the app.

## Run the tests

```
.venv\Scripts\python -m pytest backend/tests        (Windows)
.venv/bin/python -m pytest backend/tests            (Mac or Linux)
```

## Credits

Data: [Flight Price Prediction](https://www.kaggle.com/datasets/shubhambathwal/flight-price-prediction) by Shubham Bathwal on Kaggle. Based on the [original project](https://github.com/mjdotbot/flight-price-predictor) by Mohammed Jasim, Ibrahim Ansari, Chayan Raj Bharati and Omkar Darekar, MIT World Peace University.
