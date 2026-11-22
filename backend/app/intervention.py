"""Evaluate population-level interventions by replacing a treatment mechanism."""
from html import escape
import json

import networkx as nx
import numpy as np
import pandas as pd
import plotly.graph_objects as go
from fastapi import HTTPException
from pandas.api.types import is_numeric_dtype
from pydantic import FiniteFloat

from .analysis import prepare_data
from .graph import Study, make_dag


class Query(Study):
    """A causal study with one treatment pinned to a finite numeric value."""
    variable: str
    value: FiniteFloat


def numeric_bins(series: pd.Series, bins: int) -> tuple[np.ndarray, list[str]]:
    """Create quantile bins with readable, ordered labels and merge tied boundaries."""
    values = series.to_numpy(float)
    unique = np.unique(values)
    if len(unique) <= bins:
        return np.searchsorted(unique, values), [f"{value:g}" for value in unique]
    codes, bounds = pd.qcut(values, bins, labels=False, retbins=True, duplicates="drop")
    labels = [f"{left:.4g} to {right:.4g}" for left, right in zip(bounds[:-1], bounds[1:])]
    return codes.astype(int), labels


def discrete_query(data: pd.DataFrame, graph: nx.DiGraph, variable: str, outcome: str, value: float) -> tuple[list, list, list]:
    """Fit smoothed conditional probability tables, then query under do(X=value)."""
    from causalnex.inference import InferenceEngine
    from causalnex.network import BayesianNetwork
    from causalnex.structure import StructureModel

    moral = nx.moral_graph(graph)
    width, _ = nx.approximation.treewidth_min_fill_in(moral)
    if width > 4 or len(graph) > 14:
        raise HTTPException(422, "This intervention requires a smaller graph or fewer interacting covariates.")
    names = {name: f"v{index}" for index, name in enumerate(graph)}
    safe_graph = nx.relabel_nodes(graph, names)
    encoded = pd.DataFrame(index=data.index)
    outcome_labels = []
    intervention_state = -1
    for name in graph:
        series = data[name]
        if is_numeric_dtype(series):
            codes, labels = numeric_bins(series, 6 if name == outcome else 4)
            if name == variable:
                intervention_state = int(np.searchsorted(np.sort(series.unique()), value))
        else:
            codes, categories = pd.factorize(series, sort=True)
            labels = [str(item) for item in categories]
            if len(labels) > 6:
                raise HTTPException(422, "CausalNex interventions support up to six levels per categorical variable.")
        if name == outcome:
            outcome_labels = labels
        encoded[names[name]] = codes
    model = BayesianNetwork(StructureModel(safe_graph.edges))
    model.fit_node_states(encoded).fit_cpds(encoded, method="BayesianEstimator", bayes_prior="K2")
    engine = InferenceEngine(model)
    baseline = engine.query()[names[outcome]]
    engine.do_intervention(names[variable], intervention_state)
    intervention = engine.query()[names[outcome]]
    weights = [[float(marginal.get(index, 0)) for index in range(len(outcome_labels))]
               for marginal in (baseline, intervention)]
    return outcome_labels, *weights


