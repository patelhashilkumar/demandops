# DemandOps

Spec: `PLAN.md`. Data: `DATA.md`.

| Task | Command |
| --- | --- |
| Install | `uv sync --extra foundation && npm install` |
| See the dashboard | `npm run dev` |
| Test | `uv run pytest -q` and `npm test` |
| Lint | `uv run ruff check .` |
| Repeat every result | `PYTHONPATH=src uv run --extra foundation python -m scripts.measure` (about 15 minutes) |
| Run one more week | `PYTHONPATH=src uv run --extra foundation python -m demandops.ops` |
| Deploy the page | `npx cf deploy web`, or push to `main` once the GitHub secrets are set |

## Rules

- Never shuffle dates. A model only sees days up to the cutoff; `tests/test_backtest.py` changes the future and checks that no forecast moves.
- A new model goes live only when it beats the current one on the last four weeks.
- Never publish an empty or partial forecast: `publish` swaps the whole folder at once.
- Limits for alerts are set on data from before June 2011.
- Spend nothing: no card, trial or paid plan. Touch only the Worker named `demandops`.
- Test first. Small commits. No keys in code, logs or git.
- Every number in the README comes from `results/`.
