// Public business facts verified against https://www.the147.co.uk/blank-2
// (visible contact details) and /snooker. See PUBLIC-CONTENT.md.
const VENUE = {
  streetAddress: "Stadium Mills, Stadium Road",
  addressLocality: "Bradford",
  addressRegion: "West Yorkshire",
  postalCode: "BD6 1UP",
  addressCountry: "GB",
  telephone: "01274 607990",
  email: "info@the147.co.uk",
};
const APPLE_STORE = "https://apps.apple.com/gb/app/the-147/id6760673771";
const GOOGLE_STORE = "https://play.google.com/store/apps/details?id=com.the147bradford.venue";
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const jsonLd = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
const plain = (value) => String(value ?? "").replace(/<[^>]*>/g, " ").trim();
const money = (pence) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);

function navigation(base, label = "Venue") {
  return `<nav aria-label="${esc(label)}"><a href="${esc(base)}/">Home</a> · <a href="${esc(base)}/book">Table bookings</a> · <a href="${esc(base)}/membership">Membership plans</a> · <a href="${esc(base)}/order">Food &amp; drink menu</a> · <a href="${esc(base)}/events">Events</a> · <a href="${esc(base)}/about">Facilities</a> · <a href="${esc(base)}/contact">Contact &amp; opening hours</a></nav>`;
}
function publicHeader(base) {
  return `<header class="public-header"><strong>The 147 · Bradford</strong>${navigation(base)}</header>`;
}
function publicFooter(base) {
  return `<footer class="public-footer"><p>The 147 Bradford · Snooker, bar &amp; restaurant</p>${navigation(base, "Footer")}</footer>`;
}
function relatedPages(route, base) {
  const links = {
    "/book": ["/membership", "Compare membership plans before booking", "/order", "Browse food and drinks for your visit"],
    "/membership": ["/book", "Plan your next table booking", "/loyalty", "Learn about loyalty rewards"],
    "/events": ["/order", "Browse the menu for your evening out", "/contact", "Find directions and opening hours"],
    "/order": ["/book", "Plan a snooker or pool visit", "/contact", "Contact the venue about dietary requirements"],
    "/contact": ["/about", "Explore our venue facilities", "/book", "Plan your table booking"],
  }[route];
  if (!links) return "";
  return `<section aria-label="Related pages"><h2>Plan your visit</h2><p><a href="${esc(base + links[0])}">${esc(links[1])}</a> · <a href="${esc(base + links[2])}">${esc(links[3])}</a></p></section>`;
}
function contact() {
  return `<section><h2>Visit or contact us</h2><address>The 147<br>${esc(VENUE.streetAddress)}<br>Bradford, West Yorkshire<br>${VENUE.postalCode}</address>
    <p>Telephone: <a href="tel:+441274607990">${VENUE.telephone}</a><br>Email: <a href="mailto:${VENUE.email}">${VENUE.email}</a></p>
    <p><a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(`The 147, ${VENUE.streetAddress}, Bradford, ${VENUE.postalCode}`)}">Find The 147 on Google Maps</a></p></section>`;
}
function facilities(base) {
  return `<section><h2>Snooker, pool and more</h2><p>The 147 brings cue sports, dining and entertainment together at Stadium Mills in Bradford, West Yorkshire. Visit for a practice session, a game with friends or a meal alongside the action.</p>
    <ul><li>Full-size snooker tables and match tables</li><li>Pool tables and an interactive darts board</li><li>Live sports screens</li><li>Restaurant, kitchen and licensed bar</li><li>Live music, competitions and social events</li></ul>
    <p><a href="${esc(base)}/book">Plan your snooker or pool booking</a>, <a href="${esc(base)}/order">read the food and drink menu</a>, or <a href="${esc(base)}/events">see upcoming public events</a>.</p></section>`;
}
function hours(data) {
  if (!data) return `<section><h2>Opening hours</h2><p>Opening hours are temporarily unavailable. Please call ${VENUE.telephone} before travelling.</p></section>`;
  return `<section><h2>Opening hours</h2><dl>${data.days.map(d => `<dt>${esc(d.day)}</dt><dd>${esc(d.hours)}</dd>`).join("")}</dl><p>Times are local to Bradford (Europe/London). Kitchen and bar ordering times may differ.</p></section>`;
}
function menu(categories, level = 2) {
  return categories.map(c => `<section><h${level}>${esc(c.name)}</h${level}><ul>${(c.items || []).filter(i => !i.soldOut).map(i =>
    `<li><strong>${esc(i.name)}${i.variationName && i.variationName !== "Regular" ? ` — ${esc(i.variationName)}` : ""}</strong> — ${Number.isFinite(i.price) ? money(i.price) : "Ask at the venue"}${i.description ? `<p>${esc(plain(i.description))}</p>` : ""}</li>`
  ).join("")}</ul>${menu(c.subcategories || [], Math.min(level + 1, 6))}</section>`).join("");
}
function upcomingEvents(items, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return items.filter(e => {
    const date = typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? new Date(`${e.date}T12:00:00Z`) : null;
    return e.active !== false && date && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === e.date && e.date >= today;
  }).sort((a,b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
}
function events(items, now = new Date()) {
  return renderEvents(upcomingEvents(items, now));
}
function renderEvents(upcoming) {
  if (!upcoming.length) return "<p>No upcoming dated public events are currently listed. Please contact the venue for the latest programme.</p>";
  return upcoming.map(e => {
    const date = new Date(`${e.date}T12:00:00Z`);
    const label = Number.isFinite(date.getTime()) ? date.toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long", year: "numeric" }) : e.date;
    const time = /^\d{2}:\d{2}/.test(e.time || "") ? new Date(`2000-01-01T${e.time.slice(0,5)}:00Z`).toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "numeric", minute: "2-digit", hour12: true }) : "";
    return `<article><h2>${esc(e.title)}</h2><p><time datetime="${esc(e.date)}">${esc(label)}</time>${time ? ` at ${esc(time)}` : ""}${e.isSoldOut ? " — Sold out" : ""}</p><p>${esc(plain(e.description))}</p></article>`;
  }).join("");
}

