import { Pressable, StyleSheet, Text, View } from "react-native";
import Colors from "@/constants/colors";

export function KioskIdlePrompt({
  visible,
  secondsRemaining,
  onContinue,
  onStartOver,
}: {
  visible: boolean;
  secondsRemaining: number;
  onContinue: () => void;
  onStartOver: () => void;
}) {
  if (!visible) return null;

  return (
    <View style={styles.overlay} pointerEvents="auto">
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.title}>Would you like to continue?</Text>
          <Text style={styles.message}>
            This session will return to the start screen in {secondsRemaining} seconds if there is no response.
          </Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              testID="idle-continue"
              onPress={onContinue}
              style={[styles.button, styles.continueButton]}
            >
              <Text style={[styles.buttonText, styles.continueText]}>Continue</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              testID="idle-start-over"
              onPress={onStartOver}
              style={[styles.button, styles.startOverButton]}
            >
              <Text style={styles.buttonText}>Start over</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10000,
    elevation: 10000,
  },
  backdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 28,
    backgroundColor: "rgba(4, 12, 25, 0.82)",
  },
  dialog: {
    width: "100%",
    maxWidth: 720,
    paddingHorizontal: 36,
    paddingVertical: 34,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: Colors.brand.gold,
    backgroundColor: Colors.brand.navy,
    alignItems: "center",
    gap: 18,
  },
  title: {
    color: Colors.brand.white,
    fontSize: 34,
    fontWeight: "800",
    textAlign: "center",
  },
  message: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 20,
    lineHeight: 29,
    textAlign: "center",
  },
  actions: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "center",
    gap: 16,
    marginTop: 6,
  },
  button: {
    minWidth: 220,
    minHeight: 64,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    borderRadius: 14,
    borderWidth: 2,
  },
  continueButton: {
    backgroundColor: Colors.brand.gold,
    borderColor: Colors.brand.gold,
  },
  startOverButton: {
    backgroundColor: "transparent",
    borderColor: "rgba(255,255,255,0.55)",
  },
  buttonText: {
    color: Colors.brand.white,
    fontSize: 22,
    fontWeight: "700",
  },
  continueText: {
    color: Colors.brand.dark,
  },
});
