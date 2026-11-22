# CausalLens

CausalLens is a causal inference workbench for observational tabular data. Start with a bundled study or sign in to upload a private CSV, model causal assumptions as a graph, estimate a treatment effect, and probe how the estimate changes under specific perturbations. The landing view contains a reproducible result from a simulated training study.

## A first study

1. Open **Dataset** and inspect the sample profiles. Use **Training** as the treatment, **Final score** as the outcome, and **Prior score** and **Experience** as covariates.
2. In **Causal graph**, inspect the shared causes of training and the final score. Add arrows by dragging from a node's right handle to another node's left handle. Select an arrow to remove it. **Suggest structure** screens pairwise numeric correlations with absolute r ≥ 0.18 and uses role order to orient arrows. Use subject knowledge to review that draft.
3. Run the analysis. Compare the three estimates and the 95% confidence intervals. The standardized ATE in the comparison chart expresses the adjusted effect in outcome standard deviations per treatment standard deviation. The table reports the original outcome units. The ATE label on the treatment-to-outcome arrow refers to the estimated total effect, which can also include paths through other variables.
4. In **Interventional query**, run **Training = 1** to see how the modeled score distribution changes if everyone receives training. Export a **PDF** from results or interventions. **Download PNG** in the graph editor includes the full graph, even when some nodes are outside the viewport.

## Concepts

### Correlation and causation

Correlation measures how two variables move together. People with higher prior scores may be more likely to take training and more likely to score well later. That shared cause can inflate the observed association between training and final scores. A causal question asks how scores would change if training were assigned differently. The graph states which paths need adjustment for that interpretation.

### Directed acyclic graph

A DAG describes hypothesized causal directions. An arrow from prior score to training says prior score can influence uptake. The graph is acyclic because no sequence of arrows may lead back to its starting variable. A backdoor path enters a treatment through a cause and can induce an association with the outcome. DoWhy uses the DAG to identify variables that block these paths. Conditioning on mediators or colliders can distort a total effect, so covariate selection and the actual adjustment set are distinct decisions. The adjustment set is printed in the dashboard and report.

### Average treatment effect

The ATE is the average difference between each unit's potential outcomes under two treatment settings. For binary training, the settings are participation and non-participation. For a numeric treatment with more than two observed levels, the primary result is a one-unit effect under a linear model. For several selected treatments, CausalLens estimates each treatment's total effect separately using its own graph-based adjustment set.

| Estimator | Point estimate and uncertainty |
| --- | --- |
| Backdoor linear regression | Uses DoWhy's identified adjustment set and linear estimator. Confidence intervals and p-values use HC3 heteroskedasticity-robust standard errors. |
| Propensity score matching | Uses nearest propensity scores in the opposite treatment group to impute both potential outcomes. Inference uses approximate subsampling without replacement. |
| Doubly robust AIPW | Combines cross-fitted propensity and outcome models. Uses influence-score standard errors. Under the identification and regularity assumptions, consistency can hold if either nuisance model is correctly specified. |

Matching and AIPW apply to two-level treatments with at least 12 observations in each arm and a basic propensity-overlap check. A missing estimate or interval includes a reason. Even with overlap, the estimators depend on consistency, no interference, and sufficient adjustment for confounding. The regression and intervention models have additional modeling assumptions. Confidence intervals describe sampling uncertainty conditional on those choices.

### Why refutation matters

A refutation test changes one part of the analysis and measures how the primary estimate responds. CausalLens runs 30 seeded simulations per check.

- **Random common cause** adds a random variable to the adjustment model and compares its estimated effect with the primary estimate.
- **Placebo treatment** shuffles treatment values and compares the estimated placebo effect with zero.
- **Data subset** estimates the effect on random 80% subsets to detect sensitivity to which observations were included.

The dashboard reports the simulated estimate, its difference from the reference, and the DoWhy p-value. **Stable** denotes a refutation p-value of at least 0.05. A stable result can still be sensitive to missing confounders, biased measurements, selection, or errors in the assumed graph.

### Interventions

The do-operator fixes the treatment and removes the influence of its usual causes on that treatment. The resulting population distribution answers a different question from observing the subgroup that took treatment. CausalNex fits a Bayesian network with smoothed conditional probabilities for two-level treatment queries. Continuous inputs in that network are grouped into quantile bins. Continuous treatment queries use a DoWhy structural model and fix the treatment to the exact supplied value before simulating outcomes. Both methods report population distributions. An individual-level counterfactual would additionally require evidence about a particular unit and assumptions about its underlying noise.

