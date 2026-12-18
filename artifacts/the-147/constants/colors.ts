const BRAND_BLUE = "#0047AB";
const BRAND_RED = "#DF3131";
const BRAND_DARK = "#0A1628";
const BRAND_NAVY = "#132742";
const BRAND_GOLD = "#D4A843";
// Scanner contrast must remain fixed regardless of app appearance.
export const qrPalette = { foreground: "#000000", background: "#FFFFFF" };
// Theme-aware particle tints for the remote-controlled seasonal overlay.
export const seasonalPalettes = {
  winter: {
    dark: ["#FFFFFF", "#E6F2FF", "#CFE4FF"] as const,
    light: ["#7AA7D9", "#98BDE6", "#5E8EC7"] as const,
  },
  christmas: {
    dark: ["#FFFFFF", "#F7D070", "#EF4444", "#E6F2FF"] as const,
    light: ["#D97706", "#DC2626", "#7AA7D9", "#15803D"] as const,
  },
  new_year: {
    dark: ["#F7D070", "#FFFFFF", "#60A5FA", "#FDE68A"] as const,
    light: ["#B45309", "#1D4ED8", "#D97706", "#64748B"] as const,
  },
  spring: {
    dark: ["#FBCFE8", "#F9A8D4", "#FDF2F8", "#FDE68A"] as const,
    light: ["#EC4899", "#F472B6", "#DB2777", "#F59E0B"] as const,
  },
  summer: {
    dark: ["#FDE68A", "#FBBF24", "#FEF3C7", "#F59E0B"] as const,
    light: ["#D97706", "#F59E0B", "#EA580C", "#EAB308"] as const,
  },
  autumn: {
    dark: ["#F59E0B", "#EA580C", "#DC2626", "#FBBF24"] as const,
    light: ["#B45309", "#C2410C", "#B91C1C", "#D97706"] as const,
  },
  halloween: {
    dark: ["#F97316", "#A855F7", "#FB923C", "#C084FC"] as const,
    light: ["#EA580C", "#7E22CE", "#C2410C", "#9333EA"] as const,
  },
};

export interface SeasonalThemeSpec {
  heroGradient: readonly [string, string, string];
  heroImageOverlay: readonly [string, string, string];
  cardGradient: readonly [string, string];
  accent: string;
  border: string;
  badgeBg: string;
}

export const seasonalThemes: Record<keyof typeof seasonalPalettes, SeasonalThemeSpec> = {
  winter: {
    heroGradient: ["#081529", "#123254", "#2563EB55"],
    heroImageOverlay: ["transparent", "rgba(12,35,66,0.58)", "rgba(8,21,41,0.92)"],
    cardGradient: ["#0F2744", "#183C66"],
    accent: "#93C5FD",
    border: "rgba(147,197,253,0.45)",
    badgeBg: "rgba(147,197,253,0.18)",
  },
  christmas: {
    heroGradient: ["#0B2418", "#16422C", "#7F1D1D80"],
    heroImageOverlay: ["transparent", "rgba(15,48,30,0.62)", "rgba(11,36,24,0.94)"],
    cardGradient: ["#143B27", "#6B161B"],
    accent: "#F7D070",
    border: "rgba(247,208,112,0.58)",
    badgeBg: "rgba(247,208,112,0.20)",
  },
  new_year: {
    heroGradient: ["#090D1F", "#1B1E3D", "#6B4F1475"],
    heroImageOverlay: ["transparent", "rgba(20,22,48,0.60)", "rgba(9,13,31,0.94)"],
    cardGradient: ["#161A36", "#3D2D0E"],
    accent: "#F7D070",
    border: "rgba(247,208,112,0.62)",
    badgeBg: "rgba(247,208,112,0.22)",
  },
  spring: {
    heroGradient: ["#1C1326", "#3B1C3D", "#9D174D55"],
    heroImageOverlay: ["transparent", "rgba(50,24,52,0.56)", "rgba(28,19,38,0.92)"],
    cardGradient: ["#34193B", "#5E1F47"],
    accent: "#F9A8D4",
    border: "rgba(249,168,212,0.48)",
    badgeBg: "rgba(249,168,212,0.18)",
  },
  summer: {
    heroGradient: ["#0A2233", "#124559", "#B4530966"],
    heroImageOverlay: ["transparent", "rgba(16,58,76,0.56)", "rgba(10,34,51,0.92)"],
    cardGradient: ["#124156", "#6B380B"],
    accent: "#FBBF24",
    border: "rgba(251,191,36,0.52)",
    badgeBg: "rgba(251,191,36,0.20)",
  },
  autumn: {
    heroGradient: ["#22110B", "#4A1C0E", "#B4530966"],
    heroImageOverlay: ["transparent", "rgba(62,24,12,0.60)", "rgba(34,17,11,0.94)"],
    cardGradient: ["#43190C", "#7C2D12"],
    accent: "#F59E0B",
    border: "rgba(245,158,11,0.52)",
    badgeBg: "rgba(245,158,11,0.20)",
  },
  halloween: {
    heroGradient: ["#150A26", "#2E1065", "#9A341275"],
    heroImageOverlay: ["transparent", "rgba(40,14,78,0.62)", "rgba(21,10,38,0.94)"],
    cardGradient: ["#2B1055", "#6E230E"],
    accent: "#FB923C",
    border: "rgba(251,146,60,0.58)",
    badgeBg: "rgba(251,146,60,0.22)",
  },
};

