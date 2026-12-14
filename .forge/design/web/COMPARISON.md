# Design comparison — Nomodesk · web

## Scorecard (from each option's README, 1 to 5 per criterion, 35 max)
| Option | Bet | Total | Clicks to magic |
|---|---|---|---|
| A · Cornerstone | The familiar practice-management layout (left navigation, dashboard, tabs) has the lowest adoption risk. | 25 | 2 clicks to the client card |
| B · Folio | The Greek legal taxonomy and a matter page built around the timeline are what set it apart. | 28 | 3 clicks to the client card; last and next step visible per matter on the first working screen |
| C · Telegraph | Reach the key moment fastest: login lands on Σήμερα with a one-line capture bar. | 26 | 0 clicks to Σήμερα; 5 keystrokes to any client |

All three pairs differ on navigation, onboarding, first-screen message, key-screen layout and visual language. All use the same fictional seed data.

## What the orchestrator saw (screens opened: A dashboard, B matter timeline, C Σήμερα)
- **A** is competent and looks like every dashboard product. For a user who has rejected 6 to 8 such tools, "looks like ClickUp with legal labels" is the one impression to avoid. KPI tiles on the home screen answer no question she asked.
- **B** matter page is the strongest single screen of the three: client, counterparty and people on the left, the timeline with note, author, time and attachment in the middle, chained next steps with a "how" note on the right. It reads like a case file. Weak point: Σήμερα is one click away instead of being home.
- **C** Σήμερα is the best answer to her stated daily pain (overdue, today, next days, grouped by owner, with +15′ and +30′ one-click time). Its risk is the shorthand capture syntax (`#client`, `>>`, `@owner`): a notation to learn is a form of configuration, and she said plainly that she will not configure.

## Recommendation: B as the base, with three parts of C
1. Σήμερα becomes the first screen after login, with C's grouping (overdue, today, next days; by owner, by matter, or list) and the +15′ / +30′ one-click time buttons.
2. `/` opens client and matter lookup from anywhere.
3. B's plain-language composer ("Τι έγινε στον φάκελο;") stays the way to log an event. C's shorthand is not adopted in v1.
Plus one addition none of the options drew: "new client" and "new matter from a category template", because the pre-loaded taxonomy is the wedge and it is only felt at the moment a matter is opened.

**Commercial argument.** The demo has one job: make Maria say "this is not another ClickUp" in the first minute and keep logging for a week. B is the only option where the advisory-first, zero-configuration positioning is visible on every screen; C's Σήμερα removes B's one real weakness.
**Main risk.** B's value depends on template and taxonomy content that we write. It must be reviewed by a lawyer before the demo. The serif, paper-like look may read as old-fashioned to some users; it is a token change if so.
**Build cost.** B scores 3 of 5 on build cost: the three-column matter page and template-driven steps cost more than A's tabs.