## Local development

Use Node.js 22 and Python 3.10. The Python version is required by [CausalNex](https://pypi.org/project/causalnex/), the package used for the requested Bayesian causal analysis. Next.js is pinned to 14.2.35. [Next.js support policy](https://nextjs.org/support-policy).

For the API, open a shell in `backend/` with Python 3.10 selected. On Linux, install the [CPU PyTorch wheel](https://download.pytorch.org/whl/cpu/torch/) before the rest of the requirements to avoid pulling GPU dependencies. The Render Dockerfile already does this.

```sh
python -m venv .venv
# macOS or Linux
source .venv/bin/activate
# On Windows PowerShell use: .\.venv\Scripts\Activate.ps1
# Linux only: python -m pip install --index-url https://download.pytorch.org/whl/cpu 'torch==2.14.1+cpu'
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```

In a second shell, from `frontend/`:

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The demo can profile, estimate, query and export through the local API without a Supabase project. The API reference is available at [localhost:8000/docs](http://localhost:8000/docs).

Run `python -m unittest discover -s tests -v` from `backend/` and `npm run build` from `frontend/`. To regenerate the starter result, run `python -m app.example` from `backend/`.

## Supabase setup

1. Create or select a Supabase project. Apply `supabase/migrations/0001_private_datasets.sql` with the Supabase CLI or the SQL Editor. It creates a private 10 MB bucket and owner-scoped insert and select policies.
2. Enable the email provider. In the **Magic Link** and **Confirm signup** templates, set the sign-in link destination to `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email`. CausalLens verifies the token at its callback and stores the session. Configure custom SMTP for delivery to external users when needed. [Supabase passwordless email](https://supabase.com/docs/guides/auth/auth-email-passwordless).
3. Create a GitHub OAuth App using the callback URL supplied by the Supabase GitHub provider panel, typically `https://<project-ref>.supabase.co/auth/v1/callback`. Configure the client ID and secret in Supabase. [Supabase GitHub provider](https://supabase.com/docs/guides/auth/social-sign-in/auth-github).
4. Set the Supabase Site URL to the intended frontend origin and allow `http://localhost:3000/auth/callback` for local development and `https://<frontend-host>/auth/callback` for deployment. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).
5. Copy `frontend/.env.example` to `frontend/.env.local` and fill in values. Supply `backend/.env.example` values as environment variables, or save them to `backend/.env` and launch Uvicorn with `--env-file .env` after installing `python-dotenv`. Use the same project URL and publishable (or legacy anon) key for both services.

CSV files go straight from the browser to private Supabase Storage. FastAPI streams them under the signed-in user's access token, so Storage row-level security applies to every analysis and report request. Both services use the publishable key.

## Deploy to Render and Vercel

1. Push the repository to a Git provider accessible to both hosts. In Render, create a Blueprint from `render.yaml`. It selects the free Docker web service, a single API worker, and the `/health` route. Supply `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `FRONTEND_ORIGINS` in Render. Use the exact frontend origin or a comma-separated list, with no trailing slash. [Render Blueprint reference](https://render.com/docs/blueprint-spec).
2. In Vercel, import the same repository and use `frontend` as its Root Directory. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_API_URL` to the Supabase and Render values. Vercel includes these variables during the build. [Vercel monorepo deployment](https://vercel.com/docs/monorepos).
3. Update `FRONTEND_ORIGINS` in Render and set the Supabase Site URL and OAuth redirect allowlist to the deployed Vercel origin. Check Render's `/health`, then test email sign-in, GitHub sign-in, and uploading and analyzing a CSV from the deployed site. Render's free web services can spin down during inactivity. [Render free service behavior](https://render.com/docs/free).

## Data and model limits

Use a UTF-8 comma-delimited file up to 10 MB with unique column names, a consistent number of fields per row, and at most 150 columns. Studies accept one numeric outcome, up to five numeric treatments, and up to 15 covariates. Analysis excludes incomplete rows across the selected variables and requires at least 30 complete observations. Larger studies use a reproducible random sample of up to 8,000 complete rows. The analysis view records both missing-data exclusions and sampling. CausalNex limits categorical covariates to six levels and restricts graph complexity to keep exact inference tractable. Larger categorical models can require recoding. CSVs remain in Storage when the workspace is reloaded. Graph edits, results and intervention settings are in the active workspace session.
