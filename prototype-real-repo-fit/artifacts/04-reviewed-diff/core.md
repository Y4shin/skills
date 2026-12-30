---
type: "unit"
id: "core"
parent: ""
selectors: [{"form":"path-prefix","value":"src/core"},{"form":"path-prefix","value":"src/profiles"}]
declared_relationships: []
intended_api: ["parse","dump","fromFrontmatter","findAnomalies","dependencyLevels","migrate","resolveGate","FsPort"]
external: {"allow":["yaml","node:fs","node:path","node:os","node:child_process","@changesets/apply-release-plan","@changesets/assemble-release-plan","@changesets/changelog-git","@changesets/config","@changesets/git","@changesets/read","@changesets/types","@changesets/write","@manypkg/get-packages","node:module","node:url"],"forbid":[]}
undeclared_edges: []
exceptions: []
change: {"category":"structural","raised":"gained 10 modules inside the unit (changesets, git-profile, loop-state, phase-state, shape, spawn-guard, status-line, review-severity, effort-view, deviation-report)","records":[{"scope":"ownership","op":"add","note":"new files: src/core/changesets.ts, src/core/deviation-report.ts, src/core/effort-view.ts, src/core/git-profile.ts, src/core/loop-state.ts, src/core/phase-state.ts, src/core/review-severity.ts, src/core/shape.ts, src/core/spawn-guard.ts, src/core/status-line.ts"},{"scope":"content","note":"changed files: src/core/art.ts (+101/-30), src/core/encoding.ts (+8/-4), src/core/err.ts (+7/-2), src/core/feedback.ts (+28/-6), src/core/frontmatter.ts (+6/-2), src/core/fs-port.ts (+5/-2), src/core/graph.ts (+69/-11), src/core/migrate.ts (+166/-58), src/core/repo-gate.ts (+671/-21), src/core/slug.ts (+12/-0), src/core/state.ts (+5/-1)"},{"scope":"exports","op":"add","names":["ACCEPTED_FOR_ARCHIVAL_FIELD","AgentProfile","ArtifactRef","ArtifactRow","BUNDLED_PROFILES","BriefDeps","BriefRequest","CHANGE_LEVELS","ChangeLevel","ChangelogSection","ChangesetEntry","ChangesetsRefusal","ChangesetsRefusalCode","CheckoutRead","CloseBrief","CloseGateDecision","ConfigRead","DEFAULT_LIVE_DETAIL","DEVIATION_PLANNED_MARKER","DEVIATION_SECTIONS","DEVIATION_SECTION_HEADINGS","ELLIPSIS","EMPTY_PROFILE","EffortFacts","EffortFactsSource","EffortPhaseState","EntryResolution","FALLBACK_PROFILE","GENERIC_SUMMARY","GIT_SETTINGS_DEFAULTS","GateDecision","GateRequest","GitProfile","GitRun","GitSettings","KEY_SEPARATOR","LADDER_SETTINGS_DEFAULTS","LIVE_DETAIL_LEVELS","LOOP_SETTINGS_DEFAULTS","LOOP_STATES","LadderSettings","LiveDetail","LiveLineArtifact","LiveLineInput","LiveLinePosition","LiveSegment","LoadedProfile","LoopFacts","LoopHold","LoopReview","LoopRoot","LoopSettings","LoopState","PHASES","PackageVersion","PendingEntry","PendingRead","PhaseBrief","PhaseHold","PhaseKind","PhasePosition","PhaseProfile","PhaseRow","PhaseStatus","PhaseText","PreflightHold","ProfileDeps","Proposal","REVIEW_SEVERITIES","ReleaseRead","ReleaseRefusal","ReleaseRefusalCode","ReleaseWrite","ReviewSeverity","SPEND_SEGMENT_PRIORITY","SettingsMap","SettingsMapEntry","SpawnDecision","SpawnGuardDeps","SpawnIdentity","SpawnVerdict","SpendTotals","StagedRead","StatusSettings","TRUNK_MERGE_MODES","TrunkMergeMode","TrunkSettings","UNKNOWN_VALUE_MARKER","Workspace","WorkspaceRead","WriteOutcome","allTickets","applyRelease","bugOnly","bundledProfilesDir","closeBrief","closedLevelOf","codingAgentDir","composeLiveLine","cutTo","decideFromBrief","decideFromClose","effortFacts","finiteNonNegative","gateDecision","gatingReviews","isLiveDetail","isObject","isSpawnCall","isStable","itemDone","levelsOf","loadProfile","loopFacts","loopRoot","loopStateHolds","loopStateOf","messageOf","nextTicket","numberOrNull","oneLine","phaseBrief","phaseHolds","phaseState","phaseText","phaseThrough","planRelease","preflightHolds","proposeEntries","readChangesetConfig","readCheckout","readGitSettings","readLadderSettings","readLoopSettings","readPending","readSettingsMap","readStagedEntries","readStatusSettings","readWorkspace","referencesSlug","renderEffortBlock","renderEffortLine","resolveEntries","spawnIdentity","spawnVerdict","spendSegment","text","ticketBrief","ticketFromKey","ticketLevels","ticketsCreatedAfterFirstReview","trunkName","undispositionedReviews","unreadableCheckout","writeEntries","writeSection"]},{"scope":"external","op":"add","names":["@changesets/apply-release-plan","@changesets/assemble-release-plan","@changesets/changelog-git","@changesets/config","@changesets/git","@changesets/read","@changesets/types","@changesets/write","@manypkg/get-packages","node:module","node:url"]}]}
---
# core

## Responsibility

The shared workflow domain: artifact and frontmatter handling, the workflow state document, the effort dependency graph, the schema migration engine, the repository gate, and the file-system port that carries the migration's tree access. Since the fit commit it also carries the changeset reading, the repository profile handling and the loop's state and phase modules.

## Boundary

No pi wiring, no tool registration and no skill text. Process spawning and file access stay behind the repository gate and the file-system port.

## Rationale

These algorithms are pure or go through a port, so tools, hooks and the migration can reuse them without the extension entry.

## Owns

- the changeset entries, the git profile and the loop state and phase documents
- artifact validation, frontmatter parsing and the workflow state document
- the effort dependency graph and its frontier computation
- the schema migration engine and its tree port
- the repository gate and origin reading
- text encoding and slug rules
- the git queries the repository gate runs

## Does not own

- tool registration, lifecycle hooks and file writes (plugin)
- the skill registry and the declared and open tool sets (disclosure)
- the migration report text (migration-report)

## Provides

- artifact and frontmatter helpers (parse, dump, fromFrontmatter, findAnomalies)
- workflow state reading and writing
- the effort dependency graph (dependencyLevels, effortFrontier)
- the migration engine (migrate, verifyStagedWrite)
- the repository gate (resolveGate, readGateConfig) and the FsPort adapter


## Observed

- no outgoing dependency on another unit
- owned files: 21
- external packages: @changesets/apply-release-plan (1), @changesets/assemble-release-plan (1), @changesets/changelog-git (1), @changesets/config (1), @changesets/git (1), @changesets/read (1), @changesets/types (1), @changesets/write (1), @manypkg/get-packages (1), node:child_process (1), node:fs (4), node:module (1), node:os (1), node:path (5), node:url (2), yaml (2)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
