import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import { api, API_BASE, clearToken, getToken } from "@/src/api";
import { colors, LOGO_URL, radius, shadow, spacing } from "@/src/theme";
import { useToast } from "@/src/toast";

function fmt(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function todayStr() {
  return fmt(new Date());
}

// Browser only: save a downloaded blob as a normal file download.
function saveBlobOnWeb(blob: any, filename: string) {
  const g: any = globalThis;
  const href = g.URL.createObjectURL(blob);
  const a = g.document.createElement("a");
  a.href = href;
  a.download = filename;
  g.document.body.appendChild(a);
  a.click();
  a.remove();
  g.URL.revokeObjectURL(href);
}

export default function Home() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const today = todayStr();
  const { data: summary } = useQuery({
    queryKey: ["summary", today],
    queryFn: () => api(`/attendance/summary?date=${today}`),
  });
  const { data: workers } = useQuery({ queryKey: ["workers"], queryFn: () => api("/workers") });
  const { data: me, error: meError } = useQuery({ queryKey: ["me"], queryFn: () => api("/auth/me"), retry: false });

  useEffect(() => {
    if (me && me.email_verified === false) router.replace("/verify-email" as any);
  }, [me]);

  useEffect(() => {
    const msg = (meError as any)?.message || "";
    if (msg.includes("Invalid or expired")) {
      clearToken().then(() => {
        qc.clear();
        router.replace("/login");
      });
    }
  }, [meError]);

  // Period used by "Export Excel" (same idea as the PDF screen: last 30 days by default)
  const [fromDate, setFromDate] = useState<Date>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d;
  });
  const [toDate, setToDate] = useState<Date>(new Date());
  const [showPicker, setShowPicker] = useState<"from" | "to" | null>(null);

  const exportJson = async () => {
    try {
      const data = await api("/export/json");
      const text = JSON.stringify(data, null, 2);
      const filename = `sunshine_export_${Date.now()}.json`;
      if (Platform.OS === "web") {
        const g: any = globalThis;
        saveBlobOnWeb(new g.Blob([text], { type: "application/json" }), filename);
        return;
      }
      const path = `${FileSystem.cacheDirectory || ""}${filename}`;
      await FileSystem.writeAsStringAsync(path, text);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: "application/json", dialogTitle: "Sunshine Export" });
      } else {
        toast.show("Saved to cache", "info");
      }
    } catch (e: any) {
      toast.show(e.message || "Export failed", "error");
    }
  };

  const exportExcel = async () => {
    try {
      const token = await getToken();
      const from = fmt(fromDate);
      const to = fmt(toDate);
      if (from > to) {
        toast.show("From date must not be after To date", "error");
        return;
      }
      const url = `${API_BASE}/export/excel?from_date=${from}&to_date=${to}`;
      const filename = `sunshine_wages_${from}_${to}.xlsx`;
      if (Platform.OS === "web") {
        const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!resp.ok) throw new Error(`Export failed (${resp.status})`);
        saveBlobOnWeb(await resp.blob(), filename);
        return;
      }
      const path = `${FileSystem.cacheDirectory || ""}${filename}`;
      const res = await FileSystem.downloadAsync(url, path, {
        headers: { Authorization: `Bearer ${token}` },
      } as any);
      if (res.status !== 200) throw new Error(`Export failed (${res.status})`);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(res.uri, {
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          dialogTitle: "Sunshine Excel",
        });
      } else {
        toast.show("Downloaded", "info");
      }
    } catch (e: any) {
      toast.show(e.message || "Export failed", "error");
    }
  };

  const logout = async () => {
    await clearToken();
    qc.clear(); // the next person to log in must not see this account's cached data
    router.replace("/login");
  };

  const workerCount = workers?.length ?? 0;
  const present = summary?.P ?? 0;
  const absent = summary?.A ?? 0;
  const half = summary?.H ?? 0;
  const overtime = summary?.O ?? 0;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Image source={LOGO_URL} style={styles.logo} contentFit="contain" />
          <View style={{ flex: 1 }}>
            <Text style={styles.brand}>Sunshine</Text>
            <Text style={styles.sub}>Developers</Text>
          </View>
          <Pressable onPress={logout} testID="logout-button" style={styles.logoutBtn}>
            <Text style={styles.logoutText}>Logout</Text>
          </Pressable>
        </View>

        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>Today · {today}</Text>
          <View style={styles.summaryRow}>
            <SumCell label="Workers" val={workerCount} />
            <SumCell label="Present" val={present} color={colors.attPresent} />
            <SumCell label="Absent" val={absent} color={colors.attAbsent} />
            <SumCell label="Half" val={half} color={colors.attHalf} />
            <SumCell label="OT" val={overtime} color={colors.attOvertime} />
          </View>
        </View>

        <HomeCard
          testID="home-card-attendance"
          title="Attendance (LMS)"
          sub="Mark daily attendance for workers"
          onPress={() => router.push("/attendance")}
          accent={colors.attPresent}
        />
        <HomeCard
          testID="home-card-workers"
          title="Worker Details"
          sub="Add, edit, manage workers"
          onPress={() => router.push("/workers")}
          accent={colors.brandPrimary}
        />
        <HomeCard
          testID="home-card-pdf"
          title="Create PDF"
          sub="Generate wage statements"
          onPress={() => router.push("/pdf")}
          accent={colors.attOvertime}
        />

        <View style={styles.periodCard}>
          <Text style={styles.periodTitle}>Excel period</Text>
          <View style={styles.dateRow}>
            <Pressable style={styles.dateChip} onPress={() => setShowPicker("from")} testID="excel-from-date">
              <Text style={styles.dateLbl}>From</Text>
              <Text style={styles.dateVal}>{fmt(fromDate)}</Text>
            </Pressable>
            <Pressable style={styles.dateChip} onPress={() => setShowPicker("to")} testID="excel-to-date">
              <Text style={styles.dateLbl}>To</Text>
              <Text style={styles.dateVal}>{fmt(toDate)}</Text>
            </Pressable>
          </View>
          {showPicker && (
            <DateTimePicker
              value={showPicker === "from" ? fromDate : toDate}
              mode="date"
              display={Platform.OS === "ios" ? "spinner" : "default"}
              onChange={(_, d) => {
                const which = showPicker;
                setShowPicker(Platform.OS === "ios" ? which : null);
                if (d) {
                  if (which === "from") setFromDate(d);
                  else setToDate(d);
                }
              }}
            />
          )}
        </View>

        <View style={styles.exportRow}>
          <Pressable style={styles.exportBtn} onPress={exportJson} testID="export-json-button">
            <Text style={styles.exportText}>Export JSON</Text>
          </Pressable>
          <Pressable style={[styles.exportBtn, styles.exportBtnAlt]} onPress={exportExcel} testID="export-excel-button">
            <Text style={[styles.exportText, { color: colors.onBrand }]}>Export Excel</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SumCell({ label, val, color }: { label: string; val: number; color?: string }) {
  return (
    <View style={styles.sumCell}>
      <Text style={[styles.sumVal, color && { color }]}>{val}</Text>
      <Text style={styles.sumLabel}>{label}</Text>
    </View>
  );
}

