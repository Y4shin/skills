# Releasing

A `vX.Y.Z` tag starts a release. A merge to `main` releases nothing: the tag is
the consent.

A release is two halves in one order, and there is no other way to finish one.
`/skill:release` prepares it: it reports the pending changesets, then applies
the version bump and the root `CHANGELOG.md` section, consuming the entries it
released. `./scripts/release.sh` finishes it: it brings the lockfile and the
migration target up to the new version, re-checks what a release needs, commits
the bump, tags `vX.Y.Z`, and pushes.

```bash
git commit … && git push   # land the work on main
/skill:release             # plan, then bump + CHANGELOG, consuming the entries
./scripts/release.sh       # lockfile, migration target, checks, commit, tag, push
```

Neither half stands in for the other. The skill writes no commit, tag, or push,
and performs no branch operation. The script versions nothing: it refuses a
worktree with no applied bump, because a release prepared by hand is exactly the
drift this order exists to prevent.

Then approve the staged version with 2FA. Nothing reaches the registry before
that approval.

## Where the authority lives

This page explains the shape. Three files carry the exact steps, and each is
the source of truth for its own half when this page disagrees:

- [`scripts/release.sh`](../scripts/release.sh) runs the local half. Its header
  states every precondition, every check it performs, and what it refuses.
- [`.github/workflows/release.yml`](../.github/workflows/release.yml) runs the
  remote half. Its header documents the two jobs, the auth model, and the
  integrity check.
- [`docs/release-threat-model.md`](./release-threat-model.md) explains what the
  approval step is worth, and why the workflow cannot publish on its own.

## What a changeset is

Every behaviour change carries one Markdown file under `.changeset/`:

```markdown
---
"@y4shin/pi-task-workflow": minor
---

Add `tw_feedback`, the single labelled route from a workflow phase to the telemetry store.
```

The level is `patch`, `minor`, or `major`, and the body is the changelog entry.
The release consumes the pending files, bumps `package.json`, and writes the
released section to the root `CHANGELOG.md` (the file npm consumers read;
`docs/tasks/CHANGELOG.md` is the older in-repo history and stays untouched).
`.changeset/config.json` names `@changesets/cli/changelog`, so the section is
written in changesets' own format.

Several pending changesets release together, and the highest level wins: a
pending minor plus a pending patch releases a minor. Keep the entries separate
anyway, one per change, so the changelog reads as a list of changes rather than
one paragraph.

Authoring an entry is not a release step. The effort close writes it, where the
work lands: `/skill:finalize-effort` proposes one entry per change a user can
observe and writes the entries once you confirm, so the pending files are under
`.changeset/` before a release starts. A change that did not come through an
effort gets its entry by hand, in the format above.

## The first half: `/skill:release`

The skill is typed, never model-invoked: a release is a deliberate human act.
It calls `tw_release_plan`, which writes nothing, and reports the pending
entries, the versions they produce, and each changelog section. Only after you
confirm that plan does it call `tw_release_apply`, which bumps the manifest,
inserts the section into the root `CHANGELOG.md`, and removes the entries it
consumed.

It computes the plan again at the moment it writes, so an entry staged after
the preview belongs to the same release. It refuses, writing nothing, when the
repository has no `package.json` carrying a version, and when it has no
`.changeset/config.json`. An empty plan is reported as nothing to release, and
it is never forced by staging an entry.

## The second half: `./scripts/release.sh`

`/skill:release` reaches this half through its own last step, which reads this
document and follows it. The order is the same either way: the skill never
runs this script itself as a replacement for its own defaults, and this script
never runs the version step the skill already ran.

The script refuses rather than guesses, and every refusal names what to fix:

| Refusal | Reason |
| --- | --- |
| Not on `main` | The tag is cut from the checked-out commit, so finishing from a feature branch tags a commit `main` does not have. |
| Behind `origin/main` | The tag would miss commits origin already has. |
| No applied bump | `package.json` still names the version `HEAD` names, so the skill has not prepared this release. |
| An unconsumed changeset entry | A release consumes every entry it staged, so a leftover entry was staged after the bump and belongs to a later release. |
| A change outside the release | The release commit contains the bump and nothing else; `package.json`, `package-lock.json`, `CHANGELOG.md`, `docs/migration-target.yaml`, and paths under `.changeset/` are the release's own. |

When it proceeds it refreshes the lockfile's root version with
`npm install --package-lock-only`, so the version in `package-lock.json` and the
one in `package.json` land in the same commit.

It then writes the migration target, which is the one step that keeps the tag
green: `docs/migration-target.yaml` declares the package version that ships
schema 5, a test pins its `package_version` to `package.json`, and the build job
runs that suite at the tag. A release that skipped it would go red instead of
publishing.

Three checks follow, and each turns the release red rather than publishing
something wrong:

- The tarball includes `README.md`, which is the npm page.
- `CHANGELOG.md` carries a section for the new version.
- The tag `vX.Y.Z` does not exist yet.

It commits `chore(release): releasing vX.Y.Z` with the release's own paths and
nothing else, tags, and pushes the commit and the tag.

A refusal after the lockfile and the migration target moved is safe to retry:
fix the cause and run the script again without reverting. The bump stays in the
worktree until the commit lands, so a run that aborts leaves the release
prepared, not applied.

## The remote half: two jobs, split by privilege

The tag starts `release.yml`:

- **build** has no id-token and cannot publish. It runs `npm ci`, `npm run
  typecheck`, `npm run typecheck:tests`, `npm test`, and `npm pack`, then
  uploads the tarball. It also compares `.github/workflows/` at the tag with
  `origin/main`, so a tag carrying a modified pipeline fails instead of
  publishing through it.
- **stage** never checks out the repository and runs no install scripts. It
  downloads that tarball, unpacks it to check that the name and version inside
  agree with what the build job read from the tag, prints the tarball's sha256,
  and runs `npm stage publish`. The artifact that reaches npm is the artifact
  the tests passed, byte for byte. A version already on the registry is not an
  error, so a re-run after a partial failure stays safe.

Auth is npm Trusted Publishing over OIDC. There is no `NPM_TOKEN` secret
anywhere, and the registered publisher has no `npm publish` permission, so the
only publishing call the workflow can make is `npm stage publish`.

## Approval

```bash
gh run watch $(gh run list --workflow=release.yml --limit=1 --json databaseId --jq '.[0].databaseId')
npm stage list @y4shin/pi-task-workflow
npm stage approve <stage-id>
```

Approval needs 2FA, and it can also be done on the package's Staged Packages
tab at npmjs.com. Review the tarball, not the habit of clicking approve: the
approval is the last place a compromised build can be stopped, which is what
[`release-threat-model.md`](./release-threat-model.md) works through.

## One-time setup, already done

These ran once, when the package did not exist on npm yet, and do not repeat:

1. Publish the first version by hand with `npm login` and
   `npm publish --access public`.
2. On npmjs.com, add the Trusted Publisher: owner `Y4shin`, repository `skills`,
   workflow `release.yml`, no environment, both allowed-action boxes unticked.
   The connection expires after two days if its first publish fails, and it
   cannot be edited afterwards.

## What the release is not

Two repo facts decide what a version means, and neither is part of the release
path:

- Skills are shipped from `package.json`'s `pi.skills` array, which lists
  exactly the promoted buckets. A skill added to `skills/engineering/` but not to
  that array does not reach consumers, and a test fails rather than letting the
  two drift.
- The install path is `pi install npm:@y4shin/pi-task-workflow`. The package is
  a Pi package, not a Claude Code plugin: there is no plugin manifest, and
  `.claude-plugin/` is not how this ships.