export interface AppPalette {
  scheme: "light" | "dark";
  text: string;
  textSecondary: string;
  background: string;
  surface: string;
  surfaceElevated: string;
  tint: string;
  accent: string;
  gold: string;
  tabIconDefault: string;
  tabIconSelected: string;
  border: string;
  cardShadow: string;
  overlay: string;
  input: string;
  glass: {
    card: string;
    cardBorder: string;
    cardBorderTop: string;
    elevated: string;
    elevatedBorder: string;
    shadow: string;
    redPill: string;
    redPillBorder: string;
    goldPill: string;
    goldPillBorder: string;
  };
}

export const darkPalette: AppPalette = {
  scheme: "dark" as const,
  text: "#FFFFFF",
  textSecondary: "rgba(255,255,255,0.62)",
  background: BRAND_DARK,
  surface: "#13233A",
  surfaceElevated: "#1A2E4A",
  tint: BRAND_GOLD,
  accent: BRAND_RED,
  gold: BRAND_GOLD,
  tabIconDefault: "rgba(255,255,255,0.52)",
  tabIconSelected: BRAND_GOLD,
  border: "rgba(255,255,255,0.14)",
  cardShadow: "rgba(0,0,0,0.4)",
  overlay: "rgba(3,10,22,0.82)",
  input: "#13233A",
  glass: {
    card: "rgba(255,255,255,0.06)",
    cardBorder: "rgba(255,255,255,0.1)",
    cardBorderTop: "rgba(255,255,255,0.15)",
    elevated: "rgba(255,255,255,0.1)",
    elevatedBorder: "rgba(255,255,255,0.15)",
    shadow: "rgba(0,0,0,0.4)",
    redPill: "rgba(255,59,48,0.12)",
    redPillBorder: "rgba(255,59,48,0.25)",
    goldPill: "rgba(212,168,67,0.15)",
    goldPillBorder: "rgba(212,168,67,0.3)",
  },
};

export const lightPalette: AppPalette = {
  scheme: "light",
  text: "#102033",
  textSecondary: "#526273",
  background: "#F4F7FB",
  surface: "#FFFFFF",
  surfaceElevated: "#EAF0F7",
  tint: BRAND_BLUE,
  accent: BRAND_RED,
  gold: "#8A681C",
  tabIconDefault: "#65758A",
  tabIconSelected: BRAND_BLUE,
  border: "rgba(16,32,51,0.14)",
  cardShadow: "rgba(15,35,60,0.16)",
  overlay: "rgba(16,32,51,0.48)",
  input: "#FFFFFF",
  glass: {
    card: "rgba(255,255,255,0.88)",
    cardBorder: "rgba(16,32,51,0.12)",
    cardBorderTop: "rgba(255,255,255,0.95)",
    elevated: "rgba(255,255,255,0.96)",
    elevatedBorder: "rgba(16,32,51,0.14)",
    shadow: "rgba(15,35,60,0.16)",
    redPill: "rgba(223,49,49,0.10)",
    redPillBorder: "rgba(223,49,49,0.24)",
    goldPill: "rgba(138,104,28,0.12)",
    goldPillBorder: "rgba(138,104,28,0.28)",
  },
};

export default {
  radius: {
    sm: 6,
    md: 12,
    lg: 16,
    xl: 24,
    full: 9999,
  },
  // Legacy static consumers stay dark until migrated to useColors().
  light: darkPalette,
  dark: darkPalette,
  brand: {
    blue: BRAND_BLUE,
    red: BRAND_RED,
    dark: BRAND_DARK,
    navy: BRAND_NAVY,
    gold: BRAND_GOLD,
    white: "#FFFFFF",
    green: "#1B5E20",
  },
  // Glass surface tokens for Deep Glass cards and panels
  glass: darkPalette.glass,
};
