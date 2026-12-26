// The "How it works" page: the scores saved when the model was trained.

function scores(rows, firstHeading) {
  return makeTable([firstHeading, "Average miss", "Big-miss score", "R²"],
    rows.map((row) => [row.name, rupees(row.mae), rupees(row.rmse), row.r2.toFixed(3)]));
}

async function start() {
  try {
    const report = await api("model");
    $("flights").textContent = count(report.flights);
    $("comparison").append(scores(report.comparison, "Model"));
    $("unseen").append(scores(report.unseen, "Tested on"));
    barChart($("importance"), report.importance.map((row) => ({
      name: row.name, value: row.share, label: `${(row.share * 100).toFixed(1)}%`,
    })));
  } catch (error) {
    showError(error.message);
  }
}

start();
