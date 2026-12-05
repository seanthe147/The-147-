import React, { useCallback, useEffect, useRef } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Ionicons } from "@expo/vector-icons";
import Colors from "@/constants/colors";
import { IS_TRIAL } from "@/lib/query-client";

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
  const [permission, requestPermission] = useCameraPermissions();
  const acceptedScan = useRef(false);
  useEffect(() => { if (visible) acceptedScan.current = false; }, [visible]);
  const accept = useCallback((reference: string) => {
    if (acceptedScan.current) return;
    acceptedScan.current = true;
    onScan(reference.trim());
  }, [onScan]);
  const openSettings = useCallback(() => {
    if (Platform.OS === "web") return;
    try { void Linking.openSettings().catch(() => {}); } catch { /* Device settings are optional; staff can still assist. */ }
  }, []);
  if (!visible) return null;

  return (
    <View style={styles.scrim} accessibilityViewIsModal>
      <View style={styles.panel}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Member check in</Text>
            <Text style={styles.subtitle}>Hold your member QR code steady inside the frame.</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close QR scanner" onPress={onClose} style={styles.close}>
            <Ionicons name="close" size={30} color={Colors.brand.white} />
          </Pressable>
        </View>

        {!permission ? (
          <View style={styles.permissionMessage}>
            <ActivityIndicator color={Colors.brand.gold} />
            <Text style={styles.messageText}>Checking camera permission…</Text>
          </View>
        ) : permission.granted ? (
          <CameraView
            style={styles.camera}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => accept(data)}
          />
        ) : permission.status === "denied" && permission.canAskAgain === false ? (
          <View style={styles.permissionMessage}>
            <Ionicons name="camera-outline" size={48} color={Colors.brand.gold} />
            <Text style={styles.messageText}>Camera access is off. Enable it in device settings, or ask staff for help.</Text>
            {Platform.OS !== "web" && (
              <Pressable accessibilityRole="button" onPress={openSettings} style={styles.permissionButton}>
                <Text style={styles.permissionButtonText}>Open settings</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={styles.permissionMessage}>
            <Ionicons name="scan-outline" size={48} color={Colors.brand.gold} />
            <Text style={styles.messageText}>Allow camera access to scan your member QR.</Text>
            <Pressable accessibilityRole="button" onPress={() => void requestPermission()} style={styles.permissionButton}>
              <Text style={styles.permissionButtonText}>Allow camera</Text>
            </Pressable>
          </View>
        )}

        <Text style={styles.footer}>Your QR identifies your account and can be copied. Scan your own code only. The kiosk checks for an active plan with a food and drink discount.</Text>
        {IS_TRIAL && (
          <Pressable accessibilityRole="button" testID="trial-member-qr" onPress={() => accept(TRIAL_MEMBER_REFERENCE)} style={styles.trialButton}>
            <Text style={styles.trialButtonText}>Use simulated member QR · 10%</Text>
          </Pressable>
        )}
        {Platform.OS === "web" && (
          <Text style={styles.webHint}>Browser camera access may be unavailable in preview. Use the simulated test code or ask staff to test on the kiosk APK.</Text>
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
  camera: { width: "100%", height: 320, borderRadius: 16, overflow: "hidden" },
  permissionMessage: {
    minHeight: 260, alignItems: "center", justifyContent: "center", gap: 16,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.18)", borderRadius: 16, padding: 24,
  },
  messageText: { color: Colors.brand.white, textAlign: "center", fontSize: 18, maxWidth: 480 },
  permissionButton: { backgroundColor: Colors.brand.blue, borderRadius: 12, paddingVertical: 16, paddingHorizontal: 24 },
  permissionButtonText: { color: Colors.brand.white, fontWeight: "800", fontSize: 17 },
  footer: { color: "rgba(255,255,255,0.72)", fontSize: 14, textAlign: "center", lineHeight: 20 },
  trialButton: { minHeight: 52, alignItems: "center", justifyContent: "center", backgroundColor: "#714d00", borderRadius: 12, padding: 12 },
  trialButtonText: { color: "#fff1bd", fontWeight: "800", fontSize: 17, textAlign: "center" },
  webHint: { color: "rgba(255,255,255,0.55)", fontSize: 13, textAlign: "center" },
});
