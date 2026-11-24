import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Platform,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useCustomerAuth } from "@/contexts/CustomerAuthContext";
import { CustomerTillCode } from "@/components/CustomerTillCode";
import { useCustomerGreeting } from "@/hooks/useCustomerGreeting";
import { useResponsive } from "@/hooks/useResponsive";
import { useCart } from "@/contexts/CartContext";
import { apiRequest, queryClient, getApiUrl } from "@/lib/query-client";
import type { SelectedModifier } from "@/types/menu";
import type { AppPalette } from "@/constants/colors";
import { TABLE_TYPES } from "@/lib/data";
import { fetch } from "expo/fetch";
import { hasPromptedForBiometric, markBiometricPrompted } from "@/lib/biometric";
import { useNotifications } from "@/contexts/NotificationContext";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useColors } from "@/hooks/useColors";
import { useAppearance, type AppearancePreference } from "@/contexts/AppearanceContext";

const BOOKING_HOURS = [
  "10:00", "10:30", "11:00", "11:30", "12:00", "12:30",
  "13:00", "13:30", "14:00", "14:30", "15:00", "15:30",
  "16:00", "16:30", "17:00", "17:30", "18:00", "18:30",
  "19:00", "19:30", "20:00", "20:30", "21:00", "21:30",
  "22:00", "22:30", "23:00",
];
const ALL_DURATION_OPTIONS = [1, 2, 3, 4];
const STANDARD_DURATION_OPTIONS = [1, 2, 3];

function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseDateLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function getWeekDays(weekOffset: number) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - today.getDay() + 1 + weekOffset * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    return {
      date: localDateStr(d),
      label: d.toLocaleDateString("en-GB", { weekday: "short" }),
      dayNum: String(d.getDate()),
    };
  });
}

type AuthMode = "login" | "register";

// Reusable date-of-birth picker. Renders a native HTML date input on web and
// the @react-native-community/datetimepicker on iOS/Android. Value is the
// canonical YYYY-MM-DD string (or "" when cleared) so the server contract is
// identical across platforms.
function DOBPicker({ value, onChange, testID }: {
  value: string;
  onChange: (next: string) => void;
  testID?: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const [showPicker, setShowPicker] = useState(false);

  if (Platform.OS === "web") {
    const today = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
    const inputProps: React.InputHTMLAttributes<HTMLInputElement> & { "data-testid"?: string } = {
      type: "date",
      value,
      max: today,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value || ""),
      "data-testid": testID,
      style: {
        height: 48,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        paddingLeft: 12,
        paddingRight: 12,
        fontSize: 16,
        fontFamily: "inherit",
        color: colors.text,
        backgroundColor: colors.input,
        marginBottom: 4,
        width: "100%",
        boxSizing: "border-box",
      },
    };
    return React.createElement("input", inputProps);
  }

  // Default to ~25 years ago so the spinner starts near a realistic birth year.
  const defaultDate = new Date(new Date().getFullYear() - 25, 0, 1);
  const dateValue = value ? parseDateLocal(value) : defaultDate;
  const maxDate = new Date();
  const minDate = new Date();
  minDate.setFullYear(minDate.getFullYear() - 120);

  const handleChange = (event: { type?: string }, selectedDate?: Date) => {
    if (Platform.OS === "android") {
      setShowPicker(false);
      if (event?.type === "set" && selectedDate) {
        onChange(localDateStr(selectedDate));
      }
    } else if (selectedDate) {
      // iOS spinner: live-update the value while the modal is open.
      onChange(localDateStr(selectedDate));
    }
  };

  return (
    <View>
      <Pressable
        onPress={() => setShowPicker(true)}
        style={styles.dobPickerButton}
        testID={testID}
      >
        <Ionicons name="calendar-outline" size={18} color={colors.tint} />
        <Text style={[styles.dobPickerText, !value && styles.dobPickerPlaceholder]}>
          {value ? value.split("-").reverse().join("/") : "Select your date of birth"}
        </Text>
        {value ? (
          <Pressable
            onPress={() => onChange("")}
            hitSlop={8}
            testID={testID ? `${testID}-clear` : undefined}
          >
            <Ionicons name="close-circle" size={20} color="#9CA3AF" />
          </Pressable>
        ) : null}
      </Pressable>
      {showPicker && Platform.OS === "ios" && (
        <Modal transparent animationType="none" visible onRequestClose={() => setShowPicker(false)}>
          <Pressable style={styles.dobModalBackdrop} onPress={() => setShowPicker(false)}>
            {/* animationType="none" is required — "slide" causes the native
                UIPickerView to render blank before the animation completes.
                View (not Pressable) avoids swallowing the spinner's touch events. */}
            <View style={styles.dobModalSheet}>
              <DateTimePicker
                value={dateValue}
                mode="date"
                display="spinner"
                maximumDate={maxDate}
                minimumDate={minDate}
                onChange={handleChange}
                style={{ height: 215 }}
              />
              <Pressable
                style={styles.dobModalDone}
                onPress={() => {
                  // Just close — the live onChange during spinning already set
                  // the value. We never auto-set a date the user didn't choose.
                  setShowPicker(false);
                }}
              >
                <Text style={styles.dobModalDoneText}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      )}
      {showPicker && Platform.OS === "android" && (
        <DateTimePicker
          value={dateValue}
          mode="date"
          display="default"
          maximumDate={maxDate}
          minimumDate={minDate}
          onChange={handleChange}
        />
      )}
    </View>
  );
}

interface CustomerBooking {
  id: number;
  tableType: string;
  tableNumber: string | null;
  date: string;
  startTime: string;
  duration: number;
  status: string;
  notes: string | null;
  createdAt: string;
}

interface AppOrderItem {
  name: string;
  quantity: number;
  price: number;
  modifiers?: string[];
  variationName?: string;
}

interface AppOrder {
  id: number;
  tableNote: string | null;
  itemsJson: string;
  totalPence: number;
  status: string;
  createdAt: string;
  discountLabel?: string | null;
  confirmationToken?: string | null;
}

export default function AccountScreen() {
  const colors = useColors();
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { tabletPad } = useResponsive();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const { isAuthenticated, isLoading: authLoading, customer, login, register, logout, updateProfile, deleteAccount, resendVerificationEmail, requestPasswordReset, resendVerificationEmailFor } = useCustomerAuth();
  const { greeting } = useCustomerGreeting();
  const params = useLocalSearchParams<{ returnTo?: string; prefillEmail?: string; authMode?: string }>();
  const returnTo = typeof params.returnTo === "string" ? params.returnTo : undefined;
  const prefillEmail = typeof params.prefillEmail === "string" ? params.prefillEmail : undefined;
  const initialAuthMode: AuthMode = params.authMode === "register" ? "register" : "login";

  // If we have a return target and the user is (now) signed in, deep-link
  // back to the originating screen. Covers both "already signed in when
  // arriving" and "signed in via the form on this screen" flows.
  const redirectedRef = useRef(false);
  useEffect(() => {
    if (redirectedRef.current) return;
    if (!isAuthenticated || !customer) return;
    if (returnTo === "order") {
      redirectedRef.current = true;
      router.replace({
        pathname: "/(tabs)/order",
        params: { openCheckout: "1", checkoutStep: "customer" },
      });
    }
  }, [isAuthenticated, customer, returnTo]);

  if (authLoading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + webTopInset }]}>
        <ActivityIndicator size="large" color={colors.tint} style={{ marginTop: 60 }} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Defensive: also disable the header at the screen level so the
          custom navy "My Account" header is the only one shown, regardless
          of how this route was pushed onto the stack. */}
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: insets.top + webTopInset }]}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>My Account</Text>
          {greeting ? (
            // Subtle personal greeting under the title — only renders
            // when signed in. Centred to match the title.
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {greeting}
            </Text>
          ) : null}
        </View>
        <View style={{ width: 40 }} />
      </View>
      {isAuthenticated && customer ? (
        <LoggedInView customer={customer} logout={logout} updateProfile={updateProfile} deleteAccount={deleteAccount} resendVerificationEmail={resendVerificationEmail} />
      ) : (
        <AuthView
          login={login}
          register={register}
          requestPasswordReset={requestPasswordReset}
          resendVerificationEmailFor={resendVerificationEmailFor}
          prefillEmail={prefillEmail}
          initialMode={initialAuthMode}
        />
      )}
    </View>
  );
}

