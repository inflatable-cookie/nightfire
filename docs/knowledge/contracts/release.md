# Release

How a Nightfire version reaches consumers. The procedure is read from
`.github/workflows/release.yml`, which separates certification from publication
and never rebuilds on publish.

## Rules

- **`0.5.0` is a minor release** (Tom, 2026-10-25). It introduces the public
  schema-scoped inline rich-text API and visible fallbacks for custom leaves.
  Tom approved tagging and publication at
  `c7ee77da95905e7dfd99441576c59078f4b6bd55` with "Approve" on 2026-10-25.
  That approval does not include consumer notifications or adoption.
- **`0.6.0` is a breaking minor release** (Operator, 2026-11-21). It cuts
  five redundant npm subpaths, moves `renderSafeMarkdownPreview` from
  `.` to `./markdown`, removes renamed helpers and duplicate
  interfaces, drops zero-caller Rust APIs, tightens
  `MultiConfig`/`BlockVersions` invariants and media-locator parsing,
  strips the leaked question-prefix handling from the type picker, and
  tightens the table, item-list and video payload schemas. Under `0.x`
  the minor is the breaking boundary. Operator approved tagging and
  publication at `a0b20645f1919b33c160fa04602b488cb7d8c952` on
  2026-11-21 (candidate run `44952064946`, publish run `44952201371`).
  That approval does not include consumer notifications or adoption.
- **`0.7.0` is a breaking minor release** (Operator, 2026-11-28). The
  dependency sweep raises the Rust MSRV to 1.97.1 and updates the Bun,
  TypeScript, Poodle and sanitizer dependencies. Under `0.x` the minor is
  the breaking boundary. Operator approved tagging and publication at
  `6afcc3cf53633394e9f0f6a14cbbde50ecaf2edb` on 2026-11-29 (candidate run
  `46208617500`, publish run `46208658734`). That approval does not
  include consumer notifications or adoption.
