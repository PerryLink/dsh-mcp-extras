# Changelog

## [Unreleased]

## 0.2.2 - 2027-01-02

- Docs: standardize the 11-language READMEs, market docs, and documentation gate.
- Release: patch version bump.

## 0.2.1 - 2026-12-31

- Fix: ship `@perrylink/dsh-core` as a runtime dependency, refresh `package-lock.json` so `npm ci --ignore-scripts` succeeds on the release runner, and make `clipText` truncation surrogate-safe.

## 0.2.0 - 2026-12-31

- Feature: add `src/shared-auth.js` shared `ctx.mcpManager` OAuth & `${credential:REF}` authentication bridge so configured servers can reuse host-managed tokens without duplicating plaintext secrets.
- Compatibility: align Node engine baseline to `^24.22.3 || >=26.13.1` across metadata and documentation.

## 0.1.6 - 2026-12-27

- Compatibility: support DeepSeek Harness `0.4.0-rc.1` and Node `>=24.9.0 <25 || >=26.13.1`.

## 0.1.5 - 2026-12-24

- Compatibility: align with DeepSeek Harness 0.4.0-alpha.1 (`dsh-v0.4.0-alpha.1`); refresh devDependencies/toolchain pins, append-only peer/engines clauses, and the five-language README verification stamps.

## 0.1.4 - 2026-12-23

- Maintenance release: sync the latest repository state, metadata and documentation.

## 0.1.3 - 2026-12-21

- Maintenance release: sync the latest repository state, metadata and documentation.

All notable changes to `dsh-mcp-extras` are documented here.

## 0.1.2 - 2026-12-19

- **Trusted Publishing verification release**: 本版仅版本号/文档更新，无代码或依赖变更；用于验证 npm Trusted Publisher（OIDC）配置生效并生成 provenance。

## 0.1.1 — 2026-12-18

- **DeepSeek Harness `0.3.0-rc.4` compatibility:** re-verified `npm test` (28/28, including the real `ToolRuntime` mount test) against the local DSH `dsh-v0.3.0-rc.4` checkout (`9e7a095561`); DSH rc.4 docs still list MCP prompt templates and resource subscriptions as unsupported, and the `@modelcontextprotocol/client` dependency remains `2.2.0`.
- `engines.dsh` remains `>=0.3.0-rc.3 <0.4.0`, which admits `0.3.0-rc.4` and `0.3.0-rc.3` under both strict semver and `includePrerelease: true`; README records the 2026-12-18 verification stamp, rc.4 baseline and the `private: false` metadata.
- Version carriers synced to `0.1.1` (package metadata, `package-lock.json`, MCP `CLIENT_INFO`, mock `SERVER_INFO`, README); this changelog ships in the package. No runtime protocol or tool behavior change.
- **Release:** `0.1.1` is first-published to npm by the 2026-12-18-rc4 release flow. The first release uses token bootstrap (a valid `NPM_TOKEN`, never stored in the repository); later releases use npm OIDC Trusted Publishing after configuring the trusted publisher on npmjs.com (repo `PerryLink/dsh-mcp-extras`, workflow `release.yml`, environment empty, permission publish).

## 0.1.0 — 2026-12-15

- Initial release: DSH host plugin bundle with an independent MCP client implementing MCP prompt templates and resource subscriptions (7 tools); unit, stdio/HTTP end-to-end, and real DSH `ToolRuntime` tests; mock servers, demo script and evidence.
