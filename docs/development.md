# Build and release Agent Usage

[English overview](../README.md) · [中文首页](README.zh-CN.md) · [Provenance](../CREDITS.md)

## Run from source

Use Node.js 26.13.0 or newer in the 26.x series. A released ZIP needs only Node. A source checkout uses TypeScript for static dependency checks. The Windows helper requires PowerShell 7, the Rust MSVC toolchain and the corresponding Windows build tools.

```sh
npm ci
npm run native:build
npm run native:check
npm test
node src/cli.js dashboard --home-dir ./output/sample-home
```

Skip the two native commands on Linux and macOS. The Windows CI job sets `AGENT_USAGE_TEST_USN=1` for change-journal checks. These checks need an NTFS test volume with an active USN journal. Browser tests use `AGENT_USAGE_PLAYWRIGHT_MODULE` and `AGENT_USAGE_EDGE_PATH`. See the [Windows setup](../.github/actions/setup-windows/action.yml) and [Chromium setup](../.github/actions/setup-chromium/action.yml).

## Build one ZIP on Windows

```sh
npm run package:release -- output/candidate
npm run package:check -- output/candidate
npm run package:check -- output/candidate --browser
```

Use a fresh child of `output/`. The packager checks the native receipt, traces imports and static resources, checks the explicit runtime inventory, then unpacks the ZIP and compares each file against its hash. Tests, documentation, research, authoring tools and installed dependencies stay out of the ZIP. The license and credits remain.

The [CI workflow](../.github/workflows/ci.yml) builds once on Windows. Linux and macOS accept those same bytes. The final job compares the ZIP hash, native identity, fixture totals and English and Chinese browser receipts, then exercises the packaged 92-day profile. Run the workflow manually on the desired commit to obtain a candidate. Only distribute a ZIP from a passing run after setting the production version and release label. The workflow never publishes a GitHub Release.

## Compatibility

The first commit is the independent export of v2.0. Its 122 non-generated files match the original ZIP after entry mapping. A separate commit carries the later applicable source updates through `76c9447`. The development profile migration, CLI, release toolchain and tests follow those snapshots.

`test/fixtures/history/priced-v1.sqlite.gz` is a synthetic one-event exchange fixture generated with the published 2.0.1 producer. Its original manifest and a pinned digest let the suite check compatibility offline. Regenerating fixtures requires a deliberate compatibility review. The package does not load another checkout, a separate pricing engine or the achievement runtime.
