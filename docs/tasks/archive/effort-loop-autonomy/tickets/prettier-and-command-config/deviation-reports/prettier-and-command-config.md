---
type: deviation report
title: Deviation report for prettier-and-command-config
status: stable
---

## Deviation report: prettier-and-command-config

### API surface changes
- **Planned:** No loop or library export is added; the ticket delivers a formatted
  baseline and a committed command configuration only.
- **Actual:** No export was added or changed. `src/` and `tests/` changes are
  Prettier reformatting apart from the new guard test
  `tests/repo-config-guard.test.ts`, `package.json` scripts and devDependency,
  `.prettierrc`, `.prettierignore`, `.pi/settings.json`, the CI format-check
  step, and the settings documentation section.
- **Impact:** None on dependent tickets. Tickets 2 to 9 can rely on
  `.prettierrc`, `.prettierignore`, `npm run format` (write),
  `npm run format:check` (non-mutating), a clean formatted tree, and the five
  command entries in `.pi/settings.json` (`typecheck`, `typecheck:tests`,
  `test` with a 600 second timeout, `lint: null`, `format` mapped to the check
  script).

### Abstraction usage
- Used/was specified: yes. The committed settings file goes through the
  existing `readCommandConfig` / `readLoopSettings` seam (`src/loop/command-gate.ts`,
  `src/core/repo-gate.ts`), which the guard test reads directly; no second
  settings reader and no default command configuration were introduced, and the
  `package.json` `files` array is unchanged so the package ships no project
  settings directory.

### Out-of-scope changes
- Two files carry small behaviour-preserving variable extractions beside the
  Prettier reformat, made so the formatted output stays inside the 80 column
  print width: `const tddUncertaintyGate` and `const deviationReportPath` in
  `skills/engineering/implement-ticket/scripts/ticket-chain.js`, and
  `const liveIndex` / `const archivedIndex` in `src/tools/effort.ts`. The
  string concatenation and the `indexSection` call order are unchanged, and no
  logic, API, or test behaviour moved.
- `.prettierignore` excludes more than Markdown: it also skips
  `node_modules/`, `dist/`, `coverage/`, `package-lock.json`, `devenv.lock`,
  `.playwright-mcp/`, `.devenv/`, `.pi-subagents/`, `prototypes/`,
  `evals/out/`, `evals/fixtures/`, `docs/tasks/`, `skills/**/vendor/`, and
  `**/.work/`. Only `*.md` was specified.
- The removed local override (`.git/info/exclude`'s `.pi/` line and the
  untracked local `.pi/settings.json` carrying `ticketBudget: 8`) is machine
  local and cannot appear in the diff. The guard test asserts both the
  `.gitignore` and `.git/info/exclude` entries are gone and that
  `readLoopSettings` now yields the default ticket budget of 5 with no
  diagnostics.

### Ticket doc update needed?
yes. Append to `## Implementation notes` that Prettier 3.10.3 is the
devDependency, `.prettierrc` is Prettier's default style values written out
explicitly, `.prettierignore` carries the generated and local exclusions listed
above, and that a full `prettier --check` of the base tree reproduces every
changed non-Markdown file byte for byte except the two variable extractions in
`ticket-chain.js` and `src/tools/effort.ts`. Also record that typecheck,
`typecheck:tests`, `npm test`, `npm run format:check`, and the full suite
(70 files, 2538 tests) pass on the formatted tree.

### User attention needed?
no. No scope change and no API surface difference. The two variable extractions
and the extra `.prettierignore` entries are recorded above; neither changes
behaviour or any later ticket's contract.
