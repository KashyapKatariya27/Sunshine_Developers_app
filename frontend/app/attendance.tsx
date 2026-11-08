import { useEffect, useMemo, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api, resolveMedia } from "@/src/api";
import { colors, radius, shadow, spacing } from "@/src/theme";
import { useToast } from "@/src/toast";

function fmt(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const STATUSES: { key: string; label: string; color: keyof typeof colors }[] = [
  { key: "P", label: "Present", color: "attPresent" },
  { key: "A", label: "Absent", color: "attAbsent" },
  { key: "H", label: "Half", color: "attHalf" },
  { key: "O", label: "OT", color: "attOvertime" },
];

export default function Attendance() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState<Date>(new Date());
  const [showPicker, setShowPicker] = useState(false);
  const [search, setSearch] = useState("");
  const dateStr = fmt(date);

  const { data: workers = [] } = useQuery({ queryKey: ["workers"], queryFn: () => api("/workers") });
  const { data: records = [], refetch } = useQuery({
    queryKey: ["attendance", dateStr],
    queryFn: () => api(`/attendance?date=${dateStr}`),
  });

  useEffect(() => {
    refetch();
  }, [dateStr]);

  const map = useMemo(() => {
    const m: Record<string, string> = {};
    (records as any[]).forEach((r) => (m[r.worker_id] = r.status));
    return m;
  }, [records]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { P: 0, A: 0, H: 0, O: 0 };
    Object.values(map).forEach((v) => (c[v] = (c[v] || 0) + 1));
    return c;
  }, [map]);

  const filtered = (workers as any[]).filter(
    (w) => w.name.toLowerCase().includes(search.toLowerCase()) || w.mobile.includes(search),
  );

  const setStatus = async (workerId: string, status: string) => {
    try {
      await api("/attendance", { method: "POST", body: JSON.stringify({ worker_id: workerId, date: dateStr, status }) });
      qc.invalidateQueries({ queryKey: ["attendance", dateStr] });
      qc.invalidateQueries({ queryKey: ["summary", dateStr] });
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
        <Text style={styles.title}>Attendance</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.controls}>
        <Pressable
          style={styles.dateBtn}
          onPress={() => setShowPicker(true)}
          testID="date-picker-button"
        >
          <Text style={styles.dateText}>📅 {dateStr}</Text>
        </Pressable>
        {showPicker && (
          <DateTimePicker
            value={date}
            mode="date"
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={(_, d) => {
              setShowPicker(Platform.OS === "ios");
              if (d) setDate(d);
            }}
          />
        )}
        <TextInput
          testID="search-input"
          value={search}
          onChangeText={setSearch}
          placeholder="Search by name or mobile"
          placeholderTextColor={colors.muted}
          style={styles.searchInput}
        />
      </View>

      <View style={styles.summary}>
        {STATUSES.map((s) => (
          <View key={s.key} style={styles.summaryCell}>
            <View style={[styles.dot, { backgroundColor: colors[s.color] as string }]} />
            <Text style={styles.summaryTxt}>
              {s.label} {counts[s.key] || 0}
            </Text>
          </View>
        ))}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(w) => w.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No workers found</Text>
          </View>
        }
        renderItem={({ item }) => {
          const current = map[item.id];
          const photo = resolveMedia(item.photo_url);
          return (
            <View style={styles.row} testID={`attendance-row-${item.id}`}>
              {photo ? (
                <Image source={photo} style={styles.avatar} contentFit="cover" />
              ) : (
                <View style={[styles.avatar, { alignItems: "center", justifyContent: "center" }]}>
                  <Text style={styles.avatarInit}>{item.name?.[0]?.toUpperCase()}</Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.meta}>{item.mobile}</Text>
              </View>
              <View style={styles.btnsCol}>
                {STATUSES.map((s) => {
                  const active = current === s.key;
                  const bg = colors[s.color] as string;
                  return (
                    <Pressable
                      key={s.key}
                      testID={`status-${s.key}-${item.id}`}
                      onPress={() => setStatus(item.id, s.key)}
                      style={[
                        styles.statusBtn,
                        { borderColor: bg },
                        active ? { backgroundColor: bg } : { backgroundColor: colors.surfaceSecondary },
                      ]}
                    >
                      <Text style={[styles.statusTxt, { color: active ? "#FFFFFF" : bg }]}>{s.key}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing.lg },
  back: { fontSize: 30, color: colors.brandPrimary, fontWeight: "300", width: 24 },
  title: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  controls: { paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.sm },
  dateBtn: {
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    alignSelf: "flex-start",
    ...shadow.card,
  },
  dateText: { color: colors.onSurface, fontWeight: "600", fontSize: 14 },
  searchInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: Platform.OS === "ios" ? 12 : 8,
    fontSize: 14,
    color: colors.onSurface,
  },
  summary: {
    flexDirection: "row",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    justifyContent: "space-between",
  },
  summaryCell: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  summaryTxt: { fontSize: 12, color: colors.onSurface, fontWeight: "600" },
  list: { padding: spacing.lg, paddingTop: 4, paddingBottom: 60 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.md,
    borderRadius: radius.lg,
    marginBottom: spacing.sm,
    ...shadow.card,
  },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brandTertiary, marginRight: spacing.md },
  avatarInit: { color: colors.brandPrimary, fontWeight: "700", fontSize: 18 },
  name: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  meta: { fontSize: 11, color: colors.muted, marginTop: 2 },
  btnsCol: { flexDirection: "row", gap: 4 },
  statusBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTxt: { fontSize: 13, fontWeight: "700" },
  empty: { alignItems: "center", paddingVertical: 60 },
  emptyTitle: { fontSize: 14, color: colors.muted },
});
