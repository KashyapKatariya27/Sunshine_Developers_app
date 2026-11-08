import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  Share,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/src/api";
import { buildStatementHtml, StatementData } from "@/src/pdf";
import { colors, radius, shadow, spacing } from "@/src/theme";
import { useToast } from "@/src/toast";
import { formatINR } from "@/src/currency";

function fmt(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function PdfScreen() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [workerId, setWorkerId] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState<Date>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d;
  });
  const [toDate, setToDate] = useState<Date>(new Date());
  const [showPicker, setShowPicker] = useState<"from" | "to" | null>(null);
  const [generating, setGenerating] = useState(false);

  const { data: workers = [] } = useQuery({ queryKey: ["workers"], queryFn: () => api("/workers") });
  const { data: history = [], refetch } = useQuery({
    queryKey: ["statements"],
    queryFn: () => api("/statements"),
  });

  useEffect(() => {
    if (!workerId && workers.length) setWorkerId(workers[0].id);
  }, [workers]);

  const generate = async (mode: "preview" | "share" | "print") => {
    if (!workerId) return toast.show("Select a worker", "error");
    setGenerating(true);
    try {
      const stmt: StatementData = await api("/statements", {
        method: "POST",
        body: JSON.stringify({ worker_id: workerId, from_date: fmt(fromDate), to_date: fmt(toDate) }),
      });
      const html = buildStatementHtml(stmt);
      if (mode === "print") {
        await Print.printAsync({ html });
        toast.show("Opened print dialog", "info");
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        if (mode === "preview") {
          if (Platform.OS === "web") {
            // @ts-ignore
            window.open(uri, "_blank");
          } else if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
          }
          toast.show(`Statement ${stmt.ref} created`, "success");
        } else {
          if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(uri, {
              mimeType: "application/pdf",
              dialogTitle: "Share Wage Statement",
              UTI: "com.adobe.pdf",
            });
          } else {
            await Share.share({ url: uri, message: `Sunshine Wage Statement ${stmt.ref}` });
          }
          toast.show(`Shared ${stmt.ref}`, "success");
        }
      }
      qc.invalidateQueries({ queryKey: ["statements"] });
    } catch (e: any) {
      toast.show(e.message || "Failed to generate", "error");
    } finally {
      setGenerating(false);
    }
  };

  const reprint = async (stmt: StatementData) => {
    try {
      const html = buildStatementHtml(stmt);
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "application/pdf" });
      } else if (Platform.OS === "web") {
        // @ts-ignore
        window.open(uri, "_blank");
      }
    } catch (e: any) {
      toast.show(e.message, "error");
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} testID="back-button">
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Create PDF</Text>
        <View style={{ width: 24 }} />
      </View>

      <FlatList
        ListHeaderComponent={
          <View style={{ paddingHorizontal: spacing.lg }}>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Select Worker</Text>
              <View style={styles.pills}>
                {workers.map((w: any) => (
                  <Pressable
                    key={w.id}
                    testID={`pdf-worker-${w.id}`}
                    onPress={() => setWorkerId(w.id)}
                    style={[styles.pill, workerId === w.id && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, workerId === w.id && styles.pillTextActive]}>{w.name}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.sectionTitle}>Period</Text>
              <View style={styles.dateRow}>
                <Pressable style={styles.dateChip} onPress={() => setShowPicker("from")} testID="pdf-from-date">
                  <Text style={styles.dateLbl}>From</Text>
                  <Text style={styles.dateVal}>{fmt(fromDate)}</Text>
                </Pressable>
                <Pressable style={styles.dateChip} onPress={() => setShowPicker("to")} testID="pdf-to-date">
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

              <View style={styles.actions}>
                <Pressable testID="pdf-preview-button" style={styles.actBtn} onPress={() => generate("preview")} disabled={generating}>
                  <Text style={styles.actText}>Preview</Text>
                </Pressable>
                <Pressable testID="pdf-share-button" style={[styles.actBtn, styles.actAlt]} onPress={() => generate("share")} disabled={generating}>
                  <Text style={[styles.actText, { color: colors.onBrand }]}>Share</Text>
                </Pressable>
                <Pressable testID="pdf-print-button" style={styles.actBtn} onPress={() => generate("print")} disabled={generating}>
                  <Text style={styles.actText}>Print</Text>
                </Pressable>
              </View>
              {generating && <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 8 }} />}
            </View>

            <Text style={styles.histTitle}>History</Text>
          </View>
        }
        data={history}
        keyExtractor={(s: any) => s.ref}
        contentContainerStyle={{ paddingBottom: 100 }}
        renderItem={({ item }) => (
          <Pressable
            testID={`history-${item.ref}`}
            style={styles.histRow}
            onPress={() => reprint(item)}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.histRef}>{item.ref}</Text>
              <Text style={styles.histMeta}>
                {item.worker_name} · {item.from_date} → {item.to_date}
              </Text>
            </View>
            <Text style={styles.histAmt}>{formatINR(item.total)}</Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={{ padding: spacing.lg, alignItems: "center" }}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>No statements yet. Generate one above.</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing.lg },
  back: { fontSize: 30, color: colors.brandPrimary, fontWeight: "300", width: 24 },
  title: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, ...shadow.card },
  sectionTitle: { fontSize: 11, color: colors.muted, fontWeight: "700", letterSpacing: 0.8, marginBottom: spacing.sm, marginTop: spacing.md, textTransform: "uppercase" },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pillActive: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  pillText: { color: colors.onSurface, fontSize: 12, fontWeight: "600" },
  pillTextActive: { color: colors.onBrand },
  dateRow: { flexDirection: "row", gap: spacing.md },
  dateChip: { flex: 1, backgroundColor: colors.surface, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  dateLbl: { fontSize: 10, color: colors.muted, textTransform: "uppercase", letterSpacing: 0.5 },
  dateVal: { fontSize: 14, color: colors.onSurface, fontWeight: "700", marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
  actBtn: { flex: 1, paddingVertical: 12, borderRadius: radius.md, alignItems: "center", borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: colors.surfaceSecondary },
  actAlt: { backgroundColor: colors.brandPrimary },
  actText: { color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },
  histTitle: { fontSize: 11, color: colors.muted, fontWeight: "700", letterSpacing: 0.8, marginTop: spacing.lg, marginBottom: spacing.sm, textTransform: "uppercase" },
  histRow: {
    marginHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.md,
    borderRadius: radius.lg,
    marginBottom: spacing.sm,
    ...shadow.card,
  },
  histRef: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  histMeta: { fontSize: 11, color: colors.muted, marginTop: 2 },
  histAmt: { fontSize: 14, fontWeight: "700", color: colors.brandPrimary },
});
