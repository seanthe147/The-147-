type KioskEvent =
  | "kiosk_session_started"
  | "kiosk_opening_hours_opened"
  | "kiosk_cart_item_added"
  | "kiosk_member_login_result"
  | "kiosk_order_submitted"
  | "kiosk_order_accepted"
  | "kiosk_order_failed"
  | "kiosk_idle_warning_shown"
  | "kiosk_idle_continued"
  | "kiosk_idle_session_ended";

type EventData = {
  quantity?: number;
  item_count?: number;
  outcome?: "verified" | "not_eligible" | "request_error";
  reason?: "timeout" | "start_over" | "terminal_unavailable" | "ordering_closed" | "request_error";
  terminal_requested?: boolean;
};

/**
 * Browser-only events. Replit supplies the tracker on supported published web
 * pages. Never install a second tracker or send kiosk customer/QR/order data.
 */
export function trackKioskEvent(name: KioskEvent, data?: EventData): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  try {
    const browser = window as typeof window & {
      umami?: { track(name: string, data: Record<string, string | number | boolean>): void };
    };
    browser.umami?.track(name, {
      ...data,
      surface: "kiosk_web",
      mode: process.env.EXPO_PUBLIC_KIOSK_MODE === "trial" ? "trial" : "live",
    });
  } catch {
    // Missing, blocked or failing analytics must never interrupt an order.
  }
}
