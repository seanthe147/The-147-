// Explicit ownership avoids clearing unrelated browser / SDK storage.
export const APP_STORAGE_KEYS = [
  "@the147_consent", "@the147_appearance", "customer_session_token",
  "customer_profile_cache", "staff_session_token", "staff_username", "staff_role",
  "staff_display_name", "staff_must_change_password", "loyalty_session",
  "pending_order_confirmation_v2", "game_result_today", "hr_gdpr_accepted_v1",
  "notif_banner_snoozed_until", "notifications_asked", "expo_push_token",
  "expo_push_registration_secret", "push_notifications_enabled",
  "kiosk_mode_enabled", "kiosk_exit_pin", "the147.analytics.anonymous_id",
];
export const APP_SECURE_KEYS = [
  "customer_biometric_credentials", "customer_biometric_enabled",
  "customer_biometric_prompted", "customer_payment_biometric_enabled",
];

export const LOCAL_RESET_MESSAGE =
  "This signs you out of customer and staff accounts on this device, empties your basket, " +
  "and removes saved preferences, app caches, local staff-document copies, biometric sign-in details and the native analytics identifier. " +
  "Your account, memberships, payments, orders, bookings and Square records are NOT deleted or cancelled. " +
  "This does not opt out of analytics: a new identifier may be created when you use the app again. " +
  "This device’s push registration is disconnected; notifications may register again without your account after restart. " +
  "Device permissions and third-party browser cookies are not reset. The app will restart. Continue?";

export interface LocalResetSteps {
  signOut: () => Promise<void>;
  clearMemory: () => Promise<void>;
  clearAnalytics: () => Promise<void>;
  removeStorage: (keys: string[]) => Promise<void>;
  removeSecure: (key: string) => Promise<void>;
  clearImages: () => Promise<void>;
  clearFiles: () => Promise<void>;
}

export async function clearLocalAppData(steps: LocalResetSteps): Promise<void> {
  // Attempt every layer even if one fails. Never report success after partial removal.
  const failures: unknown[] = [];
  for (const action of [
    steps.signOut, steps.clearMemory, steps.clearAnalytics,
    () => steps.removeStorage(APP_STORAGE_KEYS),
    ...APP_SECURE_KEYS.map(key => () => steps.removeSecure(key)),
    steps.clearImages, steps.clearFiles,
  ]) {
    try { await action(); } catch (error) { failures.push(error); }
  }
  if (failures.length) throw new Error(
    "Some local data could not be cleared. Please try again. Your server records have not been deleted. " +
    failures.filter(error => error instanceof Error).map(error => (error as Error).message).join(" "),
  );
}
