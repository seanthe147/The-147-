import { getPlanBenefits, getPlanBenefitTexts, type MembershipPlan } from "@workspace/db/schema";
import { minimumTermMonths } from "./membership-billing-policy";

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (pence: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);

// Both the HTML and public signup catalogue use this projection. The storage
// query is active-only; filter again so callers cannot accidentally leak a plan.
export function publicMembershipPlans(plans: MembershipPlan[]) {
  return plans.filter(p => p.active && !p.hideFromSignup && p.tier !== "vip" && p.tier !== "staff").map(p => ({
    ...p,
    minimumTermMonths: minimumTermMonths(p),
    monthlyIntervalDays: p.tier === "blue" || p.tier === "pink" ? 30 : null,
    benefits: getPlanBenefitTexts(p),
    benefitsDetailed: getPlanBenefits(p),
  })).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function renderPublicMembershipPlans(plans: ReturnType<typeof publicMembershipPlans>) {
  if (!plans.length) return '<p>No public membership plans are currently available. Please contact the venue.</p>';
  return plans.map(p => {
    const prices = [];
    if (p.priceMonthly != null) prices.push(`<p><strong>${money(p.priceMonthly)}</strong> ${p.monthlyIntervalDays === 30 ? "every 30 days" : "per month"}, renewed automatically until cancelled.</p>`);
    if (p.priceAnnual != null) prices.push(`<p><strong>${money(p.priceAnnual)}</strong> per year, paid annually and renewed automatically until cancelled.</p>`);
    if (p.priceMonthly != null && p.priceAnnual != null) {
      const yearCost = p.monthlyIntervalDays === 30 ? Math.round(p.priceMonthly * 365 / 30) : p.priceMonthly * 12;
      if (yearCost > p.priceAnnual) prices.push(`<p>Annual billing saves ${money(yearCost - p.priceAnnual)} compared with ${p.monthlyIntervalDays === 30 ? "a year of 30-day payments" : "12 monthly payments"}.</p>`);
    }
    return `<article class="plan-card" aria-label="${esc(p.name)} membership">
      <div class="plan-main"><h2 class="plan-name">${esc(p.name)}</h2>
      <div class="price-plate">${prices.join("") || "<p>Contact the venue for pricing.</p>"}</div>
      <p class="plan-term">${p.minimumTermMonths > 0 ? `${p.minimumTermMonths}-month minimum term.${p.priceMonthly != null ? " Monthly billing continues after the minimum term until cancelled." : ""}` : "No minimum term."}</p>
      <p>Read the <a href="/terms">membership terms and cancellation conditions</a> before joining.</p></div>
      <div class="plan-side"><h3 class="plan-side-title">What you get</h3><ul class="plan-features">${p.benefits.map(b => `<li>${esc(b)}</li>`).join("")}</ul></div>
    </article>`;
  }).join("");
}

export function membershipPlanJson(plans: ReturnType<typeof publicMembershipPlans>) {
  return JSON.stringify(plans).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
