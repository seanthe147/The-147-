import React, { useMemo, useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Pressable,
  Platform,
  Alert,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { reloadAppAsync } from "expo";
import { Image } from "expo-image";
import { useStaffAuth } from "@/contexts/StaffAuthContext";
import { useCart } from "@/contexts/CartContext";
import { useKiosk } from "@/contexts/KioskContext";
import { useNotifications } from "@/contexts/NotificationContext";
import { queryClient } from "@/lib/query-client";
import { clearNativeAnalyticsIdentifier } from "@/lib/analytics";
import { clearLocalAppData, LOCAL_RESET_MESSAGE } from "@/lib/local-data-reset";
import { clearLocalFiles } from "@/lib/local-files";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import Colors from "@/constants/colors";
import { useResponsive } from "@/hooks/useResponsive";
import { useConsent } from "@/contexts/ConsentContext";
import { POLICY_DATES } from "@workspace/db/policy-dates";
import { useCustomerAuth } from "@/contexts/CustomerAuthContext";
import { useColors } from "@/hooks/useColors";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const colors = useColors();
  const styles = useMemo(() => createThemeStyles(colors), [colors]);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function StorageItem({ icon, label, description }: { icon: keyof typeof Ionicons.glyphMap; label: string; description: string }) {
  const colors = useColors();
  const styles = useMemo(() => createThemeStyles(colors), [colors]);
  return (
    <View style={styles.storageItem}>
      <View style={styles.storageIcon}>
        <Ionicons name={icon} size={18} color={Colors.brand.blue} />
      </View>
      <View style={styles.storageText}>
        <Text style={styles.storageLabel}>{label}</Text>
        <Text style={styles.storageDescription}>{description}</Text>
      </View>
    </View>
  );
}

export default function CookiePolicyScreen() {
  const colors = useColors();
  const styles = useMemo(() => createThemeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { tabletPad } = useResponsive();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const { revokeConsent } = useConsent();
  const { logout, clearLocalSession } = useCustomerAuth();
  const { clearLocalSession: clearLocalStaffSession } = useStaffAuth();
  const { clearCart } = useCart();
  const { isKioskMode } = useKiosk();
  const { unregisterForPushNotifications } = useNotifications();
  const [clearing, setClearing] = useState(false);
  const [resetError, setResetError] = useState("");
  const resetLock = useRef(false);

  async function clearEverything() {
    if (resetLock.current) return;
    if (isKioskMode) {
      setResetError("Ask staff to exit kiosk mode before clearing this device.");
      return;
    }
    resetLock.current = true;
    setClearing(true);
    setResetError("");
    try {
      // Remove the device binding before deleting its proof. Otherwise this
      // device could keep receiving private pushes and could not re-register.
      if (Platform.OS !== "web" && !await unregisterForPushNotifications()) {
        throw new Error("Connect to the internet so we can disconnect this device’s notifications before clearing its data.");
      }
      await clearLocalAppData({
        signOut: async () => {
          // Local reset works offline; it does not mutate server or Square records.
          const results = await Promise.allSettled([
            clearLocalSession(), clearLocalStaffSession(),
          ]);
          if (results.some(result => result.status === "rejected")) throw new Error("Sign out failed");
        },
        clearMemory: async () => {
          clearCart();
          await queryClient.cancelQueries();
          queryClient.clear();
        },
        clearAnalytics: clearNativeAnalyticsIdentifier,
        clearFiles: clearLocalFiles,
        removeStorage: keys => AsyncStorage.multiRemove(keys),
        removeSecure: async key => {
          if (Platform.OS !== "web") await SecureStore.deleteItemAsync(key);
        },
        clearImages: async () => {
          if (Platform.OS !== "web") {
            const results = await Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()]);
            if (results.some(result => !result)) throw new Error("Image cache could not be cleared");
          }
        },
      });
      // Reload all providers/screens: no stale profile, loyalty session or preferences in memory.
      if (Platform.OS === "web") window.location.replace(new URL("./", window.location.href).href);
      else await reloadAppAsync();
    } catch (error) {
      setResetError(error instanceof Error ? error.message : "Unable to clear local data. Please try again.");
      resetLock.current = false;
      setClearing(false);
    }
  }

  function confirmFullReset() {
    if (resetLock.current) return;
    if (Platform.OS === "web") {
      if (window.confirm(LOCAL_RESET_MESSAGE)) void clearEverything();
    } else {
      Alert.alert("Clear all local app data?", LOCAL_RESET_MESSAGE, [
        { text: "Cancel", style: "cancel" },
        { text: "Clear & Sign Out", style: "destructive", onPress: () => void clearEverything() },
      ]);
    }
  }

  async function doClear() {
    await Promise.all([revokeConsent(), logout()]);
  }

  function handleClearLocalData() {
    if (Platform.OS === "web") {
      const confirmed = window.confirm(
        "This will sign you out and reset your saved privacy preferences. It does not delete your account, all cached data or the analytics identifier. Continue?"
      );
      if (confirmed) doClear();
    } else {
      const { Alert } = require("react-native");
      Alert.alert(
        "Clear Local Data",
        "This will sign you out and reset your saved privacy preferences. It does not delete your account, all cached data or the analytics identifier.",
        [
          { text: "Cancel", style: "cancel" as const },
          { text: "Clear Data", style: "destructive" as const, onPress: doClear },
        ]
      );
    }
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 12 + webTopInset }]}>
        <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Close cookie policy">
          <Ionicons name="close" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Cookie & Storage Policy</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + (Platform.OS === "web" ? 34 : 0), marginHorizontal: tabletPad },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBadge}>
          <Ionicons name="phone-portrait-outline" size={18} color={colors.tint} />
          <Text style={styles.topBadgeText}>App Storage & Analytics</Text>
        </View>

        <Text style={styles.lastUpdated}>Last Updated: {POLICY_DATES.cookiePolicy}</Text>

        <Section title="Cookies and Analytics">
          <Text style={styles.bodyText}>
            The native app uses device storage rather than browser cookies.
            When configured, it sends usage events with a randomly generated
            identifier to EU-hosted PostHog. Web builds use Replit-hosted Umami.
            Not using cookies does not mean no usage data is collected. See
            the Privacy Policy for details of data use and sharing.
          </Text>
        </Section>

        <Section title="What We Store on Your Device">
          <Text style={styles.bodyText}>
            The app stores a small amount of data locally on your device using
            AsyncStorage (React Native's local storage). Some stored values,
            such as your session token and analytics identifier, are sent to
            our servers or service providers when needed to operate the app.
            We do not sell your personal data.
          </Text>

          <StorageItem
            icon="shield-checkmark-outline"
            label="Consent Preferences"
            description="Your saved privacy choices and the date you acknowledged the notice. The saved analytics preference does not currently control usage reporting."
          />
          <StorageItem
            icon="bar-chart-outline"
            label="Analytics Identifier"
            description="When native analytics is configured, a randomly generated identifier is stored locally and sent with usage events to PostHog. It is not your account ID."
          />
          <StorageItem
            icon="key-outline"
            label="Session Token"
            description="If you sign in to your account, an authentication token is stored securely so you stay logged in between sessions. Cleared when you sign out."
          />
          <StorageItem
            icon="trophy-outline"
            label="Loyalty Points Cache"
            description="Your current loyalty points balance is cached locally to display instantly without a network request. Refreshed automatically when you open the app."
          />
        </Section>

        <Section title="What We Do Not Store">
          <Text style={styles.bodyText}>
            We do not store full payment card details or your password in
            local app storage. Booking and account records are held on our
            servers. Customer details, including your date of birth, are also
            shared with Square for linked customer records, payments,
            memberships and loyalty, as described in the Privacy Policy.
          </Text>
        </Section>

        <Section title="Third-Party Content">
          <Text style={styles.bodyText}>
            Some screens open third-party services (Square for payments,
            TicketSource for event tickets). These may load inside an in-app browser
            and may use their own cookies subject to their own privacy policies.
          </Text>
        </Section>

        <Section title="Reset Your Privacy Preferences">
          <Text style={styles.bodyText}>
            This action signs you out and resets your saved privacy preferences.
            It does not clear all cached data or the analytics identifier, and
            does not turn off usage reporting. Your account and booking data
            on our servers, and records held by Square, are unaffected.
          </Text>
          <Pressable
            onPress={handleClearLocalData}
            disabled={clearing}
            style={({ pressed }) => [styles.clearButton, { opacity: pressed ? 0.8 : 1 }]}
          >
            <Ionicons name="trash-outline" size={16} color={Colors.brand.red} />
            <Text style={styles.clearButtonText}>Sign Out & Reset Preferences</Text>
          </Pressable>
          <Text style={styles.clearNote}>
            Resetting preferences here signs you out automatically. To sign out without clearing
            consent preferences, use the Sign Out option in My Account.
          </Text>
        </Section>
        <Section title="Clear All Local App Data">
          <Text style={styles.bodyText}>
            Remove this device’s saved sign-ins, basket, preferences, app caches, local staff-document copies and
            native analytics identifier. This is not account deletion: memberships,
            payments, bookings, orders and Square records remain unchanged.
          </Text>
          <Text style={styles.bodyText}>
            The app restarts afterwards. This does not disable analytics; a new identifier
            may be created when you use the app again. Device permissions and third-party
            browser cookies are not cleared. Your browser manages its own image cache.
            This device’s push registration is disconnected before clearing; an internet
            connection is needed if notifications are registered.
          </Text>
          <Pressable testID="clear-all-local-data" accessibilityRole="button"
            disabled={clearing} onPress={confirmFullReset}
            style={[styles.clearButton, { opacity: clearing ? 0.5 : 1 }]}>
            <Ionicons name="trash-outline" size={16} color={Colors.brand.red} />
            <Text style={styles.clearButtonText}>{clearing ? "Clearing…" : "Clear All Local App Data"}</Text>
          </Pressable>
          {!!resetError && <Text accessibilityRole="alert" style={styles.bodyText}>{resetError}</Text>}
        </Section>
      </ScrollView>
    </View>
  );
}

