# Easy Rent native Cloudflare Litpage fork

Upstream: https://github.com/litmers-dev/litpage (MIT). Upstream base: `e4b70e01a70f1625a84e8ea7557aa66d2ef007bf`.

This is the owning repository for Easy Rent's Litpage changes: native desktop database layout fixes, source-reference palette, and reusable Notion import/repair/recovery tooling under `deployment/`. See [deployment/README.md](deployment/README.md).

GitHub Actions are manual-only. The upstream maintainer's k3s deploy workflow is retained as disabled historical source (`.github/workflows/k3s-deploy.yml.reference`); it must not deploy to the upstream registry. Fork creation/publication does not change the running trial, its persistent volume, credentials or Cloudflare routing.

This official-derived Cloudflare fork lives at https://github.com/easyrentbali/litpage-cf. Maintained Litpage history through 3c51264693eec2fca59a6d2a56915185594c911a is retained. Native container-free deployment source is in cloudflare/; see cloudflare/README.md.
