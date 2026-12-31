# Agent Usage tooling

Use the root [build guide](../../docs/development.md) for setup, packaging and acceptance.

- [runtime-files.mjs](runtime-files.mjs) defines the exact server and browser inventory. The release collector checks reachable modules, local assets, native source hashes and the packaged entry points.
- [check-candidate.mjs](check-candidate.mjs) compares three independent platform receipts for the same ZIP.
- [stability.mjs](stability.mjs) starts that ZIP in a temporary rolling profile, exercises updates and frozen reads, then checks SQLite integrity and cleanup. Run `node scripts/lite/stability.mjs --candidate=output/candidate --output=output/stability --smoke` against the directory tree in the final CI artifact. Omit `--smoke` for a two-hour run. Choose a new output path each time.
- [benchmark.mjs](benchmark.mjs) measures startup and reads on synthetic sources. For a short local run, use `npm run bench -- --size small --samples 3 --starts 1 --idle-ms 1000`. Add `--browser` when the browser runtime is installed.
