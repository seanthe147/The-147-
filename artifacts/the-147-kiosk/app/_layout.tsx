import { useEffect } from "react";
import { Stack, useRouter } from "expo-router";
import { Image, Platform, Text } from "react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { IS_TRIAL, queryClient } from "@/lib/query-client";
import { CartProvider, useCart } from "@/contexts/CartContext";
import { KioskProvider, useKiosk } from "@/contexts/KioskContext";
import { KioskPaymentProvider } from "@/contexts/KioskPaymentContext";
import Colors from "@/constants/colors";
import { KioskSystemBars } from "@/components/KioskSystemBars";
import { preloadKioskMenu, preloadKioskPhotos } from "@/lib/menu-query";

function KioskSession() {
  const { setOnIdle } = useKiosk();
  const { clearCart } = useCart();
  const router = useRouter();
  useEffect(() => {
    setOnIdle(() => { clearCart(); router.replace("/"); });
    return () => setOnIdle(null);
  }, [setOnIdle, clearCart, router]);
  return <>
    {IS_TRIAL && <Text style={{ backgroundColor: Colors.brand.gold, color: Colors.brand.dark, textAlign: "center", padding: 8, fontWeight: "700" }}>TEST MODE · No real orders or payments · Menu preview</Text>}
    <Stack screenOptions={{ headerShown: false, animation: "none" }} />
  </>;
}

export default function RootLayout() {
  useEffect(() => {
    let active = true;
    // Android uses its existing native disk cache for only the first photo rows.
    // Browser/iOS behaviour remains data-only; never warm writes or payments.
    if (Platform.OS === "android") {
      void preloadKioskPhotos(queryClient, url => Image.prefetch(url), () => active);
    } else {
      void preloadKioskMenu(queryClient);
    }
    return () => { active = false; };
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <KioskProvider>
            <CartProvider>
              <StatusBar style="light" hidden />
              <KioskSystemBars />
              <KioskPaymentProvider>
                <KioskSession />
              </KioskPaymentProvider>
            </CartProvider>
          </KioskProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
