import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useQuery } from "@tanstack/react-query";

import { snowPalette } from "@/constants/colors";
import { useAppearance } from "@/contexts/AppearanceContext";

interface FlakeSpec {
  id: number;
  xPercent: number;
  size: number;
  opacity: number;
  durationMs: number;
  startProgress: number;
  swayPx: number;
  colorIndex: number;
}

const FLAKE_COUNT = 38;

// Deterministic PRNG so flake positions stay stable across re-renders.
function seeded(index: number, salt: number): number {
  const x = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildFlakes(): FlakeSpec[] {
  const flakes: FlakeSpec[] = [];
  for (let i = 0; i < FLAKE_COUNT; i++) {
    // 3 depth layers: 0 = far, 1 = mid, 2 = near
    const layer = i % 3;
    const size =
      layer === 0
        ? 2.5 + seeded(i, 1) * 1.5
        : layer === 1
          ? 4.2 + seeded(i, 1) * 2.1
          : 6.5 + seeded(i, 1) * 2.5;
    const opacity =
      layer === 0
        ? 0.24 + seeded(i, 2) * 0.16
        : layer === 1
          ? 0.42 + seeded(i, 2) * 0.2
          : 0.62 + seeded(i, 2) * 0.22;
    const durationMs =
      layer === 0
        ? 11500 + Math.round(seeded(i, 3) * 4000)
        : layer === 1
          ? 8500 + Math.round(seeded(i, 3) * 3000)
          : 6200 + Math.round(seeded(i, 3) * 2400);
    const swayPx =
      (layer === 0 ? 10 : layer === 1 ? 18 : 26) * (seeded(i, 4) > 0.5 ? 1 : -1);

    flakes.push({
      id: i,
      xPercent: seeded(i, 5),
      size,
      opacity,
      durationMs,
      startProgress: seeded(i, 6),
      swayPx,
      colorIndex: i % 3,
    });
  }
  return flakes;
}

const FLAKES = buildFlakes();

const Snowflake = memo(function Snowflake({
  flake,
  width,
  height,
  color,
  opacityScale,
}: {
  flake: FlakeSpec;
  width: number;
  height: number;
  color: string;
  opacityScale: number;
}) {
  const progress = useRef(new Animated.Value(flake.startProgress)).current;
  const useNativeDriver = Platform.OS !== "web";

  useEffect(() => {
    let active = true;
    const firstDuration = Math.max(
      200,
      Math.round((1 - flake.startProgress) * flake.durationMs),
    );

    const runLoop = () => {
      if (!active) return;
      progress.setValue(0);
      const loop = Animated.loop(
        Animated.timing(progress, {
          toValue: 1,
          duration: flake.durationMs,
          easing: Easing.linear,
          useNativeDriver,
        }),
      );
      loop.start();
    };

    const initial = Animated.timing(progress, {
      toValue: 1,
      duration: firstDuration,
      easing: Easing.linear,
      useNativeDriver,
    });
    initial.start(({ finished }) => {
      if (finished && active) {
        runLoop();
      }
    });

    return () => {
      active = false;
      progress.stopAnimation();
    };
  }, [flake.durationMs, flake.startProgress, progress, useNativeDriver]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-flake.size * 2, height + flake.size * 2],
  });

  const translateX = progress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, flake.swayPx, 0, -flake.swayPx, 0],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.flake,
        {
          left: flake.xPercent * width,
          width: flake.size,
          height: flake.size,
          borderRadius: flake.size / 2,
          backgroundColor: color,
          opacity: flake.opacity * opacityScale,
          transform: [{ translateY }, { translateX }],
        },
      ]}
    />
  );
});

export function SnowfallOverlay() {
  const { width, height } = useWindowDimensions();
  const { resolvedAppearance } = useAppearance();
  const [reduceMotion, setReduceMotion] = useState(false);
  const { data: settings } = useQuery<Record<string, string>>({
    queryKey: ["/api/settings"],
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => setReduceMotion(enabled),
    );
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const palette = useMemo(
    () => (resolvedAppearance === "light" ? snowPalette.light : snowPalette.dark),
    [resolvedAppearance],
  );
  const opacityScale = resolvedAppearance === "light" ? 0.65 : 1;
  const snowEnabled = settings?.snowfall_enabled !== "false";

  if (!snowEnabled || reduceMotion || width <= 0 || height <= 0) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID="snowfall-overlay"
      style={styles.container}
    >
      {FLAKES.map((flake) => (
        <Snowflake
          key={flake.id}
          flake={flake}
          width={width}
          height={height}
          color={palette[flake.colorIndex]}
          opacityScale={opacityScale}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: "hidden",
    zIndex: 5,
  },
  flake: {
    position: "absolute",
    top: 0,
  },
});
