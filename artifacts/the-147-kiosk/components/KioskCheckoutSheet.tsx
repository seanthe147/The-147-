import React, { useEffect, useMemo, useState, useCallback } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCart } from "@/contexts/CartContext";
import { useKiosk } from "@/contexts/KioskContext";
import { useResponsive } from "@/hooks/useResponsive";
import { IS_TRIAL, kioskFetch } from "@/lib/query-client";
import Colors from "@/constants/colors";
import { KioskReceiptPanel } from "./KioskReceiptPanel";
import { KioskMemberQrScanner } from "./KioskMemberQrScanner";
import { KioskIdlePrompt } from "./KioskIdlePrompt";
import type { KioskReceipt, KioskCheckoutRequest } from "@workspace/api-client-react";
import { trackKioskEvent } from "@/lib/analytics";

function formatPrice(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

interface KioskCheckoutSheetProps {
  visible: boolean;
  onClose: () => void;
}

type Step = "cart" | "details" | "confirmation";

function NumPad({
  onPress,
  onBackspace,
}: {
  onPress: (digit: string) => void;
  onBackspace: () => void;
}) {
  const keys: (string | "back")[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"];
  return (
    <View style={padStyles.grid}>
      {keys.map((k, idx) => {
        if (k === "") return <View key={`spacer-${idx}`} style={padStyles.cell} />;
        if (k === "back") {
          return (
            <Pressable
              key="back"
              testID="table-backspace"
              onPress={onBackspace}
              style={({ pressed }) => [padStyles.cell, padStyles.btn, padStyles.btnGhost, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="backspace-outline" size={32} color={Colors.brand.blue} />
            </Pressable>
          );
        }
        return (
          <Pressable
            key={k}
            testID={`table-key-${k}`}
            onPress={() => onPress(k)}
            style={({ pressed }) => [padStyles.cell, padStyles.btn, pressed && { opacity: 0.7 }]}
          >
            <Text style={padStyles.btnText}>{k}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function KioskCheckoutSheet({ visible, onClose }: KioskCheckoutSheetProps) {
  const insets = useSafeAreaInsets();
  const { isTablet, isLandscape, width } = useResponsive(640);
  const contentMaxWidth = isTablet ? Math.min(width - 48, isLandscape ? 1100 : 760) : Math.min(width, 640);
  const useTwoColumn = isTablet && (isLandscape || width >= 900);
  const { items, updateQuantity, totalPrice, clearCart } = useCart();
  const { resetIdle, showAttract, idlePromptVisible, idleSecondsRemaining, endIdleSession } = useKiosk();
  const [step, setStep] = useState<Step>("cart");
  const [name, setName] = useState("");
  const [tableNumber, setTableNumber] = useState("");
  const [fulfilment, setFulfilment] = useState<"table" | "collect">("table");
  const [memberReference, setMemberReference] = useState("");
  const [memberDiscountPercent, setMemberDiscountPercent] = useState<number | null>(null);
  const [memberMessage, setMemberMessage] = useState("");
  const [scannerVisible, setScannerVisible] = useState(false);
  const [checkingMember, setCheckingMember] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    ticketNumber: number;
    appOrderId: number;
    terminalPushed: boolean;
    fulfilment: "table" | "collect";
    receiptToken?: string;
    testReceipt?: KioskReceipt;
    memberDiscountPercent?: number;
    memberDiscountApplied?: boolean;
  } | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [countdown, setCountdown] = useState(60);

  const reset = useCallback(() => {
    setStep("cart");
    setName("");
    setTableNumber("");
    setFulfilment("table");
    setMemberReference("");
    setMemberDiscountPercent(null);
    setMemberMessage("");
    setScannerVisible(false);
    setCheckingMember(false);
    setSubmitting(false);
    setConfirmation(null);
    setCountdown(60);
    setReceiptBusy(false);
  }, []);

  useEffect(() => {
    if (!visible) reset();
  }, [visible, reset]);

  useEffect(() => {
    if (!visible || !receiptBusy) return;
    resetIdle();
    const timer = setInterval(resetIdle, 5000);
    return () => clearInterval(timer);
  }, [visible, receiptBusy, resetIdle]);

  useEffect(() => {
    if (step !== "confirmation" || receiptBusy) return;
    setCountdown(60);
    const interval = setInterval(() => {
      setCountdown((n) => {
        if (n <= 1) {
          clearCart();
          onClose();
          showAttract();
          return 0;
        }
        return n - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [step, receiptBusy, clearCart, onClose, showAttract]);

  const canContinue = items.length > 0;
  const canSubmit =
    canContinue &&
    name.trim().length >= 2 &&
    (fulfilment === "collect" || /^[1-9]\d{0,2}$/.test(tableNumber.trim()));
  const totalQty = useMemo(() => items.reduce((s, i) => s + i.quantity, 0), [items]);

  const handleMemberQr = useCallback(async (reference: string) => {
    setScannerVisible(false);
    setCheckingMember(true);
    setMemberMessage("");
    try {
      const response = await kioskFetch("POST", "/api/orders/kiosk-member-discount", { reference });
      const result = await response.json();
      if (!response.ok || result?.eligible !== true || !Number.isFinite(result.discountPercent)) {
        trackKioskEvent("kiosk_member_login_result", { outcome: response.ok ? "not_eligible" : "request_error" });
        setMemberReference("");
        setMemberDiscountPercent(null);
        setMemberMessage(result?.message || "We couldn’t verify the member QR. Please ask staff.");
        return;
      }
      setMemberReference(reference);
      trackKioskEvent("kiosk_member_login_result", { outcome: "verified" });
      setMemberDiscountPercent(result.discountPercent);
      setMemberMessage(IS_TRIAL
        ? `Test member accepted · ${result.discountPercent}% simulated discount`
        : `${result.discountPercent}% member discount on eligible items`);
    } catch (error: any) {
      trackKioskEvent("kiosk_member_login_result", { outcome: "request_error" });
      setMemberReference("");
      setMemberDiscountPercent(null);
      setMemberMessage(error?.message || "Couldn’t check the member code. Please try again.");
    } finally {
      setCheckingMember(false);
    }
  }, []);

  const renderMemberDiscount = () => (
    <View style={styles.memberCard}>
      <View style={styles.memberCopy}>
        <Text style={styles.memberTitle}>Member check in</Text>
        <Text style={styles.memberDescription}>
          Scan your member QR. The kiosk checks your active plan and applies its discount to eligible items.
        </Text>
        {!!memberMessage && (
          <Text accessibilityRole="text" style={[
            styles.memberStatus,
            memberDiscountPercent !== null && styles.memberStatusSuccess,
          ]}>{memberMessage}</Text>
        )}
      </View>
      {checkingMember ? <ActivityIndicator color={Colors.brand.gold} /> : (
        <View style={styles.memberActions}>
          <Pressable
            accessibilityRole="button"
            testID="member-check-in"
            accessibilityLabel={memberReference ? "Member check in again" : "Member check in"}
            onPress={() => { setMemberMessage(""); setScannerVisible(true); }}
            style={({ pressed }) => [styles.memberButton, pressed && { opacity: 0.8 }]}
          >
            <Ionicons name="qr-code-outline" size={22} color={Colors.brand.white} />
            <Text style={styles.memberButtonText}>{memberReference ? "Check in again" : "Member check in"}</Text>
          </Pressable>
          {memberReference && (
            <Pressable
              accessibilityRole="button"
              onPress={() => { setMemberReference(""); setMemberDiscountPercent(null); setMemberMessage("Member QR removed."); }}
              style={styles.memberRemove}
            ><Text style={styles.memberRemoveText}>Remove</Text></Pressable>
          )}
        </View>
      )}
    </View>
  );

  const renderFulfilmentChoice = () => (
    <View style={{ gap: 12, marginBottom: 20 }}>
      <Text style={styles.sectionTitle}>How would you like your order?</Text>
      <View style={{ flexDirection: "row", gap: 12 }}>
        {(["table", "collect"] as const).map((choice) => (
          <Pressable key={choice} testID={`fulfilment-${choice}`}
            accessibilityRole="button"
            accessibilityLabel={choice === "collect" ? "Collect" : "Table service"}
            accessibilityState={{ selected: fulfilment === choice }}
            onPress={() => { resetIdle(); setFulfilment(choice); }}
            style={{
              flex: 1, minHeight: 64, borderRadius: 12, borderWidth: 2,
              borderColor: fulfilment === choice ? Colors.brand.gold : "rgba(255,255,255,0.2)",
              backgroundColor: fulfilment === choice ? "rgba(212,168,67,0.16)" : "transparent",
              alignItems: "center", justifyContent: "center", padding: 12, gap: 6,
            }}>
            <Ionicons name={choice === "collect" ? "bag-handle-outline" : "restaurant-outline"}
              size={26} color={fulfilment === choice ? Colors.brand.gold : Colors.brand.white} />
            <Text style={{ color: Colors.brand.white, fontWeight: "800", fontSize: 18 }}>
              {choice === "collect" ? "Collect" : "Table service"}
            </Text>
          </Pressable>
        ))}
      </View>
      {fulfilment === "collect" && (
        <Text testID="collection-instructions" style={styles.sectionSub}>
          Collect from the counter when your order number is called. No table number needed.
        </Text>
      )}
    </View>
  );

  const handleSubmit = async () => {
    if (!canSubmit || submitting) return;
    trackKioskEvent("kiosk_order_submitted", { item_count: totalQty });
    setSubmitting(true);
    try {
      const payload: KioskCheckoutRequest = {
        items: items.map((i) => ({
          variationId: i.variationId,
          itemId: i.itemId,
          name: i.name,
          price: i.price,
          quantity: i.quantity,
          ...(i.modifiers?.length ? { modifiers: i.modifiers } : {}),
        })),
        customerName: name.trim(),
        fulfilment,
        ...(fulfilment === "table" ? { tableNumber: tableNumber.trim() } : {}),
        ...(memberReference ? { memberReference } : {}),
      };
      const res = await kioskFetch("POST", "/api/orders/kiosk-checkout", payload);
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) {
        if (data?.terminalUnavailable) {
          trackKioskEvent("kiosk_order_failed", { reason: "terminal_unavailable" });
          Alert.alert(
            "Card payment unavailable",
            data?.message || "We couldn't reach the card terminal. Please order at the counter.",
            [{ text: "OK", onPress: () => { clearCart(); onClose(); showAttract(); } }]
          );
          return;
        }
        if (data?.kitchenClosed || data?.barClosed) {
          trackKioskEvent("kiosk_order_failed", { reason: "ordering_closed" });
          const title =
            data?.kitchenClosed && data?.barClosed
              ? "Kitchen & bar closed"
              : data?.barClosed
              ? "Bar closed"
              : "Kitchen closed";
          Alert.alert(title, data?.message || "Some items aren't available right now.");
          setStep("cart");
          return;
        }
        throw new Error(data?.message || "Could not send order. Please try again.");
      }
      // Acceptance is not payment: the customer still pays at the terminal.
      trackKioskEvent("kiosk_order_accepted", { item_count: totalQty, terminal_requested: !!data.terminalCheckoutPushed });
      setConfirmation({
        ticketNumber: Number(data.ticketNumber),
        appOrderId: Number(data.appOrderId),
        terminalPushed: !!data.terminalCheckoutPushed,
        fulfilment,
        receiptToken: typeof data.receiptToken === "string" ? data.receiptToken : undefined,
        testReceipt: data.receipt?.simulated === true ? data.receipt : undefined,
        memberDiscountPercent: Number.isFinite(data.memberDiscountPercent) ? data.memberDiscountPercent : undefined,
        memberDiscountApplied: data.memberDiscountApplied === true,
      });
      setStep("confirmation");
    } catch (err: any) {
      trackKioskEvent("kiosk_order_failed", { reason: "request_error" });
      Alert.alert("Order Failed", err?.message || "Could not send order. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const renderCartLine = (item: (typeof items)[number]) => {
    const linePrice =
      (item.price + (item.modifiers?.reduce((s, m) => s + m.price, 0) ?? 0)) * item.quantity;
    return (
      <View key={item.cartKey} style={[styles.line, isTablet && styles.lineTablet]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.lineName, isTablet && { fontSize: 20 }]}>{item.name}</Text>
          {item.modifiers && item.modifiers.length > 0 && (
            <Text style={[styles.lineMods, isTablet && { fontSize: 15 }]}>
              {item.modifiers.map((m) => m.name).join(", ")}
            </Text>
          )}
          <Text style={[styles.linePrice, isTablet && { fontSize: 18, marginTop: 8 }]}>
            {formatPrice(linePrice)}
          </Text>
        </View>
        <View style={[styles.qtyBox, isTablet && { gap: 18 }]}>
          <Pressable
              accessibilityLabel={`Decrease ${item.name} quantity`}
              accessibilityRole="button"
            onPress={() => updateQuantity(item.cartKey, -1)}
            style={({ pressed }) => [styles.qtyBtn, isTablet && styles.qtyBtnTablet, pressed && { opacity: 0.7 }]}
            hitSlop={6}
          >
            <Ionicons name="remove" size={isTablet ? 28 : 20} color={Colors.brand.blue} />
          </Pressable>
          <Text style={[styles.qtyText, isTablet && { fontSize: 22, minWidth: 32 }]}>
            {item.quantity}
          </Text>
          <Pressable
            accessibilityLabel={`Increase ${item.name} quantity`}
            accessibilityRole="button"
            onPress={() => updateQuantity(item.cartKey, 1)}
            style={({ pressed }) => [styles.qtyBtn, isTablet && styles.qtyBtnTablet, pressed && { opacity: 0.7 }]}
            hitSlop={6}
          >
            <Ionicons name="add" size={isTablet ? 28 : 20} color={Colors.brand.blue} />
          </Pressable>
        </View>
      </View>
    );
  };

  const renderCartStep = () => {
    if (items.length === 0) {
      return (
        <View style={styles.empty}>
          <Ionicons name="cart-outline" size={88} color="rgba(255,255,255,0.4)" />
          <Text style={[styles.emptyText, isTablet && { fontSize: 20 }]}>Your basket is empty</Text>
          <Pressable
            style={({ pressed }) => [styles.primaryBtn, styles.primaryBtnTablet, { opacity: pressed ? 0.85 : 1, marginTop: 24 }]}
            onPress={onClose}
          >
            <Text style={[styles.primaryBtnText, { fontSize: 22 }]}>Back to menu</Text>
          </Pressable>
        </View>
      );
    }

    if (useTwoColumn) {
      return (
        <View style={styles.twoCol}>
          <View style={styles.twoColLeft}>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 32, paddingBottom: 24 }}>
              {items.map(renderCartLine)}
            </ScrollView>
          </View>
          <View style={styles.twoColRight}>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>ORDER SUMMARY</Text>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryRowLabel}>Items</Text>
                <Text style={styles.summaryRowValue}>{totalQty}</Text>
              </View>
              <View style={[styles.summaryRow, { marginTop: 8 }]}>
                <Text style={styles.summaryTotalLabel}>Total</Text>
                <Text style={styles.summaryTotalValue}>{formatPrice(totalPrice)}</Text>
              </View>
              <Pressable
                onPress={() => setStep("details")}
                disabled={!canContinue}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  styles.primaryBtnTablet,
                  { opacity: !canContinue ? 0.5 : pressed ? 0.85 : 1, marginTop: 28 },
                ]}
              >
                <Text style={[styles.primaryBtnText, { fontSize: 22 }]}>Continue</Text>
                <Ionicons name="arrow-forward" size={24} color="#fff" />
              </Pressable>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [styles.ghostBtn, styles.ghostBtnTablet, { opacity: pressed ? 0.7 : 1, marginTop: 12 }]}
              >
                <Ionicons name="add-circle-outline" size={22} color={Colors.brand.blue} />
                <Text style={[styles.ghostBtnText, { fontSize: 17 }]}>Add more items</Text>
              </Pressable>
            </View>
          </View>
        </View>
      );
    }

    return (
      <>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          {items.map(renderCartLine)}
        </ScrollView>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text style={styles.totalAmount}>{formatPrice(totalPrice)}</Text>
        </View>
        <View style={{ paddingHorizontal: 20, gap: 10 }}>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.ghostBtn, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Ionicons name="add-circle-outline" size={20} color={Colors.brand.blue} />
            <Text style={styles.ghostBtnText}>Add more items</Text>
          </Pressable>
          <Pressable
            onPress={() => setStep("details")}
            disabled={!canContinue}
            style={({ pressed }) => [styles.primaryBtn, { opacity: !canContinue ? 0.5 : pressed ? 0.85 : 1 }]}
          >
            <Text style={styles.primaryBtnText}>Continue</Text>
            <Ionicons name="arrow-forward" size={20} color="#fff" />
          </Pressable>
        </View>
      </>
    );
  };

  const renderDetailsStep = () => {
    if (useTwoColumn) {
      return (
        <View style={styles.twoCol}>
          <ScrollView
            style={styles.twoColLeft}
            contentContainerStyle={{ paddingHorizontal: 32, paddingTop: 8, paddingBottom: 24 }}
          >
            {renderFulfilmentChoice()}
            <Text style={[styles.sectionTitle, { fontSize: 22 }]}>Your name</Text>
            <Text style={[styles.sectionSub, { fontSize: 16 }]}>So we can call you when it's ready</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="First name"
              placeholderTextColor="rgba(255,255,255,0.35)"
              style={[styles.bigInput, styles.bigInputTablet]}
              autoCapitalize="words"
              returnKeyType="done"
              maxLength={40}
            />
            <View style={{ marginTop: 24 }}>{renderMemberDiscount()}</View>
            <View style={[styles.callout, { marginTop: 28, padding: 18 }]}>
              <Ionicons name="card-outline" size={28} color={Colors.brand.blue} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.calloutTitle, { fontSize: 16 }]}>Card payment only</Text>
                <Text style={[styles.calloutText, { fontSize: 15 }]}>
                  {fulfilment === "collect"
                    ? "Pay at the card terminal, then collect from the counter when your order number is called."
                    : "Tap, insert or swipe your card on the terminal at the counter. We'll bring your order to your table."}
                </Text>
              </View>
            </View>
          </ScrollView>
          <View style={styles.twoColRight}>
            <View style={styles.padCard}>
              {fulfilment === "collect" && (
                <View style={{ alignItems: "center", gap: 16, paddingVertical: 32 }}>
                  <Ionicons name="bag-handle-outline" size={54} color={Colors.brand.gold} />
                  <Text style={styles.sectionTitle}>Collect from counter</Text>
                </View>
              )}
              {fulfilment === "table" && (<>
              <Text style={[styles.sectionTitle, { fontSize: 22, marginTop: 0 }]}>Table number</Text>
              <Text style={[styles.sectionSub, { fontSize: 15 }]}>Tap the number on your table card</Text>
              <View style={styles.tableDisplay}>
                <Text style={styles.tableDisplayText}>
                  {tableNumber || <Text style={{ color: "rgba(255,255,255,0.35)" }}>—</Text>}
                </Text>
              </View>
              <NumPad
                onPress={(d) => {
                  if (tableNumber.length >= 3) return;
                  if (tableNumber.length === 0 && d === "0") return;
                  setTableNumber(tableNumber + d);
                }}
                onBackspace={() => setTableNumber((t) => t.slice(0, -1))}
              />
              </>)}
              <Pressable
                onPress={handleSubmit}
                disabled={!canSubmit || submitting}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  styles.primaryBtnTablet,
                  { opacity: !canSubmit || submitting ? 0.5 : pressed ? 0.85 : 1, marginTop: 20 },
                ]}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Text style={[styles.primaryBtnText, { fontSize: 22 }]}>Pay by card</Text>
                    <Ionicons name="card-outline" size={24} color="#fff" />
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      );
    }

    return (
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 }}>
        <Text style={styles.sectionTitle}>Your name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="First name"
          placeholderTextColor="rgba(255,255,255,0.35)"
          style={styles.bigInput}
          autoCapitalize="words"
          maxLength={40}
        />
        {renderMemberDiscount()}
        {renderFulfilmentChoice()}
        {fulfilment === "table" && (<>
        <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Table number</Text>
        <TextInput
          value={tableNumber}
          onChangeText={(t) => setTableNumber(t.replace(/[^0-9]/g, ""))}
          placeholder="e.g. 12"
          placeholderTextColor="rgba(255,255,255,0.35)"
          style={[styles.bigInput, { textAlign: "center", letterSpacing: 4, fontSize: 32 }]}
          keyboardType="number-pad"
          maxLength={3}
        />
        </>)}
        <Pressable
          onPress={handleSubmit}
          disabled={!canSubmit || submitting}
          style={({ pressed }) => [styles.primaryBtn, { opacity: !canSubmit || submitting ? 0.5 : pressed ? 0.85 : 1, marginTop: 24 }]}
        >
          {submitting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Text style={styles.primaryBtnText}>Pay by card</Text>
              <Ionicons name="card-outline" size={20} color="#fff" />
            </>
          )}
        </Pressable>
      </ScrollView>
    );
  };

  const renderConfirmationStep = () => {
    if (!confirmation) return null;
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.confirmWrap, isTablet && { padding: 32 }]}>
        <View style={[styles.confirmCheck, isTablet && { width: 128, height: 128, borderRadius: 64 }]}>
          <Ionicons name="checkmark" size={isTablet ? 88 : 64} color="#fff" />
        </View>
        <Text style={[styles.confirmHeading, isTablet && { fontSize: 40, marginTop: 28 }]}>
          {IS_TRIAL ? "Test order received" : "Order received"}
        </Text>
        <Text style={[styles.confirmSub, isTablet && { fontSize: 22, marginTop: 14, maxWidth: 640 }]}>
          {IS_TRIAL ? "Simulated terminal handoff — no payment or real order created" : "Tap, insert or swipe your card on the terminal at the counter"}
        </Text>
        {confirmation.fulfilment === "collect" && (
          <Text testID="collection-confirmation" style={[styles.memberStatus, { color: Colors.brand.gold, textAlign: "center" }]}>
            COLLECT — please collect from the counter when your order number is called.
          </Text>
        )}
        {confirmation.memberDiscountPercent !== undefined && (
          <Text accessibilityRole="text" style={[styles.memberStatus, styles.memberStatusSuccess, { marginTop: 16, textAlign: "center" }]}>
            {IS_TRIAL
              ? `${confirmation.memberDiscountPercent}% member discount simulated`
              : `${confirmation.memberDiscountPercent}% member discount applied to eligible items`}
          </Text>
        )}
        {memberReference && !confirmation.memberDiscountApplied && (
          <Text accessibilityRole="text" style={[styles.memberStatus, { marginTop: 12, textAlign: "center" }]}>
            No items in this order qualified for the member discount.
          </Text>
        )}
        <View style={[styles.ticketBox, isTablet && styles.ticketBoxTablet]}>
          <Text style={[styles.ticketLabel, isTablet && { fontSize: 14, letterSpacing: 4 }]}>
            YOUR ORDER NUMBER
          </Text>
          <Text style={[styles.ticketNumber, isTablet && { fontSize: 220, lineHeight: 240 }]}>
            {confirmation.ticketNumber}
          </Text>
        </View>
        <KioskReceiptPanel orderId={confirmation.appOrderId} receiptToken={confirmation.receiptToken}
          testReceipt={confirmation.testReceipt} onBusyChange={setReceiptBusy} />
        <Text style={[styles.confirmFooter, isTablet && { fontSize: 16 }]}>
          {receiptBusy ? "Please wait — checking payment or printing your receipt" : `Returning to start screen in ${countdown}s`}
        </Text>
        <Pressable
          style={({ pressed }) => [
            styles.primaryBtn,
            isTablet && styles.primaryBtnTablet,
            { opacity: pressed ? 0.85 : 1, marginTop: 28 },
          ]}
          onPress={() => {
            clearCart();
            onClose();
            showAttract();
          }}
        >
          <Text style={[styles.primaryBtnText, isTablet && { fontSize: 22 }]}>Done</Text>
        </Pressable>
      </ScrollView>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => {}}>
      <Pressable style={{ flex: 1 }} onTouchStart={() => { if (!idlePromptVisible) resetIdle(); }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={[styles.container, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}>
            {IS_TRIAL && <Text accessibilityRole="header" style={{ color: Colors.brand.gold, textAlign: "center", padding: 8, fontWeight: "700" }}>TEST MODE · Simulated payments only · Use invented details</Text>}
            <View style={{ flex: 1, width: "100%", maxWidth: contentMaxWidth, alignSelf: "center" }}>
              {step !== "confirmation" && (
                <View style={[styles.header, isTablet && styles.headerTablet]}>
                  {step === "details" ? (
                    <Pressable onPress={() => setStep("cart")} hitSlop={12}>
                      <Ionicons name="chevron-back" size={isTablet ? 36 : 28} color="#FFFFFF" />
                    </Pressable>
                  ) : (
                    <View style={{ width: isTablet ? 36 : 28 }} />
                  )}
                  <Text style={[styles.headerTitle, isTablet && { fontSize: 26 }]}>
                    {step === "cart" ? "Your order" : "Your details"}
                  </Text>
                  <Pressable onPress={onClose} hitSlop={12}>
                    <Ionicons name="close" size={isTablet ? 36 : 28} color="#FFFFFF" />
                  </Pressable>
                </View>
              )}

              <View style={{ flex: 1 }}>
                {step === "cart" && renderCartStep()}
                {step === "details" && renderDetailsStep()}
                {step === "confirmation" && renderConfirmationStep()}
              </View>
            </View>
            <KioskMemberQrScanner visible={scannerVisible} onScan={handleMemberQr}
              onClose={() => setScannerVisible(false)} />
            <KioskIdlePrompt
              visible={idlePromptVisible}
              secondsRemaining={idleSecondsRemaining}
              onContinue={resetIdle}
              onStartOver={endIdleSession}
            />
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.brand.dark },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 },
  headerTablet: { paddingHorizontal: 28, paddingBottom: 16 },
  headerTitle: { fontSize: 20, fontWeight: "700", color: "#FFFFFF" },
  line: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.08)" },
  lineTablet: { paddingVertical: 18 },
  lineName: { fontSize: 16, fontWeight: "600", color: "#FFFFFF" },
  lineMods: { fontSize: 13, color: "rgba(255,255,255,0.5)", marginTop: 2 },
  linePrice: { fontSize: 15, fontWeight: "700", color: Colors.brand.blue, marginTop: 4 },
  qtyBox: { flexDirection: "row", alignItems: "center", gap: 12 },
  qtyBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.08)", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.1)" },
  qtyBtnTablet: { width: 52, height: 52, borderRadius: 26 },
  qtyText: { fontSize: 18, fontWeight: "700", color: "#FFFFFF", minWidth: 24, textAlign: "center" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.08)" },
  totalLabel: { fontSize: 18, fontWeight: "600", color: "#FFFFFF" },
  totalAmount: { fontSize: 24, fontWeight: "800", color: Colors.brand.blue },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  emptyText: { fontSize: 18, color: "rgba(255,255,255,0.5)" },
  twoCol: { flex: 1, flexDirection: "row" },
  twoColLeft: { flex: 1 },
  twoColRight: { width: 340, borderLeftWidth: 1, borderLeftColor: "rgba(255,255,255,0.08)", padding: 24 },
  summaryCard: { backgroundColor: "rgba(255,255,255,0.07)", borderRadius: 20, padding: 24, gap: 4, borderWidth: 1, borderColor: "rgba(255,255,255,0.14)", shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 },
  summaryLabel: { fontSize: 11, fontWeight: "800", letterSpacing: 2, color: "rgba(255,255,255,0.45)", marginBottom: 12 },
  summaryRow: { flexDirection: "row", justifyContent: "space-between" },
  summaryRowLabel: { fontSize: 16, color: "#FFFFFF" },
  summaryRowValue: { fontSize: 16, fontWeight: "600", color: "#FFFFFF" },
  summaryTotalLabel: { fontSize: 20, fontWeight: "700", color: "#FFFFFF" },
  summaryTotalValue: { fontSize: 24, fontWeight: "800", color: Colors.brand.blue },
  sectionTitle: { fontSize: 18, fontWeight: "700", color: "#FFFFFF", marginBottom: 4 },
  sectionSub: { fontSize: 14, color: "rgba(255,255,255,0.5)", marginBottom: 12 },
  memberCard: { backgroundColor: "rgba(212,168,67,0.1)", borderWidth: 1, borderColor: "rgba(212,168,67,0.42)", borderRadius: 16, padding: 16, gap: 12 },
  memberCopy: { gap: 4 },
  memberTitle: { color: Colors.brand.gold, fontWeight: "800", fontSize: 18 },
  memberDescription: { color: "rgba(255,255,255,0.72)", fontSize: 14, lineHeight: 20 },
  memberStatus: { color: "#ffd4d4", fontSize: 14, fontWeight: "700", marginTop: 4 },
  memberStatusSuccess: { color: "#baf5c2" },
  memberActions: { flexDirection: "row", gap: 12, alignItems: "center" },
  memberButton: { alignSelf: "flex-start", minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: Colors.brand.blue, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12 },
  memberButtonText: { color: Colors.brand.white, fontSize: 16, fontWeight: "800" },
  memberRemove: { padding: 12 },
  memberRemoveText: { color: "rgba(255,255,255,0.65)", fontSize: 15, fontWeight: "700" },
  bigInput: { backgroundColor: "rgba(255,255,255,0.07)", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.14)", borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, fontSize: 18, color: "#FFFFFF" },
  bigInputTablet: { fontSize: 22, paddingVertical: 18, paddingHorizontal: 20 },
  callout: { flexDirection: "row", alignItems: "flex-start", gap: 12, backgroundColor: "rgba(0,71,171,0.18)", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "rgba(0,71,171,0.35)" },
  calloutTitle: { fontSize: 14, fontWeight: "700", color: Colors.brand.blue, marginBottom: 2 },
  calloutText: { fontSize: 13, color: "rgba(255,255,255,0.6)", lineHeight: 20 },
  padCard: { flex: 1, alignItems: "center" },
  tableDisplay: { width: 180, height: 90, borderWidth: 2, borderColor: Colors.brand.blue, borderRadius: 16, alignItems: "center", justifyContent: "center", marginVertical: 16 },
  tableDisplayText: { fontSize: 48, fontWeight: "800", color: "#FFFFFF", letterSpacing: 4 },
  primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: Colors.brand.blue, borderRadius: 14, paddingVertical: 16, paddingHorizontal: 24 },
  primaryBtnTablet: { paddingVertical: 20, borderRadius: 18 },
  primaryBtnText: { fontSize: 18, fontWeight: "700", color: "#fff" },
  ghostBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1.5, borderColor: Colors.brand.blue, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 24 },
  ghostBtnTablet: { paddingVertical: 18, borderRadius: 18 },
  ghostBtnText: { fontSize: 16, fontWeight: "600", color: Colors.brand.blue },
  confirmWrap: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  confirmCheck: { width: 100, height: 100, borderRadius: 50, backgroundColor: Colors.brand.blue, alignItems: "center", justifyContent: "center" },
  confirmHeading: { fontSize: 32, fontWeight: "800", color: "#FFFFFF", marginTop: 20 },
  confirmSub: { fontSize: 18, color: "rgba(255,255,255,0.55)", textAlign: "center", marginTop: 10, maxWidth: 480 },
  ticketBox: { alignItems: "center", marginTop: 12 },
  ticketBoxTablet: { marginTop: 8 },
  ticketLabel: { fontSize: 11, fontWeight: "800", letterSpacing: 3, color: "rgba(255,255,255,0.45)" },
  ticketNumber: { fontSize: 140, fontWeight: "800", color: Colors.brand.blue, lineHeight: 160 },
  confirmFooter: { fontSize: 14, color: "rgba(255,255,255,0.4)", marginTop: 12 },
});

const padStyles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", width: 280, gap: 10 },
  cell: { width: 80, height: 80 },
  btn: { borderRadius: 16, backgroundColor: "rgba(255,255,255,0.08)", alignItems: "center", justifyContent: "center" },
  btnGhost: { backgroundColor: "transparent", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.2)" },
  btnText: { fontSize: 28, fontWeight: "700", color: "#FFFFFF" },
});
