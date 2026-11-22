"""FastAPI routes for the CausalLens workspace."""
import os
import sys
from threading import BoundedSemaphore
from contextlib import contextmanager

# pgmpy's legacy PyTorch dependency must initialize before SciPy on Windows.
if sys.platform == "win32":
    import torch  # noqa: F401

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .datasets import profile, read_dataset
from .graph import Study, suggest
from .intervention import Query, intervene
from .report import ReportStudy, export_report

app = FastAPI(title="CausalLens", version="0.1.0")
compute_slot = BoundedSemaphore(1)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv("FRONTEND_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if origin.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/health")
def health() -> dict:
    """Provide a lightweight endpoint for hosting health checks."""
    return {"status": "ok"}


@app.get("/profile")
def dataset_profile(path: str | None = None, authorization: str | None = Header(default=None)) -> dict:
    """Profile an authenticated upload or the public reference dataset."""
    return profile(read_dataset(path, authorization))


@app.post("/graph/suggest")
def suggest_graph(study: Study, authorization: str | None = Header(default=None)) -> list[dict]:
    """Return an editable hypothesis based on role order and correlation."""
    return suggest(study, read_dataset(study.path, authorization))


@contextmanager
def analysis_slot():
    """Bound heavy operations to one request on a small instance."""
    if not compute_slot.acquire(blocking=False):
        raise HTTPException(503, "The service is processing another analysis. Try again shortly.")
    try:
        yield
    finally:
        compute_slot.release()


@app.post("/analysis")
def run_analysis(study: Study, authorization: str | None = Header(default=None)) -> dict:
    """Identify and estimate total effects, and report the robustness checks."""
    from .analysis import analyze

    with analysis_slot():
        return analyze(study, read_dataset(study.path, authorization))


@app.post("/intervention")
def run_intervention(query: Query, authorization: str | None = Header(default=None)) -> dict:
    """Predict the outcome distribution under a fixed treatment setting."""
    with analysis_slot():
        return intervene(query, read_dataset(query.path, authorization))


@app.post("/report", response_class=Response)
def run_report(study: ReportStudy, authorization: str | None = Header(default=None)) -> Response:
    """Reproduce the current study as a downloadable PDF."""
    with analysis_slot():
        pdf = export_report(study, read_dataset(study.path, authorization))
    return Response(pdf.getvalue(), media_type="application/pdf", headers={
        "Content-Disposition": 'attachment; filename="causallens-report.pdf"', "Cache-Control": "no-store",
    })