function AppearanceSetting() {
  const colors = useColors();
  const { themesEnabled, preference, setPreference } = useAppearance();

  if (!themesEnabled) return null;

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 12,
        padding: 14,
        marginTop: 12,
        marginBottom: 16,
      }}
      accessibilityLabel="Appearance"
    >
      <Text
        style={{
          color: colors.text,
          fontFamily: "Montserrat_600SemiBold",
          fontSize: 14,
        }}
      >
        Appearance
      </Text>
      <Text
        style={{
          color: colors.textSecondary,
          fontFamily: "Montserrat_400Regular",
          fontSize: 12,
          marginTop: 2,
          marginBottom: 10,
        }}
      >
        Choose how The 147 looks on this device.
      </Text>
      <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="radiogroup">
        {(["system", "light", "dark"] as AppearancePreference[]).map((option) => {
          const active = preference === option;
          const label = option.charAt(0).toUpperCase() + option.slice(1);
          return (
            <Pressable
              key={option}
              onPress={() => { void setPreference(option); }}
              testID={`appearance-option-${option}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label} appearance`}
              style={{
                flex: 1,
                alignItems: "center",
                borderRadius: 8,
                borderWidth: 1,
                borderColor: active ? colors.tint : colors.border,
                backgroundColor: active ? colors.glass.card : colors.background,
                paddingVertical: 9,
              }}
            >
              <Text
                style={{
                  color: active ? colors.tint : colors.textSecondary,
                  fontFamily: "Montserrat_600SemiBold",
                  fontSize: 13,
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function AuthView({ login, register, requestPasswordReset, resendVerificationEmailFor, prefillEmail, initialMode }: {
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (name: string, email: string, phone: string, password: string, dateOfBirth?: string | null) => Promise<{ success: boolean; pending?: boolean; error?: string }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; error?: string }>;
  resendVerificationEmailFor: (email: string) => Promise<{ success: boolean; error?: string }>;
  prefillEmail?: string;
  initialMode?: AuthMode;
}) {
  const colors = useColors();
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const authTheme = useMemo(() => StyleSheet.create({
    title: { color: colors.text },
    secondaryText: { color: colors.textSecondary },
    label: { color: colors.text },
    input: {
      color: colors.text,
      backgroundColor: colors.input,
      borderColor: colors.border,
    },
    divider: { backgroundColor: colors.border },
  }), [colors]);
  const { tabletPad } = useResponsive();
  const {
    biometricSupported,
    biometricEnabled,
    biometricKind,
    biometricLabelText,
    enableBiometric,
    signInWithBiometric,
  } = useCustomerAuth();
  const [mode, setMode] = useState<AuthMode>(initialMode ?? "login");
  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotState, setForgotState] = useState<"idle" | "sending" | "sent">("idle");
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [registerPending, setRegisterPending] = useState(false);
  const [email, setEmail] = useState(prefillEmail ?? "");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [regDob, setRegDob] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(false);

  const handleForgot = async () => {
    const email = forgotEmail.trim();
    setForgotMessage(null);
    if (!email || !email.includes("@")) {
      setForgotMessage("Please enter a valid email address.");
      return;
    }
    setForgotState("sending");
    const result = await requestPasswordReset(email);
    if (result.success) {
      setForgotState("sent");
      setForgotMessage("If an account exists for that email, we've sent a reset link. Please check your inbox.");
      return;
    }
    setForgotState("idle");
    setForgotMessage(result.error || "Could not send reset link.");
  };

  if (showForgot) {
    return (
      <ScrollView style={styles.scrollContent} contentContainerStyle={[styles.scrollInner, { marginHorizontal: tabletPad }]} keyboardShouldPersistTaps="handled">
        <View style={styles.authIcon}>
          <Ionicons name="key-outline" size={70} color={colors.tint} />
        </View>
        <Text style={[styles.authTitle, authTheme.title]}>Reset Password</Text>
        <Text style={[styles.authSubtitle, authTheme.secondaryText]}>
          Enter the email on your account and we'll send you a reset link.
        </Text>

        <Text style={[styles.inputLabel, authTheme.label]}>Email Address</Text>
        <TextInput
          style={[styles.input, authTheme.input]}
          value={forgotEmail}
          onChangeText={setForgotEmail}
          placeholder="your@email.com"
          placeholderTextColor={colors.textSecondary}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          testID="forgot-email"
        />

        {forgotMessage ? (
          <View style={forgotState === "sent" ? styles.infoBanner : styles.errorBanner}>
            <Ionicons
              name={forgotState === "sent" ? "checkmark-circle" : "alert-circle"}
              size={18}
              color={forgotState === "sent" ? "#16A34A" : "#DC2626"}
            />
            <Text style={forgotState === "sent" ? styles.infoText : styles.errorText}>{forgotMessage}</Text>
          </View>
        ) : null}

        <Pressable
          onPress={handleForgot}
          disabled={forgotState === "sending"}
          style={({ pressed }) => [styles.submitButton, { opacity: pressed || forgotState === "sending" ? 0.7 : 1 }]}
          testID="forgot-submit"
        >
          {forgotState === "sending" ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.submitButtonText}>Send Reset Link</Text>
          )}
        </Pressable>

        <Pressable
          onPress={() => {
            setShowForgot(false);
            setForgotState("idle");
            setForgotMessage(null);
          }}
          style={styles.switchMode}
        >
          <Text style={[styles.switchModeText, authTheme.secondaryText]}>
            <Text style={styles.switchModeLink}>← Back to sign in</Text>
          </Text>
        </Pressable>
      </ScrollView>
    );
  }

  const maybePromptBiometric = async (creds: { email: string; password: string }) => {
    if (!biometricSupported || biometricEnabled) return;
    if (await hasPromptedForBiometric()) return;
    await markBiometricPrompted();
    Alert.alert(
      `Use ${biometricLabelText}?`,
      `Sign in faster next time with ${biometricLabelText}. Your password stays securely on this device — we don't see it.`,
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Enable",
          onPress: async () => {
            const ok = await enableBiometric(creds);
            if (!ok) {
              Alert.alert("Couldn't enable", `We couldn't set up ${biometricLabelText} right now. You can try again from your account settings.`);
            }
          },
        },
      ]
    );
  };

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setError("Please enter your email and password");
      return;
    }
    setLoading(true);
    setError("");
    const trimmedEmail = email.trim();
    const enteredPassword = password;
    const result = await login(trimmedEmail, enteredPassword);
    setLoading(false);
    if (!result.success) {
      setError(result.error || "Login failed");
      return;
    }
    await maybePromptBiometric({ email: trimmedEmail, password: enteredPassword });
  };

  const handleRegister = async () => {
    if (!regDob.trim()) {
      setError("Please enter your date of birth.");
      return;
    }
    if (!name.trim() || !email.trim() || !password) {
      setError("Please fill in all required fields");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    if (!privacyConsent) {
      setError("You must agree to the Privacy Policy to create an account");
      return;
    }
    setLoading(true);
    setError("");
    const trimmedEmail = email.trim();
    const enteredPassword = password;
    const result = await register(name.trim(), trimmedEmail, phone.trim(), enteredPassword, regDob.trim() || null);
    setLoading(false);
    if (!result.success) {
      setError(result.error || "Registration failed");
      return;
    }
    // Registration always results in a "check your email" pending state —
    // the server never returns a session token during registration.
    setRegisterPending(true);
  };

  const handleBiometricSignIn = async () => {
    setError("");
    const result = await signInWithBiometric();
    if (!result.success && result.error && result.error !== "Authentication cancelled") {
      setError(result.error);
    }
  };

  if (registerPending) {
    return (
      <ScrollView style={styles.scrollContent} contentContainerStyle={[styles.scrollInner, { marginHorizontal: tabletPad }]} keyboardShouldPersistTaps="handled">
        <View style={styles.authIcon}>
          <Ionicons name="mail-outline" size={70} color={colors.tint} />
        </View>
        <Text style={[styles.authTitle, authTheme.title]}>Check Your Email</Text>
        <Text style={[styles.authSubtitle, authTheme.secondaryText]}>
          If that email address is available, we've created your account and sent a verification link. Please check your inbox and follow the link to get started.
        </Text>
        <Pressable
          onPress={() => { setRegisterPending(false); setMode("login"); }}
          style={({ pressed }) => [styles.submitButton, { opacity: pressed ? 0.7 : 1, marginTop: 24 }]}
        >
          <Text style={styles.submitButtonText}>Back to Sign In</Text>
        </Pressable>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scrollContent} contentContainerStyle={[styles.scrollInner, { marginHorizontal: tabletPad }]} keyboardShouldPersistTaps="handled">
      <View style={styles.authIcon}>
        <Ionicons name="person-circle" size={80} color={colors.tint} />
      </View>
      <Text style={[styles.authTitle, authTheme.title]}>
        {mode === "login" ? "Welcome Back" : "Create Account"}
      </Text>
      <Text style={[styles.authSubtitle, authTheme.secondaryText]}>
        {mode === "login"
          ? "Sign in to manage your bookings"
          : "Join The 147 to book tables and track reservations"}
      </Text>

      {error ? (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={18} color="#DC2626" />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {mode === "login" && biometricSupported && biometricEnabled ? (
        <>
          <Pressable
            onPress={handleBiometricSignIn}
            style={({ pressed }) => [styles.biometricButton, { opacity: pressed ? 0.85 : 1 }]}
            testID="biometric-signin"
          >
            <Ionicons
              name={biometricKind === "face" ? "scan-outline" : "finger-print"}
              size={22}
              color={colors.tint}
            />
            <Text style={[styles.biometricButtonText, authTheme.title]}>Sign in with {biometricLabelText}</Text>
          </Pressable>
          <View style={styles.biometricDivider}>
            <View style={[styles.biometricDividerLine, authTheme.divider]} />
            <Text style={[styles.biometricDividerText, authTheme.secondaryText]}>or use password</Text>
            <View style={[styles.biometricDividerLine, authTheme.divider]} />
          </View>
        </>
      ) : null}

      {mode === "register" && (
        <>
          <Text style={[styles.inputLabel, authTheme.label]}>Full Name *</Text>
          <TextInput
            style={[styles.input, authTheme.input]}
            value={name}
            onChangeText={setName}
            placeholder="Your full name"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="words"
            testID="register-name"
          />
          <Text style={[styles.inputLabel, authTheme.label]}>Phone Number</Text>
          <TextInput
            style={[styles.input, authTheme.input]}
            value={phone}
            onChangeText={setPhone}
            placeholder="Your phone number"
            placeholderTextColor={colors.textSecondary}
            keyboardType="phone-pad"
            testID="register-phone"
          />
          <Text style={[styles.inputLabel, authTheme.label]}>Date of Birth (required)</Text>
          <DOBPicker value={regDob} onChange={setRegDob} testID="register-dob" />
          <Text style={[styles.dobHint, authTheme.secondaryText]}>Required for your customer record and shared with Square. Under-18s can join; ID checks still apply to alcohol purchases.</Text>
        </>
      )}

      <Text style={[styles.inputLabel, authTheme.label]}>Email Address *</Text>
      <TextInput
        style={[styles.input, authTheme.input]}
        value={email}
        onChangeText={setEmail}
        placeholder="your@email.com"
        placeholderTextColor={colors.textSecondary}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        testID="auth-email"
      />

      <Text style={[styles.inputLabel, authTheme.label]}>Password *</Text>
      <TextInput
        style={[styles.input, authTheme.input]}
        value={password}
        onChangeText={setPassword}
        placeholder={mode === "register" ? "Min. 6 characters" : "Your password"}
        placeholderTextColor={colors.textSecondary}
        secureTextEntry
        testID="auth-password"
      />

      {mode === "register" && (
        <Pressable
          onPress={() => setPrivacyConsent(!privacyConsent)}
          style={styles.consentRow}
          testID="privacy-consent"
        >
          <View style={[styles.consentCheckbox, privacyConsent && styles.consentCheckboxChecked]}>
            {privacyConsent && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
          </View>
          <Text style={styles.consentText}>
            I agree to the{" "}
            <Text style={styles.consentLink} onPress={() => router.push("/privacy-policy")}>
              Privacy Policy
            </Text>
            {" "}and{" "}
            <Text
              style={styles.consentLink}
              onPress={() => Linking.openURL(`${getApiUrl().replace(/\/$/, "")}/terms`)}
              testID="terms-link-signup"
            >
              Terms & Conditions
            </Text>
            , and consent to The 147 processing my personal data to manage my account. You can delete your app account at any time. This does not automatically delete records held by Square; see the Privacy Policy.
          </Text>
        </Pressable>
      )}

      <Pressable
        onPress={mode === "login" ? handleLogin : handleRegister}
        disabled={loading}
        style={({ pressed }) => [styles.submitButton, { opacity: pressed || loading ? 0.7 : 1 }]}
        testID="auth-submit"
      >
        {loading ? (
          <ActivityIndicator color="#FFFFFF" size="small" />
        ) : (
          <Text style={styles.submitButtonText}>
            {mode === "login" ? "Sign In" : "Create Account"}
          </Text>
        )}
      </Pressable>

      {mode === "login" ? (
        <Pressable
          onPress={() => {
            setShowForgot(true);
            setForgotEmail(email.trim());
            setForgotState("idle");
            setForgotMessage(null);
            setError("");
          }}
          style={styles.switchMode}
          testID="forgot-password-link"
        >
          <Text style={[styles.switchModeText, authTheme.secondaryText]}>
            <Text style={styles.switchModeLink}>Forgot password?</Text>
          </Text>
        </Pressable>
      ) : null}

      <Pressable
        onPress={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}
        style={styles.switchMode}
      >
        <Text style={[styles.switchModeText, authTheme.secondaryText]}>
          {mode === "login" ? "Don't have an account? " : "Already have an account? "}
          <Text style={styles.switchModeLink}>
            {mode === "login" ? "Sign Up" : "Sign In"}
          </Text>
        </Text>
      </Pressable>
      <AppearanceSetting />
    </ScrollView>
  );
}

function LoggedInView({ customer, logout, updateProfile, deleteAccount, resendVerificationEmail }: {
  customer: { id: number; name: string; email: string; phone: string | null; emailVerified?: boolean; dateOfBirth?: string | null };
  logout: () => Promise<void>;
  updateProfile: (data: { name?: string; phone?: string; dateOfBirth?: string | null }) => Promise<{ success: boolean; error?: string }>;
  deleteAccount: () => Promise<{ success: boolean; error?: string }>;
  resendVerificationEmail: () => Promise<{ success: boolean; error?: string }>;
}) {
  const colors = useColors();
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const { tabletPad } = useResponsive();
  const {
    biometricSupported,
    biometricEnabled,
    biometricLabelText,
    biometricKind,
    enableBiometric,
    disableBiometric,
    lastLoginCredentials,
  } = useCustomerAuth();
  const [biometricBusy, setBiometricBusy] = useState(false);

  const {
    expoPushToken,
    pushRegistrationSecret,
    permissionStatus,
    registerForPushNotifications,
    unregisterForPushNotifications,
  } = useNotifications();
  const [notifBusy, setNotifBusy] = useState(false);
  const notificationsEnabled = permissionStatus === "granted"
    && !!expoPushToken
    && !!pushRegistrationSecret;
  const handleNotificationToggle = useCallback(async () => {
    if (notifBusy) return;
    if (expoPushToken && pushRegistrationSecret) {
      setNotifBusy(true);
      try {
        const disabled = await unregisterForPushNotifications();
        if (!disabled) {
          Alert.alert(
            "Couldn't turn off notifications",
            "Your notification preference could not be saved. Please try again.",
          );
        }
      } finally {
        setNotifBusy(false);
      }
      return;
    }
    if (permissionStatus === "denied") {
      try {
        await Linking.openSettings();
      } catch {
        Alert.alert(
          "Open Settings",
          "Please open your device Settings and allow notifications for The 147.",
        );
      }
      return;
    }
    setNotifBusy(true);
    try {
      const token = await registerForPushNotifications();
      if (!token) {
        Alert.alert(
          "Couldn't turn on notifications",
          "Please check your device notification settings and try again.",
        );
      }
    } finally {
      setNotifBusy(false);
    }
  }, [expoPushToken, pushRegistrationSecret, permissionStatus, notifBusy, registerForPushNotifications, unregisterForPushNotifications]);
  const showNotifRow = Platform.OS !== "web"
    && permissionStatus !== "expo_go_unsupported"
    && permissionStatus !== "web_unsupported"
    && permissionStatus !== "simulator";

  const handleToggleBiometric = async () => {
    if (biometricBusy) return;
    setBiometricBusy(true);
    try {
      if (biometricEnabled) {
        await disableBiometric();
      } else {
        if (!lastLoginCredentials) {
          Alert.alert(
            `Enable ${biometricLabelText}`,
            `For security, please sign out and sign back in once with your password to set up ${biometricLabelText}.`
          );
          return;
        }
        const ok = await enableBiometric();
        if (!ok) {
          Alert.alert("Couldn't enable", `We couldn't set up ${biometricLabelText} right now.`);
        }
      }
    } finally {
      setBiometricBusy(false);
    }
  };
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent">("idle");
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const handleResend = async () => {
    setResendState("sending");
    setResendMessage(null);
    const result = await resendVerificationEmail();
    if (result.success) {
      setResendState("sent");
      setResendMessage("Verification email sent — check your inbox.");
      // Re-enable the button after the server cooldown so users can resend again if needed.
      setTimeout(() => setResendState("idle"), 60_000);
    } else {
      setResendState("idle");
      setResendMessage(result.error || "Could not send verification email");
    }
  };
  const [editingProfile, setEditingProfile] = useState(false);
  const [editName, setEditName] = useState(customer.name);
  const [editPhone, setEditPhone] = useState(customer.phone || "");
  // DOB shown/edited as YYYY-MM-DD. Optional — empty string means "clear".
  const [editDob, setEditDob] = useState(customer.dateOfBirth || "");
  const [saving, setSaving] = useState(false);

  const bookingsQuery = useQuery<CustomerBooking[]>({
    queryKey: ["/api/customers/bookings"],
    queryFn: async () => {
      const baseUrl = getApiUrl();
      const url = new URL("/api/customers/bookings", baseUrl);
      const token = await getCustomerToken();
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to load bookings");
      return res.json();
    },
  });

  const ordersQuery = useQuery<AppOrder[]>({
    queryKey: ["/api/orders/mine"],
    queryFn: async () => {
      const baseUrl = getApiUrl();
      const url = new URL("/api/orders/mine", baseUrl);
      const token = await getCustomerToken();
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to load orders");
      return res.json();
    },
  });

  const [reschedulingBooking, setReschedulingBooking] = useState<CustomerBooking | null>(null);

  const cancelMutation = useMutation({
    mutationFn: async (bookingId: number) => {
      const baseUrl = getApiUrl();
      const url = new URL(`/api/customers/bookings/${bookingId}/cancel`, baseUrl);
      const token = await getCustomerToken();
      const res = await fetch(url.toString(), {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Cancel failed");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers/bookings"] });
    },
    onError: (err: Error) => {
      const msg = err.message || "Failed to cancel booking";
      if (Platform.OS === "web") window.alert(msg);
      else Alert.alert("Error", msg);
    },
  });

  const rescheduleMutation = useMutation({
    mutationFn: async ({ bookingId, date, startTime, duration }: { bookingId: number; date: string; startTime: string; duration: number }) => {
      const baseUrl = getApiUrl();
      const url = new URL(`/api/customers/bookings/${bookingId}/reschedule`, baseUrl);
      const token = await getCustomerToken();
      const res = await fetch(url.toString(), {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ date, startTime, duration }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Reschedule failed");
      }
      return res.json();
    },
    onSuccess: () => {
      setReschedulingBooking(null);
      queryClient.invalidateQueries({ queryKey: ["/api/customers/bookings"] });
      if (Platform.OS === "web") window.alert("Booking rescheduled! A confirmation email is on its way.");
      else Alert.alert("Rescheduled", "Your booking has been updated. A confirmation email is on its way.");
    },
    onError: (err: Error) => {
      const msg = err.message || "Failed to reschedule booking";
      if (Platform.OS === "web") window.alert(msg);
      else Alert.alert("Error", msg);
    },
  });

  const handleCancelBooking = (bookingId: number) => {
    if (Platform.OS === "web") {
      if (window.confirm("Are you sure you want to cancel this booking?")) {
        cancelMutation.mutate(bookingId);
      }
    } else {
      Alert.alert("Cancel Booking", "Are you sure you want to cancel this booking?", [
        { text: "No", style: "cancel" },
        { text: "Yes, Cancel", style: "destructive", onPress: () => cancelMutation.mutate(bookingId) },
      ]);
    }
  };

  const handleSaveProfile = async () => {
    const dobTrimmed = editDob.trim();
    if (!dobTrimmed) {
      const message = "Date of birth is required.";
      if (Platform.OS === "web") window.alert(message);
      else Alert.alert("Date of birth required", message);
      return;
    }
    if (dobTrimmed && !/^\d{4}-\d{2}-\d{2}$/.test(dobTrimmed)) {
      const msg = "Date of birth must be in YYYY-MM-DD format";
      if (Platform.OS === "web") window.alert(msg);
      else Alert.alert("Invalid date", msg);
      return;
    }
    setSaving(true);
    const result = await updateProfile({
      name: editName.trim(),
      phone: editPhone.trim(),
      // Pass `null` to explicitly clear, the trimmed string to set, and
      // skip the field entirely if it was unchanged so we don't churn.
      ...(dobTrimmed !== (customer.dateOfBirth || "")
        ? { dateOfBirth: dobTrimmed === "" ? null : dobTrimmed }
        : {}),
    });
    setSaving(false);
    if (result.success) {
      setEditingProfile(false);
    } else {
      const msg = result.error || "Update failed";
      if (Platform.OS === "web") window.alert(msg);
      else Alert.alert("Error", msg);
    }
  };

  const handleLogout = async () => {
    await logout();
    queryClient.removeQueries({ queryKey: ["/api/customers/bookings"] });
  };

  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; })();
  const upcomingBookings = (bookingsQuery.data || [])
    .filter((b) => b.date >= today && b.status === "confirmed")
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  const pastBookings = (bookingsQuery.data || [])
    .filter((b) => b.date < today || b.status === "cancelled")
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
    <ScrollView
      style={styles.scrollContent}
      contentContainerStyle={[styles.scrollInner, { marginHorizontal: tabletPad }]}
      refreshControl={
        <RefreshControl refreshing={bookingsQuery.isRefetching} onRefresh={() => bookingsQuery.refetch()} />
      }
    >
      <CustomerTillCode key={customer.id} customerId={customer.id} customerName={customer.name} />
      <View style={styles.profileCard}>
        <View style={styles.profileRow}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{customer.name.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            {editingProfile ? (
              <>
                <TextInput
                  style={[styles.input, { marginBottom: 8 }]}
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Full Name"
                  placeholderTextColor="#9CA3AF"
                />
                <TextInput
                  style={[styles.input, { marginBottom: 8 }]}
                  value={editPhone}
                  onChangeText={setEditPhone}
                  placeholder="Phone Number"
                  placeholderTextColor="#9CA3AF"
                  keyboardType="phone-pad"
                />
                <DOBPicker value={editDob} onChange={setEditDob} testID="profile-dob-input" />
                <Text style={styles.dobHint}>Date of birth is required and shared with your linked Square customer record.</Text>
                <View style={styles.editActions}>
                  <Pressable
                    onPress={handleSaveProfile}
                    disabled={saving}
                    style={({ pressed }) => [styles.saveButton, { opacity: pressed || saving ? 0.7 : 1 }]}
                  >
                    <Text style={styles.saveButtonText}>{saving ? "Saving..." : "Save"}</Text>
                  </Pressable>
                  <Pressable onPress={() => { setEditingProfile(false); setEditName(customer.name); setEditPhone(customer.phone || ""); setEditDob(customer.dateOfBirth || ""); }} style={styles.cancelEditButton}>
                    <Text style={styles.cancelEditText}>Cancel</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.profileName}>{customer.name}</Text>
                <Text style={styles.profileEmail}>{customer.email}</Text>
                {customer.phone ? <Text style={styles.profilePhone}>{customer.phone}</Text> : null}
                {customer.dateOfBirth ? <Text style={styles.profilePhone}>🎂 {customer.dateOfBirth}</Text> : null}
              </>
            )}
          </View>
          {!editingProfile && (
            <Pressable onPress={() => setEditingProfile(true)} style={styles.editButton}>
              <Ionicons name="pencil" size={18} color={colors.tint} />
            </Pressable>
          )}
        </View>
      </View>

      {customer.emailVerified === false && (
        <View style={styles.verifyBanner} testID="verify-email-banner">
          <View style={styles.verifyBannerHeader}>
            <Ionicons name="mail-unread-outline" size={20} color="#92400E" />
            <Text style={styles.verifyBannerTitle}>Confirm your email</Text>
          </View>
          <Text style={styles.verifyBannerText}>
            We sent a link to {customer.email}. Click it so you can recover your bookings if you ever lose access. Bookings still work without it.
          </Text>
          {resendMessage ? (
            <Text style={[styles.verifyBannerText, { color: resendState === "sent" ? "#166534" : "#B91C1C", marginTop: 6 }]}>
              {resendMessage}
            </Text>
          ) : null}
          <Pressable
            onPress={handleResend}
            disabled={resendState !== "idle"}
            style={({ pressed }) => [styles.verifyBannerButton, { opacity: pressed || resendState !== "idle" ? 0.7 : 1 }]}
            testID="resend-verification"
          >
            <Text style={styles.verifyBannerButtonText}>
              {resendState === "sending" ? "Sending…" : resendState === "sent" ? "Email Sent" : "Resend Email"}
            </Text>
          </Pressable>
        </View>
      )}

      <View style={styles.actionRow}>
        <Pressable
          onPress={() => router.push("/booking")}
          style={({ pressed }) => [styles.actionButton, { opacity: pressed ? 0.8 : 1 }]}
        >
          <Ionicons name="calendar" size={20} color="#FFFFFF" />
          <Text style={styles.actionButtonText}>New Booking</Text>
        </Pressable>
        <Pressable
          onPress={handleLogout}
          style={({ pressed }) => [styles.logoutButton, { opacity: pressed ? 0.8 : 1 }]}
        >
          <Ionicons name="log-out-outline" size={20} color={colors.accent} />
          <Text style={[styles.actionButtonText, { color: colors.accent }]}>Sign Out</Text>
        </Pressable>
      </View>

      {showNotifRow && (
        <Pressable
          onPress={handleNotificationToggle}
          disabled={notifBusy}
          style={({ pressed }) => [styles.biometricSettingRow, { opacity: pressed || notifBusy ? 0.7 : 1 }]}
          testID="notification-toggle"
        >
          <Ionicons
            name={notificationsEnabled ? "notifications" : "notifications-outline"}
            size={22}
            color={colors.tint}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.biometricSettingTitle}>Push Notifications</Text>
            <Text style={styles.biometricSettingSub}>
              {notificationsEnabled
                ? "On — you'll get updates about bookings and offers."
                : permissionStatus === "denied"
                ? "Off — tap to open Settings and enable."
                : notifBusy
                ? "Requesting permission…"
                : "Off — tap to enable notifications."}
            </Text>
          </View>
          <View style={[styles.biometricSwitch, notificationsEnabled && styles.biometricSwitchOn]}>
            <View style={[styles.biometricSwitchThumb, notificationsEnabled && styles.biometricSwitchThumbOn]} />
          </View>
        </Pressable>
      )}

      {biometricSupported ? (
        <Pressable
          onPress={handleToggleBiometric}
          disabled={biometricBusy}
          style={({ pressed }) => [styles.biometricSettingRow, { opacity: pressed || biometricBusy ? 0.7 : 1 }]}
          testID="biometric-toggle"
        >
          <Ionicons
            name={biometricKind === "face" ? "scan-outline" : "finger-print"}
            size={22}
            color={colors.tint}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.biometricSettingTitle}>Sign in with {biometricLabelText}</Text>
            <Text style={styles.biometricSettingSub}>
              {biometricEnabled
                ? `On — you'll be asked for ${biometricLabelText} next time you sign in.`
                : `Off — turn on to skip typing your password next time.`}
            </Text>
          </View>
          <View style={[styles.biometricSwitch, biometricEnabled && styles.biometricSwitchOn]}>
            <View style={[styles.biometricSwitchThumb, biometricEnabled && styles.biometricSwitchThumbOn]} />
          </View>
        </Pressable>
      ) : null}

      <AppearanceSetting />

      <Text style={styles.sectionTitle}>Upcoming Bookings</Text>
      {bookingsQuery.isLoading ? (
        <ActivityIndicator color={colors.tint} style={{ marginTop: 20 }} />
      ) : upcomingBookings.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="calendar-outline" size={40} color="#9CA3AF" />
          <Text style={styles.emptyText}>No upcoming bookings</Text>
        </View>
      ) : (
        upcomingBookings.map((booking) => (
          <BookingCard key={booking.id} booking={booking} onCancel={() => handleCancelBooking(booking.id)} onReschedule={() => setReschedulingBooking(booking)} showCancel />
        ))
      )}

      {pastBookings.length > 0 && (
        <>
          <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Past Bookings</Text>
          {pastBookings.slice(0, 10).map((booking) => (
            <BookingCard key={booking.id} booking={booking} showCancel={false} />
          ))}
        </>
      )}

      {(() => {
        const allOrders = ordersQuery.data ?? [];
        const activeOrders = allOrders.filter((o) => o.status === "pending");
        const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const recentOrders = allOrders
          .filter((o) => o.status !== "pending" && o.status !== "expired")
          .filter((o) => new Date(o.createdAt).getTime() >= thirtyDaysAgo);
        return (
          <>
            {activeOrders.length > 0 && (
              <>
                <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Active Orders</Text>
                {activeOrders.map((order) => <OrderCard key={order.id} order={order} active />)}
              </>
            )}
            <Text style={[styles.sectionTitle, { marginTop: 24 }]}>My Orders</Text>
            <Text style={[styles.emptyText, { fontSize: 12, textAlign: "left", marginTop: -4, marginBottom: 8, color: "#6B7280" }]}>
              Tap an order to view its receipt. Showing the last 30 days.
            </Text>
            {ordersQuery.isLoading ? (
              <ActivityIndicator color={colors.tint} style={{ marginTop: 20 }} />
            ) : ordersQuery.error ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>Could not load orders</Text>
              </View>
            ) : recentOrders.length === 0 && activeOrders.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="bag-outline" size={40} color="#9CA3AF" />
                <Text style={styles.emptyText}>No orders yet</Text>
                <Text style={[styles.emptyText, { fontSize: 13, marginTop: 4 }]}>Orders placed from the app appear here</Text>
              </View>
            ) : recentOrders.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>No orders in the last 30 days</Text>
              </View>
            ) : (
              recentOrders.map((order) => <OrderCard key={order.id} order={order} />)
            )}
          </>
        );
      })()}

      <View style={styles.dangerZone}>
        <Text style={styles.dangerTitle}>Data & Privacy</Text>
        <Pressable
          onPress={() => router.push("/privacy-policy")}
          style={({ pressed }) => [styles.privacyLink, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.tint} />
          <Text style={styles.privacyLinkText}>View Privacy Policy</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push("/gdpr-rights")}
          style={({ pressed }) => [styles.privacyLink, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="shield-outline" size={18} color={colors.tint} />
          <Text style={styles.privacyLinkText}>UK GDPR Rights</Text>
        </Pressable>
        <Pressable
          onPress={() => Linking.openURL(`${getApiUrl().replace(/\/$/, "")}/terms`)}
          style={({ pressed }) => [styles.privacyLink, { opacity: pressed ? 0.7 : 1 }]}
          testID="terms-link-account"
        >
          <Ionicons name="reader-outline" size={18} color={colors.tint} />
          <Text style={styles.privacyLinkText}>View Terms & Conditions</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            const doDelete = async () => {
              const result = await deleteAccount();
              if (!result.success) {
                const msg = result.error || "Failed to delete account";
                if (Platform.OS === "web") window.alert(msg);
                else Alert.alert("Error", msg);
              }
            };
            if (Platform.OS === "web") {
              if (window.confirm("This will permanently delete your account and all associated booking data. This cannot be undone.\n\nAre you sure?")) {
                doDelete();
              }
            } else {
              Alert.alert(
                "Delete Account",
                "This will permanently delete your account and all associated booking data. This cannot be undone.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Delete Everything", style: "destructive", onPress: doDelete },
                ]
              );
            }
          }}
          style={({ pressed }) => [styles.deleteAccountButton, { opacity: pressed ? 0.7 : 1 }]}
          testID="delete-account"
        >
          <Ionicons name="trash-outline" size={18} color="#DC2626" />
          <Text style={styles.deleteAccountText}>Delete Account & All Data</Text>
        </Pressable>
        <Text style={styles.dangerNote}>
          This permanently removes your account, booking history, and all personal data (UK GDPR Article 17).
        </Text>
      </View>

      <View style={{ height: 40 }} />
    </ScrollView>
    {reschedulingBooking && (
      <RescheduleModal
        booking={reschedulingBooking}
        onClose={() => setReschedulingBooking(null)}
        onConfirm={(date, startTime, duration) => {
          rescheduleMutation.mutate({ bookingId: reschedulingBooking.id, date, startTime, duration });
        }}
        loading={rescheduleMutation.isPending}
      />
    )}
    </>
  );
}

