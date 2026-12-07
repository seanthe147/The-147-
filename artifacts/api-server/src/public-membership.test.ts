import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { MembershipPlan } from "@workspace/db";
import { publicMembershipPlans, renderPublicMembershipPlans, membershipPlanJson } from "./public-membership";

function plan(overrides: Partial<MembershipPlan> = {}): MembershipPlan {
  return { id: 1, name: "Pink", tier: "pink", active: true, hideFromSignup: false, priceMonthly: 299, priceAnnual: 2000, sortOrder: 1, ...overrides } as MembershipPlan;
}
test("HTML and signup catalogue share active public plans and canonical benefits", () => {
  const plans = publicMembershipPlans([
    plan(), plan({id:2,name:"Inactive",active:false}),
    plan({id:3,name:"Invitation",hideFromSignup:true}),
    plan({id:4,name:"VIP",tier:"vip"}), plan({id:5,name:"Staff",tier:"staff"}),
    plan({id:6,name:"Platinum",tier:"platinum",priceMonthly:699,priceAnnual:6500,foodDrinkDiscount:10}),
  ]);
  assert.equal(plans.length,2);
  const html = renderPublicMembershipPlans(plans);
  for (const text of ["Pink","Platinum","£2.99","£20.00","£6.99","£65.00","every 30 days","per month","per year","12-month minimum term","No sign-in fees","Annual option includes 10% off snooker hourly rate"]) assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/Inactive|Invitation|VIP|Staff/);
  for (const p of plans) for (const b of p.benefits) assert.ok(html.includes(b.replace(/&/g,"&amp;")));
});
test("unavailable billing frequencies are not invented; names and hydration are escaped", () => {
  const plans = publicMembershipPlans([plan({name:'Blue </script><img src=x>',tier:"blue",priceAnnual:null,priceMonthly:399})]);
  const html = renderPublicMembershipPlans(plans);
  assert.match(html,/£3\.99/); assert.doesNotMatch(html,/per year|<img/);
  assert.doesNotMatch(membershipPlanJson(plans),/<\/script>/);
  assert.deepEqual(JSON.parse(membershipPlanJson(plans)),plans);
  assert.match(renderPublicMembershipPlans([]),/No public membership plans/);
});
test("template progressively enhances an initially visible catalogue", () => {
  const template = readFileSync("src/templates/membership-page.html","utf8");
  assert.match(template,/\{\{PUBLIC_PLANS_HTML\}\}/);
  assert.match(template,/<noscript>/);
  assert.match(template,/id="billingToggle" hidden/);
  assert.match(template,/\.fadein\{opacity:1/);
  assert.match(template,/let allPlans = JSON.parse/);
  assert.match(template,/billingToggle'\).hidden=false/);
});
