/**
 * KioskPaymentProvider: the single owner of protected kiosk checkout.
 *
 * Invariants:
 * - One submission at a time (ref-serialised, not just state).
 * - attemptToken is persisted BEFORE checkout is sent; nothing personal is stored.
 * - POST checkout is never re-sent automatically. Recovery and close are read-only for payments.
 * - Unresolved attempts keep the kiosk locked (no idle reset, Done, back or attract).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from "react";
import { Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import type {
  KioskCheckoutRequest,
  KioskCheckoutResult,
  KioskRecoveryState,
  CloseUnusedKioskAttempt200,
  KioskReceipt,
} from "@workspace/api-client-react";
import { IS_TRIAL, kioskFetch, checkApiHealth, kioskStorageScope } from "@/lib/query-client";
import { useKiosk } from "@/contexts/KioskContext";
import { useCart } from "@/contexts/CartContext";
import { KioskReceiptPanel } from "@/components/KioskReceiptPanel";
import { trackKioskEvent } from "@/lib/analytics";
import Colors from "@/constants/colors";

const STORAGE_KEY = `the147.kiosk.pendingPayment.v1:${kioskStorageScope()}`;
const POLL_MS = 4000;
const TOKEN_RE = /^[a-f0-9]{64}$/;

type Phase =
  | "idle"
  | "restoring"
  | "submitting"
  | "checking"
  | "returnable"
  | "accepted"
  | "blocked";

type Stored = { attemptToken: string; savedAt: number };

export type CheckoutPayload = Omit<KioskCheckoutRequest, "attemptToken">;
export type BeginResult = { ok: true } | { ok: false; message: string };

interface PaymentContextValue {
  beginCheckout: (payload: CheckoutPayload) => Promise<BeginResult>;
  phase: Phase;
  isOffline: boolean;
  apiReachable: boolean | null;
  paymentActive: boolean;
  checkConnection: () => void;
}

const PaymentContext = createContext<PaymentContextValue | null>(null);

async function readStored(): Promise<Stored | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  const v = JSON.parse(raw);
  if (!v || typeof v.attemptToken !== "string" || !TOKEN_RE.test(v.attemptToken)) throw new Error("Saved payment record unreadable");
  return v as Stored;
}
async function writeStored(v: Stored) { await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(v)); }

export function KioskPaymentProvider({ children }: { children: ReactNode }) {
  const { setPaymentLocked, resetIdle, showAttract } = useKiosk();
  const { clearCart } = useCart();
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>("restoring");
  const [message, setMessage] = useState("");
  const [checkout, setCheckout] = useState<KioskCheckoutResult | null>(null);
  const [paymentResolved, setPaymentResolved] = useState(false);
  const [memberUsed, setMemberUsed] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(true);
  const [apiReachable, setApiReachable] = useState<boolean | null>(null);

  const submitRef = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const phaseRef = useRef<Phase>("restoring");
  const recoveryInFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const go = useCallback((p: Phase) => { phaseRef.current = p; setPhase(p); }, []);

  // Lock whenever anything other than plain shopping is happening.
  useEffect(() => { setPaymentLocked(phase !== "idle"); }, [phase, setPaymentLocked]);

  const applyRecovery = useCallback(async (rs: KioskRecoveryState) => {
    const resolved = rs.paymentStatus === "paid" || rs.paymentStatus === "cancelled";
    if (rs.state === "accepted" && rs.checkout) {
      const next = rs.checkout;
      // Only replace when content changes, so the receipt panel doesn't restart each poll.
      setCheckout((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      if (resolved) setPaymentResolved(true);
      setMessage(rs.message);
      go("accepted");
      return;
    }
    if (rs.state === "ready" || rs.state === "rejected" || rs.state === "closed") {
      setMessage(rs.message || "No payment was started for this order.");
      go("returnable");
      return;
    }
    if (resolved && rs.checkout) {
      const next = rs.checkout;
      setCheckout((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      setPaymentResolved(true); go("accepted"); return;
    }
    setMessage(rs.message || "Still confirming with the card system.");
    go("checking");
  }, [go]);

  const runRecovery = useCallback(async () => {
    const token = tokenRef.current;
    if (!token || recoveryInFlight.current) return;
    recoveryInFlight.current = true;
    setChecking(true);
    try {
      const res = await kioskFetch("POST", "/api/orders/kiosk-recovery", { attemptToken: token });
      if (!mounted.current || tokenRef.current !== token) return;
      if (res.status === 404 || res.status === 410 || res.status === 400) {
        setMessage("This payment record could not be found. Please ask a member of staff before paying again.");
        go("blocked");
        return;
      }
      if (!res.ok) { setMessage("Still checking. The card system has not answered yet."); return; }
      setApiReachable(true);
      const state = await res.json() as KioskRecoveryState;
      if (!mounted.current || tokenRef.current !== token) return;
      await applyRecovery(state);
    } catch {
      if (mounted.current) setMessage("Connection lost. We will keep checking automatically.");
    } finally {
      recoveryInFlight.current = false;
      if (mounted.current) setChecking(false);
    }
  }, [applyRecovery, go]);

  // Restore on start: any saved token resumes recovery, never resends.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await readStored();
        if (!active) return;
        if (!saved) { go("idle"); return; }
        tokenRef.current = saved.attemptToken;
        setMessage("Checking the last payment on this kiosk.");
        go("checking");
        void runRecovery();
      } catch {
        if (!active) return;
        setMessage("The kiosk could not read its last payment record. Please ask a member of staff.");
        go("blocked");
      }
    })();
    return () => { active = false; };
  }, [go, runRecovery]);

  // Automatic read-only polling while unresolved.
  useEffect(() => {
    if (phase !== "checking") return;
    const t = setInterval(() => { void runRecovery(); }, POLL_MS);
    return () => clearInterval(t);
  }, [phase, runRecovery]);

  // Accepted but payment unresolved: poll recovery as a second authoritative source.
  useEffect(() => {
    if (phase !== "accepted" || paymentResolved) return;
    const t = setInterval(() => { void runRecovery(); }, POLL_MS * 2);
    return () => clearInterval(t);
  }, [phase, paymentResolved, runRecovery]);

  // Connectivity: instant web events + bounded health probe.
  const probe = useCallback(async () => {
    const ok = await checkApiHealth();
    if (mounted.current) setApiReachable(ok);
  }, []);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    setBrowserOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    const on = () => { setBrowserOnline(true); void probe(); };
    const off = () => { setBrowserOnline(false); setApiReachable(false); };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [probe]);
  const isOffline = !browserOnline || apiReachable === false;
  useEffect(() => {
    void probe();
    const t = setInterval(() => { void probe(); }, isOffline ? 5000 : 20000);
    return () => clearInterval(t);
  }, [probe, isOffline]);
  // Restoration triggers recovery only.
  const wasOffline = useRef(false);
  useEffect(() => {
    if (wasOffline.current && !isOffline && tokenRef.current && phaseRef.current !== "idle") void runRecovery();
    wasOffline.current = isOffline;
  }, [isOffline, runRecovery]);

  const beginCheckout = useCallback(async (payload: CheckoutPayload): Promise<BeginResult> => {
    if (submitRef.current || phaseRef.current !== "idle") return { ok: false, message: "A payment is already in progress." };
    if (isOffline) return { ok: false, message: "The kiosk is offline. Payment is paused until the connection returns." };
    submitRef.current = true;
    go("submitting");
    setCountdown(60);
    setMessage(""); setPaymentResolved(false); setCheckout(null);
    setMemberUsed(!!payload.memberReference);
    let token: string;
    try {
      const res = await kioskFetch("POST", "/api/orders/kiosk-attempt");
      const data = await res.json().catch(() => null) as { attemptToken?: string } | null;
      if (!res.ok || !data?.attemptToken || !TOKEN_RE.test(data.attemptToken)) throw new Error("bad attempt");
      token = data.attemptToken;
    } catch {
      submitRef.current = false; go("idle");
      return { ok: false, message: "We could not reach the order system. Nothing was charged. Please try again." };
    }
    tokenRef.current = token;
    try {
      await writeStored({ attemptToken: token, savedAt: Date.now() });
    } catch {
      // Nothing was sent. Try to close; otherwise keep blocked for staff.
      try {
        const c = await kioskFetch("POST", "/api/orders/kiosk-attempt/close", { attemptToken: token });
        const cd = await c.json().catch(() => null) as CloseUnusedKioskAttempt200 | null;
        if (c.ok && cd?.closed) { tokenRef.current = null; submitRef.current = false; go("idle"); return { ok: false, message: "The kiosk could not save the payment safely. Nothing was charged. Please ask staff." }; }
      } catch {}
      setMessage("The kiosk could not save this payment safely. Nothing was sent to the card terminal. Please ask staff.");
      submitRef.current = false; go("blocked");
      return { ok: true };
    }
    trackKioskEvent("kiosk_order_submitted", { item_count: payload.items.reduce((s, i) => s + i.quantity, 0) });
    try {
      const res = await kioskFetch("POST", "/api/orders/kiosk-checkout", { ...payload, attemptToken: token } satisfies KioskCheckoutRequest);
      const data = await res.json().catch(() => null) as any;
      if (res.status === 200 && data && Number.isFinite(data.appOrderId)) {
        const result = data as KioskCheckoutResult;
        setCheckout(result);
        trackKioskEvent("kiosk_order_accepted", { terminal_requested: !!result.terminalCheckoutPushed });
        go("accepted");
      } else if (res.status === 202 || data?.recoveryRequired) {
        setMessage(data?.message || "Confirming with the card system.");
        go("checking");
        void runRecovery();
      } else {
        trackKioskEvent("kiosk_order_failed", { reason: data?.terminalUnavailable ? "terminal_unavailable" : (data?.kitchenClosed || data?.barClosed) ? "ordering_closed" : "request_error" });
        setMessage(data?.message || "The order was not accepted.");
        go("checking");
        void runRecovery();
      }
    } catch {
      trackKioskEvent("kiosk_order_failed", { reason: "request_error" });
      setMessage("The connection dropped while sending your order. Checking whether it reached us.");
      go("checking");
      void runRecovery();
    } finally {
      submitRef.current = false;
    }
    return { ok: true };
  }, [go, isOffline, runRecovery]);

  const returnToBasket = useCallback(async () => {
    const token = tokenRef.current;
    if (!token || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await kioskFetch("POST", "/api/orders/kiosk-attempt/close", { attemptToken: token });
      const data = await res.json().catch(() => null) as CloseUnusedKioskAttempt200 | null;
      if (res.status === 409 || !res.ok || !data?.closed) {
        setMessage("This payment is still being processed. Please wait. Do not pay again.");
        go("checking");
        return;
      }
      await AsyncStorage.removeItem(STORAGE_KEY);
      tokenRef.current = null;
      setCheckout(null); setMessage("");
      go("idle");
      resetIdle();
    } catch {
      setMessage("Could not reach the order system to release this payment. Try again in a moment.");
    } finally {
      if (mounted.current) setActionBusy(false);
    }
  }, [actionBusy, go, resetIdle]);

  const finish = useCallback(async () => {
    if (actionBusy || phaseRef.current !== "accepted" || !paymentResolved) return;
    setActionBusy(true);
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
    } catch {
      setMessage("The kiosk could not clear this payment record. Please ask staff.");
      setActionBusy(false);
      return;
    }
    tokenRef.current = null;
    setCheckout(null); setPaymentResolved(false); setMessage(""); setActionBusy(false);
    phaseRef.current = "idle";
    setPaymentLocked(false);
    setPhase("idle");
    clearCart();
    router.replace("/");
    showAttract();
  }, [actionBusy, paymentResolved, clearCart, router, setPaymentLocked, showAttract]);

  // Auto-finish 60s after a resolved acceptance (never while unresolved).
  const [countdown, setCountdown] = useState(60);
  const finishRef = useRef(finish); finishRef.current = finish;
  useEffect(() => {
    if (phase !== "accepted" || !paymentResolved || receiptBusy) return;
    setCountdown(60);
    const t = setInterval(() => setCountdown((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(t);
  }, [phase, paymentResolved, receiptBusy]);
  useEffect(() => {
    if (countdown === 0 && phase === "accepted" && paymentResolved) void finishRef.current();
  }, [countdown, phase, paymentResolved]);

  const onPaymentState = useCallback(() => setPaymentResolved(true), []);

  const value = useMemo<PaymentContextValue>(() => ({
    beginCheckout, phase, isOffline, apiReachable,
    paymentActive: phase !== "idle",
    checkConnection: () => { void probe(); },
  }), [beginCheckout, phase, isOffline, apiReachable, probe]);

  const modalVisible = phase !== "idle" && phase !== "restoring";

  return (
    <PaymentContext.Provider value={value}>
      {children}
      {isOffline && !modalVisible && <KioskOfflineBanner floating />}
      <Modal visible={modalVisible} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => {}}>
        <View style={s.root} testID="payment-recovery">
          {IS_TRIAL && <Text style={s.trial}>TEST MODE · Simulated payments only</Text>}
          {isOffline && <KioskOfflineBanner />}
          <ScrollView contentContainerStyle={s.scroll}>
            {phase === "accepted" && checkout ? (
              <AcceptedView
                checkout={checkout}
                memberUsed={memberUsed}
                paymentResolved={paymentResolved}
                receiptBusy={receiptBusy}
                countdown={countdown}
                actionBusy={actionBusy}
                setReceiptBusy={setReceiptBusy}
                onPaymentState={onPaymentState}
                onDone={() => { void finish(); }}
                 onCheck={() => { void runRecovery(); }}
                 checking={checking}
                 isOffline={isOffline}
                message={message}
              />
            ) : (
              <RecoveryView
                phase={phase}
                message={message}
                checking={checking}
                actionBusy={actionBusy}
                isOffline={isOffline}
                onCheck={() => { resetIdle(); void runRecovery(); }}
                onReturn={() => { void returnToBasket(); }}
              />
            )}
          </ScrollView>
        </View>
      </Modal>
    </PaymentContext.Provider>
  );
}

export function useKioskPayment() {
  const ctx = useContext(PaymentContext);
  if (!ctx) throw new Error("useKioskPayment must be used within KioskPaymentProvider");
  return ctx;
}

export function KioskOfflineBanner({ floating }: { floating?: boolean }) {
  return (
    <View testID="kiosk-offline-banner" accessibilityRole="alert" accessibilityLiveRegion="assertive"
      pointerEvents="none" style={[s.banner, floating && s.bannerFloating]}>
      <Ionicons name="cloud-offline-outline" size={22} color={Colors.brand.dark} />
      <Text style={s.bannerText}>Connection lost · You can keep browsing · Card payment is paused</Text>
    </View>
  );
}

function Pulse() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== "web" }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={s.pulseWrap}>
      <Animated.View style={[s.pulseRing, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }] }]} />
      <View style={s.pulseCore}><Ionicons name="card-outline" size={44} color={Colors.brand.dark} /></View>
    </View>
  );
}

function RecoveryView({ phase, message, checking, actionBusy, isOffline, onCheck, onReturn }: {
  phase: Phase; message: string; checking: boolean; actionBusy: boolean; isOffline: boolean;
  onCheck: () => void; onReturn: () => void;
}) {
  const returnable = phase === "returnable";
  const blocked = phase === "blocked";
  const title = phase === "submitting" ? "Sending your order" : returnable ? "Payment not started" : blocked ? "Please ask staff" : "Checking payment";
  return (
    <View style={s.card}>
      {returnable ? (
        <View style={[s.pulseCore, { backgroundColor: Colors.brand.blue }]}><Ionicons name="arrow-undo" size={44} color={Colors.brand.white} /></View>
      ) : blocked ? (
        <View style={[s.pulseCore, { backgroundColor: Colors.brand.red }]}><Ionicons name="hand-left-outline" size={44} color={Colors.brand.white} /></View>
      ) : <Pulse />}
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
      {!returnable && (
        <View style={s.warn} accessibilityRole="alert">
          <Ionicons name="warning-outline" size={26} color={Colors.brand.dark} />
          <Text style={s.warnText}>Do not pay again</Text>
        </View>
      )}
      <Text style={s.body} accessibilityLiveRegion="polite">
        {phase === "submitting" ? "Keep this screen open. Your order is on its way to the counter." :
          message || "We are confirming with the card system. This screen will update by itself."}
      </Text>
      {returnable ? (
        <Text style={s.small}>Your basket is still here. You can return to it and try again.</Text>
      ) : (
        <Text style={s.small}>
          {blocked ? "A staff member can look up this payment. This kiosk stays on this screen until it is resolved."
            : isOffline ? "Waiting for the connection. We will check automatically as soon as it returns."
            : "Checking automatically every few seconds."}
        </Text>
      )}
      {phase !== "submitting" && (
        <View style={s.actions}>
          <Pressable testID="payment-check-again" accessibilityRole="button" accessibilityLabel="Check payment"
            disabled={checking} onPress={onCheck}
            style={({ pressed }) => [s.ghost, (pressed || checking) && { opacity: 0.6 }]}>
            <Ionicons name="refresh" size={22} color={Colors.brand.gold} />
            <Text style={s.ghostText}>{checking ? "Checking…" : "Check payment"}</Text>
          </Pressable>
          {returnable && (
            <Pressable testID="payment-return-basket" accessibilityRole="button" accessibilityLabel="Return to basket"
              disabled={actionBusy} onPress={onReturn}
              style={({ pressed }) => [s.primary, (pressed || actionBusy) && { opacity: 0.7 }]}>
              <Ionicons name="basket-outline" size={22} color={Colors.brand.white} />
              <Text style={s.primaryText}>{actionBusy ? "Releasing…" : "Return to basket"}</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function AcceptedView({ checkout, memberUsed, paymentResolved, receiptBusy, countdown, actionBusy, setReceiptBusy, onPaymentState, onDone, onCheck, checking, isOffline, message }: {
  checkout: KioskCheckoutResult; memberUsed: boolean; paymentResolved: boolean; receiptBusy: boolean; countdown: number;
  actionBusy: boolean; setReceiptBusy: (b: boolean) => void; onPaymentState: () => void; onDone: () => void; message: string;
  onCheck: () => void; checking: boolean; isOffline: boolean;
}) {
  // Trial servers attach a labelled simulated receipt to the checkout result.
  const raw = (checkout as KioskCheckoutResult & { receipt?: KioskReceipt }).receipt;
  const testReceipt = IS_TRIAL && raw?.simulated === true ? raw : undefined;
  return (
    <View style={s.card}>
      <View style={[s.pulseCore, { backgroundColor: Colors.brand.blue }]}><Ionicons name="checkmark" size={56} color={Colors.brand.white} /></View>
      <Text accessibilityRole="header" style={s.title}>{IS_TRIAL ? "Test order received" : "Order received"}</Text>
      {!paymentResolved && <View style={s.warn} accessibilityRole="alert">
        <Text style={s.warnText}>Do not pay again</Text>
      </View>}
      <Text style={s.body}>
        {IS_TRIAL ? "Simulated terminal handoff — no payment or real order created" : "Tap, insert or swipe your card on the terminal at the counter"}
      </Text>
      {checkout.fulfilment === "collect" ? (
        <Text testID="collection-confirmation" style={s.gold}>COLLECT — please collect from the counter when your order number is called.</Text>
      ) : !!checkout.tableNote && <Text style={s.gold}>{checkout.tableNote}</Text>}
      {checkout.memberDiscountPercent !== undefined && (
        <Text style={s.ok}>{IS_TRIAL ? `${checkout.memberDiscountPercent}% member discount simulated` : `${checkout.memberDiscountPercent}% member discount applied to eligible items`}</Text>
      )}
      {checkout.customerLinked && (
        <Text testID="checkout-customer-linked" style={s.ok}>{IS_TRIAL
          ? "Simulated customer linked. No real Rewards points are earned."
          : "Customer linked to this order."}</Text>
      )}
      {!IS_TRIAL && checkout.loyaltyEligible && (
        <Text style={s.small}>Rewards points depend on the programme’s rules and confirmed payment.</Text>
      )}
      {memberUsed && checkout.customerLinked === false && (
        <Text style={s.small}>Customer linking was not confirmed. Please ask staff.</Text>
      )}
      {memberUsed && checkout.memberDiscountEligible && !checkout.memberDiscountApplied && (
        <Text style={s.small}>No items in this order qualified for the member discount.</Text>
      )}
      <Text style={s.ticketLabel}>YOUR ORDER NUMBER</Text>
      <Text style={s.ticket} testID="payment-ticket-number">{checkout.ticketNumber}</Text>
      <KioskReceiptPanel orderId={checkout.appOrderId} receiptToken={checkout.receiptToken}
        key={`${checkout.appOrderId}:${testReceipt ? "sim" : "net"}`}
        testReceipt={testReceipt} onBusyChange={setReceiptBusy} onPaymentState={onPaymentState} />
      {IS_TRIAL && !paymentResolved && (
        <Text style={s.small}>Test mode: waiting for the simulated payment result.</Text>
      )}
      {!paymentResolved && !!message && <Text style={s.small}>{message}</Text>}
      {!paymentResolved && <Pressable testID="payment-check-again" accessibilityRole="button"
        onPress={onCheck} disabled={checking || isOffline}
        style={[s.primary, (checking || isOffline) && { opacity: 0.5 }]}>
        <Text style={s.primaryText}>{checking ? "Checking…" : "Check payment"}</Text>
      </Pressable>}
      {!paymentResolved && (
        <View style={s.warn}><Ionicons name="warning-outline" size={22} color={Colors.brand.dark} /><Text style={s.warnText}>Do not pay again</Text></View>
      )}
      <Text style={s.small}>
        {!paymentResolved ? "Done becomes available once payment is confirmed." : receiptBusy ? "Please wait — printing your receipt" : `Returning to start screen in ${countdown}s`}
      </Text>
      <Pressable testID="payment-done" accessibilityRole="button" accessibilityLabel="Done"
        accessibilityState={{ disabled: !paymentResolved || actionBusy }}
        disabled={!paymentResolved || actionBusy} onPress={onDone}
        style={({ pressed }) => [s.primary, s.done, (!paymentResolved || actionBusy) ? { opacity: 0.4 } : pressed && { opacity: 0.85 }]}>
        <Text style={[s.primaryText, { fontSize: 22 }]}>Done</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.brand.dark },
  trial: { backgroundColor: Colors.brand.gold, color: Colors.brand.dark, textAlign: "center", padding: 8, fontWeight: "700" },
  scroll: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 680, alignItems: "center", gap: 14 },
  pulseWrap: { width: 120, height: 120, alignItems: "center", justifyContent: "center" },
  pulseRing: { position: "absolute", width: 110, height: 110, borderRadius: 55, borderWidth: 3, borderColor: Colors.brand.gold },
  pulseCore: { width: 100, height: 100, borderRadius: 50, backgroundColor: Colors.brand.gold, alignItems: "center", justifyContent: "center" },
  title: { color: Colors.brand.white, fontSize: 36, fontWeight: "800", textAlign: "center", marginTop: 6 },
  warn: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: Colors.brand.gold, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 10 },
  warnText: { color: Colors.brand.dark, fontSize: 20, fontWeight: "900", letterSpacing: 0.5, textTransform: "uppercase" },
  body: { color: "rgba(255,255,255,0.8)", fontSize: 19, lineHeight: 27, textAlign: "center", maxWidth: 560 },
  small: { color: "rgba(255,255,255,0.5)", fontSize: 15, textAlign: "center", maxWidth: 520 },
  gold: { color: Colors.brand.gold, fontSize: 16, fontWeight: "700", textAlign: "center" },
  ok: { color: "#baf5c2", fontSize: 15, fontWeight: "700", textAlign: "center" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 14, justifyContent: "center", marginTop: 12 },
  ghost: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1.5, borderColor: Colors.brand.gold, borderRadius: 16, paddingHorizontal: 26 },
  ghostText: { color: Colors.brand.gold, fontSize: 18, fontWeight: "800" },
  primary: { minHeight: 60, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: Colors.brand.blue, borderRadius: 16, paddingHorizontal: 28 },
  primaryText: { color: Colors.brand.white, fontSize: 18, fontWeight: "800" },
  done: { minWidth: 240, marginTop: 8 },
  ticketLabel: { fontSize: 12, fontWeight: "800", letterSpacing: 4, color: "rgba(255,255,255,0.45)", marginTop: 8 },
  ticket: { fontSize: 140, lineHeight: 156, fontWeight: "800", color: Colors.brand.blue },
  banner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: Colors.brand.gold, paddingVertical: 10, paddingHorizontal: 16 },
  bannerFloating: { position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 50, elevation: 50 },
  bannerText: { color: Colors.brand.dark, fontSize: 16, fontWeight: "800", textAlign: "center", flexShrink: 1 },
});