function BookingCard({ booking, onCancel, onReschedule, showCancel }: { booking: CustomerBooking; onCancel?: () => void; onReschedule?: () => void; showCancel: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const tableData = TABLE_TYPES.find((t) => t.id === booking.tableType);
  const tableName = tableData?.name || booking.tableType;
  const [dy, dm, dd] = booking.date.split("-").map(Number);
  const date = new Date(dy, dm - 1, dd);
  const dateStr = date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const isCancelled = booking.status === "cancelled";

  return (
    <View style={[styles.bookingCard, isCancelled && styles.bookingCardCancelled]}>
      <View style={styles.bookingTop}>
        <View style={styles.bookingInfo}>
          <Text style={styles.bookingTable}>{tableName}{booking.tableNumber ? ` #${booking.tableNumber}` : ""}</Text>
          <Text style={styles.bookingDate}>{dateStr} at {booking.startTime}</Text>
          <Text style={styles.bookingDuration}>{booking.duration} hour{booking.duration > 1 ? "s" : ""}</Text>
        </View>
        <View style={[styles.statusBadge, isCancelled ? styles.statusCancelled : styles.statusConfirmed]}>
          <Text style={[styles.statusText, isCancelled ? styles.statusTextCancelled : styles.statusTextConfirmed]}>
            {isCancelled ? "Cancelled" : "Confirmed"}
          </Text>
        </View>
      </View>
      {showCancel && !isCancelled && (
        <View style={styles.bookingActions}>
          {onReschedule && (
            <Pressable onPress={onReschedule} style={({ pressed }) => [styles.rescheduleButton, { opacity: pressed ? 0.7 : 1 }]}>
              <Ionicons name="calendar-outline" size={14} color={colors.tint} style={{ marginRight: 4 }} />
              <Text style={styles.rescheduleButtonText}>Reschedule</Text>
            </Pressable>
          )}
          <Pressable onPress={onCancel} style={({ pressed }) => [styles.cancelButton, { opacity: pressed ? 0.7 : 1, flex: 1 }]}>
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

interface ReorderResponse {
  items: Array<{
    variationId: string;
    itemId: string;
    name: string;
    price: number;
    quantity: number;
    modifiers?: SelectedModifier[];
  }>;
  skipped: string[];
}

function OrderCard({ order, active }: { order: AppOrder; active?: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => buildStyles(colors), [colors]);
  const date = new Date(order.createdAt);
  const dateStr = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const timeStr = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const total = `£${(order.totalPence / 100).toFixed(2)}`;
  let items: AppOrderItem[] = [];
  try { items = JSON.parse(order.itemsJson); } catch {}
  const { addItems } = useCart();
  const [reordering, setReordering] = useState(false);
  // Per spec: every non-cancelled, non-refunded order in the history list
  // gets a Reorder button. The endpoint also requires the per-order
  // confirmation token (same auth as the receipt route), so hide the button
  // for legacy orders that never had a token issued.
  const canReorder =
    !!order.confirmationToken &&
    order.status !== "cancelled" &&
    order.status !== "refunded";

  const handleReorder = async () => {
    if (!canReorder || reordering) return;
    setReordering(true);
    try {
      const url = new URL(`/api/orders/${order.id}/reorder`, getApiUrl());
      url.searchParams.set("token", order.confirmationToken ?? "");
      const res = await fetch(url.toString());
      if (res.status === 409) {
        Alert.alert(
          "Can't reorder this order",
          "This order has been cancelled or refunded, so we can't rebuild it.",
        );
        return;
      }
      if (!res.ok) throw new Error("Reorder unavailable");
      const data = (await res.json()) as ReorderResponse;
      if (!data.items || data.items.length === 0) {
        Alert.alert(
          "Nothing to reorder",
          "None of the items from this order are available on the menu right now.",
        );
        return;
      }
      addItems(data.items);
      const skipped = data.skipped ?? [];
      const goToOrder = () => router.replace("/(tabs)/order");
      if (skipped.length > 0) {
        const list = skipped.slice(0, 5).join(", ") + (skipped.length > 5 ? "…" : "");
        Alert.alert(
          "Some items were skipped",
          `These aren't available on the menu right now: ${list}`,
          [{ text: "Continue", onPress: goToOrder }],
        );
      } else {
        goToOrder();
      }
    } catch {
      Alert.alert(
        "Couldn't reorder",
        "We couldn't rebuild your cart from this order. Please try again in a moment.",
      );
    } finally {
      setReordering(false);
    }
  };

  const statusConfig: Record<string, { label: string; bg: string; text: string }> = {
    pending:   { label: "Awaiting Payment", bg: "#FEF3C7", text: "#92400E" },
    paid:      { label: "Paid",             bg: "#D1FAE5", text: "#065F46" },
    preparing: { label: "Preparing",        bg: "#FEF3C7", text: "#B45309" },
    ready:     { label: "Ready",            bg: "#D1FAE5", text: "#065F46" },
    delivered: { label: "Delivered",        bg: "#D1FAE5", text: "#065F46" },
    collected: { label: "Collected",        bg: "#D1FAE5", text: "#065F46" },
    completed: { label: "Order complete",   bg: "#D1FAE5", text: "#065F46" },
    cancelled: { label: "Cancelled",        bg: "#FEE2E2", text: "#991B1B" },
    refunded:  { label: "Refunded",         bg: "#FEF3C7", text: "#92400E" },
  };
  const sc = statusConfig[order.status] ?? statusConfig.pending;

  const canOpenReceipt = !active && order.status !== "expired";
  const openReceipt = () => {
    if (!canOpenReceipt) return;
    const receiptItems = items.map((it) => {
      const modifiers = it.modifiers && it.modifiers.length > 0
        ? it.modifiers
        : it.variationName
          ? [it.variationName]
          : [];
      return {
        name: it.name,
        quantity: it.quantity,
        price: it.price,
        modifiers,
      };
    });
    const params: Record<string, string> = {
      appOrderId: String(order.id),
      tableNote: order.tableNote ?? "",
      totalPence: String(order.totalPence),
      items: JSON.stringify(receiptItems),
    };
    if (order.confirmationToken) params.token = order.confirmationToken;
    router.push({ pathname: "/order-confirmation", params });
  };

  const cardBody = (
    <>
      {active && (
        <View style={styles.activeOrderBanner}>
          <Ionicons name="time-outline" size={13} color="#92400E" style={{ marginRight: 5 }} />
          <Text style={styles.activeOrderBannerText}>Order pending — complete payment to confirm</Text>
        </View>
      )}
      <View style={styles.bookingTop}>
        <View style={styles.bookingInfo}>
          <Text style={styles.bookingTable}>{order.tableNote || "No table"}</Text>
          <Text style={styles.bookingDate}>{dateStr} at {timeStr}</Text>
          {items.length > 0 && (
            <View style={{ marginTop: 6, gap: 2 }}>
              {items.map((item, idx) => (
                <Text key={idx} style={styles.orderItemRow} numberOfLines={1}>
                  {item.quantity}× {item.name}
                  {item.variationName ? ` (${item.variationName})` : ""}
                </Text>
              ))}
            </View>
          )}
        </View>
        <View style={{ alignItems: "flex-end", gap: 6 }}>
          <View style={[styles.statusBadge, { backgroundColor: sc.bg }]}>
            <Text style={[styles.statusText, { color: sc.text }]}>{sc.label}</Text>
          </View>
          <Text style={{ fontWeight: "700" as const, fontSize: 15, color: colors.text }}>{total}</Text>
        </View>
      </View>
      {order.discountLabel && (
        <View style={styles.orderDiscountRow}>
          <Ionicons name="pricetag-outline" size={12} color="#065F46" style={{ marginRight: 4 }} />
          <Text style={styles.orderDiscountText}>{order.discountLabel}</Text>
        </View>
      )}
      {(canOpenReceipt || canReorder) && (
        <View style={styles.viewReceiptRow}>
          {canReorder ? (
            <Pressable
              onPress={handleReorder}
              disabled={reordering}
              accessibilityRole="button"
              accessibilityLabel={`Reorder items from order on ${dateStr}`}
              testID={`reorder-btn-${order.id}`}
              hitSlop={6}
              style={({ pressed }) => [
                styles.reorderInlineBtn,
                { opacity: pressed || reordering ? 0.7 : 1 },
              ]}
            >
              {reordering ? (
                <ActivityIndicator size="small" color={colors.tint} />
              ) : (
                <>
                  <Ionicons name="repeat-outline" size={14} color={colors.tint} />
                  <Text style={styles.reorderInlineText}>Reorder</Text>
                </>
              )}
            </Pressable>
          ) : <View />}
          {canOpenReceipt ? (
            <View style={styles.viewReceiptInner}>
              <Text style={styles.viewReceiptText}>View receipt</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.tint} />
            </View>
          ) : null}
        </View>
      )}
    </>
  );

  if (canOpenReceipt) {
    return (
      <Pressable
        onPress={openReceipt}
        accessibilityRole="button"
        accessibilityLabel={`View receipt for order on ${dateStr}, total ${total}`}
        testID={`order-card-${order.id}`}
        style={({ pressed }) => [
          styles.bookingCard,
          active && styles.activeOrderCard,
          pressed && { opacity: 0.7 },
        ]}
      >
        {cardBody}
      </Pressable>
    );
  }

  return (
    <View style={[styles.bookingCard, active && styles.activeOrderCard]}>
      {cardBody}
    </View>
  );
}

function RescheduleModal({ booking, onClose, onConfirm, loading }: {
  booking: CustomerBooking;
  onClose: () => void;
  onConfirm: (date: string, startTime: string, duration: number) => void;
  loading: boolean;
}) {
  const colors = useColors();
  const rStyles = useMemo(() => buildRescheduleStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [weekOffset, setWeekOffset] = useState(0);
  const today = localDateStr(new Date());
  const [selectedDate, setSelectedDate] = useState(booking.date >= today ? booking.date : today);
  const [duration, setDuration] = useState(booking.duration);
  const [selectedTime, setSelectedTime] = useState<string | null>(booking.startTime);

  const isDining = booking.tableType === "dining";
  const isSnooker = booking.tableType === "snooker";
  const tableNumber = booking.tableNumber ?? undefined;
  const needsTableNumber = (booking.tableType === "snooker" || booking.tableType === "pool") && tableNumber;

  const availabilityQs = needsTableNumber
    ? `?date=${selectedDate}&tableType=${booking.tableType}&tableNumber=${tableNumber}&excludeId=${booking.id}`
    : `?date=${selectedDate}&tableType=${booking.tableType}&excludeId=${booking.id}`;

  const availabilityQuery = useQuery<{ slots: Array<{ startTime: string; duration: number }>; totalTables: number }>({
    queryKey: ["/api/bookings/availability/reschedule", availabilityQs],
    queryFn: async () => {
      const baseUrl = getApiUrl();
      const url = new URL(`/api/bookings/availability${availabilityQs}`, baseUrl);
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error("Failed to load availability");
      return res.json();
    },
    enabled: !!selectedDate,
  });

  const bookedSlots = availabilityQuery.data?.slots ?? [];
  const totalTables = availabilityQuery.data?.totalTables ?? 1;

  const days = useMemo(() => getWeekDays(weekOffset), [weekOffset]);

  const isSlotBooked = (time: string, dur: number) => {
    const reqStart = parseInt(time.replace(":", ""));
    const reqEnd = reqStart + dur * 100;
    if (isDining) {
      let count = 0;
      for (const slot of bookedSlots) {
        const s = parseInt(slot.startTime.replace(":", ""));
        const e = s + slot.duration * 100;
        if (reqStart < e && reqEnd > s) count++;
      }
      return count >= totalTables;
    }
    for (const slot of bookedSlots) {
      const s = parseInt(slot.startTime.replace(":", ""));
      const e = s + slot.duration * 100;
      if (reqStart < e && reqEnd > s) return true;
    }
    return false;
  };

  const tableData = TABLE_TYPES.find((t) => t.id === booking.tableType);
  const tableName = tableData?.name || booking.tableType;
  const tableNum = booking.tableNumber ? ` #${booking.tableNumber}` : "";
  const durations = isSnooker ? ALL_DURATION_OPTIONS : STANDARD_DURATION_OPTIONS;

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={[rStyles.header, { paddingTop: insets.top + (Platform.OS === "web" ? 20 : 0) }]}>
          <Pressable onPress={onClose} style={rStyles.closeBtn}>
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
          <Text style={rStyles.headerTitle}>Reschedule</Text>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
          <View style={rStyles.currentCard}>
            <Text style={rStyles.currentLabel}>Current booking</Text>
            <Text style={rStyles.currentDetail}>{tableName}{tableNum} · {booking.startTime} · {booking.duration}hr{booking.duration > 1 ? "s" : ""}</Text>
          </View>

          <Text style={rStyles.sectionLabel}>Select new date</Text>
          <View style={rStyles.weekNav}>
            <Pressable onPress={() => setWeekOffset(Math.max(0, weekOffset - 1))} style={rStyles.weekBtn} disabled={weekOffset === 0}>
              <Ionicons name="chevron-back" size={18} color={weekOffset === 0 ? "#CBD5E1" : colors.tint} />
            </Pressable>
            <Text style={rStyles.weekLabel}>
              {days[0].label} {days[0].dayNum} – {days[6].label} {days[6].dayNum}
            </Text>
            <Pressable onPress={() => setWeekOffset(Math.min(26, weekOffset + 1))} style={rStyles.weekBtn}>
              <Ionicons name="chevron-forward" size={18} color={colors.tint} />
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 20 }}>
            {days.map((day) => {
              const isPast = day.date < today;
              const isSelected = day.date === selectedDate;
              return (
                <Pressable
                  key={day.date}
                  disabled={isPast}
                  onPress={() => { setSelectedDate(day.date); setSelectedTime(null); }}
                  style={[rStyles.dayChip, isSelected && rStyles.dayChipSelected, isPast && rStyles.dayChipDisabled]}
                >
                  <Text style={[rStyles.dayLabel, isSelected && rStyles.dayLabelSelected, isPast && rStyles.dayTextDisabled]}>{day.label}</Text>
                  <Text style={[rStyles.dayNum, isSelected && rStyles.dayNumSelected, isPast && rStyles.dayTextDisabled]}>{day.dayNum}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Text style={rStyles.sectionLabel}>Duration</Text>
          <View style={rStyles.chipRow}>
            {durations.map((d) => (
              <Pressable
                key={d}
                onPress={() => { setDuration(d); setSelectedTime(null); }}
                style={[rStyles.chip, duration === d && rStyles.chipSelected]}
              >
                <Text style={[rStyles.chipText, duration === d && rStyles.chipTextSelected]}>{d}hr{d > 1 ? "s" : ""}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={rStyles.sectionLabel}>Select time</Text>
          {availabilityQuery.isLoading ? (
            <ActivityIndicator color={colors.tint} style={{ marginVertical: 16 }} />
          ) : (
            <View style={rStyles.timeGrid}>
              {BOOKING_HOURS.filter((time) => {
                const [h, m] = time.split(":").map(Number);
                const mins = h * 60 + m;
                if (isDining) {
                  const end = mins + duration * 60;
                  if (mins < 720 || end > 1200) return false;
                }
                if (selectedDate === today) {
                  const now = new Date();
                  return mins > now.getHours() * 60 + now.getMinutes() + 60;
                }
                return !isDining || (h * 60 + m + duration * 60 <= 24 * 60);
              }).map((time) => {
                const booked = isSlotBooked(time, duration);
                const isSelected = selectedTime === time;
                const [tH, tM] = time.split(":").map(Number);
                const tooLate = !isDining && tH * 60 + tM + duration * 60 > 24 * 60;
                const disabled = booked || tooLate;
                return (
                  <Pressable
                    key={time}
                    onPress={() => { if (!disabled) setSelectedTime(time); }}
                    disabled={disabled}
                    style={[rStyles.timeChip, isSelected && rStyles.timeChipSelected, disabled && rStyles.timeChipDisabled]}
                  >
                    <Text style={[rStyles.timeText, isSelected && rStyles.timeTextSelected, disabled && rStyles.timeTextDisabled]}>{time}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <Pressable
            onPress={() => { if (selectedTime) onConfirm(selectedDate, selectedTime, duration); }}
            disabled={!selectedTime || loading}
            style={({ pressed }) => [rStyles.confirmBtn, (!selectedTime || loading) && { opacity: 0.5 }, pressed && { opacity: 0.8 }]}
          >
            {loading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={rStyles.confirmBtnText}>
                {selectedTime ? `Confirm — ${selectedTime} · ${duration}hr${duration > 1 ? "s" : ""}` : "Pick a time to confirm"}
              </Text>
            )}
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const buildRescheduleStyles = (colors: AppPalette) => StyleSheet.create({
  header: { backgroundColor: colors.scheme === "light" ? "#132742" : colors.surfaceElevated, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700" as const, color: "#fff" },
  currentCard: { backgroundColor: colors.glass.card, borderRadius: 10, padding: 14, marginBottom: 24, borderLeftWidth: 3, borderLeftColor: colors.tint },
  currentLabel: { fontSize: 11, fontWeight: "600" as const, color: colors.textSecondary, textTransform: "uppercase" as const, letterSpacing: 0.5, marginBottom: 4 },
  currentDetail: { fontSize: 14, fontWeight: "600" as const, color: colors.tint },
  sectionLabel: { fontSize: 13, fontWeight: "700" as const, color: colors.textSecondary, marginBottom: 12, textTransform: "uppercase" as const, letterSpacing: 0.5 },
  weekNav: { flexDirection: "row" as const, alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  weekBtn: { padding: 6 },
  weekLabel: { fontSize: 13, fontWeight: "600" as const, color: colors.textSecondary },
  dayChip: { width: 48, alignItems: "center", paddingVertical: 10, marginRight: 8, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  dayChipSelected: { backgroundColor: colors.tint, borderColor: colors.tint },
  dayChipDisabled: { opacity: 0.35 },
  dayLabel: { fontSize: 11, fontWeight: "600" as const, color: colors.textSecondary },
  dayLabelSelected: { color: "#fff" },
  dayNum: { fontSize: 16, fontWeight: "800" as const, color: colors.text, marginTop: 2 },
  dayNumSelected: { color: "#fff" },
  dayTextDisabled: { color: "rgba(255,255,255,0.25)" },
  chipRow: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8, marginBottom: 24 },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  chipSelected: { backgroundColor: colors.tint, borderColor: colors.tint },
  chipText: { fontSize: 13, fontWeight: "600" as const, color: colors.textSecondary },
  chipTextSelected: { color: "#fff" },
  timeGrid: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8, marginBottom: 28 },
  timeChip: { width: 72, paddingVertical: 10, alignItems: "center", borderRadius: 8, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  timeChipSelected: { backgroundColor: colors.tint, borderColor: colors.tint },
  timeChipDisabled: { opacity: 0.35 },
  timeText: { fontSize: 13, fontWeight: "600" as const, color: colors.textSecondary },
  timeTextSelected: { color: "#fff" },
  timeTextDisabled: { color: "#94A3B8" },
  confirmBtn: { backgroundColor: colors.scheme === "light" ? "#132742" : colors.surfaceElevated, borderRadius: 12, paddingVertical: 16, alignItems: "center" as const },
  confirmBtnText: { color: "#fff", fontSize: 15, fontWeight: "700" as const },
});

async function getCustomerToken(): Promise<string> {
  const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
  return (await AsyncStorage.getItem("customer_session_token")) || "";
}

const buildStyles = (colors: AppPalette) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    backgroundColor: colors.scheme === "light" ? "#132742" : colors.surfaceElevated,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleWrap: {
    flex: 1,
    alignItems: "center",
  },
  headerTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 20,
    color: "#FFFFFF",
  },
  headerSubtitle: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 12,
    color: "rgba(255,255,255,0.75)",
    marginTop: 2,
  },
  scrollContent: {
    flex: 1,
  },
  scrollInner: {
    padding: 20,
  },
  authIcon: {
    alignItems: "center",
    marginBottom: 16,
    marginTop: 20,
  },
  authTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 24,
    color: colors.text,
    textAlign: "center",
    marginBottom: 8,
  },
  authSubtitle: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: 24,
    lineHeight: 20,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(239,68,68,0.1)",
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    fontFamily: "Montserrat_500Medium",
    fontSize: 13,
    color: "#f87171",
    flex: 1,
  },
  infoBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(34,197,94,0.1)",
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  infoText: {
    fontFamily: "Montserrat_500Medium",
    fontSize: 13,
    color: "#4ade80",
    flex: 1,
  },
  warningBanner: {
    backgroundColor: "rgba(212,168,67,0.1)",
    borderColor: "rgba(212,168,67,0.3)",
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
  },
  warningTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 14,
    color: "#D4A843",
    marginBottom: 6,
  },
  warningText: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: 10,
  },
  warningButton: {
    alignSelf: "flex-start",
    backgroundColor: colors.tint,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  warningButtonText: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 13,
    color: "#FFFFFF",
  },
  warningHint: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 8,
  },
  inputLabel: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 13,
    color: colors.text,
    marginBottom: 6,
    marginTop: 4,
  },
  input: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 15,
    backgroundColor: colors.input,
    borderRadius: 10,
    padding: 14,
    marginBottom: 14,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
  },
  submitButton: {
    backgroundColor: colors.tint,
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    marginTop: 8,
  },
  submitButtonText: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 16,
    color: "#FFFFFF",
  },
  switchMode: {
    alignItems: "center",
    marginTop: 20,
    padding: 10,
  },
  switchModeText: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 14,
    color: colors.textSecondary,
  },
  switchModeLink: {
    fontFamily: "Montserrat_600SemiBold",
    color: colors.tint,
  },
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  verifyBanner: {
    backgroundColor: "rgba(212,168,67,0.08)",
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "rgba(212,168,67,0.3)",
    padding: 14,
    marginBottom: 16,
  },
  verifyBannerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  verifyBannerTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 14,
    color: "#92400E",
  },
  verifyBannerText: {
    fontFamily: "Montserrat_500Medium",
    fontSize: 13,
    color: "#92400E",
    lineHeight: 18,
  },
  verifyBannerButton: {
    marginTop: 10,
    alignSelf: "flex-start",
    backgroundColor: "#92400E",
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 16,
  },
  verifyBannerButtonText: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 13,
    color: "#FFFFFF",
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.tint,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 22,
    color: "#FFFFFF",
  },
  profileName: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 18,
    color: colors.text,
  },
  profileEmail: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  profilePhone: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  dobHint: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 11,
    color: colors.textSecondary,
    marginBottom: 10,
    fontStyle: "italic",
  },
  dobPickerButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    backgroundColor: colors.input,
    marginBottom: 4,
  },
  dobPickerText: {
    flex: 1,
    fontFamily: "Montserrat_500Medium",
    fontSize: 16,
    color: colors.text,
  },
  dobPickerPlaceholder: {
    color: colors.textSecondary,
    fontFamily: "Montserrat_400Regular",
  },
  dobModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  dobModalSheet: {
    backgroundColor: colors.surface,
    paddingTop: 8,
    paddingBottom: 34,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    minHeight: 300,
  },
  dobModalDone: {
    alignSelf: "center",
    backgroundColor: colors.tint,
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 8,
  },
  dobModalDoneText: {
    color: "#FFFFFF",
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 16,
  },
  editButton: {
    padding: 8,
  },
  editActions: {
    flexDirection: "row",
    gap: 10,
  },
  saveButton: {
    backgroundColor: colors.tint,
    borderRadius: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  saveButtonText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 14,
    color: "#FFFFFF",
  },
  cancelEditButton: {
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  cancelEditText: {
    fontFamily: "Montserrat_500Medium",
    fontSize: 14,
    color: colors.textSecondary,
  },
  actionRow: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 24,
  },
  actionButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.tint,
    borderRadius: 12,
    padding: 14,
  },
  logoutButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(239,68,68,0.1)",
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.2)",
  },
  actionButtonText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 14,
    color: "#FFFFFF",
  },
  sectionTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 18,
    color: colors.text,
    marginBottom: 12,
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: 30,
    gap: 10,
  },
  emptyText: {
    fontFamily: "Montserrat_500Medium",
    fontSize: 14,
    color: colors.textSecondary,
  },
  bookingCard: {
    backgroundColor: colors.glass.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.glass.cardBorder,
  },
  bookingCardCancelled: {
    opacity: 0.6,
  },
  bookingTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  bookingInfo: {
    flex: 1,
  },
  bookingTable: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 15,
    color: colors.text,
  },
  bookingDate: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 4,
  },
  bookingDuration: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusConfirmed: {
    backgroundColor: "rgba(34,197,94,0.12)",
  },
  statusCancelled: {
    backgroundColor: "rgba(239,68,68,0.12)",
  },
  statusText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 12,
  },
  statusTextConfirmed: {
    color: "#4ade80",
  },
  statusTextCancelled: {
    color: "#DC2626",
  },
  bookingActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
  },
  rescheduleButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.tint,
  },
  rescheduleButtonText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 13,
    color: colors.tint,
  },
  cancelButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: "rgba(239,68,68,0.1)",
  },
  cancelButtonText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 13,
    color: colors.accent,
  },
  activeOrderCard: {
    borderLeftWidth: 3,
    borderLeftColor: "#D4A843",
    backgroundColor: "rgba(212,168,67,0.06)",
  },
  activeOrderBanner: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
    backgroundColor: "rgba(212,168,67,0.12)",
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  activeOrderBannerText: {
    fontSize: 12,
    fontFamily: "Montserrat_600SemiBold",
    color: "#D4A843",
    flex: 1,
  },
  orderItemRow: {
    fontSize: 12,
    fontFamily: "Montserrat_400Regular",
    color: colors.textSecondary,
  },
  orderDiscountRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  orderDiscountText: {
    fontSize: 12,
    fontFamily: "Montserrat_600SemiBold",
    color: "#4ade80",
  },
  viewReceiptRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 4,
  },
  viewReceiptInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginLeft: "auto",
  },
  viewReceiptText: {
    fontSize: 12,
    fontFamily: "Montserrat_600SemiBold",
    color: colors.tint,
  },
  reorderInlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.tint,
    backgroundColor: colors.glass.card,
    minHeight: 30,
  },
  reorderInlineText: {
    fontSize: 12,
    fontFamily: "Montserrat_600SemiBold",
    color: colors.tint,
  },
  consentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginTop: 8,
    marginBottom: 4,
    paddingVertical: 8,
  },
  consentCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  consentCheckboxChecked: {
    backgroundColor: colors.tint,
    borderColor: colors.tint,
  },
  consentText: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
  consentLink: {
    color: colors.tint,
    fontFamily: "Montserrat_600SemiBold",
  },
  dangerZone: {
    marginTop: 32,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dangerTitle: {
    fontFamily: "Montserrat_700Bold",
    fontSize: 16,
    color: colors.text,
    marginBottom: 12,
  },
  privacyLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: "rgba(59,130,246,0.1)",
    borderRadius: 10,
    marginBottom: 12,
  },
  privacyLinkText: {
    fontFamily: "Montserrat_500Medium",
    fontSize: 14,
    color: colors.tint,
  },
  deleteAccountButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: "rgba(239,68,68,0.1)",
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.2)",
  },
  deleteAccountText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 14,
    color: "#DC2626",
  },
  dangerNote: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  biometricButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.glass.card,
    borderWidth: 1,
    borderColor: colors.tint,
    marginBottom: 14,
  },
  biometricButtonText: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 15,
    color: colors.tint,
  },
  biometricDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 16,
  },
  biometricDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  biometricDividerText: {
    fontFamily: "Montserrat_500Medium",
    fontSize: 12,
    color: colors.textSecondary,
  },
  biometricSettingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  biometricSettingTitle: {
    fontFamily: "Montserrat_600SemiBold",
    fontSize: 14,
    color: colors.text,
  },
  biometricSettingSub: {
    fontFamily: "Montserrat_400Regular",
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  biometricSwitch: {
    width: 44,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceElevated,
    padding: 2,
    justifyContent: "center",
  },
  biometricSwitchOn: {
    backgroundColor: colors.tint,
  },
  biometricSwitchThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
  },
  biometricSwitchThumbOn: {
    alignSelf: "flex-end",
  },
});
