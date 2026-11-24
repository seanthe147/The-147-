import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCustomerTillCodeQueryKey, useGetCustomerTillCode, useProvisionCustomerTillCode,
} from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import { qrPalette } from "@/constants/colors";

/** Mounted only inside signed-in account UI; keyed by customer identity by the parent. */
export function CustomerTillCode({ customerId }: { customerId: number }) {
  const colors = useColors();
  const client = useQueryClient();
  const key = [...getGetCustomerTillCodeQueryKey(), customerId];
  const query = useGetCustomerTillCode({
    query: { queryKey: key, staleTime: 0, gcTime: 0, retry: false },
  });
  const provision = useProvisionCustomerTillCode({
    mutation: { onSuccess: () => { void client.invalidateQueries({ queryKey: key }); } },
  });
  useEffect(() => () => {
    // Never retain the reference after leaving this account, even mid-request.
    void client.cancelQueries({ queryKey: key }).then(() => client.removeQueries({ queryKey: key }));
  }, [customerId, client]);

  if (query.data?.eligible === false) return null;
  const error = query.isError || provision.isError;
  // Do not display stale code when a fresh Square check fails.
  const reference = !query.isError && !query.isFetching ? query.data?.reference : null;
  return (
    <View testID="customer-till-card" style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.heading, { color: colors.text }]}>Scan at the till</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        Show this personal code when staff add you to a sale.
      </Text>
      {query.isLoading || query.isFetching || provision.isPending ? (
        <ActivityIndicator accessibilityLabel="Checking your till code" color={colors.tint} style={styles.loader} />
      ) : error ? (
        <>
          <Text accessibilityRole="alert" style={[styles.body, { color: colors.textSecondary }]}>
            We couldn’t confirm your till code. Try again, or ask staff to check your Square account link.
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
          <Text selectable testID="till-reference" style={[styles.reference, { color: colors.text }]}>{reference}</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Staff: open Add customer, then scan. This identifies your account only. Current discounts still depend on your membership.
          </Text>
          <Text style={[styles.note, { color: colors.textSecondary }]}>Keep your code private. It is not proof of age or payment.</Text>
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
  reference: { textAlign: "center", fontFamily: "Montserrat_600SemiBold", fontSize: 13 },
  loader: { padding: 20 },
  button: { minHeight: 48, justifyContent: "center", alignItems: "center" },
  buttonText: { fontFamily: "Montserrat_600SemiBold", fontSize: 15 },
});
