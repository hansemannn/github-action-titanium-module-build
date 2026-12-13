# Build Titanium modules

Build installable iOS and Android module ZIPs on GitHub Actions. Each pull request gets a download section that follows the latest commit. The action uploads the original ZIP without a second layer of compression. It does not create GitHub Releases or change module versions.

## Add it to a module

Copy [modules.yml](examples/modules.yml) to `.github/workflows/modules.yml` in the module repository.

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

For fork and Dependabot PRs, also copy [module-links.yml](examples/module-links.yml) to `.github/workflows/module-links.yml`. This second workflow takes effect on the default branch. Keep the workflow name `Titanium modules` in sync across both files.

The build runs on the PR head commit with read-only repository access. A separate job reads the current description and replaces only the section between `<!-- titanium-modules:start -->` and `<!-- titanium-modules:end -->`. Older commits and closed PRs are skipped. If one platform fails, the other still runs. The section includes the run link and any available module ZIPs.

GitHub gives fork builds a read-only token. The second workflow uses `workflow_run` to look up the open PR by source repository, branch and commit. It reads artifact metadata only and never checks out PR code or opens an artifact. If there is no unique match, it leaves the PR untouched. Treat all PR binaries as untrusted until reviewed.

## Supported layouts

| Manifest | Runner | Output |
| --- | --- | --- |
| `ios/manifest` or `iphone/manifest` | macos-26 | `<moduleid>-iphone-<version>.zip` |
| `android/manifest` | ubuntu-latest | `<moduleid>-android-<version>.zip` |
| `manifest` at the repository root | Based on `platform` | Same as above |

Both platforms can build in parallel. Each target uses the first match, preferring `ios/` over `iphone/` and platform folders over the root. Empty folders are ignored. A repository with no supported manifest fails detection. The workflow checks out Git LFS assets.

## Configuration

Set optional inputs under `jobs.modules.with` in the caller.

| Input | Default | Purpose |
| --- | --- | --- |
| `sdk-version` | `14.0.1.GA` | Exact Titanium SDK to install for both platforms |
| `retention-days` | `0` | Days to keep downloads. Zero uses repository settings. |

Users must sign in to GitHub and have repository read access to download artifacts. Links expire with the artifacts. The build uses Node.js 24, Titanium CLI 9.2.0 and Java 21 for Android. It runs `ti build --build-only` for the target in its module directory. On iOS it temporarily aligns `TITANIUM_SDK_VERSION` in `titanium.xcconfig` with the selected SDK.

## Build one platform in a custom workflow

For modules with extra setup steps, use the composite action directly after checkout. This uploads the ZIP and provides `steps.module.outputs.artifact-url`. The reusable workflow above handles PR editing.

```yaml
jobs:
  ios:
    runs-on: macos-26
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
        with:
          lfs: true
          persist-credentials: false
      - id: module
        uses: hansemannn/github-action-titanium-module-build@v1.0.0
        with:
          platform: ios
```

Use `platform: android` and `runs-on: ubuntu-latest` for Android. The action accepts both configuration inputs above and an optional `directory` pointing to the module repository root (default `.`).

## Development

Run `node --test` for layout detection and PR formatting tests. CI also builds both native targets from a pinned revision of [ti.facebook](https://github.com/tidev/ti.facebook).
