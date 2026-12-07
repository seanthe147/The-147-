// Canonical, indexable HTML pages only. Keep tools, checkout and previews out.
// Policy route registration and sitemap discovery share this list.
export const PUBLIC_POLICY_PAGES = [
  { path: "/privacy-policy", template: "privacy-policy.html", dateKey: "privacyPolicy", dateToken: "{{PRIVACY_POLICY_DATE}}" },
  { path: "/terms", template: "terms-of-service.html" },
  { path: "/gdpr-rights", template: "gdpr-rights.html", dateKey: "gdprRights", dateToken: "{{GDPR_RIGHTS_DATE}}" },
  { path: "/cookie-policy", template: "cookie-policy.html", dateKey: "cookiePolicy", dateToken: "{{COOKIE_POLICY_DATE}}" },
  { path: "/cancellation-policy", template: "cancellation-policy.html", dateKey: "cancellationPolicy", dateToken: "{{CANCELLATION_POLICY_DATE}}" },
] as const;

export const PUBLIC_INDEXABLE_PAGES = [
  { path: "/membership", priority: "0.9" },
  ...PUBLIC_POLICY_PAGES.map(page => ({ path: page.path, priority: "0.3" })),
];

export function publicSitemap(origin: string): string {
  const escapeXml = (value: string) => value.replace(/[&<>"']/g, char =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!);
  // No lastmod: request/deploy times are not content modification dates.
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    PUBLIC_INDEXABLE_PAGES.map(page =>
      `  <url><loc>${escapeXml(origin.replace(/\/+$/, "") + page.path)}</loc><priority>${page.priority}</priority></url>\n`
    ).join("") +
    `</urlset>\n`;
}
