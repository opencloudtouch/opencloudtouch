# OpenCloudTouch — Agent Instructions

## Monorepo Boundaries & Contract

- **Scopes:** `apps/backend/` (Python 3.11+ FastAPI), `apps/frontend/` (React 19 TS), infra (`deployment/`, `scripts/`, `.github/`). Read local `AGENTS.md` in `apps/backend/` or `apps/frontend/` when working there. For infra/CI tasks, read `docs/AGENT_DEVOPS.md`.
- **Contract:** Backend and frontend communicate ONLY via `apps/backend/openapi.yaml`. Never cross-import. After `openapi.yaml` changes, run `npm run generate:api` in `apps/frontend` and verify with `npm run test:all`.
- **Shared files:** Coordinate changes to `package.json`, `.specify/`, `docs/DEFINITION_OF_*.md`, and `.github/` templates.

## Ponytail & Code Quality Standards

- **Lean code (YAGNI):** Write minimal, direct code. No speculative abstractions, generic wrappers for single use cases, or dead code.
- **Prefer stdlib/native:** Use native Python/TS APIs over extra dependencies.
- **Security & Reliability:** Trusted LAN without auth (`.github/SECURITY.md`). Never log secrets/tokens. Validate external inputs (e.g., `defusedxml` for XML).
- **Testing:** TDD, deterministic tests only (no real hardware in CI), coverage ≥ 80% enforced. Never use `--no-verify`.
- **Re-test guide and hardware specs:** every user-visible or device-visible change adds (1) an entry to the manual re-test guide in `docs/testing/` (old behaviour, new behaviour, steps for a non-expert tester, expected result) and (2) a real-hardware spec in `apps/frontend/tests/hardware` or `tests/hardware-pw`, written alongside the change and run green on the approved test speaker before the task is checked. Hardware runs need the maintainer's named device approval; specs skip without their environment and never run in CI.
- **Test OCT deploy:** before a hardware re-run, agents deploy the current state to the test OCT (`hera:7778`) themselves with `.\deployment\local\deploy-to-server.ps1` (maintainer decision, 2026-12-23); no extra approval is needed. `-Prod` and every other deployment still need explicit approval.

## Design First

- **Every new user-visible function starts with a design request.** Before any frontend work, write a prompt for the maintainer that fully describes the function and all of its states (empty, loading, success, warning, error, offline, disabled and any others it has); leave placement and look to the designer. The maintainer takes it to the designer and mirrors the result back.
- Build the frontend only from the delivered draft and follow `docs/design/DESIGN_RULES.md`. Backend and API work may go first.

## Git, Findings & Workflow Gates

- **Branches & Commits:** `type/description` (`feat/…`, `fix/…`). Conventional Commits (English, max 100 chars subject, zero AI tool mentions).
- **Findings workflow (no ticket/branch/PR flood):** Fix findings encountered during testing or development (bugs, wording, layout, minor issues) **directly** as small, individual commits on the findings branch at the end of the stack (the commit body must name the stack branch to which the change belongs). Create **no** new ticket, **no** new branch, and **no** new PR per finding (including for delegated agent tasks). Do not ask whether to create a ticket.
- **DoR / DoD:** Enforce `docs/DEFINITION_OF_READY.md` and `docs/DEFINITION_OF_DONE.md`. Stop and comment if prerequisites are unmerged or DoR is unmet.
- **Lazy-load workflows:** Read `docs/AGENT_ISSUES.md` before creating/editing issues. Read `docs/AGENT_PRS.md` before creating/updating PRs.

## Local planning workflow

- Read `docs/AI_WORKFLOW.md` before continuing a spec-to-code workflow.
- For `plan-feature <issue>`, read and follow `docs/prompts/plan-feature.md`.
- Codex: use that explicit instruction; no custom prompt installation is required.
- Legacy Codex custom prompts are deprecated and user-local, not repository wrappers.
- Internal workflow tooling in this local setup needs no new spec issue or branch.
- This tooling change is local only: no commits, push, PR or deployment.
- Existing instructions above remain in force; named scope approval is required.

## Single maintainer approval (decision, 2026-11-20)

- One explicit approval of a named local plan includes its implementation, verification,
  necessary documentation, routine technical repairs, local staging/commits and automatic
  execution. Do not split that grant into further file, test, Git or runner approvals.
- Record it once in the plan's `Maintainer approval` section: one `Plan approved` checkbox,
  the approved task numbers and the branch. A clear chat approval such as "Passt für mich,
  leg los" is enough for the agent to record the grant; do not ask again to record it.
- A maintainer start with `-ApproveRun` records the same grant. An existing checked plan
  needs no flag on subsequent runs. Agents must never use the flag or checkbox to grant
  themselves approval, expand task scope or undo a maintainer restriction.
- The grant persists across ordinary repairs, helper files, formatting, resumed runs and
  agent changes within the named scope. Ask only for a genuine unresolved product decision,
  a scope expansion or a required action not covered by that grant. Investigate and repair
  ordinary technical failures autonomously within scope before reporting a blocker.
- Local approval does not include push, external issue/PR writes, merge, deployment,
  credentials, real hardware or unrelated cleanup unless explicitly named by the maintainer.
  Tool-level review remains in force; request its supported review for already approved
  commands instead of asking the maintainer to repeat the same scope approval.
- This decision replaces older local wording demanding separate local file/test/Git/run
  approvals. Explicitly narrower grants and the local-only workflow-tooling rule remain valid.
