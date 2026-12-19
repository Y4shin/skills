#!/usr/bin/env bash
# Release finisher: check the applied bump -> commit -> tag -> push. CI publishes the tag.
#
# The whole flow, including what CI does with the tag and how the staged
# version gets approved, is documented in docs/releasing.md.
#
# Usage: ./scripts/release.sh [--yes]
#
#   --yes  skip the confirmation prompt (for a non-interactive run)
#
# This script is the second half of a release, and there is no other way to
# finish one. /skill:release runs first: it reports the pending changesets,
# then applies the version bump and the root CHANGELOG.md section, consuming
# the entries it released. This script then refreshes the lockfile's root
# version, moves the migration target, re-checks what a release needs, commits
# the bump, tags vX.Y.Z, and pushes commit and tag. The tag triggers
# .github/workflows/release.yml, which verifies and stages to npm; nothing
# publishes from this machine.
#
# The script never versions anything. It refuses a worktree with no applied
# bump, because a release prepared by hand is the drift this order exists to
# prevent.
#
# Preconditions:
#   - The checkout is on main, and main is not behind origin/main.
#   - The bump is applied and uncommitted: package.json's version differs from
#     the version HEAD carries.
#   - No pending changeset entry is left under .changeset/ (a release consumes
#     the entries it staged).
#   - No change outside the release is in the worktree: package.json,
#     package-lock.json, CHANGELOG.md, docs/migration-target.yaml, and paths
#     under .changeset/ are the release's own.
#   - A remote (origin) configured for pushing the commit and tag.

set -euo pipefail

# Always operate from the repository root, regardless of cwd.
cd "$(git rev-parse --show-toplevel)"

# --yes skips the prompt. Without it, the script asks before it commits.
assume_yes=0
case "${1:-}" in
  -y|--yes) assume_yes=1 ;;
  "") ;;
  *) echo "Error: unknown argument '${1}'. Usage: $0 [--yes]" >&2; exit 2 ;;
esac

# --------------------------------------------------------------------------
# 1. Preconditions: the release branch, and a main that origin does not have
#    ahead of it
# --------------------------------------------------------------------------
# The tag is cut from the branch that is checked out, so finishing a release
# from a feature branch tags a commit that main does not have.
release_branch="main"
current_branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$current_branch" != "$release_branch" ]; then
  echo "Error: releases are cut from ${release_branch}, and this is '${current_branch}'." >&2
  echo "Merge this work into ${release_branch}, then finish the release there." >&2
  exit 1
fi

# Behind the remote is a real problem: the tag would miss commits that origin
# already has. Ahead is normal, because the release commit is local.
if git rev-parse -q --verify "refs/remotes/origin/${release_branch}" >/dev/null; then
  behind="$(git rev-list --count "HEAD..origin/${release_branch}")"
  if [ "${behind}" -gt 0 ]; then
    echo "Error: ${release_branch} is ${behind} commit(s) behind origin/${release_branch}." >&2
    echo "Pull or merge first, then finish the release." >&2
    exit 1
  fi
fi

# --------------------------------------------------------------------------
# 2. Guard: the bump is applied, and it is not the version HEAD already has
# --------------------------------------------------------------------------
new_version="$(node -p "require('./package.json').version")"
head_version=""
if git rev-parse -q --verify HEAD >/dev/null; then
  head_version="$(git show "HEAD:package.json" | node -p "JSON.parse(require('fs').readFileSync(0, 'utf-8')).version")"
fi

if [ -z "$head_version" ] || [ "$new_version" = "$head_version" ]; then
  echo "Error: no release bump is applied: package.json names ${new_version}, and HEAD names the same." >&2
  echo "Run /skill:release first. It reports the pending changesets and applies the version bump and" >&2
  echo "the root CHANGELOG.md section; this script only finishes a release the skill prepared." >&2
  exit 1
fi

