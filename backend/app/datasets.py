"""Load owner-scoped CSVs and build small, JSON-safe column profiles."""
import csv
from io import BytesIO, TextIOWrapper
import os
import re
from urllib.parse import quote

import httpx
import numpy as np
import pandas as pd
from fastapi import HTTPException
from pandas.api.types import is_numeric_dtype

MAX_BYTES = 10 * 1024 * 1024
MAX_COLUMNS = 150
OBJECT_PATH = re.compile(r"[a-f0-9-]{36}/[a-f0-9-]{36}/[^/\\]+\.csv$", re.IGNORECASE)


def example_data() -> pd.DataFrame:
    """Simulate training uptake confounded by prior score and experience."""
    rng = np.random.default_rng(440)
    experience = rng.normal(5, 1.6, 1240).clip(0).round(1)
    prior = (61 + experience * 2 + rng.normal(0, 8, 1240)).round(1)
    score = 0.085 * (prior - 71) + 0.22 * (experience - 5)
    training = rng.binomial(1, 1 / (1 + np.exp(-score)))
    outcome = (24 + 0.68 * prior + 0.8 * experience + 4.2 * training + rng.normal(0, 4.8, 1240)).round(1)
    return pd.DataFrame({"Training": training, "Final score": outcome, "Prior score": prior, "Experience": experience})


def read_dataset(path: str | None, authorization: str | None) -> pd.DataFrame:
    """Download with the caller's token so Supabase enforces storage ownership."""
    if path is None:
        return example_data()
    if not OBJECT_PATH.fullmatch(path):
        raise HTTPException(422, "Invalid dataset path.")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in to access your datasets.")
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_PUBLISHABLE_KEY")
    if not url or not key:
        raise HTTPException(503, "Dataset storage is not configured.")
    blob = bytearray()
    try:
        with httpx.stream("GET", f"{url.rstrip('/')}/storage/v1/object/authenticated/datasets/{quote(path)}",
                          headers={"apikey": key, "Authorization": authorization}, timeout=25) as response:
            if response.status_code in (400, 401, 403, 404):
                raise HTTPException(404, "Dataset is unavailable to this account.")
            response.raise_for_status()
            for part in response.iter_bytes():
                blob.extend(part)
                if len(blob) > MAX_BYTES:
                    raise HTTPException(413, "CSV files must be at most 10 MB.")
    except httpx.HTTPError as exc:
        raise HTTPException(502, "Dataset storage could not be reached.") from exc
    return parse_csv(bytes(blob))


def parse_csv(blob: bytes) -> pd.DataFrame:
    """Validate UTF-8 headers before pandas can silently rename duplicate columns."""
    try:
        with TextIOWrapper(BytesIO(blob), encoding="utf-8-sig", newline="") as stream:
            records = csv.reader(stream, strict=True)
            header = next(records)
            names = [name.strip() for name in header]
            if not names or len(names) > MAX_COLUMNS or any(not n or len(n) > 100 for n in names):
                raise ValueError()
            if len(set(names)) != len(names):
                raise ValueError()
            if any(row and len(row) != len(names) for row in records):
                raise ValueError()
        frame = pd.read_csv(BytesIO(blob), encoding="utf-8-sig", index_col=False)
    except (ValueError, StopIteration, csv.Error) as exc:
        raise HTTPException(422, "Use a UTF-8 CSV with unique column names, up to 150 columns, and the same field count in each row.") from exc
    if frame.empty:
        raise HTTPException(422, "The CSV has no data rows.")
    frame.columns = names
    return frame.replace([np.inf, -np.inf], np.nan)


def profile(frame: pd.DataFrame) -> dict:
    """Summarize missingness and numeric histograms or categorical frequencies."""
    columns = []
    for name, series in frame.items():
        present = series.dropna()
        numeric = is_numeric_dtype(series)
        kind = "Numeric" if numeric else "Categorical"
        if numeric and present.nunique() > 2:
            counts, bounds = np.histogram(present.astype(float), bins=10)
            distribution = [{"label": f"{left:.3g} to {right:.3g}", "count": int(count)}
                            for left, right, count in zip(bounds[:-1], bounds[1:], counts)]
        else:
            distribution = [{"label": str(value)[:60], "count": int(count)}
                            for value, count in present.value_counts().head(8).items()]
        columns.append({"name": name, "kind": kind, "missing": int(series.isna().sum()), "distribution": distribution})
    return {"rows": len(frame), "columns": columns}
