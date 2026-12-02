import React, { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { ActivityIndicator, Image, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCustomerTillCodeQueryKey, useCreateCustomerAppleWalletPassLink, useCreateCustomerGoogleWalletPassLink,
  useGetCustomerTillCode, useProvisionCustomerTillCode,
} from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import { qrPalette } from "@/constants/colors";
import { getApiUrl } from "@/lib/query-client";
import { resolveWalletPassUrl } from "@/lib/customer-wallet-link";
import { resolveGoogleWalletPassUrl } from "@/lib/google-wallet-link";

function errorStatus(err: unknown): number | undefined {
  const s = (err as { status?: unknown } | null)?.status;
  return typeof s === "number" ? s : undefined;
}

type WalletIssue = "unavailable" | "failed" | "open" | null;

/** Mounted only inside signed-in account UI; keyed by customer identity by the parent. */
export function CustomerTillCode({ customerId, customerName }: { customerId: number; customerName?: string | null }) {
  const colors = useColors();
  const client = useQueryClient();
  const key = [...getGetCustomerTillCodeQueryKey(), customerId];
  const query = useGetCustomerTillCode({
    query: { queryKey: key, staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: true },
  });
  // Navigation focus is separate from returning the whole app to foreground.
  // Rewards enrollment or membership changes may happen on another screen.
  useFocusEffect(useCallback(() => {
    void query.refetch({ cancelRefetch: false });
  }, [query.refetch]));
  const provision = useProvisionCustomerTillCode({
    mutation: { onSuccess: () => { void client.invalidateQueries({ queryKey: key }); } },
  });
  // Pass link is short-lived and sensitive: no cache retention, never stored in state.
  const walletLink = useCreateCustomerAppleWalletPassLink({ mutation: { gcTime: 0 } });
  const googleWalletLink = useCreateCustomerGoogleWalletPassLink({ mutation: { gcTime: 0 } });
  const [walletIssue, setWalletIssue] = useState<WalletIssue>(null);
  const [googleWalletIssue, setGoogleWalletIssue] = useState<WalletIssue>(null);
  const [opened, setOpened] = useState(false);
  const [googleWalletOpened, setGoogleWalletOpened] = useState(false);
  // Each request gets a token; unmount/account switch invalidates any in-flight one.
  const activeRequest = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeRequest.current++;
      // Never retain the reference after leaving this account, even mid-request.
      void client.cancelQueries({ queryKey: key, exact: true }).then(() => {
        const query = client.getQueryCache().find({ queryKey: key, exact: true });
        if (!query?.getObserversCount()) client.removeQueries({ queryKey: key, exact: true });
      });
    };
  }, [customerId, client]);

  const savePass = () => {
    if (walletLink.isPending || !mounted.current) return;
    const token = ++activeRequest.current;
    const forCustomer = customerId;
    setWalletIssue(null);
    setOpened(false);
    walletLink.mutate(undefined, {
      onSuccess: async (data) => {
        walletLink.reset();
        if (!mounted.current || activeRequest.current !== token || forCustomer !== customerId) return;
        const url = resolveWalletPassUrl(data?.path, getApiUrl());
        if (!url) { setWalletIssue("failed"); return; }
        try {
          await Linking.openURL(url);
          if (mounted.current && activeRequest.current === token) setOpened(true);
        } catch {
          if (mounted.current && activeRequest.current === token) setWalletIssue("open");
        }
      },
      onError: (err) => {
        if (!mounted.current || activeRequest.current !== token) return;
        const s = errorStatus(err);
        setWalletIssue(s === 501 || s === 503 ? "unavailable" : "failed");
      },
    });
  };

  const saveGooglePass = () => {
    if (googleWalletLink.isPending || !mounted.current) return;
    const token = ++activeRequest.current;
    const forCustomer = customerId;
    setGoogleWalletIssue(null);
    setGoogleWalletOpened(false);
    googleWalletLink.mutate(undefined, {
      onSuccess: async (data) => {
        googleWalletLink.reset();
        if (!mounted.current || activeRequest.current !== token || forCustomer !== customerId) return;
        const url = resolveGoogleWalletPassUrl(data?.path, getApiUrl());
        if (!url) { setGoogleWalletIssue("failed"); return; }
        try {
          await Linking.openURL(url);
          if (mounted.current && activeRequest.current === token) setGoogleWalletOpened(true);
        } catch {
          if (mounted.current && activeRequest.current === token) setGoogleWalletIssue("open");
        }
      },
      onError: (err) => {
        if (!mounted.current || activeRequest.current !== token) return;
        const status = errorStatus(err);
        setGoogleWalletIssue(status === 501 || status === 503 ? "unavailable" : "failed");
      },
    });
  };

  const verificationRequired = query.data?.verificationRequired === true;
  const error = query.isError || provision.isError;
  const failure = (provision.error || query.error) as { data?: { error?: string } } | null;
  const failureMessage = failure?.data?.error || "We couldn’t confirm your till code. Try again shortly, or ask staff to check your Square account link.";
  // Do not display stale code when a fresh Square check fails.
  const reference = !query.isError && !query.isFetching ? query.data?.reference : null;
  const walletMessage =
    walletIssue === "unavailable" ? "Saving to Apple Wallet isn’t available right now. Your QR code above still works at the till."
    : walletIssue === "open" ? "We couldn’t open Safari to fetch your pass. Try again, or keep using the QR code above."
    : walletIssue === "failed" ? "We couldn’t prepare your pass. Try again, or keep using the QR code above."
    : opened ? "Safari opened your pass. Review it there and choose Add if you want it in Apple Wallet."
    : null;
  const googleWalletMessage =
    googleWalletIssue === "unavailable" ? "Google Wallet isn’t set up yet. Your QR code above still works at the till."
    : googleWalletIssue === "open" ? "We couldn’t open Google Wallet. Try again, or keep using the QR code above."
    : googleWalletIssue === "failed" ? "We couldn’t prepare your pass. Try again, or keep using the QR code above."
    : googleWalletOpened ? "Google Wallet opened. Review the pass and choose Add to save it."
    : null;
  return (
    <View testID="customer-till-card" style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.heading, { color: colors.text }]}>
        {query.data?.eligible === false && !verificationRequired ? "Customer QR access" : "Scan at the till"}
      </Text>
      {query.data?.eligible === false && !verificationRequired ? (
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          A personal till QR is available when you have an active membership or are enrolled in The 147 Rewards. You can choose to join Rewards when placing an app order.
        </Text>
      ) : null}
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        {query.data?.eligible === false && !verificationRequired
          ? "When QR setup is enabled, Square checks your current membership and Rewards eligibility separately."
          : "Show this personal code when staff add you to a sale."}
      </Text>
      {verificationRequired ? (
        <Text testID="till-verification-required" style={[styles.body, { color: colors.textSecondary }]}>
          Confirm your email before setting up your code. Use Resend Email below if you need a new verification link.
        </Text>
      ) : query.isLoading || query.isFetching || provision.isPending ? (
        <ActivityIndicator accessibilityLabel="Checking your till code" color={colors.tint} style={styles.loader} />
      ) : error ? (
        <>
          <Text accessibilityRole="alert" style={[styles.body, { color: colors.textSecondary }]}>
            {failureMessage}
          </Text>
          <Pressable testID="retry-till-code" accessibilityRole="button" style={styles.button}
            onPress={() => { provision.reset(); void query.refetch(); }}>
            <Text style={[styles.buttonText, { color: colors.tint }]}>Try again</Text>
          </Pressable>
        </>
      ) : reference ? (
        <>
          <View accessible accessibilityLabel="Personal customer QR code. Show to staff at the till."
            style={[styles.qr, { backgroundColor: qrPalette.background }]}>
            <QRCode value={reference} size={200} quietZone={20}
              color={qrPalette.foreground} backgroundColor={qrPalette.background} ecl="M" />
          </View>
          {customerName?.trim() ? (
            <Text testID="customer-till-name" style={[styles.reference, { color: colors.text }]}>{customerName.trim()}</Text>
          ) : null}
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Staff: open Add customer, then scan. This identifies your account only. Rewards points require an enrolled Rewards account; discounts require an active membership.
          </Text>
          <Text style={[styles.note, { color: colors.textSecondary }]}>Keep your code private. It is not proof of age or payment.</Text>
          {Platform.OS === "ios" ? (
            <View style={[styles.wallet, { borderTopColor: colors.border }]}>
              <Text style={[styles.note, { color: colors.textSecondary }]}>
                Opens this same pass in Safari so you can choose to add it to Apple Wallet.
              </Text>
              <Pressable testID="save-customer-pass" accessibilityRole="button"
                accessibilityState={{ disabled: walletLink.isPending, busy: walletLink.isPending }}
                disabled={walletLink.isPending}
                style={[styles.button, styles.outline, { borderColor: colors.border, opacity: walletLink.isPending ? 0.6 : 1 }]}
                onPress={savePass}>
                {walletLink.isPending ? (
                  <ActivityIndicator accessibilityLabel="Preparing your pass" color={colors.tint} />
                ) : (
                  <Text style={[styles.buttonText, { color: colors.tint }]}>Save customer pass</Text>
                )}
              </Pressable>
              {walletMessage ? (
                <Text accessibilityRole={walletIssue ? "alert" : undefined} accessibilityLiveRegion="polite"
                  style={[styles.note, { color: colors.textSecondary }]}>{walletMessage}</Text>
              ) : null}
            </View>
          ) : null}
          {Platform.OS === "android" ? (
            <View style={[styles.wallet, { borderTopColor: colors.border }]}>
              <Text style={[styles.note, { color: colors.textSecondary }]}>
                Add this customer QR and your current membership details to Google Wallet.
              </Text>
              <Pressable testID="save-customer-pass-google" accessibilityRole="button"
                accessibilityLabel="Add customer pass to Google Wallet"
                accessibilityState={{ disabled: googleWalletLink.isPending, busy: googleWalletLink.isPending }}
                disabled={googleWalletLink.isPending}
                style={[styles.googleWalletButton, { opacity: googleWalletLink.isPending ? 0.6 : 1 }]}
                onPress={saveGooglePass}>
                {googleWalletLink.isPending ? (
                  <ActivityIndicator accessibilityLabel="Preparing your Google Wallet pass" color={colors.tint} />
                ) : (
                  <Image source={require("../assets/google-wallet-button.png")}
                    style={styles.googleWalletButtonImage} resizeMode="contain" accessible={false} />
                )}
              </Pressable>
              {googleWalletMessage ? (
                <Text accessibilityRole={googleWalletIssue ? "alert" : undefined} accessibilityLiveRegion="polite"
                  style={[styles.note, { color: colors.textSecondary }]}>{googleWalletMessage}</Text>
              ) : null}
            </View>
          ) : null}
        </>
      ) : query.data?.eligible ? (
        <Pressable testID="activate-till-code" accessibilityRole="button" style={styles.button}
          onPress={() => provision.mutate()}>
          <Text style={[styles.buttonText, { color: colors.tint }]}>Set up my till code</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 18, gap: 12, marginBottom: 20 },
  heading: { fontFamily: "Montserrat_700Bold", fontSize: 20 },
  body: { fontFamily: "Montserrat_400Regular", fontSize: 14, lineHeight: 21 },
  note: { fontFamily: "Montserrat_400Regular", fontSize: 12, lineHeight: 18 },
  qr: { alignSelf: "center", padding: 20, borderRadius: 12, marginVertical: 8 },
  reference: { textAlign: "center", fontFamily: "Montserrat_600SemiBold", fontSize: 15, lineHeight: 21, flexShrink: 1, alignSelf: "stretch" },
  loader: { padding: 20 },
  button: { minHeight: 48, justifyContent: "center", alignItems: "center" },
  buttonText: { fontFamily: "Montserrat_600SemiBold", fontSize: 15 },
  wallet: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  outline: { borderWidth: 1, borderRadius: 12 },
  googleWalletButton: { width: "100%", maxWidth: 283, minHeight: 50, justifyContent: "center", alignItems: "center", alignSelf: "center" },
  googleWalletButtonImage: { width: "100%", aspectRatio: 283 / 50 },
});
