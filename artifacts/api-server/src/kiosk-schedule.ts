import type { OpeningHoursDay } from "./opening-hours";

export const KIOSK_CLOSED_MESSAGE = "Kiosk closed — please order at the bar.";
const OPEN_OFFSET_MINUTES = -60; // Opens 1 hour before venue opening time
const CLOSE_OFFSET_MINUTES = -60; // Closes 1 hour before venue closing time

export interface KioskScheduleStatus {
  kioskOpen: boolean;
  kioskPaused: boolean;
  kioskClosedReason: "paused" | "outside_hours" | null;
  kioskClosedMessage: string | null;
  kioskOpensAt: string | null;
  kioskClosesAt: string | null;
  venueHoursToday: string | null;
  scheduleSummary: string;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Parse a single time token like "10:00am", "1am", "12:00am", "23:30" into minutes from 00:00 (0..1439). */
export function parseTimeToken(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  const m12 = s.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)$/);
  if (m12) {
    let hour = parseInt(m12[1], 10);
    const minute = m12[2] ? parseInt(m12[2], 10) : 0;
    const meridiem = m12[3];
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    if (meridiem === "am") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
    return hour * 60 + minute;
  }
  const m24 = s.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    const hour = parseInt(m24[1], 10);
    const minute = parseInt(m24[2], 10);
    if (hour === 24 && minute === 0) return 0;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }
  return null;
}

/** Parse a day's hours string like "10:00am - 1:00am" into [openMin, closeMin] where closeMin may exceed 1440 for overnight. */
export function parseHoursRange(hours: string): { openMin: number; closeMin: number } | null {
  const trimmed = hours.trim();
  if (!trimmed || /^closed$/i.test(trimmed)) return null;
  const parts = trimmed.split(/\s*(?:-|–|—|to)\s*/i);
  if (parts.length !== 2) return null;
  const openMin = parseTimeToken(parts[0]);
  const rawCloseMin = parseTimeToken(parts[1]);
  if (openMin === null || rawCloseMin === null) return null;
  const closeMin = rawCloseMin <= openMin ? rawCloseMin + 24 * 60 : rawCloseMin;
  return { openMin, closeMin };
}

/** Format minutes (may be <0 or >=1440) into UK 12-hour am/pm time like "9:00am" or "12:00am". */
export function formatMinutes12h(totalMinutes: number): string {
  const norm = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour24 = Math.floor(norm / 60);
  const minute = norm % 60;
  const meridiem = hour24 >= 12 ? "pm" : "am";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, "0")}${meridiem}`;
}

export function computeKioskScheduleStatus(input: {
  days: OpeningHoursDay[];
  paused: boolean;
  /** London day-of-week (0 = Sunday .. 6 = Saturday) and current minutes since midnight (0..1439). */
  londonDow: number;
  londonMinutes: number;
}): KioskScheduleStatus {
  const byDay = new Map<string, string>();
  for (const d of input.days) {
    byDay.set(d.day.toLowerCase(), d.hours);
  }

  const todayName = DAY_NAMES[input.londonDow] ?? "Monday";
  const prevName = DAY_NAMES[(input.londonDow + 6) % 7] ?? "Sunday";
  const todayHoursStr = byDay.get(todayName.toLowerCase()) ?? null;
  const prevHoursStr = byDay.get(prevName.toLowerCase()) ?? null;

  const todayRange = todayHoursStr ? parseHoursRange(todayHoursStr) : null;
  const prevRange = prevHoursStr ? parseHoursRange(prevHoursStr) : null;

  const todayWindow = todayRange
    ? {
        openMin: Math.max(0, todayRange.openMin + OPEN_OFFSET_MINUTES),
        closeMin: todayRange.closeMin + CLOSE_OFFSET_MINUTES,
      }
    : null;

  const prevWindow = prevRange
    ? {
        openMin: Math.max(0, prevRange.openMin + OPEN_OFFSET_MINUTES),
        closeMin: prevRange.closeMin + CLOSE_OFFSET_MINUTES,
      }
    : null;

  const kioskOpensAt = todayWindow ? formatMinutes12h(todayWindow.openMin) : null;
  const kioskClosesAt = todayWindow ? formatMinutes12h(todayWindow.closeMin) : null;
  const scheduleSummary = todayWindow
    ? `${kioskOpensAt} – ${kioskClosesAt} (auto: 1 hr before open to 1 hr before close)`
    : "Closed today";

  // Check if currently within today's window OR yesterday's overnight tail.
  const inTodayWindow =
    !!todayWindow &&
    todayWindow.closeMin > todayWindow.openMin &&
    input.londonMinutes >= todayWindow.openMin &&
    input.londonMinutes < todayWindow.closeMin;

  const inPrevOvernightTail =
    !!prevWindow &&
    prevWindow.closeMin > 24 * 60 &&
    input.londonMinutes < prevWindow.closeMin - 24 * 60;

  const withinHours = inTodayWindow || inPrevOvernightTail;

  if (input.paused) {
    return {
      kioskOpen: false,
      kioskPaused: true,
      kioskClosedReason: "paused",
      kioskClosedMessage: KIOSK_CLOSED_MESSAGE,
      kioskOpensAt,
      kioskClosesAt,
      venueHoursToday: todayHoursStr,
      scheduleSummary,
    };
  }

  if (!withinHours) {
    return {
      kioskOpen: false,
      kioskPaused: false,
      kioskClosedReason: "outside_hours",
      kioskClosedMessage: KIOSK_CLOSED_MESSAGE,
      kioskOpensAt,
      kioskClosesAt,
      venueHoursToday: todayHoursStr,
      scheduleSummary,
    };
  }

  return {
    kioskOpen: true,
    kioskPaused: false,
    kioskClosedReason: null,
    kioskClosedMessage: null,
    kioskOpensAt,
    kioskClosesAt,
    venueHoursToday: todayHoursStr,
    scheduleSummary,
  };
}
