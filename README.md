# Titanium Module Build

[![Tests and native builds](https://github.com/hansemannn/github-action-titanium-module-build/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/hansemannn/github-action-titanium-module-build/actions/workflows/test.yml)
[![Version](https://img.shields.io/github/v/tag/hansemannn/github-action-titanium-module-build?label=version)](https://github.com/hansemannn/github-action-titanium-module-build/tags)

Give reviewers an installable Titanium module for every pull request. The workflow finds the iOS and Android targets, builds them in parallel, and adds download links to the PR description. Push another commit and the links refresh in place.

[See a live PR](https://github.com/hansemannn/titanium-googlemaps/pull/154) · [Copy the setup prompt](#setup-prompt) · [Copy the workflow](examples/modules.yml) · [Build a single platform](#build-a-single-platform)

## Setup prompt

Open your Titanium module repository in a coding agent and paste this prompt.

```text
Set up GitHub Actions in this Titanium module repository to build release
ZIPs when a PR opens, reopens, or receives a push. Update the PR description
with the latest download links while preserving the author's text.

Check for a manifest in ios/, iphone/, android/, and the repository root.
Use the reusable workflow to detect platforms automatically. Copy the
examples from https://github.com/hansemannn/github-action-titanium-module-build/tree/v1.0.0/examples
into .github/workflows/ here.

- Use modules.yml for PR builds.
- Include module-links.yml for fork and Dependabot PRs. Keep its workflow
  name filter in sync with the build workflow.
- Preserve the examples' permissions and version pins. Keep existing CI
  jobs intact and avoid adding duplicate builds.

Validate the YAML, summarize the changes and detected platforms, and
explain how to verify that a second push refreshes the links on a test PR.
```

## Quick start

Create `.github/workflows/modules.yml` in your module repository.

```yaml
name: Titanium modules
on:
  pull_request:
    types: [opened, synchronize, reopened]

permissions:
  contents: read
  actions: read
  pull-requests: write

jobs:
  modules:
    uses: hansemannn/github-action-titanium-module-build/.github/workflows/build.yml@v1.0.0
```

Open a PR or push to an existing one. GitHub provides the token and hosted runners. No signing certificates, keystores, or personal access tokens are required.

**Accepting contributions from forks or Dependabot?** Also copy [module-links.yml](examples/module-links.yml) into `.github/workflows/` on your default branch. Keep the workflow name `Titanium modules` in sync across both files. [How fork reporting works](#permissions-and-forks)

## What reviewers see

A dual-platform module gets a section like this at the bottom of the description. The filenames and commit are links in the PR.

> ### Titanium module builds
>
> Build for `a1b2c3d`
>
> - `facebook-android-15.0.0.zip`
> - `facebook-iphone-16.0.0.zip`

Sign in to GitHub with read access to download a ZIP. Each file is the original Titanium package, ready to install. There is no outer archive to unpack. Downloads expire according to the repository's artifact retention settings.

The workflow runs when a PR opens, reopens, or receives a push. It builds the PR head commit and checks that the commit is still current before updating the description. It preserves text outside the managed section. If a target fails, the other can still finish and its ZIP remains available alongside the run link. Module versions stay unchanged and the workflow never creates a GitHub Release.

## Supported layouts

| Manifest | Runner | Release archive |
| --- | --- | --- |
| `ios/manifest` or `iphone/manifest` | `macos-26` | `<moduleid>-iphone-<version>.zip` |
| `android/manifest` | `ubuntu-latest` | `<moduleid>-android-<version>.zip` |
| Root `manifest` | Determined by `platform` | Same naming rules as above |

Each manifest supplies its own `moduleid`, `version`, and `platform` (`iphone`, `ios`, or `android`). Only detected platforms run. For each platform the workflow prefers a platform folder over the root, and `ios/` takes precedence over `iphone/`. Empty folders are ignored.

The workflow checks out Git LFS assets and runs `ti build -p <platform> --build-only` in each module directory. It verifies the expected ZIP in `dist/` before upload. The default toolchain uses Node.js 24, Titanium CLI 9.2.0, and Java 21 for Android. For iOS the action temporarily aligns `titanium.xcconfig` with the selected SDK and resolves the standard recursive framework path to the device, simulator, or Catalyst headers. It restores the original file after the build.

## Configuration

Both inputs are optional. To override them, add `with` to the `modules` job.

```yaml
jobs:
  modules:
    uses: hansemannn/github-action-titanium-module-build/.github/workflows/build.yml@v1.0.0
    with:
      sdk-version: '14.0.1.GA'
      retention-days: 14
```

| Input | Default | Description |
| --- | --- | --- |
| `sdk-version` | `14.0.1.GA` | Exact Titanium SDK version to install for both targets |
| `retention-days` | `0` | Days to keep artifacts, within repository limits. Zero uses the repository default. |

## Build a single platform

Use the composite action when you need custom preparation steps or only want an artifact. This example builds iOS and exposes the download URL in the job summary. The [reusable workflow](.github/workflows/build.yml) handles automatic platform selection and PR editing.

```yaml
name: Build iOS module
on: pull_request

permissions:
  contents: read

jobs:
  ios:
    runs-on: macos-26
    steps:
      - uses: actions/checkout@v7
        with:
          lfs: true
          persist-credentials: false
      - id: module
        uses: hansemannn/github-action-titanium-module-build@v1.0.0
        with:
          platform: ios
      - name: Link module in the job summary
        env:
          URL: ${{ steps.module.outputs.artifact-url }}
        run: echo "[Download iOS module]($URL)" >> "$GITHUB_STEP_SUMMARY"
```

The action accepts both configuration inputs above. Set the required `platform` to `ios` or `android`. For Android use `runs-on: ubuntu-latest`. Set `directory` if the module repository root is somewhere other than the workspace root (`.`). The `artifact-url` output points to the uploaded ZIP.

## Permissions and forks

- The build jobs have `contents: read` and do not retain checkout credentials.
- The reporting job uses `actions: read` to list artifacts and `pull-requests: write` to update the PR description.
- [GitHub restricts fork and Dependabot tokens](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request). The separate [reporting workflow](examples/module-links.yml) runs after the build using `workflow_run`. It matches the source repository, branch, and commit to one open PR and skips ambiguous matches. It reads artifact metadata without executing PR code or downloading artifacts.

Review contributions before installing their binaries.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Detection fails | Verify the manifest path and `platform` value. A folder alone is insufficient. |
| No ZIP for one platform | Follow the build link in the PR to that platform's log. Check SDK compatibility and that vendored dependencies are committed or available through LFS. |
| A module needs its own Xcode settings | Settings in `ios/titanium.xcconfig` don't reach Swift packages. Call the action directly and set the `XCODE_XCCONFIG_FILE` environment variable to your own file. It replaces [ios.xcconfig](ios.xcconfig), so copy its settings. |
| Build succeeds but the PR is unchanged | Check workflow permissions, the current head SHA, and the fork setup above. If you edited the generated section, keep exactly one pair of `<!-- titanium-modules:start -->` and `<!-- titanium-modules:end -->` markers. |
| A download has expired | Re-run the workflow for the current PR head to generate a fresh artifact. |

## Development

Run `node --test` from the repository root. The tests cover platform detection, archive naming, iOS and Xcode configuration, and PR updates. [CI](.github/workflows/test.yml) also compiles both targets of [ti.facebook](https://github.com/tidev/ti.facebook) and the iOS target of [titanium-pusher](https://github.com/hansemannn/titanium-pusher), which uses Swift packages, at pinned commits.
