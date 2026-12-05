import { useEffect } from "react";
import { AppState, Keyboard, Platform } from "react-native";
import * as NavigationBar from "expo-navigation-bar";

/**
 * Native startup visibility/immersive swipe behavior comes from the SDK-54
 * config plugin. Reapply visibility after leaving the app or using a keyboard.
 * Android can still reveal system controls with an edge swipe; this isn't
 * device-owner lock task mode.
 */
export function KioskSystemBars() {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const hide = () => {
      void NavigationBar.setVisibilityAsync("hidden").catch(() => {
        console.warn("Kiosk full-screen navigation could not be applied.");
      });
    };
    hide();
    const appState = AppState.addEventListener("change", state => {
      if (state === "active") hide();
    });
    const keyboard = Keyboard.addListener("keyboardDidHide", hide);
    return () => {
      appState.remove();
      keyboard.remove();
    };
  }, []);
  return null;
}
