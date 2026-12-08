/**
 * Attract screen — the "idle" face of the kiosk.
 *
 * Full-screen dark background, centred 147 branding, pulsing gold CTA,
 * live clock + date, and a bottom banner cycling through promotional slides.
 * Tapping anywhere dismisses the attract screen and navigates to the menu.
 *
 * Staff exit: long-press (2 s) the logo box to open the PIN entry overlay.
 * Correct PIN → staff menu (exit app / change PIN). Wrong PIN → silent dismiss.
 */
import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Animated,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { useGetVenueOpeningHours, type GetVenueOpeningHours200 } from "@workspace/api-client-react";
import Colors from "@/constants/colors";
import { useKiosk } from "@/contexts/KioskContext";
import { useCart } from "@/contexts/CartContext";
import { useKioskPin } from "@/hooks/useKioskPin";
import { getQueryFn } from "@/lib/query-client";
import { trackKioskEvent } from "@/lib/analytics";
import {
  KioskPinOverlay,
  KioskExitActions,
} from "@/components/KioskPinOverlay";

const BANNER_SLIDES = [
  {
    title: "Welcome to The 147",
    subtitle: "Bradford's premier snooker club",
    icon: "🎱",
  },
  {
    title: "Fresh Food & Drinks",
    subtitle: "Order from the full kitchen & bar menu",
    icon: "🍔",
  },
  {
    title: "Earn Loyalty Points",
    subtitle: "Add your phone number at checkout",
    icon: "⭐",
  },
  {
    title: "Book a Table",
    subtitle: "Reserve snooker & pool tables in the app",
    icon: "📱",
  },
  {
    title: "Live Sports",
    subtitle: "Shown daily on our big screens",
    icon: "📺",
  },
  {
    title: "Become a Member",
    subtitle: "Exclusive discounts & benefits",
    icon: "🏆",
  },
];

const SLIDE_DURATION = 6000;
const FADE_DURATION = 600;

function useClockDisplay() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const timeStr = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const dateStr = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  return { timeStr, dateStr };
}

function BannerCarousel() {
  const [slideIdx, setSlideIdx] = useState(0);
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const tick = setInterval(() => {
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: FADE_DURATION,
        useNativeDriver: true,
      }).start(() => {
        setSlideIdx((i) => (i + 1) % BANNER_SLIDES.length);
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: FADE_DURATION,
          useNativeDriver: true,
        }).start();
      });
    }, SLIDE_DURATION);
    return () => clearInterval(tick);
  }, [fadeAnim]);

  const slide = BANNER_SLIDES[slideIdx];

  return (
    <BlurView intensity={28} tint="dark" style={bannerStyles.container}>
      <View style={bannerStyles.dotsRow}>
        {BANNER_SLIDES.map((_, i) => (
          <View
            key={i}
            style={[bannerStyles.dot, i === slideIdx && bannerStyles.dotActive]}
          />
        ))}
      </View>
      <Animated.View style={[bannerStyles.slideRow, { opacity: fadeAnim }]}>
        <Text style={bannerStyles.icon}>{slide.icon}</Text>
        <View>
          <Text style={bannerStyles.title}>{slide.title}</Text>
          <Text style={bannerStyles.subtitle}>{slide.subtitle}</Text>
        </View>
      </Animated.View>
    </BlurView>
  );
}

function PulsingButton({ onPress }: { onPress: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.06, duration: 800, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 800, useNativeDriver: true }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, [scale]);

  return (
    <Pressable onPress={onPress}>
      <Animated.View style={[attractStyles.ctaBtn, { transform: [{ scale }] }]}>
        <Text style={attractStyles.ctaBtnText}>Tap to Start Your Order</Text>
      </Animated.View>
    </Pressable>
  );
}