if ! [[ "$new_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.-]+)?$ ]]; then
  echo "Error: package.json names '${new_version}', which is not a version this script can tag." >&2
  exit 1
fi

# --------------------------------------------------------------------------
# 3. Guard: the entries were consumed (a leftover belongs to a later release)
# --------------------------------------------------------------------------
# Pending changesets are .changeset/*.md excluding README.md and config.json.
pending_changesets=""
if [ -d .changeset ]; then
  pending_changesets="$(find .changeset -maxdepth 1 -type f -name '*.md' ! -name 'README.md' 2>/dev/null || true)"
fi
if [ -n "$pending_changesets" ]; then
  echo "Error: the release still has unconsumed changeset entries:" >&2
  echo "$pending_changesets" | sed 's/^/  /' >&2
  echo "A release consumes the entries it staged, so one of these was staged after the bump." >&2
  echo "Run /skill:release to prepare the release again, or commit an entry for a later" >&2
  echo "release on its own first." >&2
  exit 1
fi

# --------------------------------------------------------------------------
# 4. Guard: nothing outside the release is in the worktree
# --------------------------------------------------------------------------
# The release commit contains the bump and nothing else, so a tracked change
# outside the paths a release writes means the worktree is not the one the
# skill prepared.
release_paths=(package.json package-lock.json CHANGELOG.md docs/migration-target.yaml)
is_release_path() {
  case "$1" in
    .changeset/*) return 0 ;;
  esac
  local allowed
  for allowed in "${release_paths[@]}"; do
    if [ "$1" = "$allowed" ]; then
      return 0
    fi
  done
  return 1
}

offenders=()
while IFS= read -r path; do
  if [ -n "$path" ] && ! is_release_path "$path"; then
    offenders+=("$path")
  fi
done < <(git diff HEAD --name-only)

if [ "${#offenders[@]}" -gt 0 ]; then
  echo "Error: changes outside the release are in the worktree:" >&2
  printf '  %s\n' "${offenders[@]}" >&2
  echo "Commit or stash them first: the release commit contains the bump and nothing else." >&2
  exit 1
fi

echo "Release ${head_version} -> ${new_version}"

# --------------------------------------------------------------------------
# 5. Finish the bump: the lockfile's root version, and the migration target
# --------------------------------------------------------------------------
# The bump moves package.json's version and leaves the lockfile's own root
# version where it was, so bring the two back in step before committing them
# together.
if [ -f package-lock.json ]; then
  npm install --package-lock-only --ignore-scripts --no-audit --no-fund < /dev/null >/dev/null 2>&1
  echo "package-lock.json names ${new_version}"
fi

# The migration target spec declares the package version that ships schema 5,
# and a test pins it to package.json. The build job runs the suite at the tag,
# so move it here rather than leaving the tag red.
target="docs/migration-target.yaml"
if [ -f "$target" ]; then
  sed -i -E 's/^(package_version:[[:space:]]*")[^"]*(")/\1'"$new_version"'\2/' "$target"
  if ! grep -qF "package_version: \"${new_version}\"" "$target"; then
    echo "Error: could not set package_version in ${target}. Aborting." >&2
    exit 1
  fi
  echo "${target} names ${new_version}"
fi

# --------------------------------------------------------------------------
# 6. Check what a release needs: the npm page, the changelog entry, a free tag
# --------------------------------------------------------------------------
# The npm page is the README, so a release that drops it from the tarball is a
# broken release.
if ! npm pack --dry-run 2>&1 | grep -q 'README.md'; then
  echo "Error: the tarball does not include README.md. Aborting." >&2
  exit 1
fi

# The skill writes the released version's section to the repo-root
# CHANGELOG.md. If that file has no such section, the release notes would go
# missing from npm, so treat it as a hard failure rather than publishing
# silently. Content, not `git diff`: a release that creates CHANGELOG.md for
# the first time leaves an untracked file, which `git diff` reports as no
# change at all.
if [ -f CHANGELOG.md ] && grep -qF "## ${new_version}" CHANGELOG.md; then
  echo "CHANGELOG.md carries the ${new_version} entry"
else
  echo "Error: CHANGELOG.md has no ${new_version} section. Aborting." >&2
  exit 1
fi

# The tag is what triggers the publish workflow, so a tag that already exists
# would either publish the wrong version or publish nothing at all.
if git rev-parse -q --verify "refs/tags/v${new_version}" >/dev/null; then
  echo "Error: tag v${new_version} already exists. Aborting." >&2
  exit 1
fi

# --------------------------------------------------------------------------
# 7. Confirm before committing/tagging/pushing
# --------------------------------------------------------------------------
echo
echo "Ready to commit v${new_version}:"
git status --short
echo
if [ "$assume_yes" -eq 1 ]; then
  echo "Proceeding without a prompt (--yes)."
else
  read -r -p "Proceed with commit, tag v${new_version}, and push to origin? (y/N) " confirm
  if [[ ! "$confirm" =~ ^[Yy]$ ]]; then
    echo "Aborted. The applied bump is still in the worktree: nothing was committed, tagged, or pushed." >&2
    exit 0
  fi
fi

# --------------------------------------------------------------------------
# 8. Stage the release's own paths, commit, tag
# --------------------------------------------------------------------------
stage_paths=(package.json CHANGELOG.md .changeset)
if [ -f package-lock.json ]; then
  stage_paths+=(package-lock.json)
fi
if [ -f docs/migration-target.yaml ]; then
  stage_paths+=(docs/migration-target.yaml)
fi
git add -A -- "${stage_paths[@]}"
git commit -q -m "chore(release): releasing v${new_version}"
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Error: the release left uncommitted changes. Aborting before the tag." >&2
  git status --short >&2
  exit 1
fi
git tag "v${new_version}" -m "v${new_version}"
echo "Tagged v${new_version}"

# --------------------------------------------------------------------------
# 9. Push the commit, then the tag
# --------------------------------------------------------------------------
git push origin "$release_branch"
git push origin "v${new_version}"

echo
echo "Tagged v${new_version} and pushed."
echo "The release workflow verifies and STAGES ${new_version}; it does not go live."
echo "  gh run watch \$(gh run list --workflow=release.yml --limit=1 --json databaseId --jq '.[0].databaseId')"
echo
echo "Once it is green, approve the staged version with 2FA:"
echo "  npm stage list $(node -p "require('./package.json').name")"
echo "  npm stage approve <stage-id>"
echo "or approve it on the package's Staged Packages tab at npmjs.com."
