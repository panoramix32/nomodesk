# Project operating rules (Forge)

This repo is built and maintained through the **forge** plugin. Product truth lives in `.forge/` (live state in `.forge/state.json`, read it with `/forge:status`); code lives in `apps/` and `packages/`.

**Is Forge loaded?** A session on this repo starts with a `[Forge] <slug> …` status line from the plugin's SessionStart hook. If that line did not appear, the plugin is not active (this happens when the session was started from a parent folder or the plugin is disabled): stop, tell the user, and have them start the session in this folder with `forge@forge-marketplace` enabled (`claude plugin install forge@forge-marketplace --scope project`, or check `node "<plugin>/scripts/forge-state.mjs" doctor`). Without it nothing below is enforced and the token ledger is blind.

## Non-negotiables
- **Phase gates.** Never skip G1 Define, G2 Design pick, G3 Spec, G4 Release.
- **Checkpoints are enforced by `forge-state`**: `card done` needs a recorded code review (`card merge` records the pasted verdict, merges and cleans up in one step); `wave tests` needs a clean test lint and a gate run showing the new tests red on their assertions (not on a missing module or a syntax error); `wave commit`/`wave done`, `cr close` and `release check` refuse when tests-first files changed, a card is unreviewed, the gate isn't green on the current tree, CI is red, a CR branch is unmerged, or a critical/high security finding is open. Fix the cause; never edit `.forge/state.json` (the guard blocks it).
- **Review before merge.** Every builder branch and every CR gets a `forge:code-reviewer` pass (spec compliance, then quality) before it is merged. A builder's report is a claim until reviewed.
- **Root cause before fix.** A failed gate or test is reproduced, traced and fixed with one stated hypothesis; each failed attempt is recorded (`forge-state card fail <id> --hypothesis …`); the third escalates to the architect, then the user. No fourth blind patch.
- **Decisions are recorded.** Scope extensions, waivers, deferrals and accepted risks go to `.forge/DECISIONS.md` via `forge-state ruling`; a behaviour deliberately left uncovered, with what compensates for it, via `forge-state boundary` (reviews re-validate it instead of re-raising it).
- **Test-first.** Every acceptance criterion in `.forge/spec/ACCEPTANCE.md` maps to ≥1 automated test that runs and **passes**. No criterion, no feature.
- **No skipped tests.** No unconditional `.skip/.only/.fixme/.todo/xit/fit`. Quarantine only via `.forge/quarantine.json` with owner and date.
- **Never finish on red.** `node scripts/gate.mjs quick` after each card, `full` before each wave commit or CR close, `release` before tagging. Gates read test reports in `.forge-report/`: zero tests executed is a failure.
- **Linux is the authority.** Local green on Windows/macOS isn't production green. CI (Linux) runs full + prod image build + smoke + audit + secret scan, and a release needs green CI on the tagged commit.
- **Changes are scoped.** After the release gate is approved, the guard asks before any app-code edit outside a change request: post-release edits go through `/forge:change`. Existing regression tests and snapshots are not modified to make a change pass; a test edit needs the user's words in `allowedTestEdits`, except a mechanical repair (stub, fixture, label, await) verified by `forge-state tests repair`.
- **Test lint.** AC ids live in test titles only; no pin/helper test under an AC-titled describe; no other wave's AC in a tests-first file; fake secrets say `fake`/`test`/`not-a-secret`; builder tests carry no AC id. `forge-state tests lint` checks it in seconds; `wave tests` and `card check` refuse the same findings.
- **Secrets** are never written by Claude. Update `.env.example` and tell the user what to set.
- **Expo Go first.** Only use native modules bundled in Expo Go for the current SDK unless the spec records an approved dev-build decision.

## Parallel work
- Builders in a wave run in parallel, each in its own git worktree (`.claude/worktrees/`, branched from local HEAD). The orchestrator merges them. Builders never touch the lockfile; the orchestrator installs wave dependencies first.
- Change requests run sequentially in the main tree.

## Token discipline
- Orient with `.forge/REPO_MAP.md`, not by reading the tree. Update it when the structure changes.
- Gates run in the background and print compact summaries. Delegate log digging and wide searches to `forge:gate-runner` / `forge:scout`.
- Builders get one task card each with an explicit file scope. Give paths, not pasted files.
- Don't edit this file mid-session (it breaks the prompt cache). Propose edits at the end of a phase.

## Host notes
On Windows the shell is Git Bash (PowerShell also available): quote paths, no `python`, no heredocs with nested quotes (use Write/Edit or `node -e`).

## Stack (details in plugin skills `stack-*`)
pnpm + Turborepo · `apps/api` Fastify + Drizzle + Postgres · `apps/web` Next.js (standalone) · `apps/mobile` Expo Router · `packages/shared` (zod schemas, types) · `packages/api-client` · `packages/ui-tokens` · `e2e/` Playwright · Docker Compose + Caddy for the VPS.

## Commands
`pnpm dev` · `docker compose -f docker/compose.dev.yml up -d` · `node scripts/gate.mjs quick|full|release` (`full --red-proof --only unit,integration,e2e --files <tests-first files>` for the red proof) · `cd apps/mobile && npx expo start` (Expo Go; `--tunnel` off-LAN) · `/forge:status` · `/forge:retro` (process review + budget recalibration after a release)
