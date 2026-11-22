"""Rebuild the public example snapshot with the same code used for uploaded data."""
import json
from pathlib import Path

from .analysis import analyze
from .datasets import example_data, profile
from .graph import Study


def sample_study() -> Study:
    """Model pre-treatment experience and prior score as common causes."""
    edges = [(source, target) for source in ("Prior score", "Experience") for target in ("Training", "Final score")]
    edges.append(("Training", "Final score"))
    return Study.model_validate({
        "outcome": "Final score", "treatments": ["Training"], "covariates": ["Prior score", "Experience"],
        "edges": [{"source": source, "target": target} for source, target in edges],
    })


if __name__ == "__main__":
    frame = example_data()
    snapshot = {"profile": profile(frame), "analysis": analyze(sample_study(), frame)}
    destination = Path(__file__).resolve().parents[2] / "frontend" / "lib" / "example.json"
    destination.write_text(json.dumps(snapshot, indent=2, allow_nan=False) + "\n", encoding="utf-8")
