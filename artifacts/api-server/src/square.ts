import { accumulateStockOrder } from "./stock-sales";
import { createHash } from "node:crypto";
import { createLimiter, mapConcurrent } from "./concurrency";
import { logger } from "./lib/logger";

const SQUARE_BASE_URL = process.env.SQUARE_ENVIRONMENT === "production"
  ? "https://connect.squareup.com"
  : "https://connect.squareupsandbox.com";
const SUBSCRIPTION_ACTIONS_API_VERSION = "2026-09-16";
// Current documented TerminalCheckout order/customer association. Applied only
// to the new customer-linked flow, not unrelated callers' API versions.
const CUSTOMER_TERMINAL_API_VERSION = "2026-11-18";

// SQUARE_LOC_ID takes precedence over SQUARE_LOCATION_ID (which may be set to wrong value)
function getLocationId(): string {
  const loc = process.env.SQUARE_LOC_ID || process.env.SQUARE_LOCATION_ID;
  if (!loc) throw new Error("SQUARE_LOCATION_ID not configured");
  return loc;
}

function getHeaders(apiVersion = "2024-01-18"): Record<string, string> {
  const token = process.env.SQUARE_ACCESS_TOKEN;
  if (!token) throw new Error("SQUARE_ACCESS_TOKEN not configured");
  return {
    "Authorization": `Bearer ${token}`,
    "Content-Type": "application/json",
    "Square-Version": apiVersion,
  };
}

