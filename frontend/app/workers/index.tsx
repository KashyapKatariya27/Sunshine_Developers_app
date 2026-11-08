import { useRouter } from "expo-router";
import { FlatList, Pressable, StyleSheet, Text, View, Alert, Platform } from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api, resolveMedia } from "@/src/api";
import { colors, radius, shadow, spacing } from "@/src/theme";
import { useToast } from "@/src/toast";
import { formatINR } from "@/src/currency";

export default function WorkersList() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { data = [], refetch, isFetching } = useQuery({ queryKey: ["workers"], queryFn: () => api("/workers") });

  const confirmDelete = (w: any) => {
    const doDelete = async () => {
      try {
        await api(`/workers/${w.id}`, { method: "DELETE" });
        toast.show("Worker deleted", "success");
        qc.invalidateQueries({ queryKey: ["workers"] });
      } catch (e: any) {
        toast.show(e.message || "Delete failed", "error");
      }
    };
    if (Platform.OS === "web") {
      // @ts-ignore
      if (window.confirm(`Delete ${w.name}?`)) doDelete();
    } else {
      Alert.alert("Delete Worker", `Delete ${w.name}? This cannot be undone.`, [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: doDelete },
      ]);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} testID="back-button">
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Worker Details</Text>
        <View style={{ width: 24 }} />
      </View>
      <FlatList
        data={data}
        keyExtractor={(w: any) => w.id}
        contentContainerStyle={styles.list}
        refreshing={isFetching}
        onRefresh={refetch}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No workers yet</Text>
            <Text style={styles.emptySub}>Tap the + button to add your first worker</Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            testID={`worker-item-${item.id}`}
            style={styles.row}
            onPress={() => router.push({ pathname: "/workers/[id]", params: { id: item.id } })}
          >
            {resolveMedia(item.photo_url) ? (
              <Image source={resolveMedia(item.photo_url)!} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarInitial}>{(item.name || "?")[0]?.toUpperCase()}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.meta}>{item.mobile}</Text>
              <Text style={styles.rate}>
                Daily {formatINR(item.daily_wage)} · Half {formatINR(item.half_rate)} · OT {formatINR(item.overtime_rate)}
              </Text>
            </View>
            <Pressable testID={`worker-delete-${item.id}`} onPress={() => confirmDelete(item)} hitSlop={8}>
              <Text style={styles.delX}>✕</Text>
            </Pressable>
          </Pressable>
        )}
      />
      <Pressable
        testID="worker-add-fab"
        style={styles.fab}
        onPress={() => router.push({ pathname: "/workers/[id]", params: { id: "new" } })}
      >
        <Text style={styles.fabText}>+</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing.lg },
  back: { fontSize: 30, color: colors.brandPrimary, fontWeight: "300", width: 24 },
  title: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  list: { padding: spacing.lg, paddingTop: 0, paddingBottom: 100 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.md,
    borderRadius: radius.lg,
    marginBottom: spacing.sm,
    ...shadow.card,
  },
  avatar: { width: 48, height: 48, borderRadius: 24, marginRight: spacing.md, backgroundColor: colors.brandTertiary },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitial: { fontSize: 20, fontWeight: "700", color: colors.brandPrimary },
  name: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  rate: { fontSize: 11, color: colors.muted, marginTop: 4 },
  delX: { fontSize: 18, color: colors.error, padding: 4 },
  empty: { alignItems: "center", paddingVertical: 80 },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  emptySub: { fontSize: 12, color: colors.muted, marginTop: 4 },
  fab: {
    position: "absolute",
    right: spacing.lg,
    bottom: spacing.lg + 12,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    ...shadow.card,
  },
  fabText: { color: colors.onBrand, fontSize: 30, lineHeight: 32, fontWeight: "300" },
});
