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
      <View style={styles.panel}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Customer check in</Text>
            <Text style={styles.subtitle}>Present your customer QR to the Sunmi scanner.</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close QR scanner" onPress={close} style={styles.close}>
            <Ionicons name="close" size={30} color={Colors.brand.white} />
          </Pressable>
        </View>

        <View style={styles.scannerPanel}>
          <Ionicons name="scan-outline" size={56} color={Colors.brand.gold} />
          <Text style={styles.messageText}>Use the scanner, not a camera.</Text>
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
            submitBehavior="submit"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            importantForAutofill="no"
            contextMenuHidden
            secureTextEntry
            maxLength={256}
            placeholder="Waiting for scanner input"
            placeholderTextColor={Colors.light.textSecondary}
            style={styles.scannerInput}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Focus customer scanner input"
            onPress={() => input.current?.focus()} style={styles.permissionButton}>
            <Text style={styles.permissionButtonText}>{focused ? "Ready to receive scan" : "Tap to receive scan"}</Text>
          </Pressable>
          {!!draft && (
            <Pressable accessibilityRole="button" testID="submit-member-scan"
              onPress={() => accept(draft)} style={styles.permissionButton}>
              <Text style={styles.permissionButtonText}>Check scanned code</Text>
            </Pressable>
          )}
          {!!message && <Text accessibilityRole="alert" style={styles.messageText}>{message}</Text>}
          <Text style={styles.scannerHint}>Scanner output: keyboard/HID mode. Enter submits automatically; if your scanner has no Enter suffix, tap Check scanned code.</Text>
        </View>

        <Text style={styles.footer}>Your QR identifies your account and can be copied. Scan your own code only. The kiosk verifies your customer link, Rewards enrollment and current member benefits.</Text>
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
          <Text style={styles.webHint}>Browser preview can exercise text input, not verify the Sunmi scanner connection. Use the simulated test code for the trial.</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
    elevation: 30,
    backgroundColor: "rgba(4, 12, 25, 0.97)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  panel: {
    width: "100%",
    maxWidth: 720,
    maxHeight: "100%",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(212,168,67,0.5)",
    backgroundColor: Colors.brand.navy,
    padding: 24,
    gap: 14,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 16 },
  headerText: { flex: 1 },
  title: { color: Colors.brand.white, fontSize: 26, fontWeight: "800" },
  subtitle: { color: "rgba(255,255,255,0.7)", fontSize: 16, marginTop: 4 },
  close: { padding: 8 },
  scannerPanel: {
    minHeight: 240, alignItems: "center", justifyContent: "center", gap: 14,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", borderRadius: 16, padding: 24,
  },
  scannerInput: {
    width: "100%", maxWidth: 480, minHeight: 52, borderRadius: 10,
    backgroundColor: Colors.brand.white, color: Colors.brand.dark,
    paddingHorizontal: 16, fontSize: 18,
  },
  scannerHint: { color: "rgba(255,255,255,0.72)", textAlign: "center", fontSize: 14, lineHeight: 20 },
  messageText: { color: Colors.brand.white, textAlign: "center", fontSize: 18, maxWidth: 480 },
  permissionButton: { backgroundColor: Colors.brand.blue, borderRadius: 12, paddingVertical: 16, paddingHorizontal: 24 },
  permissionButtonText: { color: Colors.brand.white, fontWeight: "800", fontSize: 17 },
  footer: { color: "rgba(255,255,255,0.72)", fontSize: 14, textAlign: "center", lineHeight: 20 },
  trialButton: { minHeight: 52, alignItems: "center", justifyContent: "center", backgroundColor: "#714d00", borderRadius: 12, padding: 12 },
  trialButtonText: { color: "#fff1bd", fontWeight: "800", fontSize: 17, textAlign: "center" },
  webHint: { color: "rgba(255,255,255,0.55)", fontSize: 13, textAlign: "center" },
});