async function squareRequest(method: string, path: string, body?: unknown, apiVersion?: string): Promise<any> {
  const started = Date.now();
  const url = `${SQUARE_BASE_URL}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  const options: RequestInit = { method, headers: getHeaders(apiVersion), signal: controller.signal };
  if (body) options.body = JSON.stringify(body);

  let response: Response;
  try {
    response = await fetch(url, options);
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === "AbortError") throw new SquareError("Square API request timed out (15 s)", "TIMEOUT", 504);
    throw err;
  } finally {
    logger.debug({ method, resource: path.split("/")[2]?.split("?")[0],
      responseHeadersMs: Date.now() - started }, "Square request timing");
  }
  clearTimeout(timer);
  const data: any = await response.json();

  if (!response.ok) {
    const errorDetail = data.errors?.[0]?.detail || "Square API error";
    const errorCode = data.errors?.[0]?.code || "UNKNOWN";
    throw new SquareError(errorDetail, errorCode, response.status);
  }

  return data;
}

export class SquareError extends Error {
  code: string;
  statusCode: number;
  constructor(message: string, code: string, statusCode: number) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function getSquareInvoice(id: string) {
  return (await squareRequest("GET", `/v2/invoices/${encodeURIComponent(id)}`)).invoice;
}

export async function getSquareBillingFrequency(variationId: string): Promise<"monthly" | "annual"> {
  const data = await squareRequest("GET", `/v2/catalog/object/${encodeURIComponent(variationId)}`);
  const cadence = data.object?.subscription_plan_variation_data?.phases?.[0]?.cadence;
  if (cadence === "MONTHLY" || cadence === "THIRTY_DAYS") return "monthly";
  if (cadence === "ANNUAL") return "annual";
  throw new Error("Unsupported Square membership billing frequency");
}

export async function listMembershipPosCatalog() {
  const items: any[] = [];
  let cursor: string | undefined;
  do {
    const data = await squareRequest("GET", "/v2/catalog/list?types=ITEM" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
    for (const item of data.objects ?? []) {
      if (item.is_deleted) continue;
      for (const variant of item.item_data?.variations ?? []) {
        if (variant.is_deleted) continue;
        items.push({
          variationId: variant.id, itemName: item.item_data.name,
          variationName: variant.item_variation_data?.name ?? "",
          pricePence: variant.item_variation_data?.price_money?.amount ?? null,
          currency: variant.item_variation_data?.price_money?.currency ?? null,
        });
      }
    }
    cursor = data.cursor;
  } while (cursor);
  return items;
}

export function toE164(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("44")) return `+${digits}`;
  if (digits.startsWith("0")) return `+44${digits.slice(1)}`;
  if (digits.length === 10 || digits.length === 11) return `+44${digits}`;
  return `+${digits}`;
}

let loyaltyProgramCache: { data: any; expiry: number } | undefined;
let loyaltyProgramPending: Promise<any> | undefined;
let loyaltyProgramGeneration = 0;

export function invalidateLoyaltyProgramCache() {
  loyaltyProgramGeneration++;
  loyaltyProgramCache = undefined;
  loyaltyProgramPending = undefined;
}

// Preserve the existing invalidation API used by catalog webhooks and tests.
export const invalidateLoyaltyProgram = invalidateLoyaltyProgramCache;

export async function getLoyaltyProgram() {
  if (loyaltyProgramCache && Date.now() < loyaltyProgramCache.expiry) return loyaltyProgramCache.data;
  if (loyaltyProgramPending) return loyaltyProgramPending;
  const generation = loyaltyProgramGeneration;
  const pending = squareRequest("GET", "/v2/loyalty/programs").then(data => {
    const program = data.programs?.[0] || data.program || null;
    if (generation === loyaltyProgramGeneration) {
      loyaltyProgramCache = { data: program, expiry: Date.now() + 60_000 };
    }
    return program;
  }).finally(() => {
    if (loyaltyProgramPending === pending) loyaltyProgramPending = undefined;
  });
  loyaltyProgramPending = pending;
  return pending;
}

export async function searchLoyaltyAccount(phone: string) {
  const e164Phone = toE164(phone);
  const data = await squareRequest("POST", "/v2/loyalty/accounts/search", {
    query: {
      mappings: [{ phone_number: e164Phone }],
    },
  });
  return data.loyalty_accounts?.[0] || null;
}

/** Find a Square customer record by exact email address. */
export async function searchSquareCustomerByEmail(email: string) {
  const data = await squareRequest("POST", "/v2/customers/search", {
    query: {
      filter: {
        email_address: { exact: email },
      },
    },
  });
  return data.customers?.[0] || null;
}

/** Find a loyalty account linked to a Square customer ID. */
export async function searchLoyaltyAccountByCustomerId(squareCustomerId: string) {
  const data = await squareRequest("POST", "/v2/loyalty/accounts/search", {
    query: {
      customer_ids: [squareCustomerId],
    },
  });
  return data.loyalty_accounts?.[0] || null;
}

export async function createLoyaltyAccount(phone: string, programId: string) {
  const e164Phone = toE164(phone);
  const data = await squareRequest("POST", "/v2/loyalty/accounts", {
    loyalty_account: {
      program_id: programId,
      mapping: { phone_number: e164Phone },
    },
    idempotency_key: `create-${e164Phone}-${Date.now()}`,
  });
  return data.loyalty_account;
}

export async function getLoyaltyAccount(accountId: string) {
  const data = await squareRequest("GET", `/v2/loyalty/accounts/${accountId}`);
  return data.loyalty_account;
}

export async function accumulateLoyaltyPoints(accountId: string, points: number, idempotencyKey: string) {
  const locationId = getLocationId();

  const data = await squareRequest("POST", `/v2/loyalty/accounts/${accountId}/accumulate`, {
    accumulate_points: { points },
    location_id: locationId,
    idempotency_key: idempotencyKey,
  });
  return data.event;
}

/**
 * Accumulate loyalty points for a completed Square order.
 * Passes the order_id so Square applies the programme's own spend rules
 * automatically — no hard-coding of points-per-pound needed.
 */
export async function accumulateLoyaltyPointsForOrder(accountId: string, orderId: string, idempotencyKey: string) {
  const locationId = getLocationId();
  const data = await squareRequest("POST", `/v2/loyalty/accounts/${accountId}/accumulate`, {
    accumulate_points: { order_id: orderId },
    location_id: locationId,
    idempotency_key: idempotencyKey,
  });
  return data.event;
}

export async function adjustLoyaltyPoints(accountId: string, points: number, reason: string, idempotencyKey: string) {
  const data = await squareRequest("POST", `/v2/loyalty/accounts/${accountId}/adjust`, {
    adjust_points: { points, reason },
    idempotency_key: idempotencyKey,
  });
  return data.event;
}

export async function redeemLoyaltyReward(accountId: string, rewardTierId: string, idempotencyKey: string) {
  const locationId = getLocationId();

  const data = await squareRequest("POST", "/v2/loyalty/rewards", {
    reward: {
      loyalty_account_id: accountId,
      reward_tier_id: rewardTierId,
    },
    idempotency_key: idempotencyKey,
  });
  return data.reward;
}

export async function deleteLoyaltyReward(rewardId: string) {
  await squareRequest("DELETE", `/v2/loyalty/rewards/${rewardId}`);
}

// ── Loyalty Reward Tiers ─────────────────────────────────────────────────────
// Returns the reward tiers configured in Square Dashboard (read-only via API).
// Used by the prize modal dropdown so managers can pick an existing tier.
export async function getLoyaltyProgramRewardTiers(): Promise<Array<{
  id: string;
  name: string;
  points: number;
  discountType: "FIXED_PERCENTAGE" | "FIXED_AMOUNT" | null;
  discountValue: number | null;
}>> {
  const program = await getLoyaltyProgram();
  if (!program?.reward_tiers) return [];
  return (program.reward_tiers as any[]).map((t) => ({
    id: t.id as string,
    name: t.name as string,
    points: (t.points as number) ?? 0,
    discountType: (t.definition?.discount_type as "FIXED_PERCENTAGE" | "FIXED_AMOUNT" | null) ?? null,
    // FIXED_PERCENTAGE: percentage_discount is a string like "10"
    // FIXED_AMOUNT: fixed_discount_money.amount is pence
    discountValue:
      t.definition?.discount_type === "FIXED_PERCENTAGE"
        ? parseInt(t.definition.percentage_discount ?? "0", 10)
        : t.definition?.fixed_discount_money?.amount ?? null,
  }));
}

// Issues a Square digital gift card to a customer as a game prize.
// Steps: 1) create DIGITAL gift card (PENDING) → 2) ACTIVATE with prize amount
// → 3) link to customer's Square account (so it appears on their profile at the till).
// Returns the gift card account number (GAN) the customer presents at checkout.
export async function issueGiftCardPrize(
  squareCustomerId: string | null,
  amountPence: number,
  idempotencyKey: string,
): Promise<string | null> {
  const locationId = getLocationId();

  // Step 1 — create the digital gift card (starts in PENDING state)
  const createData = await squareRequest("POST", "/v2/gift-cards", {
    idempotency_key: `${idempotencyKey}-create`,
    location_id: locationId,
    gift_card: { type: "DIGITAL" },
  });
  const giftCard = createData.gift_card as { id: string; gan: string } | null;
  if (!giftCard?.id || !giftCard?.gan) {
    throw new Error("Square gift card creation returned no card");
  }

  // Step 2 — activate the gift card with the prize amount
  await squareRequest("POST", "/v2/gift-cards/activities", {
    idempotency_key: `${idempotencyKey}-activate`,
    gift_card_activity: {
      type: "ACTIVATE",
      location_id: locationId,
      gift_card_id: giftCard.id,
      activate_activity_details: {
        amount_money: { amount: amountPence, currency: "GBP" },
      },
    },
  });

  // Step 3 — link to customer's Square account (best-effort, won't fail the prize if this errors)
  if (squareCustomerId) {
    try {
      await squareRequest("POST", `/v2/gift-cards/${giftCard.id}/link-customer`, {
        customer_id: squareCustomerId,
      });
    } catch (err: any) {
      console.warn(`[GiftCard] Could not link gift card to Square customer ${squareCustomerId}:`, err.message);
    }
  }

  return giftCard.gan;
}

// Issues a loyalty reward to a customer as a FREE game prize.
// Because Square's CreateLoyaltyReward deducts points from the account, we first
// add exactly `tierPoints` to the customer's balance (so the net change is zero),
// then immediately create the reward (which spends those same points).
// Result: customer's existing point balance is unchanged, but they have an ISSUED
// reward sitting in their Square account ready to use at the till.
export async function issueFreeGameReward(
  accountId: string,
  rewardTierId: string,
  tierPoints: number,
  idempotencyKey: string,
): Promise<{ id: string } | null> {
  // Step 1 — gift the exact number of points needed to cover the reward cost
  await adjustLoyaltyPoints(
    accountId,
    tierPoints,
    "Scratch card game prize",
    `${idempotencyKey}-pts`,
  );
  // Step 2 — create the ISSUED reward (deducts the gifted points)
  const data = await squareRequest("POST", "/v2/loyalty/rewards", {
    reward: {
      loyalty_account_id: accountId,
      reward_tier_id: rewardTierId,
    },
    idempotency_key: idempotencyKey,
  });
  return data.reward as { id: string } | null;
}

// DEPRECATED — createLoyaltyRewardTier / deleteLoyaltyRewardTier are kept for
// reference only. Square does not support creating reward tiers via API (only via
// Square Dashboard). These functions always return NOT_FOUND and are no longer
// called by the prize-save routes.
export async function createLoyaltyRewardTier(
  programId: string,
  name: string,
  discountType: "FIXED_PERCENTAGE" | "FIXED_AMOUNT",
  discountValue: number,
): Promise<{ id: string; name: string }> {
  const definition: Record<string, any> = {
    discount_type: discountType,
    scope: { scope_type: "ORDER" },
  };
  if (discountType === "FIXED_PERCENTAGE") {
    definition.percentage_discount = String(discountValue);
  } else {
    definition.fixed_discount_money = { amount: discountValue, currency: "GBP" };
  }
  const data = await squareRequest(
    "POST",
    `/v2/loyalty/programs/${programId}/reward-tiers`,
    {
      idempotency_key: `create-tier-${programId}-${name.replace(/\s+/g, "-").toLowerCase()}-${Date.now()}`,
      reward_tier: { name, definition },
    },
  );
  invalidateLoyaltyProgramCache();
  return data.reward_tier as { id: string; name: string };
}

// Deletes a reward tier from the loyalty programme. Called when the definition
// changes on edit so a fresh tier is created with the updated discount.
export async function deleteLoyaltyRewardTier(programId: string, tierId: string): Promise<void> {
  try {
    await squareRequest("DELETE", `/v2/loyalty/programs/${programId}/reward-tiers/${tierId}`);
    invalidateLoyaltyProgramCache();
  } catch (err: any) {
    console.warn(`[LOYALTY] Could not delete reward tier ${tierId}:`, err?.message);
  }
}

// Mark an ISSUED reward as REDEEMED at this location.
// Square's /redeem endpoint accepts idempotency_key + location_id only —
// order_id is NOT a recognised field on this endpoint and causes a 400.
// The discount is applied to the Square order separately (before this call)
// via updateOrderWithLoyaltyDiscount; this call only marks the reward as
// consumed so it cannot be double-redeemed at the till.
export async function redeemIssuedLoyaltyReward(rewardId: string, orderId: string): Promise<void> {
  try {
    await squareRequest("POST", `/v2/loyalty/rewards/${rewardId}/redeem`, {
      idempotency_key: `redeem-issued-${rewardId}-${orderId}`,
      location_id: getLocationId(),
    });
  } catch (err: any) {
    // Log but don't throw — a failed redemption marking is recoverable by
    // staff; we must not fail the entire checkout for this.
    console.error(`[LOYALTY] Failed to mark reward ${rewardId} redeemed:`, err?.message);
  }
}

// Apply a fixed-amount loyalty reward discount directly to a Square order.
// This must be called BEFORE taking payment so the Square order total matches
// the amount the client is about to charge. Without this, Square rejects the
// payment with an order-total mismatch (e.g. customer pays 31p for a 531p
// order because the loyalty discount was never stamped on Square's side).
// Returns the Square-confirmed new order total in pence.
export async function updateOrderWithLoyaltyDiscount(
  orderId: string,
  orderVersion: number,
  existingDiscounts: any[],
  discountAmountPence: number,
): Promise<number> {
  const locationId = getLocationId();
  const loyaltyDiscount = {
    uid: "LOYALTY-REWARD",
    name: "Loyalty Reward",
    type: "FIXED_AMOUNT",
    amount_money: { amount: discountAmountPence, currency: "GBP" },
    scope: "ORDER",
  };
  const data = await squareRequest("PUT", `/v2/orders/${orderId}`, {
    idempotency_key: `loyalty-disc-${orderId}`,
    order: {
      version: orderVersion,
      location_id: locationId,
      // Include ALL existing discounts (e.g. member discount) plus the new
      // loyalty discount. Square merges on uid so existing ones are preserved.
      discounts: [...existingDiscounts, loyaltyDiscount],
    },
  });
  // Use Square's confirmed total, not our locally-computed value.
  return Number(
    data.order?.total_money?.amount ??
    data.order?.net_amounts?.total_money?.amount ??
    0,
  );
}

export async function searchLoyaltyEvents(accountId: string, limit = 10): Promise<any[]> {
  try {
    const data = await squareRequest("POST", "/v2/loyalty/events/search", {
      query: {
        filter: {
          loyalty_account_filter: { loyalty_account_id: accountId },
        },
      },
      limit,
    });
    return data.events || [];
  } catch {
    return [];
  }
}

export async function searchIssuedRewards(accountId: string): Promise<any[]> {
  try {
    const data = await squareRequest("POST", "/v2/loyalty/rewards/search", {
      query: {
        loyalty_account_id: accountId,
        status: "ISSUED",
      },
    });
    return data.rewards || [];
  } catch {
    return [];
  }
}

/**
 * Given an ISSUED loyalty reward ID, return the discount it represents in
 * pence.  Fetches the reward's tier from the loyalty programme definition and
 * supports both FIXED_AMOUNT and FIXED_PERCENTAGE discount types.
 *
 * @param rewardId       Square loyalty reward ID
 * @param orderTotalPence  Current order total (used for % discounts)
 * @returns  Discount amount in pence, or 0 if it cannot be determined
 */
export async function getIssuedRewardDiscountPence(
  rewardId: string,
  orderTotalPence: number,
): Promise<number> {
  try {
    const rewardData = await squareRequest("GET", `/v2/loyalty/rewards/${rewardId}`);
    const tierId: string | undefined = rewardData?.reward?.reward_tier_id;
    if (!tierId) return 0;

    const program = await getLoyaltyProgram();
    const tier = (program?.reward_tiers ?? []).find((t: any) => t.id === tierId);
    const def = tier?.definition;
    if (!def) return 0;

    if (def.discount_type === "FIXED_AMOUNT" && def.fixed_discount_money?.amount) {
      return Number(def.fixed_discount_money.amount);
    }
    if (def.discount_type === "FIXED_PERCENTAGE" && def.percentage_discount) {
      return Math.round(orderTotalPence * Number(def.percentage_discount) / 100);
    }
    return 0;
  } catch (err: any) {
    console.error(`[LOYALTY] Could not determine discount for reward ${rewardId}:`, err?.message);
    return 0;
  }
}

// ── Orders (used by Live Tables / POS sync) ─────────────────────────────────
// Returns OPEN orders at the configured location. Square's Orders search API
// requires a state filter; we ask for OPEN explicitly so completed/cancelled
// orders aren't counted as in-use tables.
export async function searchOpenOrders(): Promise<any[]> {
  const locationId = getLocationId();
  const data = await squareRequest("POST", "/v2/orders/search", {
    location_ids: [locationId],
    query: {
      filter: { state_filter: { states: ["OPEN"] } },
      sort: { sort_field: "CREATED_AT", sort_order: "DESC" },
    },
    limit: 200,
  });
  return data.orders || [];
}

export async function getOrder(orderId: string): Promise<any | null> {
  try {
    const data = await squareRequest("GET", `/v2/orders/${orderId}`);
    return data.order || null;
  } catch (err) {
    if (err instanceof SquareError && err.statusCode === 404) return null;
    throw err;
  }
}

// Cancels (voids) an Open Ticket in Square POS by transitioning its state
// to CANCELED. Used when staff cancel a kiosk order that the customer never
// paid for — without this, the ticket lingers in the Square POS Open
// Tickets list forever and clutters staff's view.
//
// Square requires the current order version on PUT to prevent concurrent
// modification, so we GET first to read it. Errors are swallowed and
// logged because the local DB cancel is the source of truth — a Square
// failure shouldn't block the staff action.
export async function cancelSquareOrder(orderId: string): Promise<boolean> {
  try {
    const order = await getOrder(orderId);
    if (!order) return false;
    if (order.state === "CANCELED" || order.state === "COMPLETED") return true;
    await squareRequest("PUT", `/v2/orders/${orderId}`, {
      order: { version: order.version, state: "CANCELED", location_id: order.location_id },
    });
    return true;
  } catch (err: any) {
    console.error(`[SQUARE] cancelSquareOrder(${orderId}) failed:`, err?.message || err);
    return false;
  }
}

// Mark a fully-discounted (£0 total) Square order as COMPLETED so it flows
// through to Square KDS exactly like a paid order would. Square rejects
// payment requests with amount=0, so we transition state directly via PUT
// instead of attaching a tender.
//
// Follows the same GET-then-PUT pattern as cancelSquareOrder. Non-throwing:
// a Square failure here is logged but must not block the customer response —
// the app DB already reflects "paid" by the time this is called.
export async function completeSquareOrderAsFree(orderId: string): Promise<boolean> {
  try {
    const order = await getOrder(orderId);
    if (!order) return false;
    if (order.state === "COMPLETED" || order.state === "CANCELED") return true;
    await squareRequest("PUT", `/v2/orders/${orderId}`, {
      order: { version: order.version, state: "COMPLETED", location_id: order.location_id },
    });
    console.log(`[SQUARE] completeSquareOrderAsFree: order ${orderId} → COMPLETED`);
    return true;
  } catch (err: any) {
    console.error(`[SQUARE] completeSquareOrderAsFree(${orderId}) failed:`, err?.message || err);
    return false;
  }
}

export async function getPayment(paymentId: string): Promise<any | null> {
  try {
    const data = await squareRequest("GET", `/v2/payments/${paymentId}`);
    return data.payment || null;
  } catch (err) {
    if (err instanceof SquareError && err.statusCode === 404) return null;
    throw err;
  }
}

export function isConfigured(): boolean {
  return !!(process.env.SQUARE_ACCESS_TOKEN && (process.env.SQUARE_LOC_ID || process.env.SQUARE_LOCATION_ID));
}

// ── Web Payments SDK helpers (for staff card-not-present / MOTO payments) ─────
// The Web Payments SDK needs the public Application ID + Location ID + environment.
// These are safe to expose to the browser (unlike SQUARE_ACCESS_TOKEN).
export function getApplicationId(): string | null {
  return process.env.SQUARE_APPLICATION_ID || null;
}

export function getEnvironment(): "production" | "sandbox" {
  return process.env.SQUARE_ENVIRONMENT === "production" ? "production" : "sandbox";
}

export function getPublicLocationId(): string | null {
  return process.env.SQUARE_LOC_ID || process.env.SQUARE_LOCATION_ID || null;
}

export function isWebPaymentsConfigured(): boolean {
  return !!(getApplicationId() && getPublicLocationId() && process.env.SQUARE_ACCESS_TOKEN);
}

// Charge a card token from the Web Payments SDK. For UK MOTO, the merchant must
// have MOTO enabled on their Square account — the lower MOTO rate is then applied
// automatically by Square based on entry method (no API flag required).
export async function createCardPayment(opts: {
  sourceId: string;
  amountPence: number;
  idempotencyKey: string;
  note?: string;
  referenceId?: string;
  buyerEmail?: string | null;
  verificationToken?: string | null;
  orderId?: string | null;
}): Promise<{ id: string; status: string; receipt_url?: string; card_details?: any }> {
  const body: any = {
    idempotency_key: opts.idempotencyKey,
    source_id: opts.sourceId,
    amount_money: { amount: opts.amountPence, currency: "GBP" },
    location_id: getLocationId(),
    autocomplete: true,
  };
  if (opts.note) body.note = opts.note.slice(0, 500);
  if (opts.referenceId) body.reference_id = opts.referenceId.slice(0, 40);
  if (opts.buyerEmail) body.buyer_email_address = opts.buyerEmail;
  if (opts.verificationToken) body.verification_token = opts.verificationToken;
  if (opts.orderId) body.order_id = opts.orderId;
  const data = await squareRequest("POST", "/v2/payments", body);
  return data.payment;
}

// Double-charge guard: check whether a Square order already has a completed
// payment attached (payments appear as tenders on the order once processed).
// Used by the pay routes both BEFORE charging (retry after the app never heard
// the first success) and AFTER an ambiguous failure (timeout / network drop /
// Square 5xx) to find out whether the charge actually went through.
// Only tenders carrying a real `payment_id` are considered, and the payment
// itself is fetched and verified (successful terminal status, same order,
// exact amount) before it is trusted — a cash/partial/failed tender must
// never cause a pending app order to be marked paid.
export async function findExistingPaymentForOrder(
  squareOrderId: string,
  expectedAmountPence: number,
): Promise<{ id: string; status: string } | null> {
  const order = await getOrder(squareOrderId);
  const tenders: any[] = order?.tenders ?? [];
  for (const t of tenders) {
    const paymentId: string | undefined = t?.payment_id;
    if (!paymentId) continue;
    try {
      const data = await squareRequest("GET", `/v2/payments/${paymentId}`);
      const p = data?.payment;
      if (!p) continue;
      const isSuccess = p.status === "COMPLETED" || p.status === "APPROVED";
      const sameOrder = p.order_id === squareOrderId;
      const sameAmount = Number(p.amount_money?.amount ?? -1) === expectedAmountPence;
      if (isSuccess && sameOrder && sameAmount) {
        return { id: p.id as string, status: p.status as string };
      }
    } catch (err) {
      if (err instanceof SquareError && err.statusCode === 404) continue;
      throw err; // caller decides how to handle an unverifiable state
    }
  }
  return null;
}

// A payment error is "ambiguous" when we cannot know whether Square processed
// the charge: request timeout, network failure, or a Square-side 5xx. Declines
// and validation errors (4xx with a code) are definitive — the charge did NOT
// happen — and must be surfaced to the customer as before.
export function isAmbiguousPaymentError(err: unknown): boolean {
  if (err instanceof SquareError) {
    return err.code === "TIMEOUT" || err.statusCode >= 500;
  }
  // Non-SquareError = fetch/network failure before a response was parsed.
  return true;
}

// ── Subscription helpers ──────────────────────────────────────────────────────

/** Low-level provider call; application flows must use ensureSquareCustomerIdentity. */
export async function createSquareCustomer(name: string, email: string, phone: string | undefined, birthday: string | null | undefined,
  reservation: { idempotencyKey: string; reference?: string }) {
  const data = await squareRequest("POST", "/v2/customers", {
    given_name: name.split(" ")[0],
    family_name: name.split(" ").slice(1).join(" ") || "",
    email_address: email,
    phone_number: phone ? toE164(phone) : undefined,
    birthday: birthday || undefined,
    idempotency_key: reservation.idempotencyKey,
    reference_id: reservation.reference,
  });
  return data.customer;
}

/** Sparse update: never overwrite names, groups or other customer fields. */
export async function updateSquareCustomerBirthday(customerId: string, birthday: string) {
  await squareRequest("PUT", `/v2/customers/${encodeURIComponent(customerId)}`, { birthday });
}

export async function getSquareCustomer(customerId: string) {
  const result = await squareRequest("GET", `/v2/customers/${encodeURIComponent(customerId)}`);
  return result.customer;
}

export async function searchSquareCustomerReference(reference: string) {
  const matches: any[] = [];
  let cursor: string | undefined;
  do {
    const data = await squareRequest("POST", "/v2/customers/search", {
      query: { filter: { reference_id: { exact: reference } } }, limit: 100, cursor,
    });
    matches.push(...(data.customers ?? []));
    cursor = data.cursor;
  } while (cursor);
  return matches;
}

export async function setSquareCustomerReference(customerId: string, reference: string, version: number) {
  await squareRequest("PUT", `/v2/customers/${encodeURIComponent(customerId)}`, {
    reference_id: reference, version,
  });
}

export async function findSquareCustomerByEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  const data = await squareRequest("POST", "/v2/customers/search", {
    query: { filter: { email_address: { exact: normalized } } },
    limit: 100,
  });
  const matches = (data.customers ?? []).filter((c: any) => c.email_address?.trim().toLowerCase() === normalized);
  if (matches.length > 1) throw new SquareError("Multiple Square customer records use this email. Ask staff to merge them before starting membership billing.", "DUPLICATE_CUSTOMER", 409);
  return matches[0] || null;
}

/** All exact matches, not the first result: QR eligibility must reject ambiguous identity. */
export async function findSquareCustomersForTill(email: string) {
  const normalized = email.trim().toLowerCase();
  const matches = new Map<string, any>();
  let cursor: string | undefined;
  do {
    const result = await squareRequest("POST", "/v2/customers/search", {
      query: { filter: { email_address: { exact: normalized } } }, limit: 100, cursor,
    });
    for (const customer of result.customers ?? []) {
      if (customer.email_address?.trim().toLowerCase() === normalized) matches.set(customer.id, customer);
    }
    cursor = result.cursor;
  } while (cursor);
  return [...matches.values()];
}

/**
 * Disable a card on file (FEATURE_SAVED_CARDS — Forget Card flow). Square
 * doesn't offer hard-delete on the cards endpoint; disabling makes the card
 * unusable for future charges and is what the Square dashboard does too.
 * Errors are swallowed by the caller so a Square outage can never block
 * the local DB from also forgetting the card.
 */
export async function disableSquareCard(cardId: string): Promise<void> {
  await squareRequest("POST", `/v2/cards/${cardId}/disable`, {});
}

/**
 * One-tap charge against a previously-saved card on file (FEATURE_SAVED_CARDS).
 * Square accepts the saved-card id directly as `source_id` on the standard
 * /v2/payments endpoint — no extra "merchant initiated" flag is required for
 * customer-present reorders, which is exactly the flow we want here.
 */
export async function chargeSavedCard(opts: {
  squareCustomerId: string;
  squareCardId: string;
  amountPence: number;
  idempotencyKey: string;
  note?: string;
  referenceId?: string;
  buyerEmail?: string | null;
  orderId?: string | null;
}): Promise<{ id: string; status: string; receipt_url?: string }> {
  const body: any = {
    idempotency_key: opts.idempotencyKey,
    source_id: opts.squareCardId,
    customer_id: opts.squareCustomerId,
    amount_money: { amount: opts.amountPence, currency: "GBP" },
    location_id: getLocationId(),
    autocomplete: true,
  };
  if (opts.note) body.note = opts.note.slice(0, 500);
  if (opts.referenceId) body.reference_id = opts.referenceId.slice(0, 40);
  if (opts.buyerEmail) body.buyer_email_address = opts.buyerEmail;
  if (opts.orderId) body.order_id = opts.orderId;
  const data = await squareRequest("POST", "/v2/payments", body);
  return data.payment;
}

/**
 * Save a tokenised card on file against a Square customer so it can be re-used
 * for recurring billing (memberships). `sourceId` comes from the Web Payments
 * SDK `tokenize()` call. `verificationToken` is the optional 3DS/SCA token from
 * `payments.verifyBuyer({ intent: 'STORE' })` — required for European cards
 * subject to PSD2.
 */
export async function saveCardOnFile(opts: {
  customerId: string;
  sourceId: string;
  verificationToken?: string | null;
  cardholderName?: string | null;
  idempotencyKey?: string;
}) {
  const body: Record<string, unknown> = {
    idempotency_key: opts.idempotencyKey ?? `card-${opts.customerId}-${Date.now()}`,
    source_id: opts.sourceId,
    card: {
      customer_id: opts.customerId,
      ...(opts.cardholderName ? { cardholder_name: opts.cardholderName.slice(0, 96) } : {}),
    },
  };
  if (opts.verificationToken) body.verification_token = opts.verificationToken;
  const data = await squareRequest("POST", "/v2/cards", body);
  return data.card;
}

export async function createSquareSubscription(
  squareCustomerId: string,
  planVariationId: string,
  locationId: string,
  cardId?: string,
  startDate?: string,
  idempotencyKey?: string
) {
  const today = new Date().toISOString().slice(0, 10);
  const body: Record<string, unknown> = {
    idempotency_key: idempotencyKey ?? `sub-${squareCustomerId}-${Date.now()}`,
    location_id: locationId,
    plan_variation_id: planVariationId,
    customer_id: squareCustomerId,
    start_date: startDate || today,
  };
  if (cardId) body.card_id = cardId;
  const data = await squareRequest("POST", "/v2/subscriptions", body);
  return data.subscription;
}

export async function cancelSquareSubscription(subscriptionId: string) {
  const data = await squareRequest("POST", `/v2/subscriptions/${subscriptionId}/cancel`, {});
  return data.subscription;
}

export async function swapSquareSubscriptionPlan(subscriptionId: string, variationId: string) {
  const data = await squareRequest("POST", `/v2/subscriptions/${subscriptionId}/swap-plan`, {
    new_plan_variation_id: variationId,
  });
  return { ...data.subscription, actions: data.actions ?? data.subscription?.actions ?? [] };
}

export async function validateSquareBillingVariation(
  variationId: string,
  frequency: "monthly" | "annual",
  expectedPence: number,
  expectedCadence: "MONTHLY" | "THIRTY_DAYS" | "ANNUAL" = frequency === "annual" ? "ANNUAL" : "MONTHLY",
) {
  const data = await squareRequest("GET", `/v2/catalog/object/${variationId}`);
  const phases = data.object?.subscription_plan_variation_data?.phases;
  if (!Array.isArray(phases) || phases.length !== 1 ||
      phases[0].cadence !== expectedCadence ||
      phases[0].pricing?.type !== "STATIC" ||
      phases[0].pricing?.price_money?.amount !== expectedPence ||
      phases[0].pricing?.price_money?.currency !== "GBP") {
    throw new Error("This plan's Square price or billing schedule does not match the selected membership. Please contact the club.");
  }
}

export async function pauseSquareSubscription(subscriptionId: string) {
  const data = await squareRequest("POST", `/v2/subscriptions/${subscriptionId}/pause`, {
    pause_subscription_until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  });
  return data.subscription;
}

export async function resumeSquareSubscription(subscriptionId: string) {
  const data = await squareRequest("POST", `/v2/subscriptions/${subscriptionId}/resume`, {
    resume_change_timing: "IMMEDIATE",
  });
  return data.subscription;
}

export async function getSquareSubscription(subscriptionId: string) {
  const data = await squareRequest(
    "GET",
    `/v2/subscriptions/${encodeURIComponent(subscriptionId)}?include=actions`,
    undefined,
    SUBSCRIPTION_ACTIONS_API_VERSION,
  );
  return { ...data.subscription, actions: data.actions ?? data.subscription?.actions ?? [] };
}

export async function deleteSquareSubscriptionAction(subscriptionId: string, actionId: string) {
  const data = await squareRequest(
    "DELETE",
    `/v2/subscriptions/${encodeURIComponent(subscriptionId)}/actions/${encodeURIComponent(actionId)}`,
    undefined,
    SUBSCRIPTION_ACTIONS_API_VERSION,
  );
  return { ...data.subscription, actions: data.actions ?? data.subscription?.actions ?? [] };
}

export async function getSquareCard(cardId: string) {
  const data = await squareRequest("GET", `/v2/cards/${encodeURIComponent(cardId)}`);
  return data.card;
}
export async function listSquareSubscriptionsForCustomer(squareCustomerId: string) {
  const data = await squareRequest("POST", "/v2/subscriptions/search", {
    query: { filter: { customer_ids: [squareCustomerId] } },
  });
  return data.subscriptions || [];
}

// List Square payments for a given Square customer (most recent first).
// Used by the leftover-one-time-membership audit to detect customers who
// paid via the now-removed one-time browser fallback.
export async function listSquarePaymentsForCustomer(
  squareCustomerId: string,
  opts: { maxPages?: number; pageSize?: number } = {},
): Promise<any[]> {
  const pageSize = Math.max(1, Math.min(opts.pageSize ?? 100, 100));
  const maxPages = Math.max(1, opts.maxPages ?? 5); // up to 500 most recent payments
  const out: any[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i += 1) {
    const params = new URLSearchParams({
      customer_id: squareCustomerId,
      sort_order: "DESC",
      limit: String(pageSize),
    });
    if (cursor) params.set("cursor", cursor);
    const data = await squareRequest("GET", `/v2/payments?${params.toString()}`);
    const page = (data.payments as any[]) || [];
    out.push(...page);
    cursor = data.cursor as string | undefined;
    if (!cursor || page.length === 0) break;
  }
  return out;
}

export async function getSquareOrder(orderId: string): Promise<any | null> {
  try {
    const data = await squareRequest("GET", `/v2/orders/${orderId}`);
    return data.order ?? null;
  } catch {
    return null;
  }
}

export async function createDepositPaymentLink(opts: {
  amountPence: number;
  description: string;
  referenceId: string;
  redirectUrl: string;
  buyerEmail?: string;
}): Promise<{ url: string; paymentLinkId: string; orderId?: string }> {
  const locationId = getLocationId();

  const body: Record<string, unknown> = {
    idempotency_key: `deposit-${opts.referenceId}-${Date.now()}`,
    quick_pay: {
      name: opts.description,
      price_money: {
        amount: opts.amountPence,
        currency: "GBP",
      },
      location_id: locationId,
    },
    checkout_options: {
      redirect_url: opts.redirectUrl,
    },
    payment_note: opts.referenceId,
  };

  if (opts.buyerEmail) {
    body.pre_populated_data = { buyer_email: opts.buyerEmail };
  }

  const data = await squareRequest("POST", "/v2/online-checkout/payment-links", body);

  const link = data.payment_link;
  return {
    url: link.url,
    paymentLinkId: link.id,
    orderId: (link.order_id as string | undefined) ?? undefined,
  };
}

// ── Customer Groups ───────────────────────────────────────────────────────────

export async function listCustomerGroups(): Promise<Array<{ id: string; name: string }>> {
  const data = await squareRequest("GET", "/v2/customers/groups");
  return data.groups || [];
}

export async function getOrCreateCustomerGroup(name: string): Promise<string> {
  const groups = await listCustomerGroups();
  const existing = groups.find((g: { id: string; name: string }) => g.name === name);
  if (existing) return existing.id;
  const data = await squareRequest("POST", "/v2/customers/groups", {
    idempotency_key: `group-${name.replace(/\s+/g, "-").toLowerCase()}-${Date.now()}`,
    group: { name },
  });
  return data.group.id;
}

export async function addCustomerToGroup(customerId: string, groupId: string): Promise<void> {
  await squareRequest("PUT", `/v2/customers/${customerId}/groups/${groupId}`);
}

export async function removeCustomerFromGroup(customerId: string, groupId: string): Promise<void> {
  await squareRequest("DELETE", `/v2/customers/${customerId}/groups/${groupId}`);
}

export async function getCustomerGroupIds(customerId: string): Promise<string[]> {
  const data = await squareRequest("GET", `/v2/customers/${customerId}`);
  return data.customer?.group_ids || [];
}

/**
 * Return every Square customer that is a member of the given customer group.
 * Used by the one-shot VIP backfill to keep the scan tightly scoped — we
 * only want to (re-)sync customers actually affected by the new mapping,
 * not every app account.
 */
export async function listAllSquareCustomers(): Promise<Array<{ id: string; email_address?: string; given_name?: string; family_name?: string; phone_number?: string; created_at?: string }>> {
  const out: Array<{ id: string; email_address?: string; given_name?: string; family_name?: string; phone_number?: string; created_at?: string }> = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const path = `/v2/customers?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const data = await squareRequest("GET", path);
    const batch = (data.customers as Array<{ id: string; email_address?: string; given_name?: string; family_name?: string; phone_number?: string; created_at?: string }>) || [];
    out.push(...batch);
    cursor = data.cursor;
    if (!cursor) break;
  }
  return out;
}

