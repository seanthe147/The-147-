import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getGetCustomerTillCodeQueryKey, useGetCustomerTillCode } from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";

/**
 * Rewards-tab shortcut to the personal till QR on /account.
 * Renders only when the till-code check confirms eligibility; never shows the code itself.
 * Parent mounts it only while Rewards is focused and keys it by customer id.
 */
export function CustomerTillCodeShortcut({ customerId }: { customerId: number }) {
  const colors = useColors();
  const key = [...getGetCustomerTillCodeQueryKey(), customerId, "rewards-shortcut"];
  const query = useGetCustomerTillCode({
    query: { queryKey: key, gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: true },
  });

  // gcTime: 0 and the generated query's AbortSignal handle unmount cleanup.
  // Avoid asynchronously removing a new observer's query on a rapid remount.

  if (query.isLoading || query.isError || query.data?.eligible !== true) return null;

  return (
    <Pressable
      testID="rewards-show-qr"
      accessibilityRole="button"
      accessibilityLabel="Show my QR code"
      accessibilityHint="Opens your account with your personal till QR code for staff to scan"
      onPress={() => router.push("/account")}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: pressed ? colors.surfaceElevated : colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.glass.goldPill }]}>
        <Ionicons name="qr-code-outline" size={16} color={colors.tint} />
      </View>
      <View style={styles.textWrap}>
        <Text style={[styles.title, { color: colors.text }]}>Show my QR code</Text>
        <Text style={[styles.sub, { color: colors.textSecondary }]}>Scan at the bar so staff can find you</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  icon: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  textWrap: { flex: 1, gap: 1 },
  title: { fontFamily: "Montserrat_600SemiBold", fontSize: 14 },
  sub: { fontFamily: "Montserrat_400Regular", fontSize: 12 },
});
