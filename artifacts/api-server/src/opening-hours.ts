export const OPENING_HOURS_FIELDS = {
  mondayThursday: { key: "hours_mon_thu", days: ["Monday", "Tuesday", "Wednesday", "Thursday"], defaultValue: "10:00am - 12:00am" },
  fridaySaturday: { key: "hours_fri_sat", days: ["Friday", "Saturday"], defaultValue: "10:00am - 1:00am" },
  sunday: { key: "hours_sun", days: ["Sunday"], defaultValue: "10:00am - 12:00am" },
} as const;

export interface OpeningHoursSettings {
  mondayThursday: string;
  fridaySaturday: string;
  sunday: string;
}

export interface OpeningHoursDay {
  day: string;
  hours: string;
}

export function expandOpeningHours(settings: OpeningHoursSettings): OpeningHoursDay[] {
  const groups = [
    { ...OPENING_HOURS_FIELDS.mondayThursday, value: settings.mondayThursday },
    { ...OPENING_HOURS_FIELDS.fridaySaturday, value: settings.fridaySaturday },
    { ...OPENING_HOURS_FIELDS.sunday, value: settings.sunday },
  ];
  return groups.flatMap(({ days, defaultValue, value }) =>
    days.map((day) => ({ day, hours: value || defaultValue })),
  );
}

export function validateOpeningHoursInput(input: unknown): OpeningHoursSettings {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Opening hours must be an object");
  }
  const values = input as Record<string, unknown>;
  const result = {} as OpeningHoursSettings;
  for (const field of Object.keys(OPENING_HOURS_FIELDS) as Array<keyof OpeningHoursSettings>) {
    const value = values[field];
    if (typeof value !== "string" || value.length > 80 || /[<>\u0000-\u001F]/.test(value)) {
      throw new Error("Enter opening hours as plain text, up to 80 characters");
    }
    result[field] = value.trim();
  }
  return result;
}