export async function listCustomersInGroup(groupId: string): Promise<Array<{ id: string; email_address?: string; given_name?: string; family_name?: string; phone_number?: string; created_at?: string }>> {
  const out: Array<{ id: string; email_address?: string; given_name?: string; family_name?: string; phone_number?: string; created_at?: string }> = [];
  let cursor: string | undefined;
  // Cap pagination defensively — the VIP group is expected to hold a handful
  // of people, not thousands.
  for (let page = 0; page < 10; page++) {
    const body: Record<string, unknown> = {
      query: { filter: { group_ids: { all: [groupId] } } },
      limit: 100,
    };
    if (cursor) body.cursor = cursor;
    const data = await squareRequest("POST", "/v2/customers/search", body);
    const batch = (data.customers as Array<{ id: string; email_address?: string; given_name?: string; family_name?: string; phone_number?: string; created_at?: string }>) || [];
    out.push(...batch);
    cursor = data.cursor;
    if (!cursor) break;
  }
  return out;
}

// ── Membership Checkout Link (one-time, used when no plan variation ID set) ───

export async function createMembershipCheckoutLink(opts: {
  planName: string;
  amountPence: number;
  subscriptionId: number;
  redirectUrl: string;
}): Promise<{ url: string; paymentLinkId: string }> {
  const locationId = getLocationId();

  const data = await squareRequest("POST", "/v2/online-checkout/payment-links", {
    idempotency_key: `membership-${opts.subscriptionId}-${Date.now()}`,
    quick_pay: {
      name: `${opts.planName} Membership`,
      price_money: {
        amount: opts.amountPence,
        currency: "GBP",
      },
      location_id: locationId,
    },
    payment_note: `MEMBERSHIP:${opts.subscriptionId}`,
    checkout_options: {
      redirect_url: opts.redirectUrl,
    },
  });

  const link = data.payment_link;
  return { url: link.url, paymentLinkId: link.id };
}

