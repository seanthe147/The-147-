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

This performance change is **not published** and needs separate trial OTA
approval; it is not part of the published update identified above.
Local validation passed: kiosk typecheck, all 30 trial tests (including request
sharing, fresh-cache reuse and failed-preload recovery), and Android JavaScript
export. The browser welcome screen still renders; Sunmi performance improvement
has not yet been measured.
Keep the Teya native SDK work paused pending provider guidance.
