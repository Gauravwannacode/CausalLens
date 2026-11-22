"""Identify a graph-adjusted ATE, compare estimators, and stress-test the estimate."""
import logging
from math import isfinite, sqrt

import networkx as nx
import numpy as np
import pandas as pd
import statsmodels.api as sm
from dowhy import CausalModel
from fastapi import HTTPException
from pandas.api.types import is_numeric_dtype
from scipy.stats import norm
from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.model_selection import StratifiedKFold

from .graph import Study, make_dag

LOGGER = logging.getLogger(__name__)
MAX_ROWS = 8000
METHODS = ("Backdoor linear regression", "Propensity score matching", "Doubly robust (AIPW)")
CHECKS = (
    ("Random common cause", "random_common_cause", "Adds a simulated confounder and checks whether the estimate shifts."),
    ("Placebo treatment", "placebo_treatment_refuter", "Shuffles treatment and checks whether the placebo effect is consistent with zero."),
    ("Data subset", "data_subset_refuter", "Repeats estimation on random 80% subsets of the analysis sample."),
)


def prepare_data(frame: pd.DataFrame, names: list[str], limit: int = MAX_ROWS) -> tuple[pd.DataFrame, int]:
    """Use complete cases and take a deterministic simple random sample when needed."""
    complete = frame[names].dropna()
    if len(complete) < 30:
        raise HTTPException(422, "At least 30 complete observations are required.")
    data = complete.sample(limit, random_state=440) if len(complete) > limit else complete
    return data.reset_index(drop=True), len(frame) - len(complete)


def estimate_row(method: str, effect: float, interval: tuple[float, float], p_value: float) -> dict:
    """Serialize a point estimate and its uncertainty in a common format."""
    if not all(isfinite(item) for item in (effect, *interval, p_value)):
        return unavailable(method, "The uncertainty estimate was undefined for these data.")
    return {"method": method, "effect": float(effect), "ci": [float(v) for v in interval], "pValue": float(p_value)}


def unavailable(method: str, message: str) -> dict:
    """Keep an unsupported estimator visible with its reason."""
    return {"method": method, "reason": message}


def matching_value(t: np.ndarray, y: np.ndarray, x: np.ndarray) -> float:
    """Impute both potential outcomes by nearest propensity across treatment arms."""
    if not x.shape[1]:
        return float(y[t == 1].mean() - y[t == 0].mean())
    p = LogisticRegression(max_iter=500).fit(x, t).predict_proba(x)[:, 1]
    imputed = []
    for level in (0, 1):
        own = t == level
        scores, indices = np.unique(p[own], return_inverse=True)
        means = np.bincount(indices, weights=y[own]) / np.bincount(indices)
        right = np.searchsorted(scores, p).clip(0, len(scores) - 1)
        left = (right - 1).clip(0)
        use_right = np.abs(scores[right] - p) <= np.abs(scores[left] - p)
        imputed.append(np.where(own, y, means[np.where(use_right, right, left)]))
    return float((imputed[1] - imputed[0]).mean())