// ── Subscription Checkout Link (recurring billing) ────────────────────────────

export async function createSubscriptionCheckoutLink(opts: {
  planVariationId: string;
  subscriptionId: number;
  buyerEmail?: string;
  redirectUrl: string;
}): Promise<{ url: string; paymentLinkId: string; orderId: string }> {
  const locationId = getLocationId();
  const body: Record<string, unknown> = {
    idempotency_key: createHash("sha256").update(`membership-checkout:${opts.subscriptionId}:${opts.planVariationId}`).digest("hex").slice(0, 40),
    order: {
      location_id: locationId,
      line_items: [
        {
          quantity: "1",
          catalog_object_id: opts.planVariationId,
        },
      ],
    },
    checkout_options: {
      redirect_url: opts.redirectUrl,
      subscription_plan_id: opts.planVariationId,
    },
  };
  if (opts.buyerEmail) {
    body.pre_populated_data = { buyer_email: opts.buyerEmail };
  }

  const data = await squareRequest("POST", "/v2/online-checkout/payment-links", body);
  const link = data.payment_link;
  return { url: link.url, paymentLinkId: link.id, orderId: link.order_id };
}

// ── Square Catalog Subscription Plan Setup ────────────────────────────────────
export async function getMembershipCheckoutLink(id: string) {
  const data = await squareRequest("GET", `/v2/online-checkout/payment-links/${encodeURIComponent(id)}`);
  return data.payment_link;
}

export async function deleteMembershipCheckoutLink(id: string) {
  return squareRequest("DELETE", `/v2/online-checkout/payment-links/${encodeURIComponent(id)}`);
}


export interface PlanSetupResult {
  planId: number;
  squarePlanId: string;
  squarePlanVariationId: string;
}

