import { test } from "node:test";
import assert from "node:assert/strict";
import { expandOpeningHours, validateOpeningHoursInput } from "./opening-hours.ts";

test("opening hours expand manager groups into all seven days", () => {
  assert.deepEqual(
    expandOpeningHours({
      mondayThursday: "11am - 11pm",
      fridaySaturday: "10am - 1am",
      sunday: "Closed",
    }),
    [
      { day: "Monday", hours: "11am - 11pm" },
      { day: "Tuesday", hours: "11am - 11pm" },
      { day: "Wednesday", hours: "11am - 11pm" },
      { day: "Thursday", hours: "11am - 11pm" },
      { day: "Friday", hours: "10am - 1am" },
      { day: "Saturday", hours: "10am - 1am" },
      { day: "Sunday", hours: "Closed" },
    ],
  );
});

test("opening-hours edits are trimmed, bounded and plain text", () => {
  assert.deepEqual(
    validateOpeningHoursInput({
      mondayThursday: "  10am - 10pm ",
      fridaySaturday: "10am - 1am",
      sunday: "Closed",
    }),
    { mondayThursday: "10am - 10pm", fridaySaturday: "10am - 1am", sunday: "Closed" },
  );
  assert.throws(() => validateOpeningHoursInput(null), /must be an object/);
  assert.throws(() => validateOpeningHoursInput({
    mondayThursday: "<b>Open</b>",
    fridaySaturday: "10am - 1am",
    sunday: "Closed",
  }), /plain text/);
  assert.throws(() => validateOpeningHoursInput({
    mondayThursday: "x".repeat(81),
    fridaySaturday: "10am - 1am",
    sunday: "Closed",
  }), /80 characters/);
});