def continuous_query(data: pd.DataFrame, graph: nx.DiGraph, variable: str, outcome: str, value: float) -> tuple[list, list, list]:
    """Fit linear additive mechanisms and simulate exact point interventions."""
    from dowhy import gcm

    model = gcm.StructuralCausalModel(graph)
    frame = data[list(graph)].copy()
    for name in graph:
        categorical = not is_numeric_dtype(frame[name]) or frame[name].nunique() == 2
        if categorical:
            if frame[name].nunique() > 30:
                raise HTTPException(422, "Interventions support up to 30 levels for categorical covariates.")
            frame[name] = frame[name].astype(str)
        if graph.in_degree(name) == 0 or frame[name].nunique() == 1:
            mechanism = gcm.EmpiricalDistribution()
            if graph.in_degree(name) != 0:
                raise HTTPException(422, "Remove constant nonroot variables from this intervention graph.")
        elif categorical:
            mechanism = gcm.ClassifierFCM(gcm.ml.create_logistic_regression_classifier(max_iter=500))
        else:
            mechanism = gcm.AdditiveNoiseModel(gcm.ml.create_linear_regressor())
        model.set_causal_mechanism(name, mechanism)
    gcm.util.general.set_random_seed(381)
    gcm.fit(model, frame)
    baseline = gcm.draw_samples(model, num_samples=2500)
    counter = gcm.interventional_samples(model, {variable: lambda _: value}, observed_data=baseline)
    predictions = [sample[outcome].to_numpy(dtype=float) for sample in (baseline, counter)]
    levels = np.sort(data[outcome].unique())
    if len(levels) == 2:
        return [f"{level:g}" for level in levels], *[[float((values == level).mean()) for level in levels] for values in predictions]
    pooled = np.concatenate(predictions)
    bounds = np.histogram_bin_edges(pooled, bins=12)
    labels = [f"{left:.4g} to {right:.4g}" for left, right in zip(bounds[:-1], bounds[1:])]
    return labels, *(list(np.histogram(values, bins=bounds)[0] / len(values)) for values in predictions)


def intervene(query: Query, frame: pd.DataFrame) -> dict:
    """Return modeled baseline and interventional distributions on common bins."""
    dag = make_dag(query, frame)
    variable, outcome, value = query.variable, query.outcome, query.value
    if variable not in query.treatments:
        raise HTTPException(422, "Select a treatment from the current study.")
    if not nx.has_path(dag, variable, outcome):
        raise HTTPException(422, "Draw a directed path from the selected treatment to the outcome first.")
    # Keep outcome ancestors for the baseline. Descendants outside this set cannot
    # change either marginal under the assumed DAG.
    graph = dag.subgraph(nx.ancestors(dag, outcome) | {outcome}).copy()
    data, dropped = prepare_data(frame, list(graph))
    t, y = data[variable], data[outcome]
    if not is_numeric_dtype(t) or not is_numeric_dtype(y) or t.nunique() < 2 or y.nunique() < 2:
        raise HTTPException(422, "The treatment and outcome must be numeric with at least two observed values.")
    if not t.min() <= value <= t.max():
        raise HTTPException(422, f"Enter a value within the observed treatment range [{t.min():g}, {t.max():g}].")
    if t.nunique() == 2:
        if value not in t.unique():
            raise HTTPException(422, "Choose one of the two observed treatment levels.")
        labels, before, after = discrete_query(data, graph, variable, outcome, value)
        method = "CausalNex Bayesian network"
        detail = "Continuous variables are grouped into quantile bins to fit the Bayesian network."
    else:
        labels, before, after = continuous_query(data, graph, variable, outcome, value)
        method = "DoWhy structural causal model"
        detail = "The treatment is fixed at the exact value. The model uses linear mechanisms for continuous variables and classifiers for categorical variables."
    figure = go.Figure([
        go.Bar(name="Modeled baseline", x=labels, y=before, marker_color="#8497b8", hovertemplate="%{x}<br>%{y:.1%}<extra></extra>"),
        go.Bar(name="After intervention", x=labels, y=after, marker_color="#168776", hovertemplate="%{x}<br>%{y:.1%}<extra></extra>"),
    ])
    figure.update_layout(template="none", barmode="group", height=330, margin=dict(t=18, r=16, b=72, l=52),
                         xaxis=dict(title=escape(outcome), type="category", automargin=True),
                         yaxis=dict(title="Probability", tickformat=".0%", gridcolor="#e6edf0", rangemode="tozero"),
                         legend=dict(orientation="h", y=1.10, x=0), font=dict(color="#354e60", size=12))
    return {
        "variable": variable, "value": value, "outcome": outcome, "labels": labels, "baseline": before,
        "intervention": after, "method": method, "detail": detail, "rows": len(data), "dropped": dropped,
        "plot": json.loads(figure.to_json()),
    }
