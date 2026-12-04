# Dependency security maintenance

## December 2026: six-family security remediation

The 35 supplied findings all have fixed upstream releases. The active workspace
lockfile now resolves these versions throughout the API server, both Expo apps,
Metro and the mockup toolchain:

| Package and installed replacement | Supplied findings resolved |
| --- | --- |
| `cross-spawn` 7.0.6 → **7.1.2** | GHSA-ghv9-86vm-4v8m (critical). Also resolves independently reported GHSA-m6qr-m48x-3xhh. The Windows-specific command escaping is tested directly; a Windows process run is not claimed. |
| `ws` 6.2.4/6.2.6 → **6.2.7**, 7.5.11/7.5.13 → **7.5.14**, 8.21.0/8.22.0 → **8.23.1** | Six occurrences of GHSA-37g9-w4hg-h9qr; each stays within its consumer's major version. |
| `tar` 7.5.22 → **8.1.0** | The 20 GHSA IDs below, including the medium finding. |
| `joi` 17.13.4 → **17.13.9** | GHSA-4528-x5fx-h6hg, GHSA-6h2x-m376-mqjq, GHSA-6w3j-5fw6-r9vr, GHSA-gg4h-3hg2-grpc, GHSA-wr44-6hxh-3jwq. The passkit-generator consumer remains on its existing major version. |
| `terser` 5.48.0/5.51.2 → **5.51.4** | Two occurrences of GHSA-6jpm-p5cq-9q44. |
| `node-forge` 1.4.3 → **1.4.4** | GHSA-w73w-hhm4-q25p; direct API and transitive Wallet/Expo copies resolve to the same fixed version. |

The 20 supplied tar findings are GHSA-25mm-r35j-6hgm,
GHSA-3wwj-8j6r-q339, GHSA-4pf9-5fpx-xmr6,
GHSA-6wwr-g865-f46r, GHSA-72fp-85cc-g945,
GHSA-7c32-79xj-j3jp, GHSA-98v3-7xjr-fg83,
GHSA-9hmx-4f52-v64x, GHSA-ffhw-4r4q-5cwv,
GHSA-gvrf-jx37-rjv5, GHSA-hqgx-p3r3-2cfg,
GHSA-jmj2-9c5q-vw73, GHSA-mhqm-9wj8-w7r4,
GHSA-mpg7-vg3p-wc3m, GHSA-ph3c-p786-j4rp,
GHSA-qv2w-fc3h-pm27, GHSA-rgjp-p5j7-w36x,
GHSA-wpwg-r92p-fjjh, GHSA-xm6h-2993-3ch9 and
GHSA-p96f-8xj2-g85p. The highest minimum patched version among them
is 8.0.2. All are removed by the installed 8.1.0; none is suppressed.

Sources: [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m),
[ws](https://github.com/advisories/GHSA-37g9-w4hg-h9qr),
[tar 8.0.2 minimum](https://github.com/advisories/GHSA-7c32-79xj-j3jp),
[joi](https://github.com/advisories/GHSA-4528-x5fx-h6hg),
[terser](https://github.com/advisories/GHSA-6jpm-p5cq-9q44),
[node-forge](https://github.com/advisories/GHSA-w73w-hhm4-q25p).
The remaining tar and joi ranges were checked against their respective
individual GitHub advisories and the package manager's advisory report.

### Expo's tar API compatibility

Tar 8 changes stream extraction to `extract({ input: ReadableStream, ... })`
and requires Node 22. The SDK 54 CLI is the only tar consumer in the active
lockfile. Its two versions originally resolved tar 7; the kiosk now pins one
SDK-matched CLI version and uses a narrowly version-scoped pnpm patch to adapt
its streamed npm-template extraction. The patch preserves streaming,
hashing, filters, selected files, and template path renaming. It does not
change the kiosk or customer SDK/React Native runtime or Expo app identity.
The SDK 54 trial and live build profiles select Node 22.19.0. The customer
Expo CLI no longer depends on tar. Although a fixture extraction succeeded
under locally available Node 20.20.0, tar 8 formally supports only Node 22+;
do not treat that fixture as support for an unpinned Node 20 kiosk build.

The customer and kiosk continue to resolve their own React/native runtimes.
The existing image-size/Metro and deepmerge patches stay active, as does
`minimumReleaseAge: 1440`. No new audit exclusions were added. The older
deepmerge CVE exclusion remains tied to its independently tested local patch.

### Checks for this remediation

- The frozen pnpm install, OpenAPI generation, full workspace type checks,
  release/privacy/membership fixture checks, Apple/Google Wallet fixtures,
  kiosk simulation tests and noninteractive customer Expo dependency check passed.
- The expanded security suite passed 28 tests: active lockfile version guard,
  Windows escape-unit probe, WebSocket echo/ping and bounded pong behavior in
  all three major versions, adversarial Joi and tar probes, Terser source-map
  secrecy, RSA-key rejection, and an offline signed pass fixture, alongside
  all previous security regressions.
- Plain `pnpm audit` reported no known vulnerabilities. Its JSON report
  contained **zero active advisories and zero metadata findings** on this
  lockfile; this does not erase the version-only scan's independent
  deepmerge finding on the locally patched version.
- API bundling, customer web/Android JS exports, kiosk trial web export and
  kiosk Android JS export with the existing `EAS_BUILD=1` workspace-watch
  configuration passed, including actual Metro asset processing.
- A kiosk Android export *without* the configured workspace-watch mode failed
  before bundling because pnpm's virtual-store entry was outside Metro's
  watched folders. Repeating it with the build-mode setting succeeded; this
  was a configuration prerequisite, not evidence of a new package failure.
  There was no native compilation, APK build, store submission, live payment
  or physical-terminal test.

For future updates, remove the SDK 54 CLI patch only after its template
stream consumer natively supports tar 8, and retain a tar version whose Node
requirement matches the actual kiosk build worker. Do not replace the
major-scoped WebSocket overrides with a single incompatible global major.

## Earlier remediation (2026-11-16)

Owner: The 147 project maintainers.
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
