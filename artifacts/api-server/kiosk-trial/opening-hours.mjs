// Read only the workspace API's public schedule. No staff token or provider
// credentials are forwarded, and failures never become a made-up schedule.
export function createOpeningHoursLoader(url, { fetchHours = fetch } = {}) {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.pathname !== "/api/opening-hours" ||
      target.username || target.password || target.search || target.hash) {
    throw new Error("Expected an HTTPS public opening-hours URL");
  }
  return async () => {
    const response = await fetchHours(target.href, {
      method: "GET",
      credentials: "omit",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error("Shared opening hours unavailable");
    const schedule = await response.json();
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    if (!Array.isArray(schedule?.days) || schedule.days.length !== 7 ||
        !schedule.days.every((item, index) =>
          item?.day === days[index] && typeof item.hours === "string" && item.hours.length <= 80)) {
      throw new Error("Shared opening hours response is invalid");
    }
    return { days: schedule.days.map(({ day, hours }) => ({ day, hours })) };
  };
}
