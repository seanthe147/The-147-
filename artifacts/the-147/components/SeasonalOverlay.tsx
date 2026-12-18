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

import { seasonalPalettes } from "@/constants/colors";
import { useAppearance } from "@/contexts/AppearanceContext";

export type SeasonalEffect =
  | "off"
  | "winter"
  | "christmas"
  | "new_year"
  | "spring"
  | "summer"
  | "autumn"
  | "halloween";

type ActiveSeasonalEffect = Exclude<SeasonalEffect, "off">;
type ParticleShape = "circle" | "petal" | "leaf" | "confetti" | "diamond";

interface ParticleSpec {
  id: number;
  xPercent: number;
  size: number;
  opacity: number;
  durationMs: number;
  startProgress: number;
  swayPx: number;
  colorIndex: number;
  spinDirection: 1 | -1;
}

const VALID_EFFECTS = new Set<SeasonalEffect>([
  "off",
  "winter",
  "christmas",
  "new_year",
  "spring",
  "summer",
  "autumn",
  "halloween",
]);

export function resolveSeasonalEffect(
  settings: Record<string, string> | undefined,
): SeasonalEffect {
  const raw = settings?.seasonal_effect?.trim().toLowerCase();
  if (raw && VALID_EFFECTS.has(raw as SeasonalEffect)) {
    return raw as SeasonalEffect;
  }
  if (settings?.snowfall_enabled === "false") {
    return "off";
  }
  return "winter";
}

const PARTICLE_COUNT = 38;

// Deterministic PRNG so particle layout stays stable across re-renders.
function seeded(index: number, salt: number): number {
  const x = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildParticles(): ParticleSpec[] {
  const list: ParticleSpec[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    // 3 depth layers: 0 = far, 1 = mid, 2 = near
    const layer = i % 3;
    const size =
      layer === 0
        ? 3 + seeded(i, 1) * 1.8
        : layer === 1
          ? 4.8 + seeded(i, 1) * 2.4
          : 7 + seeded(i, 1) * 2.8;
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
      (layer === 0 ? 10 : layer === 1 ? 18 : 28) * (seeded(i, 4) > 0.5 ? 1 : -1);

    list.push({
      id: i,
      xPercent: seeded(i, 5),
      size,
      opacity,
      durationMs,
      startProgress: seeded(i, 6),
      swayPx,
      colorIndex: i,
      spinDirection: seeded(i, 7) > 0.5 ? 1 : -1,
    });
  }
  return list;
}

const PARTICLES = buildParticles();

function getShapeForEffect(effect: ActiveSeasonalEffect, index: number): ParticleShape {
  switch (effect) {
    case "winter":
      return "circle";
    case "christmas":
      return index % 4 === 0 ? "diamond" : "circle";
    case "new_year":
      return index % 3 === 0 ? "diamond" : "confetti";
    case "spring":
      return "petal";
    case "summer":
      return "circle";
    case "autumn":
      return "leaf";
    case "halloween":
      return index % 3 === 0 ? "diamond" : "circle";
  }
}

function getDimensionsForShape(shape: ParticleShape, size: number) {
  switch (shape) {
    case "petal":
      return { width: size * 1.4, height: size * 0.85, borderRadius: size };
    case "leaf":
      return { width: size * 1.6, height: size * 0.95, borderRadius: size * 0.45 };
    case "confetti":
      return { width: size * 1.35, height: size * 0.65, borderRadius: 2 };
    case "diamond":
      return { width: size * 0.95, height: size * 0.95, borderRadius: 2 };
    case "circle":
    default:
      return { width: size, height: size, borderRadius: size / 2 };
  }
}

const SeasonalParticle = memo(function SeasonalParticle({
  particle,
  effect,
  width,
  height,
  color,
  opacityScale,
}: {
  particle: ParticleSpec;
  effect: ActiveSeasonalEffect;
  width: number;
  height: number;
  color: string;
  opacityScale: number;
}) {
  const progress = useRef(new Animated.Value(particle.startProgress)).current;
  const useNativeDriver = Platform.OS !== "web";
  const rises = effect === "summer" || effect === "halloween";
  const shape = getShapeForEffect(effect, particle.id);
  const dims = getDimensionsForShape(shape, particle.size);
  const spins =
    shape === "petal" || shape === "leaf" || shape === "confetti" || shape === "diamond";

  useEffect(() => {
    let active = true;
    const firstDuration = Math.max(
      200,
      Math.round((1 - particle.startProgress) * particle.durationMs),
    );

    const runLoop = () => {
      if (!active) return;
      progress.setValue(0);
      const loop = Animated.loop(
        Animated.timing(progress, {
          toValue: 1,
          duration: particle.durationMs,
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
  }, [particle.durationMs, particle.startProgress, progress, useNativeDriver]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: rises
      ? [height + particle.size * 2, -particle.size * 2]
      : [-particle.size * 2, height + particle.size * 2],
  });

  const translateX = progress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, particle.swayPx, 0, -particle.swayPx, 0],
  });

  const rotate = progress.interpolate({
    inputRange: [0, 1],
    outputRange:
      shape === "diamond"
        ? ["45deg", `${45 + 180 * particle.spinDirection}deg`]
        : ["0deg", `${360 * particle.spinDirection}deg`],
  });

  const transform = spins
    ? [{ translateY }, { translateX }, { rotate }]
    : [{ translateY }, { translateX }];

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.particle,
        {
          left: particle.xPercent * width,
          width: dims.width,
          height: dims.height,
          borderRadius: dims.borderRadius,
          backgroundColor: color,
          opacity: particle.opacity * opacityScale,
          transform,
        },
      ]}
    />
  );
});

export function SeasonalOverlay() {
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

  const effect = resolveSeasonalEffect(settings);

  const palette = useMemo(() => {
    if (effect === "off") return [];
    const entry = seasonalPalettes[effect];
    return resolvedAppearance === "light" ? entry.light : entry.dark;
  }, [effect, resolvedAppearance]);

  const opacityScale =
    resolvedAppearance === "light"
      ? effect === "summer"
        ? 0.5
        : 0.65
      : effect === "summer"
        ? 0.72
        : 1;

  if (effect === "off" || reduceMotion || width <= 0 || height <= 0) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID={`seasonal-overlay-${effect}`}
      style={styles.container}
    >
      {PARTICLES.map((particle) => (
        <SeasonalParticle
          key={particle.id}
          particle={particle}
          effect={effect}
          width={width}
          height={height}
          color={palette[particle.colorIndex % palette.length]}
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
  particle: {
    position: "absolute",
    top: 0,
  },
});