- **The planner may tag and publish once the gates pass** (Tom, 2026-12-19:
  "You have my approval", then "You have approval to do whatever you need to
  do"). No per-release approval is needed. Every gate in the sequence below
  still applies, and the planner reports each release afterwards. The same
  approval covers the workflow edits and consumer notices Nightfire work needs,
  not changes in other repositories.
- **`0.7.1` is an additive patch release.** It widens the optional Poodle peer
  range to include 0.6, so consumers on `>=0.7.0 <0.8` take it without a range
  change. Published at `126eca93f6a39922ddb3e5061b2d1d22d0e2ab40` on 2026-12-19
  (candidate run `50506594432`, publish run `50506913792`).
- **`0.7.2` is a patch release.** It fixes start times and unlisted Vimeo hashes
  lost from pasted page links, under the standing approval above. Published at
  `0ffc09ffd6379f89046a9e9b8ba5988f9f59812d` on 2026-12-19 (candidate run
  `50514296339`, publish run `50514648750`).
- **`0.7.3` is a patch release**, under the standing approval above. Editors
  follow the Poodle theme. It stops defining `--nightfire-*` on `:root`, which
  breaks CSS that reads those names; a search of the known consumers on
  2026-12-20 found none, so it is not a minor. Published at
  `3ac899b8ad43f1e1353487e04f99d6ad9d3f9598` on 2026-12-20 (candidate run
  `50649211201`, publish run `50649518485`).
- **`0.7.4` is a patch release**, under the standing approval above. It fixes
  slash palette and table focus behaviour, and carries the `serde_json` advisory
  fix, Bun 1.5.0 and the Poodle 0.6.6 dev pin. No export is removed. Published at
  `90da6d0654106d22cecaeb8e3cb0ae4f21e5e033` on 2026-12-20 (candidate run
  `50665619756`, publish run `50665978975`).
- **`0.7.5` is a patch release**, under the standing approval above. It widens
  the optional Poodle peer to `<0.8` and changes no Rust code, so Underlay apps
  keep their Rust tag. Published at `a53ef2dd33368c054d1be06a44c876cdbbacda2a`
  on 2026-12-20 (candidate run `50695934804`, publish run `50696262870`).
- **`0.7.6` is a patch release**, under the standing approval above. It widens
  the optional Poodle peer to `<0.9` and restores a keyboard focus outline. No
  Rust code changes, so Underlay apps keep their Rust tag. Published at
  `c9dd9e78dc1dcdd278de2e009adcb6f3f6534f30` on 2026-12-21 (candidate run
  `50716919388`, publish run `50717239225`).
- **`0.7.7` is a patch release**, under the standing approval above. It fixes a
  doubled keyboard focus ring on Poodle 0.8.1. No Rust code changes, so Underlay
  apps keep their Rust tag. Published at
  `a1e9cd12842eaee226695edffd3ac34dcc26a261` on 2026-12-21 (candidate run
  `50732670031`, publish run `50733031220`).
- **`0.7.8` is a patch release**. Tom approved the new look and the release on
  2026-12-21. It changes how every editor looks: frames, tinted toolbars and
  focus rings. No API or Rust code changes, so Underlay apps keep their Rust tag.
  Published at `05889387f07b1388bcf223946554daaa762fc20e` on 2026-12-21
  (candidate run `50823613145`, publish run `50824186414`).
- **`1.0.0-rc.1` is a breaking prerelease** under the `next` tag. The owner approved
  publishing it on 2026-12-23, provided every check passes at the commit to be tagged.
  Published at `9d1295ffac6b8d55422a3a7160836a51456a157a` on 2026-12-23 (candidate
  run `51283245765`, publish run `51284369903`). `latest` stays on `0.7.8`.
- **`1.0.0-rc.2` is a prerelease** under the `next` tag. It changes the editor only, not
  the stored format or the Rust API. The owner approved publishing it on 2026-12-24,
  provided every check passes at the commit to be tagged. Published at
  `80cf5f1d52e1d63f68ecd60ebe142016a93fa9c2` on 2026-12-24 (candidate run
  `51563309107`, publish run `51563912360`). `latest` stays on `0.7.8`.
- **`1.0.0` is the stable release** under the `latest` tag. Tom approved it on
  2026-12-26. Tagging and publication wait on milestone QA at the release commit.
- **Set the version explicitly.** Effigy plans the bump from commit and changelog
  markers, and nothing here carries a breaking marker, so `effigy release
  simulate` proposes a patch for a breaking release. Under `0.x` the minor is the
  breaking boundary: `^0.1.0` does not accept `0.2.0`, which is what stops a
  consumer taking a break silently.
- **Record a break in `CHANGELOG.md`** under `### Removed` (or the matching
  section), so the artifact says why the minor moved.
- **Changelog headings use a hyphen:** `## [0.2.0] - YYYY-MM-DD`. An em dash
  passes docs QA and breaks `effigy release`.
- **A landed change writes directly to `[Unreleased]` in `CHANGELOG.md`**, under
  the matching heading. There is no fragment directory. Release preparation
  promotes the `[Unreleased]` entries into the dated version heading.
- **Never re-cut a published version.** A tag may move only while nothing has
  been published under it, and only to avoid burning a version on a release
  nobody received. The tag message records the move.
- **Publish from a clean, accepted `main`** at a pushed tag. Publication is an
  act against a tag, never a branch tip.
- **Verify by consuming.** Install the published version and read the artifact.
  "On `main`" and "published" are different claims: consumers repin from
  tags, so nothing on `main` reaches them until a release.
- The Rust crates are tag-only.
- npm provenance needs `package.json` `repository`; without it the publish fails
  with `E422`.
- The npm trusted publisher names `.github/workflows/release.yml`. That is
  configured outside the repository; no local check sees it.

## 1.0 release

The stable release is `1.0.0`, using `latest`; its `package.json` omits
`publishConfig.tag`. The last candidate was `1.0.0-rc.2`, which carried
`publishConfig.tag: next`. The pinned npm CLI reads that setting from the
certified tarball. Admission and verification required it for a prerelease.
npm 12.0.2 still printed "with tag latest" when it published a prerelease
tarball. That line shows the CLI default, not the tag it sends, so check
`npm view` instead.

The planner certifies and publishes the release once the gates pass.
Consumers must convert and validate their content against a candidate before
the planner releases `1.0.0`. Remove `nightfire-convert`, its fixtures, its
dependencies and the 0.x mapping when preparing stable. Until the candidate
stage lands, cut 0.7.x fixes from `v0.7.8`.

## Sequence

1. Set the version in `package.json` and the root `Cargo.toml`, both for the
   workspace and for its `nightfire-json` pin (`check:version-sync` enforces
   agreement), promote `[Unreleased]` in `CHANGELOG.md` into the dated heading,
   leave `[Unreleased]` empty, commit, and push. Remove `publishConfig.tag` for a
   stable release. `release:npm-admission` refuses a dirty tree.
2. Run milestone QA as an ordinary report-only task pinned to that commit
   on `main`. Its stages run `effigy bootstrap:deps` before full
   `effigy qa` in a clean checkout, so Bun uses the pinned local
   compilers rather than its global cache. Confirm the QA report passed
   at the commit you will tag.
3. Under the standing approval above, tag `v<version>` on that commit and push the tag.
4. Certify: dispatch `release.yml` with `mode: candidate` on the tag. It packs
   once and writes the candidate identity manifest binding the source commit and
   every tarball hash. Keep the run ID.
5. Publish: dispatch `release.yml` with `mode: publish` and that
   `candidate-run-id` (plus `release-tag` if dispatched from `main`). It verifies
   tag, commit, version, package set, and hashes before any npm mutation. Its
   post-publish step waits up to five minutes for the registry and asserts the
   published tarball's sha256 against the candidate manifest.
6. Verify by consuming: install from the registry into a throwaway project and
   confirm the schemas and any release-specific change are in the artifact.
7. Update `README.md`'s consumer example to the new tag and tell each consumer
   to repin from the tag.

## Stop before publishing if

The trusted publisher is unset, the version was not set explicitly,
`check:release-candidate` does not match the archive that would be published,
`qa` fails at the release commit, or any scoped change is unaccepted.