def matching(t: np.ndarray, y: np.ndarray, x: np.ndarray) -> dict:
    """Use subsampling without replacement for approximate matching inference."""
    point = matching_value(t, y, x)
    size = min(len(t) // 2, max(30, round(len(t) ** 0.7)))
    rng = np.random.default_rng(197)
    errors = []
    for _ in range(120):
        indices = rng.choice(len(t), size, replace=False)
        if len(np.unique(t[indices])) == 2:
            sub = matching_value(t[indices], y[indices], x[indices])
            errors.append(sqrt(size) * (sub - point))
    if len(errors) < 60 or np.std(errors) == 0:
        return {"method": METHODS[1], "effect": point, "reason": "Subsampling uncertainty was undefined."}
    lower, upper = np.quantile(errors, [0.025, 0.975])
    statistic = sqrt(len(t)) * point
    p_value = min(1.0, 2 * (1 + min(sum(value <= statistic for value in errors),
                                    sum(value >= statistic for value in errors))) / (len(errors) + 1))
    return estimate_row(METHODS[1], point, (point - upper / sqrt(len(t)), point - lower / sqrt(len(t))), p_value)


def doubly_robust(t: np.ndarray, y: np.ndarray, x: np.ndarray) -> dict:
    """Cross-fit nuisance models and use AIPW influence scores for Wald inference."""
    scores = np.empty(len(t))
    for train, test in StratifiedKFold(3, shuffle=True, random_state=197).split(x, t):
        if x.shape[1]:
            propensity = LogisticRegression(max_iter=500).fit(x[train], t[train]).predict_proba(x[test])[:, 1]
            means = [LinearRegression().fit(x[train][t[train] == level], y[train][t[train] == level]).predict(x[test])
                     for level in (0, 1)]
        else:
            propensity = np.full(len(test), t[train].mean())
            means = [y[train][t[train] == level].mean() for level in (0, 1)]
        if (propensity < 0.025).mean() + (propensity > 0.975).mean() > 0.10:
            return unavailable(METHODS[2], "The cross-fitted propensity scores show weak overlap.")
        p = np.clip(propensity, 0.025, 0.975)
        m0, m1 = means
        scores[test] = m1 - m0 + t[test] * (y[test] - m1) / p - (1 - t[test]) * (y[test] - m0) / (1 - p)
    effect = scores.mean()
    se = scores.std(ddof=1) / sqrt(len(t))
    if se == 0:
        return unavailable(METHODS[2], "The estimated influence scores have zero variance.")
    return estimate_row(METHODS[2], effect, (effect - 1.96 * se, effect + 1.96 * se), 2 * norm.sf(abs(effect / se)))


def run_refuters(model: CausalModel, identified, estimate) -> list[dict]:
    """Run three seeded DoWhy perturbations against the primary estimate."""
    result = []
    for index, (name, method, explanation) in enumerate(CHECKS):
        row = {"name": name, "description": explanation, "reference": 0.0 if index == 1 else float(estimate.value)}
        try:
            options = {"placebo_type": "permute"} if index == 1 else {}
            # Joblib uses threads=1 here. A Generator advances across simulations.
            refutation = model.refute_estimate(
                identified, estimate, method_name=method, num_simulations=30,
                n_jobs=1, random_state=np.random.RandomState(165 + index), **options,
            )
            point = float(refutation.new_effect)
            p = float(refutation.refutation_result["p_value"])
            if not isfinite(point) or not isfinite(p):
                raise ValueError("Undefined refutation result")
            row.update(effect=point, pValue=p, status="Stable" if p >= 0.05 else "Flagged")
        except (ValueError, TypeError, KeyError, ArithmeticError, np.linalg.LinAlgError):
            LOGGER.exception("Refutation failed for %s", method)
            row.update(status="Unavailable")
        result.append(row)
    return result


def analyze_treatment(data: pd.DataFrame, dag: nx.DiGraph, treatment: str, outcome: str) -> dict:
    """Estimate one treatment's total effect while allowing other roles in the DAG."""
    if not nx.has_path(dag, treatment, outcome):
        return {"treatment": treatment, "reason": "Draw a directed path from this treatment to the outcome to estimate its effect."}
    original = [treatment, outcome]
    if any(not is_numeric_dtype(data[name]) or data[name].nunique() < 2 for name in original):
        return {"treatment": treatment, "reason": "Treatment and outcome must be numeric with at least two observed values."}
    rename = {name: f"v{index}" for index, name in enumerate(data)}
    reversed_names = {value: key for key, value in rename.items()}
    safe = data.rename(columns=rename).copy()
    t_name, y_name = (rename[name] for name in original)
    treatment_values = np.sort(safe[t_name].unique())
    binary = len(treatment_values) == 2
    low = float(treatment_values[0]) if binary else 0.0
    high = float(treatment_values[1]) if binary else 1.0
    safe[t_name] = ((safe[t_name] - low) / (high - low)).astype(float)
    safe[y_name] = safe[y_name].astype(float)
    model = CausalModel(data=safe, treatment=t_name, outcome=y_name, graph=nx.relabel_nodes(dag, rename))
    identified = model.identify_effect(proceed_when_unidentifiable=False)
    adjustment = identified.get_backdoor_variables()
    if identified.estimands.get("backdoor") is None:
        return {"treatment": treatment, "reason": "DoWhy found no identifiable backdoor adjustment for this graph."}
    # Encode after identification. DoWhy and HC3 use the same reference levels.
    # Mixed types and high-cardinality labels can make adjustment unstable.
    if any(not is_numeric_dtype(safe[name]) and safe[name].nunique() > 30 for name in adjustment):
        return {"treatment": treatment, "reason": "Categorical adjustment variables may contain up to 30 levels each."}
    x = pd.get_dummies(safe[adjustment], drop_first=True, dtype=float)
    x = x.loc[:, x.nunique() > 1]
    t = safe[t_name].to_numpy()
    y = safe[y_name].to_numpy()
    design = sm.add_constant(np.column_stack((t, x.to_numpy())), has_constant="add")
    if len(t) <= design.shape[1] + 5 or np.linalg.matrix_rank(design) < design.shape[1]:
        return {"treatment": treatment, "reason": "The adjustment model has too few observations or redundant predictors."}
    estimate = model.estimate_effect(identified, method_name="backdoor.linear_regression", target_units="ate")
    fit = sm.OLS(y, design).fit(cov_type="HC3")
    primary = estimate_row(METHODS[0], estimate.value, tuple(fit.conf_int()[1]), fit.pvalues[1])
    if "effect" not in primary:
        return {"treatment": treatment, "reason": primary["reason"]}
    rows = [primary]
    if binary and min(np.bincount(t.astype(int))) >= 12:
        t = t.astype(int)
        standardized_x = ((x - x.mean()) / x.std(ddof=0)).to_numpy()
        propensity = LogisticRegression(max_iter=500).fit(standardized_x, t).predict_proba(standardized_x)[:, 1] if x.shape[1] else np.full(len(t), t.mean())
        overlap = (np.minimum(propensity, 1 - propensity) >= 0.025).mean()
        if overlap >= 0.90:
            rows.extend([matching(t, y, standardized_x), doubly_robust(t, y, standardized_x)])
        else:
            rows.extend(unavailable(method, "Propensity scores show weak overlap.") for method in METHODS[1:])
    else:
        message = "Requires a two-level treatment." if not binary else "Requires at least 12 observations in each treatment level."
        rows.extend(unavailable(method, message) for method in METHODS[1:])
    checks = run_refuters(model, identified, estimate)
    effect = primary["effect"]
    start, finish = primary["ci"]
    comparison = f"Setting {treatment} from {low:g} to {high:g}" if binary else f"Increasing {treatment} by one unit"
    direction = "increase" if effect >= 0 else "decrease"
    summary = (f"{comparison} is estimated to {direction} {outcome} by {abs(effect):.2f} on average "
               f"(95% CI [{start:.2f}, {finish:.2f}]), given the assumptions in your causal graph.")
    return {"treatment": treatment, "outcome": outcome, "estimates": rows, "refutations": checks,
            "adjustment": [reversed_names[name] for name in adjustment], "summary": summary,
            "correlation": float(np.corrcoef(t, y)[0, 1]), "standardized": float(effect * t.std() / y.std()),
            "contrast": {"from": low, "to": high, "binary": binary}}


def analyze(study: Study, frame: pd.DataFrame) -> dict:
    """Compute independent total-effect questions for all selected treatments."""
    graph = make_dag(study, frame)
    data, dropped = prepare_data(frame, study.columns)
    results = [analyze_treatment(data, graph, treatment, study.outcome) for treatment in study.treatments]
    return {"rows": len(data), "dropped": dropped, "sampled": len(data) < len(frame) - dropped, "results": results}
