// Sunshine Developers - Light theme only
import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#FFF3E3",
  onSurface: "#3B2A1A",
  surfaceSecondary: "#FFFFFF",
  onSurfaceSecondary: "#3B2A1A",
  surfaceTertiary: "#F5EBE1",
  onSurfaceTertiary: "#3B2A1A",
  surfaceInverse: "#3B2A1A",
  onSurfaceInverse: "#FFFFFF",
  muted: "#7A7068",

  brand: "#E8892B",
  onBrand: "#FFFFFF",
  brandPrimary: "#E8892B",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#D47721",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#FCEBDB",
  onBrandTertiary: "#E8892B",

  // Attendance status colors (explicitly requested by brief)
  attPresent: "#34C759",
  attAbsent: "#FF3B30",
  attHalf: "#FFCC00",
  attOvertime: "#007AFF",

  success: "#34C759",
  onSuccess: "#FFFFFF",
  warning: "#FFCC00",
  onWarning: "#3B2A1A",
  error: "#FF3B30",
  onError: "#FFFFFF",
  info: "#007AFF",
  onInfo: "#FFFFFF",

  border: "#E5DACE",
  borderStrong: "#C2B2A3",
  divider: "#E5DACE",
};

export type ThemeColors = typeof light;
export const defaultScheme = "light" satisfies ColorScheme;
export const themes: { light: ThemeColors; dark?: ThemeColors } = { light };
export const colors = light;

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}
setColorScheme?.(themes.dark ? null : defaultScheme);

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = (system === "light" || system === "dark") && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.light };
}

export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  factory: (colors: ThemeColors) => T & StyleSheet.NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { sm: 6, md: 12, lg: 16, pill: 999 };
export const shadow = {
  card: {
    shadowColor: "#3B2A1A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
};

// Public logo URL
export const LOGO_URL =
  "https://customer-assets-m6fa6gv7.emergentagent.net/job_ac5869fe-1718-4c44-ae55-fe321f811077/artifacts/1119b684520b3015_sunshine%20logo.png";