function OpeningHoursOverlay({
  visible,
  days,
  loading,
  error,
  onClose,
}: {
  visible: boolean;
  days?: GetVenueOpeningHours200["days"];
  loading: boolean;
  error: boolean;
  onClose: () => void;
}) {
  if (!visible) return null;
  const today = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    timeZone: "Europe/London",
  }).format(new Date());

  return (
    <View style={hoursStyles.overlay}>
      <Pressable
        accessibilityLabel="Close opening hours"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      />
      <View style={hoursStyles.card}>
        <View style={hoursStyles.header}>
          <View>
            <Text style={hoursStyles.title}>Opening Hours</Text>
            <Text style={hoursStyles.subtitle}>The 147 Bradford</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close opening hours"
            testID="opening-hours-close"
            onPress={onClose}
            style={hoursStyles.closeButton}
          >
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
        </View>
        {loading && !days && <Text style={hoursStyles.notice}>Loading opening hours…</Text>}
        {error && !days && (
          <Text style={hoursStyles.notice}>Opening hours are unavailable. Please ask a member of staff.</Text>
        )}
        {error && days && (
          <Text style={hoursStyles.notice}>Showing the last available schedule. Please check with staff for changes.</Text>
        )}
        <View style={hoursStyles.rows}>
          {days?.map((item) => (
            <View key={item.day} testID={`opening-hours-${item.day}`} style={[hoursStyles.row, item.day === today && hoursStyles.todayRow]}>
              <Text style={[hoursStyles.day, item.day === today && hoursStyles.todayText]}>
                {item.day}{item.day === today ? " · Today" : ""}
              </Text>
              <Text style={[hoursStyles.hours, item.day === today && hoursStyles.todayText]}>
                {item.hours}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export default function AttractScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { attractVisible, dismissAttract } = useKiosk();
  const { clearCart } = useCart();
  const { timeStr, dateStr } = useClockDisplay();
  const { checkPin, loading: pinLoading } = useKioskPin();
  const { data: openingHours, isLoading: openingHoursLoading, isError: openingHoursError } =
    useGetVenueOpeningHours({
      query: {
        queryKey: ["/api/opening-hours"],
        // Keep trial URL isolation, identity checks and timeouts for this
        // generated query, just as for every other kiosk read.
        queryFn: getQueryFn<GetVenueOpeningHours200>({ on401: "throw" }),
        staleTime: 15_000,
        refetchInterval: 60_000,
        refetchOnWindowFocus: true,
      },
    });

  const { data: orderingStatus } = useQuery<{
    enabled?: boolean;
    kioskOpen?: boolean;
    kioskClosedReason?: "paused" | "outside_hours" | null;
    kioskClosedMessage?: string | null;
    kioskOpensAt?: string | null;
  }>({
    queryKey: ["/api/ordering-status"],
    staleTime: 5_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    refetchOnMount: "always",
  });
  const kioskClosed = orderingStatus?.kioskOpen === false || orderingStatus?.enabled === false;
  const kioskClosedMessage = orderingStatus?.kioskClosedMessage || "Kiosk closed — please order at the bar.";

  const [pinVisible, setPinVisible] = useState(false);
  const [actionsVisible, setActionsVisible] = useState(false);
  const [openingHoursVisible, setOpeningHoursVisible] = useState(false);

  useEffect(() => {
    if (!attractVisible) {
      router.replace("/menu");
    }
  }, [attractVisible, router]);

  const handleStart = useCallback(() => {
    if (pinVisible || actionsVisible || openingHoursVisible || kioskClosed) return;
    clearCart();
    dismissAttract();
  }, [pinVisible, actionsVisible, openingHoursVisible, kioskClosed, clearCart, dismissAttract]);

  const handleLogoLongPress = useCallback(() => {
    if (pinLoading) return;
    setPinVisible(true);
  }, [pinLoading]);

  const handlePinDismiss = useCallback(() => {
    setPinVisible(false);
  }, []);

  const handlePinCorrect = useCallback(() => {
    setPinVisible(false);
    setActionsVisible(true);
  }, []);

  const handleActionsDismiss = useCallback(() => {
    setActionsVisible(false);
  }, []);

  const handleSetupPin = useCallback(() => {
    setActionsVisible(false);
    router.push("/staff-setup");
  }, [router]);

  return (
    <>
      <Pressable
        style={[attractStyles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}
        onPress={handleStart}
      >
        {/* Top bar: date left, time right */}
        <View style={attractStyles.topBar}>
          <Text style={attractStyles.dateText}>{dateStr}</Text>
          <Text style={attractStyles.timeText}>{timeStr}</Text>
        </View>

        {/* Centre: branding */}
        <View style={attractStyles.centre}>
          {/* Logo: long-press (2 s) to trigger staff PIN exit.
              No onPress here — single taps fall through to the parent
              full-screen Pressable that calls handleStart. */}
          <Pressable
            testID="staff-access"
            onLongPress={handleLogoLongPress}
            delayLongPress={2000}
          >
            <View style={attractStyles.logoHalo}>
              <View style={attractStyles.logoBox}>
                <Text style={attractStyles.logoNumber}>147</Text>
              </View>
            </View>
          </Pressable>
          <Text style={attractStyles.venueName}>The 147</Text>
          <Text style={attractStyles.tagline}>SNOOKER · BAR · RESTAURANT</Text>
          <View style={attractStyles.divider} />
          {kioskClosed ? (
            <View testID="kiosk-closed-card" style={attractStyles.closedCard}>
              <Ionicons name="lock-closed-outline" size={34} color={Colors.brand.gold} />
              <Text style={attractStyles.closedTitle}>{kioskClosedMessage}</Text>
              {orderingStatus?.kioskClosedReason === "outside_hours" && !!orderingStatus?.kioskOpensAt && (
                <Text style={attractStyles.closedSub}>Kiosk opens at {orderingStatus.kioskOpensAt}</Text>
              )}
            </View>
          ) : (
            <PulsingButton onPress={handleStart} />
          )}
          <Pressable
            accessibilityRole="button"
            testID="opening-hours-open"
            onPress={(event) => {
              event.stopPropagation();
              trackKioskEvent("kiosk_opening_hours_opened");
              setOpeningHoursVisible(true);
            }}
            style={attractStyles.openingHoursButton}
          >
            <Ionicons name="time-outline" size={20} color={Colors.brand.gold} />
            <Text style={attractStyles.openingHoursText}>Opening hours</Text>
          </Pressable>
        </View>

        {/* Bottom: promotional banner carousel */}
        <BannerCarousel />
      </Pressable>

      <OpeningHoursOverlay
        visible={openingHoursVisible}
        days={openingHours?.days}
        loading={openingHoursLoading}
        error={openingHoursError}
        onClose={() => setOpeningHoursVisible(false)}
      />

      <KioskPinOverlay
        visible={pinVisible}
        onDismiss={handlePinDismiss}
        onCorrect={handlePinCorrect}
        checkPin={checkPin}
      />

      <KioskExitActions
        visible={actionsVisible}
        onDismiss={handleActionsDismiss}
        onSetupPin={handleSetupPin}
      />
    </>
  );
}

const attractStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.brand.dark,
    justifyContent: "space-between",
    paddingHorizontal: 40,
  },
  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 8,
  },
  dateText: {
    fontSize: 18,
    color: "rgba(255,255,255,0.5)",
    fontWeight: "400",
  },
  timeText: {
    fontSize: 18,
    color: "rgba(255,255,255,0.5)",
    fontWeight: "400",
  },
  centre: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  logoHalo: {
    padding: 14,
    borderRadius: 38,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    marginBottom: 4,
  },
  logoBox: {
    width: 120,
    height: 120,
    borderRadius: 24,
    backgroundColor: Colors.brand.blue,
    alignItems: "center",
    justifyContent: "center",
  },
  logoNumber: {
    fontSize: 52,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: -2,
  },
  venueName: {
    fontSize: 56,
    fontWeight: "800",
    color: "#fff",
    letterSpacing: 2,
  },
  tagline: {
    fontSize: 16,
    fontWeight: "600",
    color: Colors.brand.gold,
    letterSpacing: 4,
    marginTop: -4,
  },
  divider: {
    width: 60,
    height: 2,
    backgroundColor: Colors.brand.gold,
    borderRadius: 1,
    marginVertical: 16,
  },
  ctaBtn: {
    backgroundColor: Colors.brand.gold,
    paddingVertical: 22,
    paddingHorizontal: 56,
    borderRadius: 50,
    borderTopWidth: 1.5,
    borderTopColor: "rgba(255,255,255,0.45)",
    shadowColor: Colors.brand.gold,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 10,
  },
  ctaBtnText: {
    fontSize: 26,
    fontWeight: "800",
    color: Colors.brand.dark,
    letterSpacing: 0.5,
  },
  openingHoursButton: {
    marginTop: 2,
    minHeight: 42,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  openingHoursText: {
    fontSize: 16,
    fontWeight: "700",
    color: Colors.brand.gold,
  },
  closedCard: {
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderColor: "rgba(212,168,67,0.5)",
    borderWidth: 1.5,
    borderRadius: 20,
    paddingVertical: 22,
    paddingHorizontal: 32,
    maxWidth: 520,
  },
  closedTitle: {
    color: Colors.brand.white,
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: 0.3,
  },
  closedSub: {
    color: Colors.brand.gold,
    fontSize: 16,
    fontWeight: "600",
    textAlign: "center",
  },
});

const bannerStyles = StyleSheet.create({
  container: {
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 28,
    marginBottom: 8,
    gap: 10,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.13)",
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  dotsRow: {
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  dotActive: {
    backgroundColor: Colors.brand.gold,
    width: 20,
  },
  slideRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  icon: {
    fontSize: 32,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: "#fff",
  },
  subtitle: {
    fontSize: 15,
    color: "rgba(255,255,255,0.65)",
    marginTop: 2,
  },
});

const hoursStyles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: "rgba(4, 11, 22, 0.88)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "92%",
    maxWidth: 720,
    maxHeight: "88%",
    padding: 24,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.brand.gold,
    backgroundColor: Colors.brand.navy,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 30,
    fontWeight: "800",
  },
  subtitle: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 15,
    marginTop: 3,
  },
  closeButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  notice: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 14,
    marginBottom: 14,
    lineHeight: 20,
  },
  rows: {
    gap: 6,
  },
  row: {
    minHeight: 42,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.045)",
  },
  todayRow: {
    backgroundColor: "rgba(217,169,60,0.15)",
  },
  day: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 16,
    fontWeight: "600",
  },
  hours: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  todayText: {
    color: Colors.brand.gold,
  },
});
