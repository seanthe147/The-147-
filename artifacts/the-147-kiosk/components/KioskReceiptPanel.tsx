import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { KioskReceipt, KioskReceiptStatus } from "@workspace/api-client-react";
import { IS_TRIAL, kioskFetch } from "@/lib/query-client";
import { formatReceipt } from "@/lib/receipt-format";
import { printSunmiReceipt, supportsSunmiPrinting } from "@/lib/sunmi-printer";
import { useKiosk } from "@/contexts/KioskContext";
import Colors from "@/constants/colors";

type Props = {
  orderId: number; receiptToken?: string; testReceipt?: KioskReceipt;
  onBusyChange: (busy: boolean) => void;
  /** Reports only authoritative server status (or a labelled simulated test receipt). */
  onPaymentState?: (state: "paid" | "cancelled") => void;
};

export function KioskReceiptPanel({ orderId, receiptToken, testReceipt, onBusyChange, onPaymentState }: Props) {
  const onPaymentStateRef = useRef(onPaymentState);
  onPaymentStateRef.current = onPaymentState;
  const { resetIdle } = useKiosk();
  const [receipt, setReceipt] = useState<KioskReceipt | null>(null);
  const [message, setMessage] = useState(IS_TRIAL ? "Test checkout only — no charge." : "Waiting for payment confirmation…");
  const [printing, setPrinting] = useState(false);
  const [preview, setPreview] = useState(false);
  const [retry, setRetry] = useState(0);
  const [canCheck, setCanCheck] = useState(false);
  const attempted = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const print = useCallback(async (value: KioskReceipt, copy: boolean) => {
    if (!mounted.current) return;
    setPrinting(true);
    onBusyChange(true);
    resetIdle();
    try {
      const result = await printSunmiReceipt(value, copy);
      if (mounted.current) setMessage(result === "printed"
        ? "Receipt printed. Please take it below."
        : "Printing was already attempted. Check for a receipt before choosing Reprint.");
    } catch (error) {
      if (mounted.current) setMessage(`${error instanceof Error ? error.message : "Printer unavailable."} Payment is not affected. Check for a partial receipt before reprinting.`);
    } finally {
      if (mounted.current) { setPrinting(false); onBusyChange(false); resetIdle(); }
    }
  }, [onBusyChange, resetIdle]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = Date.now();
    onBusyChange(true);
    setCanCheck(false);
    const check = async () => {
      resetIdle();
      try {
        let value: KioskReceipt | undefined;
        if (IS_TRIAL && testReceipt?.simulated === true && testReceipt.orderId === orderId) {
          // Simulated receipt delivered with checkout/recovery (trial only).
          value = testReceipt;
        } else {
          if (!receiptToken) throw new Error("Receipt access unavailable. Please ask staff; do not pay again.");
          // kioskFetch enforces the trial identity guard on POST before sending, and
          // rejects responses lacking the trial header, so simulated data is only
          // reachable from the verified isolated trial server.
          const response = await kioskFetch("POST", "/api/orders/kiosk-receipt", { orderId, receiptToken });
          if (!active) return;
          if (!response.ok) throw new Error("Could not confirm payment or load the receipt. Please ask staff; do not pay again.");
          const status = await response.json() as KioskReceiptStatus;
          if (status.status === "cancelled") {
            setMessage("Order cancelled or refunded. No paid receipt will be printed. Please ask staff.");
            onBusyChange(false);
            onPaymentStateRef.current?.("cancelled");
            return;
          }
          if (status.status === "paid") {
            const r = status.receipt;
            // Live must never accept a simulated receipt; trial must only accept simulated ones.
            if (!r || r.orderId !== orderId || r.simulated !== IS_TRIAL) {
              throw new Error("Receipt verification failed. Please ask staff.");
            }
            value = r;
          }
        }
        if (!active) return;
        if (value) {
          setReceipt(value);
          onBusyChange(false);
          onPaymentStateRef.current?.("paid");
          setMessage(value.simulated ? "Test receipt ready — no real payment." : "Payment confirmed. Receipt ready.");
          if (!IS_TRIAL && supportsSunmiPrinting() && !attempted.current) {
            attempted.current = true;
            await print(value, false);
          }
          return;
        }
        setMessage("Waiting for payment confirmation… Please complete payment at the card terminal.");
      } catch (error) {
        if (!active) return;
        setMessage(error instanceof Error ? error.message : "Receipt unavailable. Please ask staff.");
        if (!receiptToken) {
          onBusyChange(false);
          return;
        }
      }
      if (active && Date.now() - start < 180_000) timer = setTimeout(check, 3000);
      else if (active) {
        setMessage("Payment confirmation is taking longer than expected. Ask staff before paying again.");
        onBusyChange(false);
        setCanCheck(true);
      }
    };
    void check();
    return () => { active = false; if (timer) clearTimeout(timer); onBusyChange(false); };
  }, [orderId, receiptToken, testReceipt, onBusyChange, resetIdle, print, retry]);

  return <View style={styles.panel} testID="kiosk-receipt-panel">
    <Text style={styles.message} accessibilityLiveRegion="polite">{message}</Text>
    {!supportsSunmiPrinting() && <Text style={styles.message}>Built-in printing requires the new Sunmi Android APK. Browser receipt preview is available after confirmation.</Text>}
    {canCheck && <Pressable testID="check-receipt" style={styles.button} onPress={() => { resetIdle(); setRetry(value => value + 1); }}>
      <Text style={styles.label}>Check payment again</Text>
    </Pressable>}
    {receipt && <View style={styles.buttons}>
      <Pressable testID="receipt-preview" style={styles.button} onPress={() => { resetIdle(); setPreview(value => !value); }}>
        <Text style={styles.label}>{preview ? "Hide receipt" : "View receipt"}</Text>
      </Pressable>
      {supportsSunmiPrinting() && <Pressable testID="receipt-reprint" disabled={printing} style={styles.button}
        onPress={() => { if (!printing) void print(receipt, true); }}>
        <Text style={styles.label}>{printing ? "Printing…" : receipt.simulated ? "Print test receipt" : "Reprint receipt"}</Text>
      </Pressable>}
    </View>}
    {preview && receipt && <ScrollView style={styles.preview}>
      <Text selectable style={styles.receipt}>{formatReceipt(receipt)}</Text>
    </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { width: "100%", maxWidth: 640, gap: 10, marginTop: 12 },
  message: { color: Colors.brand.gold, textAlign: "center", fontSize: 16 },
  buttons: { flexDirection: "row", gap: 12, justifyContent: "center", flexWrap: "wrap" },
  button: { minHeight: 48, padding: 12, borderWidth: 1, borderColor: Colors.brand.gold, borderRadius: 8, justifyContent: "center" },
  label: { color: Colors.brand.gold, textAlign: "center", fontWeight: "700" },
  preview: { maxHeight: 210, backgroundColor: Colors.brand.dark, padding: 12 },
  receipt: { color: Colors.brand.gold, fontSize: 14, fontFamily: "monospace" },
});
