"""Validate causal models and propose a temporally ordered correlation sketch."""
from typing_extensions import Self as ModelSelf

import networkx as nx
import pandas as pd
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator


class Edge(BaseModel):
    """One directed causal assumption between named dataset columns."""
    source: str
    target: str


class Study(BaseModel):
    """A dataset, disjoint causal roles, and the analyst's directed assumptions."""
    path: str | None = None
    outcome: str = Field(min_length=1)
    treatments: list[str] = Field(min_length=1, max_length=5)
    covariates: list[str] = Field(max_length=15)
    edges: list[Edge] = Field(default_factory=list, max_length=120)

    @model_validator(mode="after")
    def distinct_columns(self) -> ModelSelf:
        if len(self.columns) != len(set(self.columns)):
            raise ValueError("Each variable may have only one role.")
        return self

    @property
    def columns(self) -> list[str]:
        return [*self.covariates, *self.treatments, self.outcome]


def make_dag(study: Study, frame: pd.DataFrame) -> nx.DiGraph:
    """Reject missing variables, invalid endpoints, repeated arrows and cycles."""
    if not set(study.columns).issubset(frame.columns):
        raise HTTPException(422, "The graph refers to columns outside this dataset.")
    graph = nx.DiGraph()
    graph.add_nodes_from(study.columns)
    for edge in study.edges:
        if edge.source not in graph or edge.target not in graph or graph.has_edge(edge.source, edge.target):
            raise HTTPException(422, "Each edge must connect two selected variables and appear only once.")
        graph.add_edge(edge.source, edge.target)
    if not nx.is_directed_acyclic_graph(graph):
        raise HTTPException(422, "Causal graphs cannot contain directed cycles.")
    return graph


def suggest(study: Study, frame: pd.DataFrame) -> list[dict]:
    """Screen numeric pairs for association, then orient by the selected role order."""
    graph = make_dag(study, frame)
    numeric = frame[list(graph)].select_dtypes(include=["number", "bool"])
    correlations = numeric.corr(min_periods=20)
    edges = []
    for index, source in enumerate(study.columns):
        for target in study.columns[index + 1:]:
            if source in correlations and target in correlations and abs(correlations.loc[source, target]) >= 0.18:
                edges.append((abs(correlations.loc[source, target]), source, target))
    return [{"source": source, "target": target} for _, source, target in sorted(edges, reverse=True)[:120]]