const styleSource = {
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: Colors.light.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 18,
    color: Colors.light.text,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  topBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.brand.blue + "10",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    alignSelf: "flex-start",
    marginBottom: 12,
  },
  topBadgeText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 13,
    color: Colors.brand.blue,
  },
  lastUpdated: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 12,
    color: Colors.light.textSecondary,
    marginBottom: 24,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 16,
    color: Colors.light.text,
    marginBottom: 10,
  },
  bodyText: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 13,
    color: Colors.light.textSecondary,
    lineHeight: 20,
    marginBottom: 8,
  },
  storageItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  storageIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.brand.blue + "10",
    alignItems: "center",
    justifyContent: "center",
  },
  storageText: {
    flex: 1,
    gap: 4,
  },
  storageLabel: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 14,
    color: Colors.light.text,
  },
  storageDescription: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 13,
    color: Colors.light.textSecondary,
    lineHeight: 19,
  },
  clearButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.brand.red + "10",
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignSelf: "flex-start",
    marginBottom: 10,
  },
  clearButtonText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 14,
    color: Colors.brand.red,
  },
  clearNote: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 12,
    color: Colors.light.textSecondary,
    lineHeight: 18,
    fontStyle: "italic",
  },
};

const createThemeStyles = (colors: ReturnType<typeof useColors>) => StyleSheet.create(themeSource(styleSource, colors));
function themeSource(source: any, colors: ReturnType<typeof useColors>): any { return Object.fromEntries(Object.entries(source).map(([name, value]: any) => [name, Object.fromEntries(Object.entries(value).map(([key, token]: any) => [key, themeToken(name, key, token, colors)]))])); }
function themeToken(name: string, key: string, token: any, colors: ReturnType<typeof useColors>) { if (typeof token !== "string") return token; const isWhiteForeground = key === "color" && /(primary|action|button|submit|done|retry|pay|badge|selected|hero|image.?overlay|warning|status)/i.test(name); if (token === Colors.light.background) return colors.background; if (token === Colors.light.surface) return colors.surface; if (token === Colors.light.text) return isWhiteForeground ? token : colors.text; if (token === Colors.light.textSecondary) return colors.textSecondary; if (token === Colors.light.border) return colors.border; if (token === Colors.brand.blue) return colors.tint; if (token === Colors.brand.red) return colors.accent; if (token.startsWith(Colors.brand.blue)) return `${colors.tint}${token.slice(Colors.brand.blue.length)}`; return token; }
