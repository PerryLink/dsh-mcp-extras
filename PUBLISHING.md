# Publishing

Version `0.1.1` is being first-published to npm by the **2026-12-18-rc4 release flow**.

- **First release (token bootstrap):** the release operator publishes `dsh-mcp-extras@0.1.1` with a valid `NPM_TOKEN` (or the npmjs.com web UI as an equivalent fallback). The token is never stored in this repository.
- **Later releases (OIDC Trusted Publishing):** npm requires the package to exist before a trusted publisher can be configured. After the bootstrap, configure the trusted publisher on npmjs.com: repository `PerryLink/dsh-mcp-extras`, workflow `release.yml`, environment empty, permission publish. Subsequent versions then publish with provenance via OIDC (`id-token: write`) without an `NPM_TOKEN` secret.
- The `release.yml` publish job checks `npm view "$name" version` first; while the package does not exist it emits a warning and skips publish, so the bootstrap must happen before the tag-driven OIDC path can publish.

1. Bootstrap: publish `dsh-mcp-extras@0.1.1` with a valid npm token or the npmjs.com web UI.
2. Open https://www.npmjs.com/package/dsh-mcp-extras/access → Trusted Publishing → GitHub Actions.
3. Repository: `PerryLink/dsh-mcp-extras`; Workflow: `release.yml`; Environment: empty; Permission: publish.
4. Later versions: push a `v*` tag; `release.yml` runs `npm ci --ignore-scripts` + `npm test`, then publishes with provenance.

Status (2026-12-15, historical): GitHub published; npm not published yet (the NPM_TOKEN then in use failed auth).

Status (2026-12-18): before this release round npm still returned 404 (2026-12-19 pre-release `npm view`). Version `0.1.1` is first-published by the 2026-12-18-rc4 release flow via token bootstrap; subsequent versions use OIDC Trusted Publishing as described above. No npm token value is stored in this repository.
