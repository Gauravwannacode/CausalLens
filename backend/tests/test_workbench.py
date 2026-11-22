"""Regression coverage for identified effects, validation, and file export."""
import unittest

from app.main import app

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.datasets import example_data, parse_csv
from app.example import sample_study
from app.intervention import Query, intervene


class WorkbenchTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.study = sample_study().model_dump()

    def test_profiles_and_rejects_malformed_csv(self):
        response = self.client.get("/profile")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["rows"], 1240)
        self.assertEqual(len(response.json()["columns"]), 4)
        for blob in (b"x,x\n1,2\n", b"x,y\n1,2,3\n"):
            with self.subTest(blob=blob), self.assertRaises(HTTPException):
                parse_csv(blob)
        owner = "d6dd230c-e6fc-47fa-8572-78c61497e572"
        private = self.client.get("/profile", params={"path": f"{owner}/{owner}/private.csv"})
        self.assertEqual(private.status_code, 401)

    def test_suggestions_and_cycle_validation(self):
        result = self.client.post("/graph/suggest", json={**self.study, "edges": []})
        self.assertEqual(result.status_code, 200)
        self.assertIn({"source": "Training", "target": "Final score"}, result.json())
        self.study["edges"].append({"source": "Final score", "target": "Training"})
        response = self.client.post("/analysis", json=self.study)
        self.assertEqual(response.status_code, 422)
        self.assertIn("cycles", response.json()["detail"])

    def test_recovers_known_signal_with_three_estimators(self):
        response = self.client.post("/analysis", json=self.study)
        self.assertEqual(response.status_code, 200)
        result = response.json()["results"][0]
        self.assertEqual(set(result["adjustment"]), {"Prior score", "Experience"})
        self.assertGreater(result["correlation"], result["standardized"])
        self.assertEqual(len(result["estimates"]), 3)
        for estimate in result["estimates"]:
            with self.subTest(method=estimate["method"]):
                self.assertAlmostEqual(estimate["effect"], 4.2, delta=0.75)
                self.assertLess(estimate["ci"][0], estimate["effect"])
                self.assertGreater(estimate["ci"][1], estimate["effect"])
                self.assertLess(estimate["pValue"], 0.05)
        self.assertEqual(len(result["refutations"]), 3)
        for check in result["refutations"]:
            self.assertIn("pValue", check)
            self.assertIn("effect", check)

    def test_binary_and_continuous_population_interventions(self):
        query = {"variable": "Training", "value": 1}
        discrete = self.client.post("/intervention", json={**self.study, **query})
        self.assertEqual(discrete.status_code, 200, discrete.text[:300])
        result = discrete.json()
        self.assertIn("CausalNex", result["method"])
        self.assertAlmostEqual(sum(result["baseline"]), 1)
        self.assertAlmostEqual(sum(result["intervention"]), 1)
        self.assertGreater(result["intervention"][-1], result["baseline"][-1])
        self.assertEqual(self.client.post("/intervention", json={**self.study, **query, "value": 0.5}).status_code, 422)
        continuous = self.client.post("/intervention", json={
            **self.study, "treatments": ["Experience"], "covariates": ["Prior score", "Training"],
            "variable": "Experience", "value": 7,
        })
        self.assertEqual(continuous.status_code, 200, continuous.text[:300])
        self.assertIn("DoWhy", continuous.json()["method"])
        self.assertAlmostEqual(sum(continuous.json()["intervention"]), 1)

    def test_pdf_contains_a_complete_document(self):
        response = self.client.post("/report", json={
            **self.study, "scenario": {"variable": "Training", "value": 1},
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "application/pdf")
        self.assertTrue(response.content.startswith(b"%PDF-"))
        self.assertIn(b"%%EOF", response.content[-32:])

    def test_continuous_intervention_preserves_binary_outcome_support(self):
        frame = example_data().assign(Passed=lambda data: (data["Final score"] >= 78).astype(int))
        query = Query(outcome="Passed", treatments=["Experience"], covariates=[],
                      edges=[{"source": "Experience", "target": "Passed"}], variable="Experience", value=7)
        result = intervene(query, frame)
        self.assertEqual(result["labels"], ["0", "1"])
        self.assertAlmostEqual(sum(result["intervention"]), 1)
