# Changesets

This folder is managed by `@changesets/cli`, a tool that helps version and
publish this package. Each change gets a Markdown file describing the bump
level (major, minor, patch) and a summary. A release consumes them into
`CHANGELOG.md` and bumps `package.json`'s version: `/skill:release` prepares
that bump, and `./scripts/release.sh` finishes it. See
[`docs/releasing.md`](../docs/releasing.md).

See the full documentation at [changesets/changesets](https://github.com/changesets/changesets).
