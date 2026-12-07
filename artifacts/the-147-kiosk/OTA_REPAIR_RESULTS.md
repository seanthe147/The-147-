# Sunmi startup repair — 5 December 2026

## Startup and the four requested kiosk checks confirmed by owner

The owner approved publishing the JavaScript startup fix to the trial kiosk.
One Android update was published successfully. The initial missing channel
mapping was corrected by the owner using the Expo dashboard on 7 December 2026.
A subsequent native-style channel request returned **HTTP 200** with the exact
approved update ID and runtime `1.0.3`. The owner subsequently confirmed on
7 December that the app now opens. This is owner-reported physical startup
acceptance, not an independently captured on-device update ID.
The owner then confirmed that product options load, the right-hand basket
appears, the Android bottom bar is hidden and simulated test checkout completes.
They separately reported slow initial product loading.

The mapping correction required no additional update publication, APK build,
uninstall or clearing of app storage.

## Exact published release

- Source commit: `ee7dd02d236dc74726a62f0bbd42e96edfae987e`
- Source branch: `kiosk-trial/startup-fix-924a2bb9db`
- Expo workflow: `01a24717-e19c-7692-8799-f6aa07e3b0d2` — **SUCCESS**
- Update group: `b780190f-51a2-43f3-b868-51cfcb23e98f`
- Android update: `01a24719-3c3a-7b6e-82c1-626888de6328`
- Published: 5 December 2026, 4:46 pm GMT
- Update branch: `sunmi-trial`
- Runtime: `1.0.3`
- Package: `com.the147bradford.kiosk`
- Intended installed binary: version `1.0.3`, Android build `7`

No native build, store submission, backend deployment or production update was
requested. The installed binary and app data remain in place.

## Verification

- Verified 94 release input blob hashes against the actual cloud ref, including
  the generated shared API client omitted from the failed APK's source sync.
- Typecheck, SDK dependency alignment and **27 trial tests** passed.
- Cold Android export passed with the SDK-matched, explicitly declared
  `babel-preset-expo` build dependency. The prior cloud attempt stopped during
  export and published no update.
- Cloud publication checks asserted Expo `54.0.37`, React Native `0.81.5`,
  React `19.1.0`, expo-updates `29.0.20`, package/runtime/build identity,
  trial mode and the isolated `/kiosk-trial/api` destination.
- The published manifest permalink returns the expected update, runtime,
  Android package and `sunmi-trial` request header.
- Downloaded the published Hermes asset using its protocol-supplied asset
  request headers and verified its SHA-256 against the manifest:
  `6b61708266dcedcb548030333c0cd3e38b0ea7ef6e0c66aac15872db5c9a46b2`
  (3,176,192 bytes).
- The actual published bytecode contains `AttractScreen`,
  `useGetVenueOpeningHours` and `getVenueOpeningHours`, plus the isolated trial
  API destination. The failed APK had the call but not the hook definition.
- Initially, a native-style request to the project's update endpoint with Android,
  runtime `1.0.3` and channel `sunmi-trial` returned **HTTP 400**:
  “There are no branches linked to the channel for the current request.”
  This was a real distribution blocker, not a failed publication.
- After the owner linked the channel on 7 December 2026, the same native-style
  request returned **HTTP 200**, update
  `01a24719-3c3a-7b6e-82c1-626888de6328`, runtime `1.0.3`.
  Channel delivery is verified. The owner subsequently confirmed the app opens
  on the Sunmi; the active on-device update ID was not separately captured.

## Acceptance and subsequent performance work

Startup, product options, the right-hand basket, immersive navigation and
simulated test checkout are owner-confirmed on the Sunmi. These results do not
establish live payments, physical printing or Teya terminal integration.

On 7 December, initial trial-menu requests measured about 2.84 seconds versus
0.04 seconds for the following cached response from this workspace, not the
Sunmi. The client started this request only when entering the menu. A subsequent
local change preloads the same guarded read-only query during welcome-screen
startup, shares any in-flight request and retains the five-second freshness
window plus the menu's mount/poll refreshes. It does not persist stale prices,
preload every image or initiate an order/payment.

The owner separately approved one Android-only trial OTA for this performance
change. It was published on 7 December 2026 at 12:05 pm GMT; it is a subsequent
update, not the startup-repair update identified above.
Local validation passed: kiosk typecheck, all 30 trial tests (including request
sharing, fresh-cache reuse and failed-preload recovery), and Android JavaScript
export. The browser welcome screen still renders; Sunmi performance improvement
has not yet been measured.

### Published menu-preloading release

- Source branch: `kiosk-trial/menu-preload-51ff30ee-8`
- Source commit: `166230c1a68b1aa246add6c0c7e98b77a5929b7c`
- Verified **98 release inputs**, including the complete transitive shared API
  client source, against the actual cloud source before starting publication.
- Workflow: `01a25060-d2e1-79e8-9b3d-d3cd48cae43b` — **SUCCESS**
- One job, type **UPDATE**, Android only. No APK build or store submission.
- The cloud source's runtime/identity assertions, typecheck and all **30 tests**
  passed before publication.
