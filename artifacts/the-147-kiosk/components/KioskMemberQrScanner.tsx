import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Colors from "@/constants/colors";
import { IS_TRIAL } from "@/lib/query-client";
import { createMemberScanSession } from "@/lib/member-scanner";

const TRIAL_MEMBER_REFERENCE = "147-TRIAL-MEMBER-123456";

export function KioskMemberQrScanner({
  visible,
  onScan,
  onClose,
}: {
  visible: boolean;
  onScan: (reference: string) => void;
  onClose: () => void;
}) {
  const input = useRef<TextInput>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [focused, setFocused] = useState(false);
  const session = useMemo(() => createMemberScanSession(onScan), [onScan]);
  useEffect(() => {
    setDraft("");
    setMessage("");
    setFocused(false);
    if (!visible) { session.close(); return; }
    session.open();
    input.current?.focus();
    return () => session.close();
  }, [visible, session]);
  const accept = useCallback((reference: string) => {
    const result = session.submit(reference);
    if (result === "ignored") return;
    setDraft("");
    if (result === "invalid") {
      setMessage("That was not a customer QR. Please scan your customer QR again.");
      input.current?.focus();
    }
  }, [session]);
  const close = useCallback(() => {
    session.close();
    setDraft("");
    onClose();
  }, [session, onClose]);
  if (!visible) return null;

  return (
    <View style={styles.scrim} accessibilityViewIsModal>
      <Pressable
        style={styles.panel}
        onPress={() => input.current?.focus()}
        accessibilityRole="none"
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Scan your QR code to check in</Text>
            <Text style={styles.subtitle}>Apply your member discount and earn Rewards automatically.</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close QR scanner"
            onPress={close}
            style={styles.close}
            hitSlop={10}
          >
            <Ionicons name="close" size={30} color={Colors.brand.white} />
          </Pressable>
        </View>

        <View style={styles.heroCard}>
          <View style={styles.qrFrame}>
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
            <Ionicons name="qr-code-outline" size={76} color={Colors.brand.gold} />
          </View>

          <View style={[styles.statusPill, focused ? styles.statusReady : styles.statusTap]}>
            <View style={[styles.statusDot, { backgroundColor: focused ? "#4ADE80" : Colors.brand.gold }]} />
            <Text style={styles.statusText}>
              {focused
                ? "Scanner ready — hold your QR code under the scanner"
                : "Tap anywhere here, then hold your QR code under the scanner"}
            </Text>
          </View>

          <View style={styles.steps}>
            <View style={styles.stepRow}>
              <View style={styles.stepNum}><Text style={styles.stepNumText}>1</Text></View>
              <Text style={styles.stepText}>Open <Text style={styles.stepBold}>The 147</Text> app on your phone</Text>
            </View>
            <View style={styles.stepRow}>
              <View style={styles.stepNum}><Text style={styles.stepNumText}>2</Text></View>
              <Text style={styles.stepText}>Open your <Text style={styles.stepBold}>Customer QR</Text> code</Text>
            </View>
            <View style={styles.stepRow}>
              <View style={styles.stepNum}><Text style={styles.stepNumText}>3</Text></View>
              <Text style={styles.stepText}>Hold your screen under the kiosk scanner below</Text>
            </View>
          </View>

          {/* Visually hidden input that captures the Sunmi hardware HID scanner without showing a text box or soft keyboard. */}
          <TextInput
            ref={input}
            testID="member-scanner-input"
            accessibilityLabel="Customer QR scanner input"
            value={draft}
            onChangeText={(value) => {
              if (!visible) return;
              setDraft(value);
              setMessage("");
              // Some keyboard-output scanners deliver their suffix in the text;
              // others send Enter as an editor action. Both share one-shot gating.
              if (/[\r\n\t]/.test(value)) accept(value);
            }}
            onSubmitEditing={({ nativeEvent }) => accept(nativeEvent.text)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            showSoftInputOnFocus={false}
            caretHidden
            submitBehavior="submit"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            importantForAutofill="no"
            contextMenuHidden
            secureTextEntry
            maxLength={256}
            style={styles.hiddenScannerInput}
          />

          {!!draft && (
            <Pressable
              accessibilityRole="button"
              testID="submit-member-scan"
              onPress={() => accept(draft)}
              style={styles.submitButton}
            >
              <Text style={styles.submitButtonText}>Check scanned code</Text>
            </Pressable>
          )}

          {!!message && (
            <View style={styles.alertBox}>
              <Ionicons name="alert-circle-outline" size={20} color="#FCA5A5" />
              <Text accessibilityRole="alert" style={styles.alertText}>{message}</Text>
            </View>
          )}
        </View>

        <Text style={styles.footer}>
          Scan your own customer QR code only. Your member discount and Rewards are verified securely when you check in.
        </Text>

        {IS_TRIAL && (
          <View style={{ gap: 8 }}>
            <Pressable accessibilityRole="button" testID="trial-member-qr" onPress={() => accept(TRIAL_MEMBER_REFERENCE)} style={styles.trialButton}>
              <Text style={styles.trialButtonText}>Use simulated member QR · 10%</Text>
            </Pressable>
            <Pressable accessibilityRole="button" testID="trial-rewards-qr" onPress={() => accept("147-TRIAL-REWARDS-123456")} style={styles.trialButton}>
              <Text style={styles.trialButtonText}>Use simulated Rewards QR · no member discount</Text>
            </Pressable>
          </View>
        )}
        {Platform.OS === "web" && (
          <Text style={styles.webHint}>Browser preview cannot verify the Sunmi hardware scanner. Use the simulated test code in trial mode.</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
    elevation: 30,
    backgroundColor: "rgba(4, 12, 25, 0.92)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  panel: {
    width: "100%",
    maxWidth: 660,
    maxHeight: "100%",
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: "rgba(212,168,67,0.55)",
    backgroundColor: Colors.brand.navy,
    padding: 28,
    gap: 18,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 14,
  },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 16 },
  headerText: { flex: 1 },
  title: { color: Colors.brand.white, fontSize: 28, fontWeight: "800", letterSpacing: -0.3 },
  subtitle: { color: "rgba(255,255,255,0.72)", fontSize: 16, marginTop: 6, lineHeight: 22 },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroCard: {
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    borderRadius: 20,
    paddingVertical: 26,
    paddingHorizontal: 24,
  },
  qrFrame: {
    width: 124,
    height: 124,
    borderRadius: 22,
    backgroundColor: "rgba(212,168,67,0.1)",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  corner: {
    position: "absolute",
    width: 22,
    height: 22,
    borderColor: Colors.brand.gold,
  },
  cornerTL: { top: 8, left: 8, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 6 },
  cornerTR: { top: 8, right: 8, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 6 },
  cornerBL: { bottom: 8, left: 8, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 6 },
  cornerBR: { bottom: 8, right: 8, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 6 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderWidth: 1,
  },
  statusReady: {
    backgroundColor: "rgba(74, 222, 128, 0.12)",
    borderColor: "rgba(74, 222, 128, 0.4)",
  },
  statusTap: {
    backgroundColor: "rgba(212, 168, 67, 0.14)",
    borderColor: "rgba(212, 168, 67, 0.45)",
  },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusText: { color: Colors.brand.white, fontSize: 15, fontWeight: "700", flexShrink: 1 },
  steps: {
    width: "100%",
    maxWidth: 460,
    gap: 10,
    marginTop: 4,
  },
  stepRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(0, 71, 171, 0.45)",
    borderWidth: 1,
    borderColor: "rgba(96, 165, 250, 0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumText: { color: Colors.brand.white, fontSize: 14, fontWeight: "800" },
  stepText: { color: "rgba(255,255,255,0.84)", fontSize: 16, flex: 1 },
  stepBold: { color: Colors.brand.white, fontWeight: "800" },
  hiddenScannerInput: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
  },
  submitButton: {
    backgroundColor: Colors.brand.blue,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 24,
  },
  submitButtonText: { color: Colors.brand.white, fontWeight: "800", fontSize: 16 },
  alertBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(239, 68, 68, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(248, 113, 113, 0.45)",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    maxWidth: 480,
  },
  alertText: { color: "#FECACA", fontSize: 15, fontWeight: "600", flex: 1 },
  footer: { color: "rgba(255,255,255,0.62)", fontSize: 13, textAlign: "center", lineHeight: 19 },
  trialButton: { minHeight: 50, alignItems: "center", justifyContent: "center", backgroundColor: "#714d00", borderRadius: 12, padding: 12 },
  trialButtonText: { color: "#fff1bd", fontWeight: "800", fontSize: 16, textAlign: "center" },
  webHint: { color: "rgba(255,255,255,0.5)", fontSize: 12, textAlign: "center" },
});
