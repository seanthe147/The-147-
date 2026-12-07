import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useKiosk } from "@/contexts/KioskContext";
import { KioskIdlePrompt } from "./KioskIdlePrompt";
import Colors from "@/constants/colors";

/**
 * Native modals have a separate touch/layout root. Give their scrolling content
 * a definite height, keep the backdrop out of option touch targets, and put the
 * idle warning inside the same window so it cannot be hidden behind the modal.
 */
export function KioskOptionsFrame({ children, onClose }: {
  children: ReactNode;
  onClose: () => void;
}) {
  const { resetIdle, idlePromptVisible, idleSecondsRemaining, endIdleSession } = useKiosk();
  return (
    <Modal visible animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.root} onTouchStart={() => {
        if (!idlePromptVisible) resetIdle();
      }}>
        <Pressable
          testID="options-backdrop"
          accessibilityLabel="Close product options"
          style={styles.backdrop}
          onPress={onClose}
        />
        <View testID="options-sheet" style={styles.sheet}>
          {children}
        </View>
        <KioskIdlePrompt
          visible={idlePromptVisible}
          secondsRemaining={idleSecondsRemaining}
          onContinue={resetIdle}
          onStartOver={endIdleSession}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  sheet: {
    // maxHeight alone leaves a flex:1 ScrollView without a definite parent
    // height, collapsing the size/modifier choices in native Yoga layout.
    height: "82%",
    width: "85%",
    maxWidth: 560,
    backgroundColor: Colors.brand.navy,
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    shadowColor: "#000",
    shadowOpacity: 0.6,
    shadowRadius: 40,
    elevation: 24,
  },
});