- Update group: `9ee6af48-57a4-432f-9e11-50196dfe43e7`
- Android update: `01a25064-9aaa-7b26-9cd9-1ab9412464ee`
- Branch/channel: `sunmi-trial`; runtime `1.0.3`
- A native-style channel request returned **HTTP 200** and this exact update.
- Downloaded the actual published launch asset with protocol-provided headers
  and verified its manifest digest: **3,176,704 bytes**, SHA-256
  `c4d0ba228b6b6825af3d097bd5247572858212004d88233fdf63b4a0b3ffdc28`.
- Bytecode inspection confirmed `preloadKioskMenu` plus the previous
  `useGetVenueOpeningHours` / `getVenueOpeningHours` startup repair. The bundle
  retains the isolated `/kiosk-trial/api` destination.

After the update instructions, the owner still reported slow loading and
clarified that **product photos**, not names/prices, take about **20 seconds**.
The published change warms menu data only and does not preload those photos.
The active on-device update ID was not independently captured.
No reinstall or clearing app data is required.
No production/customer-app update or backend deployment was performed.

### Photo-specific update published; channel and asset verified

- Sampled 32 unique public Square photos: about 4.49 MB in total, with the
  largest sampled source about 653 KB. This was a workspace measurement, not
  a Sunmi network trace, and does not establish the sole cause of its delay.
- The first menu category has 88 variations sharing 22 photo URLs. The prior
  grid used the default ten initial **rows**, potentially rendering the whole
  category and competing for image downloads before the visible rows finished.
- Android now prepares photos for at most eight first-screen products while
  the welcome screen is showing, using its existing native image cache and
  at most two speculative downloads at a time. Hidden products/categories,
  size grouping and the cheapest displayed variant share the menu's selection.
- Grid initial rendering is two rows with a three-screen render window and
  two-row batches. Android image decoding is explicitly sized to the view.
- Root unmount stops queued warming; photo failures do not reject menu loading,
  alter product availability or initiate any checkout/payment.
- Browser/iOS startup remains data-only. No new native dependency, thumbnail
  proxy, backend change or image-size reduction was introduced.

The owner approved one Android-only trial OTA for this photo change.
Local verification passed: kiosk typecheck, all **36 trial tests**, Android
JavaScript export and a browser welcome-screen sanity check. Tests cover
first-screen selection, shared cheapest-variant grouping, concurrency limits,
photo failures, cancellation and the unchanged menu freshness/identity guards.
It can reduce waiting by preparing visible photos earlier and avoiding excess
off-screen work; it does not promise faster transfer of every original photo,
especially if the menu is opened immediately after a cold start.

Published photo release:

- Source branch: `kiosk-trial/photo-preload-a91c782c-6`
- Source commit: `7e772b63a5b20134b2f1793de4f40e1ce57b8e03`
- Compared all **98 release inputs**, including the shared API client, against
  the dedicated cloud source before starting the approved update.
- Workflow: `01a250a0-9e2b-7d62-8f2d-5575307ef8c7`
- Started 7 December 2026 at 1:10 pm GMT.
- One job, type **UPDATE**, targeting Android / `sunmi-trial` / runtime `1.0.3`.
- Final state: **SUCCESS**, with the exact verified source commit and one
  Android update. The initial delay without worker logs resolved without
  another run or code changes.
- Cloud runtime/identity assertions, release-source typecheck and all **36
  tests** passed (`36 pass`, `0 fail`) before publication.
- Published 7 December 2026 at **1:22 pm GMT**.
- Update group: `8a63cf09-4522-4ddd-9bbf-7d6f2e508cdd`
- Android update: `01a250ab-7d1a-75aa-84ca-3c8cba0ba8a1`
- The native `sunmi-trial` channel request returned **HTTP 200** and this exact
  runtime `1.0.3` update for `com.the147bradford.kiosk`.
- Downloaded the actual published launch asset using its protocol-provided
  headers and verified the manifest digest: **3,178,272 bytes**, SHA-256
  `715aca28c0634dac2da95da743e3279d1ef618ac7e89f57edbb65d32002a9fa1`.
- Bytecode confirms `preloadKioskPhotos`, `initialMenuPhotoUrls` and the shared
  `groupByParentId`, with the previous opening-hours startup repair and isolated
  `/kiosk-trial/api` destination retained.
- The bounded delivery check completed successfully. No duplicate update run,
  native build, store submission or production/customer-app update was started.

On 7 December 2026, the owner confirmed **“Photos load quicker”** on the Sunmi
after the update instructions. This is physical owner acceptance, not an
independent device trace or a new timed measurement.

For subsequent update activation, while online and idle, fully close the app from
Android Recent apps and reopen it to start checking/downloading, leave it on
the welcome screen for about a minute, then fully close/reopen again to load
the downloaded update. Merely returning to the welcome route or backgrounding
the app is not the same as a cold launch. Leave the welcome screen showing
briefly before entering the menu to allow first-screen photo warming.
Do not uninstall or clear app data.

Keep the Teya native SDK work paused pending provider guidance.
