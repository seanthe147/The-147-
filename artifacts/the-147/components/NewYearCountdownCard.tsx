import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";

import Colors, { seasonalThemes } from "@/constants/colors";
import { useColors } from "@/hooks/useColors";
import { resolveSeasonalEffect } from "@/components/SeasonalOverlay";

interface CountdownState {
  targetYear: number;
  isNewYearsDay: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/**
 * Returns the current UK (Europe/London) calendar parts so the countdown always
 * targets midnight UK time regardless of the customer's device timezone.
 * In winter (Dec/Jan) Europe/London is UTC+0 (GMT), so midnight UK === midnight UTC.
 */
function getLondonDateParts(now: Date): {
  year: number;
  month: number;
  day: number;
} {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }).formatToParts(now);
    const year = Number(parts.find((p) => p.type === "year")?.value ?? now.getUTCFullYear());
    const month = Number(parts.find((p) => p.type === "month")?.value ?? now.getUTCMonth() + 1);
    const day = Number(parts.find((p) => p.type === "day")?.value ?? now.getUTCDate());
    return { year, month, day };
  } catch {
    return {
      year: now.getUTCFullYear(),
      month: now.getUTCMonth() + 1,
      day: now.getUTCDate(),
    };
  }
}

export function computeNewYearCountdown(now: Date = new Date()): CountdownState {
  const { year, month, day } = getLondonDateParts(now);
  if (month === 1 && day === 1) {
    return {
      targetYear: year,
      isNewYearsDay: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    };
  }
  const targetYear = year + 1;
  // Jan 1 00:00:00 Europe/London is always GMT (UTC+0).
  const targetMs = Date.UTC(targetYear, 0, 1, 0, 0, 0);
  const diffSec = Math.max(0, Math.floor((targetMs - now.getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  return {
    targetYear,
    isNewYearsDay: false,
    days,
    hours,
    minutes,
    seconds,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function SeasonalMessageBanner() {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { data: settings } = useQuery<Record<string, string>>({
    queryKey: ["/api/settings"],
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const message = (settings?.seasonal_message || "").trim();
  if (!message) return null;

  const effect = resolveSeasonalEffect(settings);
  const theme = effect !== "off" ? seasonalThemes[effect] : null;
  const accentColor = theme?.accent ?? Colors.brand.gold;
  const cardColors: readonly [string, string] =
    theme?.cardGradient ??
    (colors.scheme === "light"
      ? [Colors.brand.navy, Colors.brand.blue]
      : [Colors.brand.navy, Colors.brand.dark]);
  const iconName: keyof typeof Ionicons.glyphMap =
    effect === "christmas"
      ? "gift"
      : effect === "winter"
        ? "snow"
        : effect === "summer"
          ? "sunny"
          : effect === "autumn"
            ? "leaf"
            : effect === "halloween"
              ? "moon"
              : "sparkles";

  return (
    <View style={styles.messageWrap} testID="seasonal-message-banner">
      <LinearGradient
        colors={cardColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.messageCard,
          theme ? { borderColor: theme.border } : null,
        ]}
      >
        <View
          style={[
            styles.messageIconWrap,
            theme ? { backgroundColor: theme.badgeBg, borderColor: theme.border } : null,
          ]}
        >
          <Ionicons name={iconName} size={18} color={accentColor} />
        </View>
        <Text style={styles.messageText}>{message}</Text>
      </LinearGradient>
    </View>
  );
}

export function NewYearCountdownCard() {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { data: settings } = useQuery<Record<string, string>>({
    queryKey: ["/api/settings"],
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const enabled = settings?.new_year_countdown_enabled === "true";
  const [countdown, setCountdown] = useState<CountdownState>(() =>
    computeNewYearCountdown(),
  );

  useEffect(() => {
    if (!enabled) return;
    setCountdown(computeNewYearCountdown());
    const timer = setInterval(() => {
      setCountdown(computeNewYearCountdown());
    }, 1000);
    return () => clearInterval(timer);
  }, [enabled]);

  if (!enabled) return null;

  return (
    <View style={styles.wrap} testID="new-year-countdown-card">
      <LinearGradient
        colors={
          colors.scheme === "light"
            ? [Colors.brand.navy, Colors.brand.blue]
            : [Colors.brand.navy, Colors.brand.dark]
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.card}
      >
        <View style={styles.headerRow}>
          <View style={styles.badge}>
            <Ionicons name="sparkles" size={13} color={Colors.brand.gold} />
            <Text style={styles.badgeText}>
              {countdown.isNewYearsDay
                ? `HAPPY NEW YEAR ${countdown.targetYear}`
                : `COUNTDOWN TO ${countdown.targetYear}`}
            </Text>
          </View>
        </View>

        {countdown.isNewYearsDay ? (
          <View style={styles.celebrationWrap}>
            <Text style={styles.celebrationTitle}>
              Happy New Year {countdown.targetYear}!
            </Text>
            <Text style={styles.celebrationSub}>
              Wishing you a brilliant year from everyone at The 147.
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {[
              { label: "DAYS", value: String(countdown.days) },
              { label: "HRS", value: pad2(countdown.hours) },
              { label: "MINS", value: pad2(countdown.minutes) },
              { label: "SECS", value: pad2(countdown.seconds) },
            ].map((unit) => (
              <View key={unit.label} style={styles.unitBox}>
                <Text style={styles.unitValue}>{unit.value}</Text>
                <Text style={styles.unitLabel}>{unit.label}</Text>
              </View>
            ))}
          </View>
        )}
      </LinearGradient>
    </View>
  );
}

function createStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    messageWrap: {
      marginBottom: 14,
    },
    messageCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderRadius: Colors.radius.lg,
      paddingHorizontal: 16,
      paddingVertical: 13,
      borderWidth: 1,
      borderColor: Colors.brand.gold + "55",
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.22,
      shadowRadius: 10,
      elevation: 3,
    },
    messageIconWrap: {
      width: 34,
      height: 34,
      borderRadius: Colors.radius.full,
      backgroundColor: Colors.brand.gold + "22",
      borderWidth: 1,
      borderColor: Colors.brand.gold + "44",
      alignItems: "center",
      justifyContent: "center",
    },
    messageText: {
      flex: 1,
      color: Colors.brand.white,
      fontSize: 14,
      lineHeight: 20,
      fontFamily: "Montserrat_600SemiBold",
    },
    wrap: {
      marginBottom: 18,
    },
    card: {
      borderRadius: Colors.radius.lg,
      paddingHorizontal: 16,
      paddingVertical: 15,
      borderWidth: 1,
      borderColor: Colors.brand.gold + "55",
      shadowColor: colors.cardShadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.28,
      shadowRadius: 12,
      elevation: 4,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 12,
    },
    badge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: Colors.radius.full,
      backgroundColor: Colors.brand.gold + "22",
      borderWidth: 1,
      borderColor: Colors.brand.gold + "44",
    },
    badgeText: {
      color: Colors.brand.gold,
      fontSize: 11,
      fontFamily: "Montserrat_700Bold",
      letterSpacing: 1,
    },
    grid: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 8,
    },
    unitBox: {
      flex: 1,
      alignItems: "center",
      paddingVertical: 10,
      borderRadius: Colors.radius.md,
      backgroundColor: "rgba(255,255,255,0.08)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.12)",
    },
    unitValue: {
      color: Colors.brand.white,
      fontSize: 22,
      fontFamily: "Montserrat_700Bold",
      fontVariant: ["tabular-nums"],
    },
    unitLabel: {
      color: Colors.brand.gold,
      fontSize: 10,
      fontFamily: "Montserrat_600SemiBold",
      letterSpacing: 0.8,
      marginTop: 2,
    },
    celebrationWrap: {
      alignItems: "center",
      paddingVertical: 6,
    },
    celebrationTitle: {
      color: Colors.brand.white,
      fontSize: 20,
      fontFamily: "Montserrat_700Bold",
      textAlign: "center",
    },
    celebrationSub: {
      color: "rgba(255,255,255,0.78)",
      fontSize: 13,
      fontFamily: "Montserrat_500Medium",
      textAlign: "center",
      marginTop: 4,
    },
  });
}