function eventStartDate(event) {
  if (!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(event.time || "")) return event.date;
  const local = `${event.date}T${event.time.length === 5 ? `${event.time}:00` : event.time}`;
  // The feed stores venue-local wall times, not UTC. Check both London offsets
  // against the actual timezone rules, including the spring clock-change gap.
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  for (const offset of ["+00:00", "+01:00"]) {
    const candidate = `${local}${offset}`;
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(p => [p.type, p.value]));
    if (`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}` === local) return candidate;
  }
  return event.date;
}
function eventSchemas(upcoming, venueUrl, pageUrl) {
  const venue = venueSchema(venueUrl);
  return upcoming.map(event => {
    let ticketUrl;
    try {
      const url = new URL(event.ticketUrl);
      if (["https:", "http:"].includes(url.protocol)) ticketUrl = url.href;
    } catch { /* Missing or invalid ticket links are not public URLs. */ }
    return {
      "@context": "https://schema.org", "@type": "Event",
      name: event.title, description: plain(event.description),
      startDate: eventStartDate(event),
      location: { "@type": "Place", name: venue.name, url: venue.url, address: venue.address },
      url: ticketUrl || pageUrl,
    };
  });
}

// Only existing public, read-only endpoints are used. Never forward visitor
// cookies or authorisation headers, or use a visitor-controlled API origin.
async function loadContent(route, base, fetchPublic) {
  let content = "";
  let structuredEvents = [];
  let unavailable = false;
  const read = async (endpoint) => {
    try {
      const data = await fetchPublic(endpoint);
      if (endpoint === "/api/opening-hours" ? !Array.isArray(data?.days) : !Array.isArray(data)) throw new Error("Invalid public content");
      return data;
    }
    catch (err) { console.error(`[public-content] ${endpoint} unavailable: ${err.message}`); unavailable = true; return null; }
  };
  if (["/", "/contact", "/about"].includes(route)) {
    const schedule = await read("/api/opening-hours");
    content = (route !== "/contact" ? facilities(base) : "") + contact() + hours(schedule);
    if (route === "/") content += `<section><h2>Make more of your visits</h2><p><a href="${esc(base)}/membership">Compare public membership prices, terms and plan benefits</a>. Read about the club before downloading; use The 147 app for table bookings and food and drink orders.</p></section>`;
  } else if (route === "/order") {
    const categories = await read("/api/menu");
    content = categories ? menu(categories) : "<p>The menu is temporarily unavailable. Please contact the venue for current dishes and prices.</p>";
    if (categories && !categories.length) content = "<p>No menu items are currently available. Please check with the venue.</p>";
    content += "<p>Prices are in pounds sterling. Availability can change. Ask staff about allergies before ordering. Use The 147 app to place an order at the venue.</p>";
  } else if (route === "/events") {
    const listed = await read("/api/events");
    const upcoming = listed ? upcomingEvents(listed) : [];
    content = listed ? renderEvents(upcoming) : "<p>The events programme is temporarily unavailable. Please contact the venue for upcoming dates.</p>";
    structuredEvents = eventSchemas(upcoming, `${base}/`, `${base}/events`);
    content += "<p>Use The 147 app for event booking and ticket options.</p>";
  } else if (route === "/book") {
    content = `<section><h2>Choose your game</h2><p>Book a full-size snooker table or a pool table at The 147, Stadium Mills, Bradford. Pool is £1 per game, not per hour.</p><p><a href="${esc(base)}/widget/booking">Check availability and book a table online</a>, or use The 147 app. <a href="${esc(base)}/contact">Check venue opening hours and contact details</a> before your visit.</p></section>`;
  }
  return { content, unavailable, structuredEvents };
}
function venueSchema(url) {
  const { telephone, email, ...address } = VENUE;
  return { "@context": "https://schema.org", "@type": "SportsActivityLocation", name: "The 147 Bradford", description: "Snooker, pool, and dining venue in Bradford, UK.", url, telephone, email, address: { "@type": "PostalAddress", ...address } };
}
module.exports = { VENUE, APPLE_STORE, GOOGLE_STORE, esc, jsonLd, navigation, publicHeader, publicFooter, relatedPages, loadContent, venueSchema, events, menu };
