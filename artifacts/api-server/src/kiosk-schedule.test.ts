import test from "node:test";
import assert from "node:assert/strict";
import { computeKioskScheduleStatus, KIOSK_CLOSED_MESSAGE, parseHoursRange, formatMinutes12h } from "./kiosk-schedule.ts";
import { expandOpeningHours } from "./opening-hours.ts";

const defaultDays = expandOpeningHours({
  mondayThursday: "10:00am - 12:00am",
  fridaySaturday: "10:00am - 1:00am",
  sunday: "10:00am - 12:00am",
});

test("parses standard and overnight 12h/24h ranges cleanly", () => {
  assert.deepEqual(parseHoursRange("10:00am - 12:00am"), { openMin: 600, closeMin: 1440 });
  assert.deepEqual(parseHoursRange("10:00am - 1:00am"), { openMin: 600, closeMin: 1500 });
  assert.deepEqual(parseHoursRange("10:00am – 2:00am"), { openMin: 600, closeMin: 1560 });
  assert.equal(parseHoursRange("Closed"), null);
  assert.equal(formatMinutes12h(540), "9:00am");
  assert.equal(formatMinutes12h(1380), "11:00pm");
  assert.equal(formatMinutes12h(1440), "12:00am");
});

test("kiosk opens 1 hour before venue opening and closes 1 hour before venue closing", () => {
  // Monday (dow=1): venue 10:00am - 12:00am => kiosk 9:00am - 11:00pm
  const before = computeKioskScheduleStatus({ days: defaultDays, paused: false, londonDow: 1, londonMinutes: 8 * 60 + 59 });
  assert.equal(before.kioskOpen, false);
  assert.equal(before.kioskClosedReason, "outside_hours");
  assert.equal(before.kioskClosedMessage, KIOSK_CLOSED_MESSAGE);
  assert.equal(before.kioskOpensAt, "9:00am");
  assert.equal(before.kioskClosesAt, "11:00pm");

  const atOpen = computeKioskScheduleStatus({ days: defaultDays, paused: false, londonDow: 1, londonMinutes: 9 * 60 });
  assert.equal(atOpen.kioskOpen, true);
  assert.equal(atOpen.kioskClosedReason, null);

  const justBeforeClose = computeKioskScheduleStatus({ days: defaultDays, paused: false, londonDow: 1, londonMinutes: 22 * 60 + 59 });
  assert.equal(justBeforeClose.kioskOpen, true);

  const atClose = computeKioskScheduleStatus({ days: defaultDays, paused: false, londonDow: 1, londonMinutes: 23 * 60 });
  assert.equal(atClose.kioskOpen, false);
  assert.equal(atClose.kioskClosedReason, "outside_hours");
});

test("overnight Friday/Saturday hours carry past midnight when close-1hr is after midnight", () => {
  const lateDays = expandOpeningHours({
    mondayThursday: "10:00am - 12:00am",
    fridaySaturday: "10:00am - 2:00am", // kiosk closes at 1:00am
    sunday: "10:00am - 12:00am",
  });
  // Saturday 00:30 (dow=6, minutes=30) is still within Friday's 9:00am - 1:00am window
  const satEarly = computeKioskScheduleStatus({ days: lateDays, paused: false, londonDow: 6, londonMinutes: 30 });
  assert.equal(satEarly.kioskOpen, true);

  // Saturday 01:00 (dow=6, minutes=60) is closed
  const satClosed = computeKioskScheduleStatus({ days: lateDays, paused: false, londonDow: 6, londonMinutes: 60 });
  assert.equal(satClosed.kioskOpen, false);
  assert.equal(satClosed.kioskClosedReason, "outside_hours");
});

test("manual pause closes kiosk even during open hours with exact bar message", () => {
  const paused = computeKioskScheduleStatus({ days: defaultDays, paused: true, londonDow: 1, londonMinutes: 14 * 60 });
  assert.equal(paused.kioskOpen, false);
  assert.equal(paused.kioskPaused, true);
  assert.equal(paused.kioskClosedReason, "paused");
  assert.equal(paused.kioskClosedMessage, KIOSK_CLOSED_MESSAGE);
});