export async function createCatalogSubscriptionPlan(opts: {
  localPlanId: number;
  name: string;
  amountPence: number;
  frequency?: "monthly" | "annual";
  cadence?: "MONTHLY" | "THIRTY_DAYS" | "ANNUAL";
}): Promise<PlanSetupResult> {
  const tempPlanId = `#plan-${opts.localPlanId}`;
  const tempVarId = `#var-${opts.localPlanId}`;
  const cadence = opts.cadence ?? (opts.frequency === "annual" ? "ANNUAL" : "MONTHLY");

  const data = await squareRequest("POST", "/v2/catalog/batch-upsert", {
    idempotency_key: createHash("sha256").update(`147-plan:${opts.localPlanId}:${opts.name}:${cadence}:${opts.amountPence}`).digest("hex").slice(0, 40),
    batches: [
      {
        objects: [
          {
            type: "SUBSCRIPTION_PLAN",
            id: tempPlanId,
            subscription_plan_data: {
              name: `The 147 Bradford — ${opts.name} Membership`,
              subscription_plan_variations: [
                {
                  type: "SUBSCRIPTION_PLAN_VARIATION",
                  id: tempVarId,
                  subscription_plan_variation_data: {
                    name: cadence === "ANNUAL" ? "Annual" : cadence === "THIRTY_DAYS" ? "Every 30 Days" : "Monthly",
                    phases: [
                      {
                        cadence,
                        pricing: {
                          type: "STATIC",
                          price_money: {
                            amount: opts.amountPence,
                            currency: "GBP",
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  const idMapping: Record<string, string> = data.id_mappings?.reduce(
    (acc: Record<string, string>, m: { client_object_id: string; object_id: string }) => {
      acc[m.client_object_id] = m.object_id;
      return acc;
    },
    {}
  ) ?? {};

  const squarePlanId = idMapping[tempPlanId] ?? "";
  const squarePlanVariationId = idMapping[tempVarId] ?? "";

  if (!squarePlanVariationId) {
    throw new Error(`Square did not return a variation ID for plan ${opts.name}`);
  }

  return { planId: opts.localPlanId, squarePlanId, squarePlanVariationId };
}

// ── Sync plan price/name to Square Catalog ────────────────────────────────────
// Returns the variation ID that should be saved to the DB (may be new if price changed)

export async function syncPlanToSquareCatalog(opts: {
  localPlanId: number;
  planVariationId: string;
  planName: string;
  newAmountPence: number;
  priceChanged: boolean;
  nameChanged: boolean;
}): Promise<{ newVariationId: string | null }> {
  let newVariationId: string | null = null;

  if (opts.priceChanged) {
    // Square does not allow editing the price of an existing plan variation (to protect
    // existing subscribers). Create a new plan with the new price instead — existing
    // subscribers automatically stay on the old plan at their original price.
    const result = await createCatalogSubscriptionPlan({
      localPlanId: opts.localPlanId,
      name: opts.planName,
      amountPence: opts.newAmountPence,
    });
    newVariationId = result.squarePlanVariationId;
    return { newVariationId };
  }

  if (opts.nameChanged) {
    // Name-only change: update the parent plan's display name in Square
    const current = await squareRequest(
      "GET",
      `/v2/catalog/object/${opts.planVariationId}?include_related_objects=true`
    ).catch(() => null);
    const parentPlanId: string | undefined =
      current?.object?.subscription_plan_variation_data?.subscription_plan_id;
    if (parentPlanId) {
      const parentData = await squareRequest("GET", `/v2/catalog/object/${parentPlanId}`).catch(() => null);
      if (parentData?.object) {
        await squareRequest("POST", "/v2/catalog/object", {
          idempotency_key: `update-plan-name-${parentPlanId}-${Date.now()}`,
          object: {
            type: "SUBSCRIPTION_PLAN",
            id: parentPlanId,
            version: parentData.object.version,
            subscription_plan_data: {
              name: `The 147 Bradford — ${opts.planName} Membership`,
            },
          },
        }).catch(() => {}); // best-effort
      }
    }
  }

  return { newVariationId };
}

// Group name used in Square for a given membership plan name
export function membershipGroupName(planName: string): string {
  return `147 Bradford — ${planName} Members`;
}

export type SnookerDiscountTier = "blue" | "pinkAnnual";

export function snookerDiscountCustomerGroupName(tier: SnookerDiscountTier): string {
  return tier === "blue"
    ? "147 Bradford — Blue Snooker Discount Members"
    : "147 Bradford — Pink Annual Snooker Discount Members";
}

async function findCatalogObjectByName(type: "DISCOUNT" | "PRODUCT_SET" | "PRICING_RULE", name: string) {
  const dataKey = type.toLowerCase() + "_data";
  const matches: any[] = [];
  let cursor: string | undefined;
  do {
    const result = await squareRequest("POST", "/v2/catalog/search", {
      object_types: [type],
      include_deleted_objects: false,
      ...(cursor ? { cursor } : {}),
    });
    for (const object of result.objects ?? []) {
      if (object[dataKey]?.name === name) matches.push(object);
    }
    cursor = result.cursor;
  } while (cursor);

  if (matches.length > 1) {
    throw new Error(`Square has multiple ${type} objects named "${name}". Resolve the duplicate before syncing.`);
  }
  return matches[0] ?? null;
}

async function ensureCatalogObject(
  type: "DISCOUNT" | "PRODUCT_SET" | "PRICING_RULE",
  name: string,
  data: Record<string, any>,
  comparableFields: string[],
): Promise<string> {
  const dataKey = type.toLowerCase() + "_data";
  const existing = await findCatalogObjectByName(type, name);
  const existingData = existing?.[dataKey] ?? {};
  const same = existing && comparableFields.every(field => {
    const left = existingData[field];
    const right = data[field];
    if (Array.isArray(left) && Array.isArray(right)) {
      return [...left].sort().join("\u0000") === [...right].sort().join("\u0000");
    }
    return left === right;
  });
  if (same) return existing.id;

  const object = {
    type,
    id: existing?.id ?? `#147Snooker${type}`,
    ...(existing?.version ? { version: existing.version } : {}),
    [dataKey]: data,
  };
  const result = await squareRequest("POST", "/v2/catalog/object", {
    idempotency_key: `147-snooker-${type.toLowerCase()}-${Date.now()}`,
    object,
  });
  const id = result.catalog_object?.id;
  if (!id) throw new Error(`Square did not return an ID for the ${type} object "${name}".`);
  return id;
}

/**
 * Creates or updates a Square automatic customer-group discount, limited to
 * explicitly verified snooker price variations. No other products are matched.
 */
export async function provisionSnookerMemberDiscount(options: {
  productVariationIds: string[];
  customerGroupIds: string[];
}): Promise<{ discountId: string; productSetId: string; pricingRuleId: string }> {
  const productVariationIds = [...new Set(options.productVariationIds)].sort();
  const customerGroupIds = [...new Set(options.customerGroupIds)].sort();
  if (productVariationIds.length === 0 || customerGroupIds.length === 0) {
    throw new Error("The snooker discount requires at least one verified snooker item and one eligible customer group.");
  }

  const discountName = "147 Blue and Pink Snooker Member Discount 10%";
  const productSetName = "147 Snooker Hourly Rates";
  const pricingRuleName = "147 Blue and Pink Snooker Member Rate";
  const discountId = await ensureCatalogObject("DISCOUNT", discountName, {
    name: discountName,
    discount_type: "FIXED_PERCENTAGE",
    percentage: "10",
  }, ["discount_type", "percentage"]);
  const productSetId = await ensureCatalogObject("PRODUCT_SET", productSetName, {
    name: productSetName,
    all_products: false,
    product_ids_any: productVariationIds,
  }, ["all_products", "product_ids_any"]);
  const pricingRuleId = await ensureCatalogObject("PRICING_RULE", pricingRuleName, {
    name: pricingRuleName,
    discount_id: discountId,
    match_products_id: productSetId,
    customer_group_ids_any: customerGroupIds,
  }, ["discount_id", "match_products_id", "customer_group_ids_any"]);

  return { discountId, productSetId, pricingRuleId };
}

// ── Menu / Ordering ───────────────────────────────────────────────────────────

const PARENT_CATEGORY_IDS = new Set([
  "U4FPHVKPDJ3APM2V4NCNDRTK",
  "EZKBBONU2F3MW2D2YIAKCUFQ",
  "OJC6HWZ2YC274FOIWONUY2FI",
  "C7GP3UY7G5KANXQH6TSG4QN3",
]);

const SKIP_ITEMS = new Set([
  "Platinum Membership",
  "Click and collect (example service)",
]);

const CATEGORY_ORDER: Record<string, number> = {
  "Starters": 1,
  "Sharers": 2,
  "Light Bites": 3,
  "Pub Classic Mains": 4,
  "Burgers": 5,
  "Turkish Mains": 6,
  "Loaded Fries Menu": 7,
  "Pastas": 8,
  "Panini": 9,
  "Toasties": 10,
  "Build Your Own Pizza": 11,
  "Breakfast & Baps": 12,
  "Sides": 13,
  "Extras": 14,
  "Snack's": 15,
  "Snacks": 16,
  "Kids Mains": 17,
  "Kids": 18,
  "Kids Puddings": 19,
  "Puddings": 20,
  "Golden Years - Starters": 21,
  "Golden Years - Mains": 22,
  "Golden Years - Puddings": 23,
  "Draught": 24,
  "Drinks - Draught": 24,
  "Beer": 25,
  "Bitters & Stouts": 26,
  "Cider": 27,
  "Bottles": 28,
  "Bottles - Beers": 29,
  "Bottles - Cider": 30,
  "Soft Drinks": 31,
  "Soft drinks": 31,
  "Bottled Soft Drinks": 32,
  "Low & No alcohol": 33,
  "Spirits": 34,
  "Spirits - Shots & Bombs": 35,
  "Wine": 36,
  "Drinks - Wines - Wine Promo": 37,
  "Hot Drinks": 38,
  "Offers & Promotions": 39,
  "Snooker, Darts": 40,
  "Darts": 41,
};

export interface Deal {
  id: string;
  name: string;
  discountType: "FIXED_PERCENTAGE" | "FIXED_AMOUNT";
  percentage?: string;
  amountPence?: number;
  expiresOn?: string; // "YYYY-MM-DD" last active day (Square valid_until_date is exclusive)
  applicableVariationIds?: string[]; // catalog IDs from linked product set — for auto-apply at checkout
}

const DEAL_EXCLUDE_PATTERNS = [
  /next.?time/i,
  /next.?visit/i,
  /next.?purchase/i,
  /\bstaff\b/i,
  /\bmember\b/i,
  /\bplatinum\b/i,
  /\bgold\b/i,
  /\bvip\b/i,
  /blue.?light/i,
  /\bbulls?\b/i,
  /loyalty/i,
];

let dealsCache: { data: Deal[]; expiry: number } | null = null;

export function invalidateSquareDealsCache(): void {
  dealsCache = null;
}

export async function getSquareDeals(): Promise<Deal[]> {
  if (dealsCache && Date.now() < dealsCache.expiry) return dealsCache.data;
  try {
    const [discountData, ruleData, productSetData] = await Promise.all([
      squareRequest("POST", "/v2/catalog/search", {
        object_types: ["DISCOUNT"],
        include_deleted_objects: false,
      }),
      squareRequest("POST", "/v2/catalog/search", {
        object_types: ["PRICING_RULE"],
        include_deleted_objects: false,
      }),
      squareRequest("POST", "/v2/catalog/search", {
        object_types: ["PRODUCT_SET"],
        include_deleted_objects: false,
      }),
    ]);

    // Build map: product_set_id -> array of item/variation IDs
    const productSetMap = new Map<string, string[]>();
    for (const o of (productSetData.objects || []) as any[]) {
      if (o.type !== "PRODUCT_SET" || o.is_deleted) continue;
      const ids: string[] = o.product_set_data?.product_ids_any || [];
      if (ids.length > 0) productSetMap.set(o.id, ids);
    }

    // Collect all unique product IDs from product sets, then batch-retrieve to
    // find which are ITEM_VARIATION (and get their parent item ID) vs ITEM (all variants covered).
    const allProductIds = [...new Set([...(productSetMap.values())].flat())];
    const variationParentItemId = new Map<string, string>(); // variation_id -> parent item_id
    if (allProductIds.length > 0) {
      try {
        const batchData = await squareRequest("POST", "/v2/catalog/batch-retrieve", {
          object_ids: allProductIds,
          include_related_objects: false,
        });
        for (const o of (batchData.objects || []) as any[]) {
          if (o.type === "ITEM_VARIATION" && o.item_variation_data?.item_id) {
            variationParentItemId.set(o.id, o.item_variation_data.item_id);
          }
        }
      } catch {
        // non-fatal — fall back to variation-only matching
      }
    }

    // Build maps from pricing rules: discount_id -> validity windows + applicable IDs
    // A discount's pricing rule schedule is treated as its on/off switch: the deal
    // is only shown while today falls inside at least one rule's
    // [valid_from_date, valid_until_date) window. Square treats valid_until_date as
    // exclusive: a rule ending on Monday is no longer active from Monday 00:00.
    // Setting a schedule end date in the
    // past (or start date in the future) in Square therefore DEACTIVATES the deal on
    // the app without deleting it — extend or clear the dates to reactivate it later.
    // applicableIds includes both the product set IDs AND parent item IDs of any variations,
    // so matching at checkout works for ALL sizes of an item (Pint + Half, etc.)
    const rulesByDiscountId = new Map<string, { from?: string; fromTime?: string; until?: string; untilTime?: string }[]>();
    const variationsByDiscountId = new Map<string, string[]>();
    for (const o of (ruleData.objects || []) as any[]) {
      if (o.type !== "PRICING_RULE" || o.is_deleted) continue;
      const pd = o.pricing_rule_data || {};
      if (!pd.discount_id) continue;
      // Validity window for this rule
      const windows = rulesByDiscountId.get(pd.discount_id) || [];
      windows.push({
        from: pd.valid_from_date,
        fromTime: pd.valid_from_local_time,
        until: pd.valid_until_date,
        untilTime: pd.valid_until_local_time,
      });
      rulesByDiscountId.set(pd.discount_id, windows);
      // Applicable product IDs: include original IDs + parent item IDs for any variations
      if (pd.match_products_id) {
        const ids = productSetMap.get(pd.match_products_id) || [];
        if (ids.length > 0) {
          const expanded = new Set<string>(ids);
          for (const id of ids) {
            const parentItemId = variationParentItemId.get(id);
            if (parentItemId) expanded.add(parentItemId); // covers all variations of the item
          }
          const existing = variationsByDiscountId.get(pd.discount_id) || [];
          variationsByDiscountId.set(pd.discount_id, [...new Set([...existing, ...expanded])]);
        }
      }
    }

    // Use UK business-local date (venue timezone) so schedule cutovers happen at
    // local midnight, not UTC midnight (off-by-up-to-an-hour during BST otherwise).
    const londonParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
    const part = (type: Intl.DateTimeFormatPartTypes) => londonParts.find((p) => p.type === type)?.value ?? "";
    const nowLocal = `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}`;
    const seen = new Set<string>();
    const deals: Deal[] = [];
    for (const o of (discountData.objects || []) as any[]) {
      if (o.type !== "DISCOUNT" || o.is_deleted) continue;
      const dd = o.discount_data || {};
      const name: string = (dd.name || "").trim();
      if (!name) continue;
      if (DEAL_EXCLUDE_PATTERNS.some((p) => p.test(name))) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      // Customer-facing app offers must have a pricing rule. A discount without
      // one may still be used manually by staff in Square, but has no reliable
      // expiry signal and must not be advertised or auto-applied by the app.
      const windows = rulesByDiscountId.get(o.id);
      // A pricing rule can exist without any date/time boundary. That is
      // suitable for manual/POS use, but the app cannot know when an offer
      // should stop, so it must not advertise it as a current promotion.
      const scheduledWindows = windows?.filter((w) => w.from || w.until) ?? [];
      if (scheduledWindows.length === 0) continue;
      let expiresOn: string | undefined;
      const activeWindow = scheduledWindows.find(
        (w) => {
          const startsAt = w.from ? `${w.from}T${w.fromTime || "00:00:00"}` : null;
          const endsAt = w.until ? `${w.until}T${w.untilTime || "00:00:00"}` : null;
          return (!startsAt || startsAt <= nowLocal) && (!endsAt || endsAt > nowLocal);
        },
      );
      if (!activeWindow) continue; // scheduled, but not currently active -> deactivated
      if (activeWindow.until) {
        const endsDuringDay = !!activeWindow.untilTime && activeWindow.untilTime !== "00:00:00";
        if (endsDuringDay) {
          expiresOn = activeWindow.until;
        } else {
          const [year, month, day] = activeWindow.until.split("-").map(Number);
          const lastActiveDay = new Date(Date.UTC(year, month - 1, day));
          lastActiveDay.setUTCDate(lastActiveDay.getUTCDate() - 1);
          expiresOn = lastActiveDay.toISOString().slice(0, 10);
        }
      }
      seen.add(key);
      const applicableVariationIds = variationsByDiscountId.get(o.id);
      deals.push({
        id: o.id,
        name,
        discountType: dd.discount_type === "FIXED_AMOUNT" ? "FIXED_AMOUNT" : "FIXED_PERCENTAGE",
        percentage: dd.percentage,
        amountPence: dd.amount_money?.amount,
        ...(expiresOn ? { expiresOn } : {}),
        ...(applicableVariationIds ? { applicableVariationIds } : {}),
      });
    }
    dealsCache = { data: deals, expiry: Date.now() + 60 * 1000 };
    return deals;
  } catch {
    return dealsCache?.data ?? [];
  }
}

export interface ModifierOption {
  id: string;           // Square catalog object ID of the modifier
  name: string;
  price: number;        // extra price in pence (0 if free)
}

export interface ModifierList {
  id: string;           // Square modifier list ID
  name: string;
  selectionType: "SINGLE" | "MULTIPLE";
  minSelections: number;
  maxSelections: number;
  options: ModifierOption[];
}

export interface MenuItem {
  id: string;
  variationId: string;
  categoryIds: string[];
  name: string;
  variationName?: string;
  description: string;
  price: number;
  soldOut?: boolean;
  imageUrl?: string;
  updatedAt?: string;
  modifiers?: ModifierList[];
}

export interface MenuCategory {
  id: string;
  name: string;
  imageUrl?: string;
  updatedAt?: string;
  items: MenuItem[];
}

const menuCache = new Map<string, { data: MenuCategory[]; expiry: number }>();
const menuPending = new Map<string, Promise<MenuCategory[]>>();
let menuGeneration = 0;
// Shorter than the Order tab's 15-second poll so successive polls do not
// repeatedly receive an old stock snapshot when a Square webhook is delayed.
export const MENU_CACHE_TTL_MS = 10_000;
// Shared across cache keys so simultaneous menus cannot multiply provider load.
const catalogLimit = createLimiter(3);

export function isActiveMenuCatalogObject(object: any): boolean {
  if (object?.is_deleted) return false;
  if (object?.item_data?.is_archived) return false;
  if (object?.item_variation_data?.is_archived) return false;
  if (object?.category_data?.is_archived) return false;
  return true;
}

export function isVariationSoldOutAtLocation(
  variation: any,
  locationId: string,
  now = Date.now(),
): boolean {
  const locationOverrides =
    variation?.item_variation_data?.location_overrides ?? [];

  return locationOverrides.some(
    (override: any) => {
      if (override?.location_id !== locationId || override?.sold_out !== true) return false;
      // Square can retain sold_out=true alongside its scheduled reset time.
      // Missing/malformed reset times must not accidentally make an item orderable.
      const until = Date.parse(override.sold_out_valid_until ?? "");
      return !Number.isFinite(until) || until > now;
    },
  );
}

export function selectMenuCategoryId(
  item: any,
  preferredCategoryIds: ReadonlySet<string>,
): string | undefined {
  const categoryIds: string[] = (item.item_data?.categories || [])
    .map((category: any) => category.id)
    .filter((id: unknown): id is string => typeof id === "string" && !PARENT_CATEGORY_IDS.has(id));

  return categoryIds.find((id) => preferredCategoryIds.has(id)) ?? categoryIds[0];
}

export function itemUsesAnyMenuCategory(
  item: Pick<MenuItem, "categoryIds">,
  categoryIds: ReadonlySet<string>,
): boolean {
  return item.categoryIds.some((categoryId) => categoryIds.has(categoryId));
}

export async function getMenuFromSquare(
  preferredCategoryIds: ReadonlySet<string> = new Set<string>(),
): Promise<MenuCategory[]> {
  const cacheKey = Array.from(preferredCategoryIds).sort().join(",");
  const cached = menuCache.get(cacheKey);
  if (cached && Date.now() < cached.expiry) return cached.data;
  const existing = menuPending.get(cacheKey);
  if (existing) return existing;
  const generation = menuGeneration;
  const pending = refreshMenu(preferredCategoryIds).then(result => {
    if (generation === menuGeneration) {
      menuCache.set(cacheKey, { data: result, expiry: Date.now() + MENU_CACHE_TTL_MS });
    }
    return result;
  }).finally(() => {
    if (menuPending.get(cacheKey) === pending) menuPending.delete(cacheKey);
  });
  menuPending.set(cacheKey, pending);
  return pending;
}

async function refreshMenu(preferredCategoryIds: ReadonlySet<string>): Promise<MenuCategory[]> {
  const locationId = getLocationId();
  const started = Date.now();
  let outboundCalls = 0;
  const request = (method: string, path: string, body?: unknown) => catalogLimit(async () => {
    const callStarted = Date.now();
    outboundCalls++;
    try {
      return await squareRequest(method, path, body);
    } finally {
      logger.debug({ path: path.split("?")[0], durationMs: Date.now() - callStarted }, "Square menu catalog call finished");
    }
  });
  const batches = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  let allItems: any[] = [];
  let cursor: string | null = null;
  do {
    const url = `/v2/catalog/list?types=ITEM${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const data = await request("GET", url);
    allItems = allItems.concat(data.objects || []);
    cursor = data.cursor || null;
  } while (cursor);

  const items = allItems.filter(
    (o) => o.type === "ITEM" && isActiveMenuCatalogObject(o) && !SKIP_ITEMS.has(o.item_data?.name)
  );

  const subcatIds = new Set<string>();
  const modifierListIds = new Set<string>();
  items.forEach((item) => {
    (item.item_data?.categories || []).forEach((c: any) => {
      if (!PARENT_CATEGORY_IDS.has(c.id)) subcatIds.add(c.id);
    });
    (item.item_data?.modifier_list_info || []).forEach((m: any) => {
      if (m.enabled !== false) modifierListIds.add(m.modifier_list_id);
    });
  });

  const catNames: Record<string, string> = {};
  const catImageIds: Record<string, string> = {};
  const catUpdatedAt: Record<string, string> = {};
  const categoriesPending = mapConcurrent(batches(Array.from(subcatIds)), 3, async (chunk) => {
    const catData = await request("POST", "/v2/catalog/batch-retrieve", {
      object_ids: chunk,
    });
    (catData.objects || []).forEach((o: any) => {
      if (!isActiveMenuCatalogObject(o)) return;
      catNames[o.id] = o.category_data?.name || "Other";
      if (o.category_data?.image_ids?.[0]) {
        catImageIds[o.id] = o.category_data.image_ids[0];
      }
      if (o.updated_at) {
        catUpdatedAt[o.id] = o.updated_at;
      }
    });
  });

  // Fetch modifier lists
  const modifierListMap: Record<string, ModifierList> = {};
  const modifiersPending = mapConcurrent(batches(Array.from(modifierListIds)), 3, async (chunk) => {
      try {
        const modData = await request("POST", "/v2/catalog/batch-retrieve", {
          object_ids: chunk,
        });
        (modData.objects || []).forEach((o: any) => {
          if (o.type !== "MODIFIER_LIST") return;
          const mld = o.modifier_list_data || {};
          modifierListMap[o.id] = {
            id: o.id,
            name: mld.name || "",
            selectionType: mld.selection_type === "MULTIPLE" ? "MULTIPLE" : "SINGLE",
            minSelections: mld.min_selected_modifiers ?? (mld.selection_type === "SINGLE" ? 1 : 0),
            maxSelections: mld.max_selected_modifiers ?? (mld.selection_type === "SINGLE" ? 1 : 999),
            options: (mld.modifiers || []).map((m: any) => ({
              id: m.id,
              name: m.modifier_data?.name || "",
              price: m.modifier_data?.price_money?.amount || 0,
            })),
          };
        });
      } catch {
        // Non-fatal — continue without modifiers for this chunk
      }
  });

  // Collect all image IDs referenced by items and categories
  const itemImageIds: Record<string, string> = {};
  items.forEach((item) => {
    if (item.item_data?.image_ids?.[0]) {
      itemImageIds[item.id] = item.item_data.image_ids[0];
    }
  });

  const imageUrlMap: Record<string, string> = {};
  const fetchImages = (ids: string[]) => mapConcurrent(batches(ids), 3, async (chunk) => {
      try {
        const imgData = await request("POST", "/v2/catalog/batch-retrieve", {
          object_ids: chunk,
        });
        (imgData.objects || []).forEach((o: any) => {
          if (o.image_data?.url) imageUrlMap[o.id] = o.image_data.url;
        });
      } catch {
        // Non-fatal — continue without images for this chunk
      }
  });
  const itemImageIdsSet = new Set(Object.values(itemImageIds));
  const itemImagesPending = fetchImages([...itemImageIdsSet]);
  const categoryImagesPending = categoriesPending.then(() => fetchImages(
    [...new Set(Object.values(catImageIds))].filter(id => !itemImageIdsSet.has(id)),
  ));
  await Promise.all([modifiersPending, itemImagesPending, categoryImagesPending]);

  const categoryMap: Record<string, { name: string; imageUrl?: string; updatedAt?: string; items: MenuItem[] }> = {};
  items.forEach((item) => {
    const categoryIds: string[] = (item.item_data?.categories || [])
      .map((category: any) => category.id)
      .filter((id: unknown): id is string => typeof id === "string");
    const subcatId = selectMenuCategoryId(item, preferredCategoryIds);
    if (!subcatId) return;
    const variations: any[] = (item.item_data?.variations || [])
      .filter(isActiveMenuCatalogObject);
    if (!variations.length) return;

    if (!categoryMap[subcatId]) {
      const catImgId = catImageIds[subcatId];
      categoryMap[subcatId] = {
        name: catNames[subcatId] || "Other",
        imageUrl: catImgId ? imageUrlMap[catImgId] : undefined,
        updatedAt: catUpdatedAt[subcatId],
        items: [],
      };
    }

    const itemImgId = itemImageIds[item.id];
    const itemImageUrl = itemImgId ? imageUrlMap[itemImgId] : undefined;
    const itemUpdatedAt: string | undefined = item.updated_at ?? undefined;

    const hasMultiple = variations.length > 1;
    const isGenericName = (n: string) => ["regular", "standard", ""].includes(n.toLowerCase());

    const hasMeaningfulVariations = hasMultiple &&
      variations.some((v: any) => !isGenericName(v.item_variation_data?.name || ""));

    const variationsToShow: any[] = hasMeaningfulVariations
      ? variations
      : [variations[0]];

    // Resolve modifier lists for this item
    const itemModifiers: ModifierList[] = (item.item_data?.modifier_list_info || [])
      .filter((m: any) => m.enabled !== false && modifierListMap[m.modifier_list_id])
      .map((m: any) => modifierListMap[m.modifier_list_id]);

    variationsToShow.forEach((variation: any) => {
      const rawVarName: string = variation.item_variation_data?.name || "";
      const variationName = hasMeaningfulVariations && !isGenericName(rawVarName) ? rawVarName : undefined;
      const soldOut = isVariationSoldOutAtLocation(variation, locationId);
      categoryMap[subcatId].items.push({
        id: item.id,
        variationId: variation.id,
        categoryIds,
        name: item.item_data.name,
        variationName,
        description: item.item_data.description || "",
        price: variation.item_variation_data?.price_money?.amount || 0,
        ...(soldOut ? { soldOut: true } : {}),
        imageUrl: itemImageUrl,
        ...(itemUpdatedAt ? { updatedAt: itemUpdatedAt } : {}),
        ...(itemModifiers.length > 0 ? { modifiers: itemModifiers } : {}),
      });
    });
  });

  const result = Object.entries(categoryMap)
    .map(([id, { name, imageUrl, updatedAt, items: its }]) => ({
      id,
      name,
      imageUrl,
      ...(updatedAt ? { updatedAt } : {}),
      items: its.sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => {
      const oa = CATEGORY_ORDER[a.name] ?? 99;
      const ob = CATEGORY_ORDER[b.name] ?? 99;
      return oa !== ob ? oa - ob : a.name.localeCompare(b.name);
    });

  // Square catalog webhooks clear this immediately. The short TTL is a fallback
  // for venues whose webhook subscription does not include catalog updates.
  logger.info({ durationMs: Date.now() - started, outboundCalls, categories: result.length }, "Square menu refresh finished");
  return result;
}

export function invalidateMenuCache() {
  menuGeneration++;
  menuPending.clear();
  menuCache.clear();
}

export interface SelectedModifier {
  catalogObjectId: string;  // Square modifier catalog object ID
  name: string;
  price: number;            // extra price in pence
}

export interface OrderLineItem {
  variationId: string;
  itemId?: string;
  name: string;
  price: number;
  quantity: number;
  modifiers?: SelectedModifier[];
}

interface CheckoutCustomer {
  name?: string;
  email?: string;
  phone?: string;
}

export interface PricedLineItem {
  name: string;
  quantity: number;
  pricePence: number;
  variationId: string;
  itemId?: string;
  modifiers: Array<{ name: string; pricePence: number; catalogObjectId: string }>;
}

// These Square parent item IDs must never receive a membership percentage
// discount. Using parent IDs covers every size/variation (for example Pint
// and Half) and avoids relying on item names supplied by the client.
const MEMBER_DISCOUNT_EXCLUDED_ITEM_IDS = new Set([
  "JZ7SZSGOYKY5RV3VG3WBBZJM", // Fosters
  "HNDZFILFTLJVB23X5WLWZGX5", // Legacy The 147 Lager*
  "XJEZEEDYSLEA4L6TUHTYCKHD", // Current The 147 (Pint and Half)
  "2KBZVKM7Y2M6YDX3C7VGEZ6H", // Carlsberg (Pint, Half, Shandy Pint, Shandy Half)
]);

export function getMemberDiscountExcludedItemIds(): string[] {
  return Array.from(MEMBER_DISCOUNT_EXCLUDED_ITEM_IDS);
}

export function isMemberDiscountExcludedItem(itemId: string | undefined): boolean {
  return !!itemId && MEMBER_DISCOUNT_EXCLUDED_ITEM_IDS.has(itemId);
}

export function isMemberDiscountEligibleItem(
  itemId: string | undefined,
  hasDeal: boolean,
  excludeWithDeals: boolean,
): boolean {
  return !isMemberDiscountExcludedItem(itemId) && (!excludeWithDeals || !hasDeal);
}

function normalizeUkPhone(phone: string): string | undefined {
  const digits = phone.replace(/[\s\-\(\)]/g, "");
  if (digits.startsWith("+44")) return digits;
  if (digits.startsWith("44") && digits.length >= 12) return "+" + digits;
  if (digits.startsWith("07") && digits.length === 11) return "+44" + digits.slice(1);
  if (digits.startsWith("7") && digits.length === 10) return "+44" + digits;
  return undefined;
}

// Build the inner Square `order` body shared by checkout-link and standalone
// order creation. Centralises line-item, modifier, deal, member-discount,
// fulfillment, and note logic so both flows produce identical Square orders.
async function buildSquareOrderBody(
  items: OrderLineItem[],
  tableNote: string | undefined,
  customer: CheckoutCustomer | undefined,
  discountPercent: number | undefined,
  discountLabel: string | undefined,
  excludeWithDeals: boolean | undefined,
  orderNote: string | undefined,
  orderNumber: number | undefined,
  // When true, the order is built WITHOUT a PICKUP fulfillment so that
  // Square for Restaurants surfaces it in the "Open Orders" / "Open
  // Tickets" screen instead of routing it to the "Online Orders → Pickup"
  // queue. Used by the kiosk flow (customer pays at the counter).
  asOpenTicket: boolean | undefined,
  // When false, Square pricing rules / discounts ("deals") are NOT
  // auto-applied to matching cart items. Member discounts still apply
  // either way — this flag only governs the venue-wide promotional
  // discounts that come from Square's Discounts catalog. Defaults to
  // true to preserve existing behaviour for callers that don't pass it.
  applyDeals: boolean | undefined = true,
  attachedSquareCustomerId?: string,
): Promise<{
  order: any;
  prePopulated: Record<string, any> | undefined;
  pricedItems: PricedLineItem[];
  rawTotalPence: number;
}> {
  const locationId = getLocationId();

  // Build pre-populated buyer data for logged-in customers (used by checkout link only)
  let prePopulated: Record<string, any> | undefined;
  if (customer?.email || customer?.name || customer?.phone) {
    prePopulated = {};
    if (customer.email) prePopulated.buyer_email = customer.email;
    if (customer.phone) {
      const e164 = normalizeUkPhone(customer.phone);
      if (e164) prePopulated.buyer_phone_number = e164;
    }
    if (customer.name) {
      const parts = customer.name.trim().split(/\s+/);
      const lastName = parts.length > 1 ? parts.slice(1).join(" ") : "";
      prePopulated.buyer_address = {
        first_name: parts[0],
        ...(lastName ? { last_name: lastName } : {}),
      };
    }
  }

  // KDS ticket name precedence:
  //   1. name + table  → "Sam · Table 5"
  //   2. name only     → "Sam"
  //   3. table only    → "Table 5"
  //   4. neither       → "Collection #1234" (uses pre-reserved app order id
  //                      so kitchen has something to call out at the bar)
  //   5. truly nothing → "Guest"
  const firstName = customer?.name ? customer.name.trim().split(/\s+/)[0] : "";
  let ticketName: string;
  if (tableNote === "COLLECT") ticketName = `COLLECT · ${firstName || "Guest"}`;
  else if (firstName && tableNote) ticketName = `${firstName} · ${tableNote}`;
  else if (firstName) ticketName = firstName;
  else if (tableNote) ticketName = tableNote;
  // Pad to 5 digits to match the receipt the customer sees on the
  // confirmation screen (e.g. app shows "#00123", so KDS shows the same).
  else if (orderNumber) ticketName = `Collection #${String(orderNumber).padStart(5, "0")}`;
  else ticketName = "Guest";
  const memberDiscountUid = "MEMBER-DISCOUNT";

  // ── Server-side price validation ────────────────────────────────────────────
  // Look up every variation and modifier from the Square catalog so customers
  // can only ever be charged the published menu price — never a value supplied
  // in the request body. Reject any unknown IDs with a clear error.
  const catalogIds = new Set<string>();
  for (const item of items) {
    if (!item.variationId) {
      throw new SquareError("Order contained an item with no variation id", "INVALID_CATALOG_ID", 400);
    }
    catalogIds.add(item.variationId);
    for (const m of item.modifiers ?? []) {
      if (!m.catalogObjectId) {
        throw new SquareError("Order contained a modifier with no catalog id", "INVALID_CATALOG_ID", 400);
      }
      catalogIds.add(m.catalogObjectId);
    }
  }
  const catalogPriceById = new Map<string, number>();
  const catalogTypeById = new Map<string, string>();
  const catalogItemIdByVariationId = new Map<string, string>();
  const soldOutVariationIds = new Set<string>();
  const idsToFetch = Array.from(catalogIds);
  // Build chunks of ≤100 ids (Square's batch-retrieve cap) and fire them all
  // in parallel alongside the deals lookup below. The previous implementation
  // awaited each chunk in series and then awaited deals after, adding 150–400 ms
  // of avoidable Square round-trips to every checkout. With typical carts of
  // 1–2 chunks + 1 deals call, parallelisation collapses 3 sequential RTTs into
  // 1 wall-clock RTT.
  const catalogChunks: string[][] = [];
  for (let i = 0; i < idsToFetch.length; i += 100) {
    catalogChunks.push(idsToFetch.slice(i, i + 100));
  }
  const [catalogResults, activeDeals] = await Promise.all([
    Promise.all(
      catalogChunks.map((chunk) =>
        squareRequest("POST", "/v2/catalog/batch-retrieve", { object_ids: chunk }),
      ),
    ),
    getSquareDeals().catch(() => [] as Deal[]),
  ]);
  for (const data of catalogResults) {
    for (const o of (data.objects || []) as any[]) {
      if (o.is_deleted) continue;
      if (o.type === "ITEM_VARIATION") {
        catalogPriceById.set(o.id, o.item_variation_data?.price_money?.amount ?? 0);
        catalogTypeById.set(o.id, "ITEM_VARIATION");
        if (isVariationSoldOutAtLocation(o, locationId)) {
          soldOutVariationIds.add(o.id);
        }
        const parentItemId = o.item_variation_data?.item_id;
        if (typeof parentItemId === "string" && parentItemId) {
          catalogItemIdByVariationId.set(o.id, parentItemId);
        }
      } else if (o.type === "MODIFIER") {
        catalogPriceById.set(o.id, o.modifier_data?.price_money?.amount ?? 0);
        catalogTypeById.set(o.id, "MODIFIER");
      }
    }
  }
  const soldOutItems = items.filter((item) =>
    soldOutVariationIds.has(item.variationId),
  );
  const soldOutItemNames = soldOutItems
    .map((item) => item.name.trim())
    .filter(Boolean);
  if (soldOutItems.length > 0) {
    const uniqueNames = Array.from(new Set(soldOutItemNames));
    const hasNames = uniqueNames.length > 0;
    const itemList = hasNames
      ? uniqueNames.join(", ")
      : "One or more items in your order";
    throw new SquareError(
      `${itemList} ${hasNames && uniqueNames.length === 1 ? "is" : "are"} now sold out. Please remove ${hasNames && uniqueNames.length === 1 ? "it" : "them"} and try again.`,
      "ITEM_SOLD_OUT",
      409,
    );
  }
  for (const item of items) {
    if (catalogTypeById.get(item.variationId) !== "ITEM_VARIATION") {
      throw new SquareError(
        `Unknown or unavailable menu item (id ${item.variationId})`,
        "INVALID_CATALOG_ID",
        400,
      );
    }
    for (const m of item.modifiers ?? []) {
      if (catalogTypeById.get(m.catalogObjectId) !== "MODIFIER") {
        throw new SquareError(
          `Unknown or unavailable modifier (id ${m.catalogObjectId})`,
          "INVALID_CATALOG_ID",
          400,
        );
      }
    }
  }

  // activeDeals was fetched above in parallel with the catalog lookup.
  // When applyDeals === false (staff has disabled Square offers for this
  // surface) we leave the map empty so no deal discounts are stamped on
  // line items. We still fetched the deals because cancelling that work
  // mid-Promise.all would complicate the catalog-fetch parallelism.
  const dealByVariationId = new Map<string, Deal>();
  if (applyDeals) {
    for (const deal of activeDeals) {
      if (!deal.applicableVariationIds) continue;
      for (const vid of deal.applicableVariationIds) {
        if (!dealByVariationId.has(vid)) dealByVariationId.set(vid, deal);
      }
    }
  }
  const matchedDeals = items
    .filter((i) => {
      const itemId = catalogItemIdByVariationId.get(i.variationId);
      return dealByVariationId.has(i.variationId) || (!!itemId && dealByVariationId.has(itemId));
    })
    .map((i) => {
      const itemId = catalogItemIdByVariationId.get(i.variationId);
      return (dealByVariationId.get(i.variationId) ?? dealByVariationId.get(itemId!))!.name;
    });
  // Diagnostic: leaves a trail in production logs whenever a Square deal
  // is stamped onto a real order. Helps confirm the deal-application path
  // is firing without having to reproduce locally.
  if (matchedDeals.length > 0) {
    console.log(`[SQUARE DEALS] Applied to order: ${matchedDeals.join(", ")}`);
  } else if (applyDeals && activeDeals.length > 0) {
    console.log(`[SQUARE DEALS] No matching deals for cart of ${items.length} item(s); ${activeDeals.length} active deal(s) in catalog.`);
  }

  const requestedMemberDiscount = typeof discountPercent === "number" && discountPercent > 0;
  const dealsInCart = matchedDeals.length > 0;
  const hasExcludedMemberDiscountItems = items.some((item) =>
    isMemberDiscountExcludedItem(catalogItemIdByVariationId.get(item.variationId)),
  );
  const hasMemberDiscountEligibleItems = items.some((item) => {
    const itemId = catalogItemIdByVariationId.get(item.variationId);
    const hasDeal =
      dealByVariationId.has(item.variationId) ||
      (!!itemId && dealByVariationId.has(itemId));
    return isMemberDiscountEligibleItem(itemId, hasDeal, !!excludeWithDeals);
  });
  const hasMemberDiscount = requestedMemberDiscount && hasMemberDiscountEligibleItems;
  const itemLevelMemberDiscount =
    hasMemberDiscount && ((excludeWithDeals && dealsInCart) || hasExcludedMemberDiscountItems);
  const orderLevelMemberDiscount = hasMemberDiscount && !itemLevelMemberDiscount;

  const orderDiscounts: any[] = orderLevelMemberDiscount ? [{
    uid: memberDiscountUid,
    name: discountLabel ?? "Member Discount",
    type: "FIXED_PERCENTAGE",
    percentage: String(discountPercent),
    scope: "ORDER",
  }] : itemLevelMemberDiscount ? [{
    uid: memberDiscountUid,
    name: discountLabel ?? "Member Discount",
    type: "FIXED_PERCENTAGE",
    percentage: String(discountPercent),
    scope: "LINE_ITEM",
  }] : [];

  const lineItems = items.map((item, idx) => {
    const lineUid = `li-${idx}`;
    const authoritativeItemId = catalogItemIdByVariationId.get(item.variationId);
    const deal =
      dealByVariationId.get(item.variationId) ??
      (authoritativeItemId ? dealByVariationId.get(authoritativeItemId) : undefined);
    const memberDiscountEligible = isMemberDiscountEligibleItem(
      authoritativeItemId,
      !!deal,
      !!excludeWithDeals,
    );
    const appliedDiscounts: any[] = [];
    if (deal) {
      const discountUid = `deal-${idx}`;
      if (deal.discountType === "FIXED_AMOUNT" && deal.amountPence != null) {
        orderDiscounts.push({
          uid: discountUid,
          name: deal.name,
          type: "FIXED_AMOUNT",
          amount_money: { amount: deal.amountPence * item.quantity, currency: "GBP" },
          scope: "LINE_ITEM",
        });
      } else if (deal.discountType === "FIXED_PERCENTAGE" && deal.percentage) {
        orderDiscounts.push({
          uid: discountUid,
          name: deal.name,
          type: "FIXED_PERCENTAGE",
          percentage: deal.percentage,
          scope: "LINE_ITEM",
        });
      }
      if (orderDiscounts.find((d) => d.uid === discountUid)) {
        appliedDiscounts.push({ discount_uid: discountUid });
      }
    }
    if (itemLevelMemberDiscount && memberDiscountEligible) {
      appliedDiscounts.push({ discount_uid: memberDiscountUid });
    }
    // Use the catalog price we just looked up — never the request value.
    const catalogItemPrice = catalogPriceById.get(item.variationId) ?? 0;
    return {
      uid: lineUid,
      catalog_object_id: item.variationId,
      quantity: String(item.quantity),
      base_price_money: { amount: catalogItemPrice, currency: "GBP" },
      ...(item.modifiers?.length
        ? {
            modifiers: item.modifiers.map((m) => ({
              catalog_object_id: m.catalogObjectId,
              base_price_money: {
                amount: catalogPriceById.get(m.catalogObjectId) ?? 0,
                currency: "GBP",
              },
            })),
          }
        : {}),
      ...(appliedDiscounts.length ? { applied_discounts: appliedDiscounts } : {}),
    };
  });

  const noteParts = [tableNote, orderNote].filter(Boolean);
  const combinedNote = noteParts.join(" | ");

  const order: any = {
    location_id: locationId,
    line_items: lineItems,
    ...(attachedSquareCustomerId ? { customer_id: attachedSquareCustomerId } : {}),
    // `ticket_name` is the field Square POS uses to surface orders in the
    // "Open Tickets" list on the till. Without it, the order exists in
    // Square but staff can't find it. Cap at 30 chars (Square limit).
    ticket_name: ticketName.slice(0, 30),
    // Disable Square's automatic pricing-rule discount engine. Square
    // creates an auto-apply Pricing Rule for every dashboard "Discount"
    // (e.g. "The Weekend of Hawkstone"), which would normally subtract
    // the deal a SECOND time on top of the LINE_ITEM discount we stamp
    // ourselves below — so the customer was getting £2.80 off twice and
    // landing at £0.20 instead of £3.00. We own deal application here so
    // that the staff-portal Order/Kiosk toggles can turn deals off
    // per-channel without touching the Square dashboard. Taxes are also
    // disabled to keep behaviour deterministic.
    pricing_options: { auto_apply_discounts: false, auto_apply_taxes: false },
    ...(orderDiscounts.length ? { discounts: orderDiscounts } : {}),
    // Fulfillment selection:
    //   asOpenTicket = true  (kiosk)  → SIMPLE/PROPOSED fulfillment.
    //     PICKUP/DELIVERY route the order into Square's "Online Orders"
    //     queue, hiding it from the till's Open Tickets list. But OMITTING
    //     fulfillment entirely also hides the order from the till — the
    //     order lives in Square's data layer (visible via API + Dashboard)
    //     but Square POS / Square for Restaurants will not render it on
    //     the device. SIMPLE/PROPOSED is what the till itself attaches to
    //     a fresh ticket, and is the only shape that makes a kiosk order
    //     surface in the standard Open Tickets list with no quirks.
    //   asOpenTicket = false (online checkout-link / web payment) → keep
    //     the PICKUP fulfillment so the customer-pays-remotely flow works
    //     unchanged.
    // Spoof source.name to "Point of Sale". OrderSource.name is settable on
    // CreateOrder per Square API docs (we verified Square accepts it).
    // Square POS / Square for Restaurants store the OAuth application_id as
    // immutable internal metadata and use that — NOT source.name — to
    // filter the on-device dine-in Open Tickets list. So this spoof alone
    // doesn't make orders appear in the dine-in tab. What it DOES help with
    // is keeping the source label consistent across kiosk + till orders in
    // reporting / Dashboard, and avoiding any UI that surfaces source.name
    // as a "made by an outside app" label.
    source: { name: "Point of Sale" },
    // Fulfillment: PICKUP/PROPOSED for both kiosk + online checkout-link.
    // PICKUP routes the order into Square for Restaurants' "Online Orders /
    // Pickup" queue on the till — that's the ONE on-device tab that shows
    // orders from outside apps. Staff open the ticket from there to take
    // counter payment for unpaid orders. For kiosk orders that the kiosk
    // has already taken payment for (Teya / Square Terminal), the
    // kiosk-checkout route attaches a CASH tender after the fact, which
    // moves the order onto the KDS.
    fulfillments: [
      {
        type: "PICKUP",
        state: "PROPOSED",
        pickup_details: {
          recipient: { display_name: ticketName.slice(0, 60) },
          schedule_type: "ASAP",
          is_curbside_pickup: false,
          note: combinedNote || undefined,
        },
      },
    ],
    ...(combinedNote ? {
      note: combinedNote.slice(0, 500),
      reference_id: (tableNote || "ORDER").replace(/\s+/g, "-").toUpperCase().slice(0, 40),
    } : {}),
  };

  const pricedItems: PricedLineItem[] = items.map((item) => {
    const itemPrice = catalogPriceById.get(item.variationId) ?? 0;
    const mods = (item.modifiers ?? []).map((m) => ({
      name: m.name ?? "",
      pricePence: catalogPriceById.get(m.catalogObjectId) ?? 0,
      catalogObjectId: m.catalogObjectId,
    }));
    return {
      name: item.name ?? "Item",
      quantity: item.quantity,
      pricePence: itemPrice,
      variationId: item.variationId,
      ...(item.itemId ? { itemId: item.itemId } : {}),
      modifiers: mods,
    };
  });
  const rawTotalPence = pricedItems.reduce((sum, p) => {
    const modSum = p.modifiers.reduce((s, m) => s + m.pricePence, 0);
    return sum + (p.pricePence + modSum) * p.quantity;
  }, 0);

  return { order, prePopulated, pricedItems, rawTotalPence };
}

// Create a standalone Square Order (no hosted checkout) so we can charge it
// in-app via the Web Payments SDK. Returns the Square order id and computed
// total in pence (Square evaluates discounts server-side).
// Mark a Square Order as paid by attaching a CASH tender. Used by the
// kiosk flow when payment has been collected outside Square (Teya
// terminal, Square Terminal handled by Square's own webhook flow, or a
// staff "Mark Paid" action for cash). Once the tender is attached,
// Square treats the order as a completed sale: it leaves the till's
// Pickup queue and is routed to the KDS based on item categories.
//
// Idempotent on the supplied key — safe to retry. Logs but does not
// throw on conflict (the order may already have a tender if a previous
// attempt succeeded), so callers can fire-and-forget.
export async function payOrderWithCashTender(
  orderId: string,
  amountPence: number,
  idempotencyKey: string,
  customerId?: string,
): Promise<{ paymentId?: string; alreadyPaid?: boolean }> {
  const locationId = getLocationId();
  if (amountPence <= 0) {
    console.warn(`[SQUARE] payOrderWithCashTender: zero/negative amount for order ${orderId}, skipping`);
    return { alreadyPaid: true };
  }
  try {
    const data = await squareRequest("POST", "/v2/payments", {
      idempotency_key: idempotencyKey,
      source_id: "CASH",
      ...(customerId ? { customer_id: customerId } : {}),
      amount_money: { amount: amountPence, currency: "GBP" },
      cash_details: { buyer_supplied_money: { amount: amountPence, currency: "GBP" } },
      order_id: orderId,
      location_id: locationId,
    });
    const paymentId = data.payment?.id as string | undefined;
    console.log(`[SQUARE] CASH tender attached to order ${orderId} → payment ${paymentId ?? "(none)"} status ${data.payment?.status ?? "?"}`);
    return { paymentId };
  } catch (err: any) {
    // Square returns 4xx with "Order has already been paid" / similar
    // when a tender already covers the total. Treat as success.
    const msg = err?.message || "";
    if (err instanceof SquareError && err.statusCode >= 400 && err.statusCode < 500 &&
        /already.*(paid|tender)|tender.*total/i.test(msg)) {
      console.log(`[SQUARE] Order ${orderId} already paid — CASH tender skipped (${msg})`);
      return { alreadyPaid: true };
    }
    throw err;
  }
}

export async function createSquareOrderForCheckout(
  items: OrderLineItem[],
  tableNote?: string,
  customer?: CheckoutCustomer,
  discountPercent?: number,
  discountLabel?: string,
  excludeWithDeals?: boolean,
  orderNote?: string,
  orderNumber?: number,
  asOpenTicket?: boolean,
  applyDeals: boolean = true,
  attachedSquareCustomerId?: string,
): Promise<{ orderId: string; totalPence: number; pricedItems: PricedLineItem[]; orderVersion: number; orderDiscounts: any[] }> {
  const idempotencyKey = `order-create-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  const { order, pricedItems } = await buildSquareOrderBody(
    items, tableNote, customer, discountPercent, discountLabel, excludeWithDeals, orderNote, orderNumber, asOpenTicket, applyDeals, attachedSquareCustomerId,
  );
  // Capture the discounts we sent (member discount, deals) so they can be
  // included alongside the loyalty discount when we update the order later.
  const orderDiscounts: any[] = order.discounts ?? [];
  const data = await squareRequest("POST", "/v2/orders", {
    idempotency_key: idempotencyKey,
    order,
  });
  if (!data.order?.id) throw new Error("No order returned from Square");
  const totalPence = Number(data.order.total_money?.amount ?? data.order.net_amounts?.total_money?.amount ?? 0);
  const orderVersion = Number(data.order.version ?? 1);
  return { orderId: data.order.id as string, totalPence, pricedItems, orderVersion, orderDiscounts };
}

export async function createOrderCheckoutLink(
  items: OrderLineItem[],
  tableNote?: string,
  customer?: CheckoutCustomer,
  discountPercent?: number,
  discountLabel?: string,
  excludeWithDeals?: boolean,
  orderNote?: string,
  orderNumber?: number,
  applyDeals: boolean = true,
): Promise<{ url: string; linkId: string; squareOrderId: string; pricedItems: PricedLineItem[]; rawTotalPence: number }> {
  const idempotencyKey = `order-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  const { order, prePopulated, pricedItems, rawTotalPence } = await buildSquareOrderBody(
    items, tableNote, customer, discountPercent, discountLabel, excludeWithDeals, orderNote, orderNumber, false, applyDeals,
  );
  const body: any = {
    idempotency_key: idempotencyKey,
    order,
    checkout_options: {
      allow_tipping: false,
      ...(prePopulated ? { pre_populated_data: prePopulated } : {}),
    },
  };
  const data = await squareRequest("POST", "/v2/online-checkout/payment-links", body);
  if (!data.payment_link?.url) throw new Error("No checkout URL returned from Square");
  return {
    url: data.payment_link.url as string,
    linkId: (data.payment_link.id ?? "") as string,
    squareOrderId: (data.payment_link.order_id ?? "") as string,
    pricedItems,
    rawTotalPence,
  };
}

// ── Refunds ───────────────────────────────────────────────────────────────────

export async function createRefund(opts: {
  paymentId: string;
  amountPence: number;
  reason: string;
  idempotencyKey: string;
}): Promise<{ id: string; status: string }> {
  const data = await squareRequest("POST", "/v2/refunds", {
    idempotency_key: opts.idempotencyKey,
    payment_id: opts.paymentId,
    amount_money: {
      amount: opts.amountPence,
      currency: "GBP",
    },
    reason: opts.reason,
  });
  return data.refund;
}

// ── Square Terminal API ──────────────────────────────────────────────────────
//
// Square Terminal is Square's standalone payment device. The Terminal API
// lets us push a payment request to a paired terminal — the device lights
// up showing the amount and waits for the customer to tap / insert / swipe
// their card. This means kiosk customers can pay at the counter without
// staff having to open the ticket in Square POS first.
//
// Pairing flow:
//   1. POST /v2/devices/codes — generates a one-time code (e.g. "ABCDXYZ")
//   2. Staff types the code on the terminal under
//      Settings → Sign In → Sign in with code
//   3. Poll GET /v2/devices/codes/{id} until status === "PAIRED"
//   4. Save the returned device_id — it can be reused indefinitely
//
// Once paired, POST /v2/terminals/checkouts pushes a checkout to the
// device. Square fires `terminal.checkout.updated` webhooks as the status
// changes (PENDING → IN_PROGRESS → COMPLETED / CANCELED / FAILED).
//
// Docs: https://developer.squareup.com/docs/terminal-api/overview

export async function createTerminalDeviceCode(name: string): Promise<{
  id: string;
  code: string;
  status: string;
  pairBy: string | null;
}> {
  const data = await squareRequest("POST", "/v2/devices/codes", {
    idempotency_key: `pair-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    device_code: {
      name: (name || "The 147 Counter").slice(0, 128),
      product_type: "TERMINAL_API",
      location_id: getLocationId(),
    },
  });
  const dc = data.device_code || {};
  return {
    id: dc.id,
    code: dc.code,
    status: dc.status || "UNKNOWN",
    pairBy: dc.pair_by || null,
  };
}

export async function getTerminalDeviceCode(codeId: string): Promise<{
  id: string;
  code: string;
  status: string;
  deviceId: string | null;
  name: string | null;
} | null> {
  try {
    const data = await squareRequest("GET", `/v2/devices/codes/${codeId}`);
    const dc = data.device_code;
    if (!dc) return null;
    return {
      id: dc.id,
      code: dc.code,
      status: dc.status || "UNKNOWN",
      deviceId: dc.device_id || null,
      name: dc.name || null,
    };
  } catch (err) {
    if (err instanceof SquareError && err.statusCode === 404) return null;
    throw err;
  }
}

// Pushes a checkout to a paired terminal. The customer sees the amount on
// the device and taps / inserts / swipes their card. Use `referenceId` to
// link back to your local order (we set it to the app_order id as a string
// so the webhook handler can find the row).
export async function createTerminalCheckout(opts: {
  deviceId: string;
  amountPence: number;
  referenceId: string;
  note: string;
  idempotencyKey: string;
  orderId?: string;
  customerId?: string;
}): Promise<{ id: string; status: string }> {
  const data = await squareRequest("POST", "/v2/terminals/checkouts", {
    idempotency_key: opts.idempotencyKey,
    checkout: {
      amount_money: { amount: opts.amountPence, currency: "GBP" },
      reference_id: opts.referenceId.slice(0, 40),
      ...(opts.orderId ? { order_id: opts.orderId } : {}),
      ...(opts.customerId ? { customer_id: opts.customerId } : {}),
      note: opts.note.slice(0, 500),
      device_options: {
        device_id: opts.deviceId,
        skip_receipt_screen: true,
        tip_settings: { allow_tipping: false },
      },
    },
  }, opts.orderId || opts.customerId ? CUSTOMER_TERMINAL_API_VERSION : undefined);
  const c = data.checkout || {};
  return { id: c.id, status: c.status || "PENDING" };
}

export async function getTerminalCheckout(checkoutId: string): Promise<{
  id: string;
  status: string;
  referenceId: string | null;
  paymentIds: string[];
} | null> {
  try {
    const data = await squareRequest("GET", `/v2/terminals/checkouts/${checkoutId}`);
    const c = data.checkout;
    if (!c) return null;
    return {
      id: c.id,
      status: c.status || "UNKNOWN",
      referenceId: c.reference_id || null,
      paymentIds: c.payment_ids || [],
    };
  } catch (err) {
    if (err instanceof SquareError && err.statusCode === 404) return null;
    throw err;
  }
}

// ── Stock reconciliation helpers ─────────────────────────────────────────────

export interface CatalogVariation {
  variationId: string;
  variationName: string;   // e.g. "Regular", "Pint", "Bottle"
  itemId: string;          // parent Square ITEM id (groups sibling sizes)
  itemName: string;        // parent item name e.g. "Peroni"
  displayName: string;     // "Peroni – Bottle 330ml"
}

let catalogVariationsCache: { data: CatalogVariation[]; expiry: number } | null = null;

/** Fetch all Square catalog ITEM_VARIATIONs. Cached for 10 min. */
export async function listCatalogVariations(): Promise<CatalogVariation[]> {
  if (catalogVariationsCache && Date.now() < catalogVariationsCache.expiry) {
    return catalogVariationsCache.data;
  }
  if (!isConfigured()) return [];

  let allObjects: any[] = [];
  let cursor: string | null = null;
  do {
    const url = `/v2/catalog/list?types=ITEM${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const data = await squareRequest("GET", url);
    allObjects = allObjects.concat(data.objects || []);
    cursor = data.cursor || null;
  } while (cursor);

  const result: CatalogVariation[] = [];
  for (const obj of allObjects) {
    if (obj.type !== "ITEM") continue;
    const itemName: string = obj.item_data?.name || "Unknown";
    const variations: any[] = obj.item_data?.variations || [];
    for (const v of variations) {
      const variationName: string = v.item_variation_data?.name || "";
      const displayName = variationName && variationName !== "Regular" && variationName !== itemName
        ? `${itemName} – ${variationName}`
        : itemName;
      result.push({ variationId: v.id, variationName, itemId: obj.id, itemName, displayName });
    }
  }

  catalogVariationsCache = { data: result, expiry: Date.now() + 10 * 60 * 1000 };
  return result;
}

export function clearCatalogVariationsCache(): void {
  catalogVariationsCache = null;
}

/**
 * Returns units sold per Square catalog variation ID for COMPLETED orders
 * in the given ISO-8601 date range. Paginates automatically.
 */
export async function getSalesByVariation(
  startAt: string,
  endAt: string,
): Promise<Map<string, number>> {
  return (await getStockSalesByVariation(startAt, endAt)).quantities;
}

export async function getStockSalesByVariation(startAt: string, endAt: string): Promise<{
  quantities: Map<string, number>; netRevenuePence: Map<string, number | null>;
}> {
  if (!isConfigured()) throw new Error("Square POS is not configured.");
  const locationId = getLocationId();
  const totals = new Map<string, number>();
  const revenue = new Map<string, number | null>();
  const seen = new Set<string>();
  let cursor: string | undefined;

  do {
    const body: any = {
      location_ids: [locationId],
      query: {
        filter: {
          state_filter: { states: ["COMPLETED"] },
          date_time_filter: {
            closed_at: { start_at: startAt, end_at: endAt },
          },
        },
        sort: { sort_field: "CLOSED_AT", sort_order: "ASC" },
      },
      limit: 500,
    };
    if (cursor) body.cursor = cursor;

    const data = await squareRequest("POST", "/v2/orders/search", body);
    const orders: any[] = data.orders || [];
    for (const order of orders) {
      if (order.id && seen.has(order.id)) continue;
      if (order.id) seen.add(order.id);
      // Guard provider endpoint inclusivity: adjacent count periods must not overlap.
      if (order.closed_at && (new Date(order.closed_at) < new Date(startAt) || new Date(order.closed_at) >= new Date(endAt))) continue;
      accumulateStockOrder(order, totals, revenue);
    }
    cursor = data.cursor;
  } while (cursor);

  return { quantities: totals, netRevenuePence: revenue };
}

// Cancels a pending / in-progress terminal checkout. Used if staff need to
// abort a charge (e.g. customer changed their mind). Errors are swallowed
// because the local DB cancel is the source of truth.
export async function cancelTerminalCheckout(checkoutId: string): Promise<boolean> {
  try {
    await squareRequest("POST", `/v2/terminals/checkouts/${checkoutId}/cancel`, {});
    return true;
  } catch (err: any) {
    console.error(`[SQUARE-TERMINAL] cancelTerminalCheckout(${checkoutId}) failed:`, err?.message || err);
    return false;
  }
}

export async function updateSquareSubscriptionCard(subscriptionId: string, cardId: string, version: number) {
  const data = await squareRequest("PUT", `/v2/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    subscription: { card_id: cardId, version },
  });
  return data.subscription;
}