function HomeCard({
  title,
  sub,
  onPress,
  accent,
  testID,
}: {
  title: string;
  sub: string;
  onPress: () => void;
  accent: string;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.bigCard, pressed && { opacity: 0.88 }]}
    >
      <View style={[styles.bigCardAccent, { backgroundColor: accent }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardSub}>{sub}</Text>
      </View>
      <Text style={styles.chev}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl },
  header: { flexDirection: "row", alignItems: "center", marginBottom: spacing.lg },
  logo: { width: 56, height: 56, marginRight: spacing.sm },
  brand: { fontSize: 20, fontWeight: "700", color: colors.onSurface },
  sub: { fontSize: 12, color: colors.brandPrimary, fontWeight: "600" },
  logoutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  logoutText: { color: colors.brandPrimary, fontSize: 12, fontWeight: "600" },
  summaryCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    ...shadow.card,
  },
  summaryTitle: { fontSize: 12, color: colors.muted, fontWeight: "600", marginBottom: spacing.md, letterSpacing: 0.5 },
  summaryRow: { flexDirection: "row", justifyContent: "space-between" },
  sumCell: { alignItems: "center", flex: 1 },
  sumVal: { fontSize: 20, fontWeight: "700", color: colors.onSurface },
  sumLabel: { fontSize: 10, color: colors.muted, marginTop: 2, textTransform: "uppercase", letterSpacing: 0.5 },
  bigCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: spacing.md,
    overflow: "hidden",
    ...shadow.card,
  },
  bigCardAccent: { width: 6, height: 40, borderRadius: 3, marginRight: spacing.md },
  cardTitle: { fontSize: 17, fontWeight: "700", color: colors.onSurface },
  cardSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  chev: { fontSize: 28, color: colors.brandPrimary, fontWeight: "300" },
  periodCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.sm,
    ...shadow.card,
  },
  periodTitle: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
    textTransform: "uppercase",
  },
  dateRow: { flexDirection: "row", gap: spacing.md },
  dateChip: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dateLbl: { fontSize: 10, color: colors.muted, textTransform: "uppercase", letterSpacing: 0.5 },
  dateVal: { fontSize: 14, color: colors.onSurface, fontWeight: "700", marginTop: 2 },
  exportRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.lg },
  exportBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.surfaceSecondary,
  },
  exportBtnAlt: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  exportText: { color: colors.brandPrimary, fontWeight: "600", fontSize: 13 },
});