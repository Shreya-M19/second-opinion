# Second Opinion Development Harness (`so`)

Human-in-the-loop multi-agent engineering harness supporting tickets, file locks, human approval gates (`needs_approval`), automatic ticket reopening on failing tests, a 200k/day token budget cap, and factual progress reports.

## Agent Roster (`dev_harness/prompts/`)
- `_house_rules.md` — Prepended to every engineering agent session
- `architect.md` — Principal Clinical & Cloud Systems Architect Agent (`docs/PRD.md`, `docs/TRD.md`, `docs/DECISIONS.md`)
- `orchestrator.md` — Assigns priority-ordered, dependency-unblocked, unlocked tickets
- `security.md` — Blocks merges on any `S1–S12` or clinical safety violation

## CLI Usage

```bash
uv run --directory backend python ../dev_harness/cli.py ticket list
uv run --directory backend python ../dev_harness/cli.py ticket add --title "Add DICOMweb WADO-RS adapter" --owner architect --priority P1 --status needs_approval --files docs/TRD.md
uv run --directory backend python ../dev_harness/cli.py approvals
uv run --directory backend python ../dev_harness/cli.py approve SO-001
uv run --directory backend python ../dev_harness/cli.py next
uv run --directory backend python ../dev_harness/cli.py report
```
