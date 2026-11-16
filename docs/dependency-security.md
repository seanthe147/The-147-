# Dependency security maintenance

Updated: 2026-11-16. Owner: The 147 project maintainers.
Review local patches and exceptions by 2026-12-16, or when their upstream packages release fixes.

## Current remediation

All 28 requested findings have a code fix: 27 are removed by upstream updates;
deepmerge is repaired locally because its latest release remains vulnerable.

| Dependency | Installed fix | Coverage |
| --- | --- | --- |
| body-parser | 2.4.0, via Express 5.3.0 | GHSA-27r3-jxmh-p828 |
| node-forge | 1.4.3 | All 20 requested Forge findings, including the previous RSA backport |
| Zod | 4.6.7 | GHSA-mrhx-c7xc-m3w5 |
| decode-uri-component | 0.5.1 | GHSA-qr28-fpjm-wq7f |
| glob | 14.0.6 for consumers of glob >=9 | GHSA-3g3m-2fjr-6pw4 |
| minimatch | 11.0.8 for consumers of minimatch >=9 | Both reported versions of GHSA-g3hv-75wg-m249 |
| deepmerge | 4.3.1 with a pnpm patch | GHSA-gcqx-w48m-w2h4 |

The customer app's CLI is updated within SDK 57 to 57.0.34. The kiosk remains
on its existing SDK 54. No SDK, native runtime, app version, or bundle identity
is changed. Older glob/minimatch consumers retain their existing major APIs;
the advisory-affected modern consumers use the fixed named-export API.
Global Zod and Forge overrides prevent older transitive copies returning.
Orval explicitly generates Zod 4 schemas, and zod-validation-error 5 supports
the new error representation. The existing Drizzle schemas already use Zod 4.

## Updates

The dependency manifests and lockfile update Orval, Nodemailer, Multer,
Sharp, compression, Vite and affected transitive dependencies. The Vite 7,
xmldom 0.8 and Undici 7 lines are retained to preserve plugin, Expo and
Node 20 compatibility. Orval is development-only and requires Node >=22.18;
the workspace development runtime is Node 24. Expo notifications is aligned
with Expo's required 57.0.24 compatibility patch; the Expo SDK and app
release/runtime identifiers are unchanged.
The one-day minimum package release age remains enabled.

## image-size and Metro compatibility

image-size 2.0.4 replaces vulnerable 1.2.1, resolving CVE-2025-71329 and
CVE-2025-71330 rather than accepting them as build-time risks. Both legacy
Metro versions use a Buffer API, which still works, and a file-path API,
which 2.x removes. The two version-scoped pnpm patches change Metro's legacy
default import to the named `imageSize` export and read file bytes before
measuring file-backed assets. No parser is forked.

When updating Metro, remove a patch only when the new version already uses
the named export. Run `pnpm test:dependency-security` and an Expo web export.

## deepmerge local repair and scanner limitation

There is no published fixed deepmerge release: latest is still 4.3.1.
The version-scoped pnpm patch blocks `__proto__`, `constructor`, and `prototype`
keys in **both target cloning and source merging**. This prevents poisoned
targets and null-prototype sources from assigning to the returned object's
prototype. The source file and both shipped CJS/UMD distributions are patched.
Ordinary nested merges, arrays, symbols, cloning options, `.all()`, and custom
array merges retain their behavior.

The kiosk's SDK 54 tooling still requires this package. Upgrading the customer
app's CLI removes its old config dependency but cannot remove the kiosk's copy
without an unrelated SDK migration. Tests resolve the installed patch through
the kiosk CLI and exercise both distributed entrypoints with hostile source,
target, nested and array values.

CVE-2026-93753 is excluded from pnpm's version-only audit **only because the
installed package is patched**, not because the original implementation is
considered safe. The platform dependency scan still reports
GHSA-gcqx-w48m-w2h4 at moderate severity because the original version is retained;
the registry currently labels it low. Neither scanner inspects patch contents.
Do not describe this as zero version-based findings. Remove the exception and
patch together when an upstream fix becomes available. The previous node-forge
patch and CVE exception are removed now that upstream 1.4.3 includes the fix.

## Withdrawn advisory

CVE-2026-93687 / GHSA-vfj7-8cjw-p6xm (braces) was explicitly withdrawn by
GitHub because it is not practically exploitable. It appeared in the initial
registry audit but no longer appears in the final audit. No exception is retained.
Source: https://github.com/advisories/GHSA-vfj7-8cjw-p6xm

## Checks

- `pnpm install --frozen-lockfile` verifies reproducibility and patch application.
- `pnpm audit` checks for actionable version-based advisories.
- `pnpm test:dependency-security` checks deepmerge poisoning, Zod collection
  limits, malformed URI decoding, minimatch preprocessing, glob cancellation,
  compressed request handling, RSA/Ed25519/OID validation, Metro assets,
  malformed image termination, and offline email composition.
- `pnpm typecheck`, `pnpm validate:release`, Expo dependency checks and web
  export provide compatibility checks.

### Verification on 2026-11-16

Passed: frozen installation, OpenAPI generation, full workspace type checks,
all 13 dependency regression tests, release/privacy/membership-billing checks,
all 31 stock tests, customer Expo dependency alignment, and customer web,
iOS and Android JavaScript exports. The customer web preview renders and the
API rebuild starts and serves requests. These checks do not prove native
compilation or physical-device behavior; no native build or publishing was run.

Additional checks exposed unrelated verification gaps, not suppressed failures:

- The standalone `test:membership-admin` runner bundles Pino's CommonJS internals
  as ESM and fails before tests with a dynamic `node:os` require error. Injecting
  a CommonJS require then exposes its bundled worker's missing `__dirname`.
  The release suite's separate membership integration runner passed.
- Kiosk export needs its existing workspace-watch build mode (`EAS_BUILD=1`) to
  resolve pnpm packages. With that mode, bundling reaches a cross-SDK React Native
  resolution/codegen error (`Unable to determine event arguments for
  "onModeChange"` in React Native 0.86.3). The kiosk declares React Native 0.81.5;
  neither native package version changed here. Kiosk exports are not claimed
  as passing, and its bundler configuration is outside this dependency fix.
- The customer preview logs a missing GTK library for optional native DevTools
  and font/resource 404s. The application renders; signed-in screens and native
  device behavior were not visually verified.
