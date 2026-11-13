import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";

import { api, API_BASE, getToken, resolveMedia } from "@/src/api";
import { uploadForm } from "@/src/utils/upload";
import { colors, radius, shadow, spacing } from "@/src/theme";
import { useToast } from "@/src/toast";

export default function WorkerForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = !id || id === "new";
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();

  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [dailyWage, setDailyWage] = useState("");
  const [halfRate, setHalfRate] = useState("");
  const [otRate, setOtRate] = useState("");
  const [upad, setUpad] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isNew) return;
    api(`/workers/${id}`)
      .then((w) => {
        setName(w.name);
        setMobile(w.mobile);
        setPhoto(w.photo_url);
        setDailyWage(String(w.daily_wage || ""));
        setHalfRate(String(w.half_rate || ""));
        setOtRate(String(w.overtime_rate || ""));
        setUpad(String(w.upad || ""));
      })
      .catch((e) => toast.show(e.message, "error"));
  }, [id]);

  const pickImage = async (fromCamera: boolean) => {
    try {
      let result;
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          toast.show("Camera permission denied", "error");
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ["images"] as any,
          allowsEditing: true,
          quality: 0.6,
          aspect: [1, 1],
        });
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          toast.show("Gallery permission denied", "error");
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"] as any,
          allowsEditing: true,
          quality: 0.6,
          aspect: [1, 1],
        });
      }
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setUploading(true);
      const token = await getToken();
      const resp = await uploadForm(`${API_BASE}/upload`, {
        headers: { Authorization: `Bearer ${token}` },
        files: {
          file: {
            uri: asset.uri,
            name: asset.fileName || "photo.jpg",
            mimeType: asset.mimeType || "image/jpeg",
          },
        },
      });
      setPhoto(resp.url);
      toast.show("Photo uploaded", "success");
    } catch (e: any) {
      toast.show(e.message || "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!name.trim()) return toast.show("Name is required", "error");
    if (mobile.length !== 10 || !/^\d+$/.test(mobile)) return toast.show("Enter a 10-digit mobile", "error");
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        mobile,
        photo_url: photo,
        daily_wage: parseFloat(dailyWage || "0"),
        half_rate: parseFloat(halfRate || "0"),
        overtime_rate: parseFloat(otRate || "0"),
        upad: parseFloat(upad || "0"),
      };
      if (isNew) {
        await api("/workers", { method: "POST", body: JSON.stringify(body) });
        toast.show("Worker added", "success");
      } else {
        await api(`/workers/${id}`, { method: "PUT", body: JSON.stringify(body) });
        toast.show("Worker updated", "success");
      }
      qc.invalidateQueries({ queryKey: ["workers"] });
      router.back();
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const resolved = resolveMedia(photo);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} testID="back-button">
            <Text style={styles.back}>‹</Text>
          </Pressable>
          <Text style={styles.title}>{isNew ? "Add Worker" : "Edit Worker"}</Text>
          <View style={{ width: 24 }} />
        </View>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.photoRow}>
            {resolved ? (
              <Image source={resolved} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={[styles.avatar, { alignItems: "center", justifyContent: "center" }]}>
                <Text style={styles.avatarInit}>{(name || "?")[0]?.toUpperCase()}</Text>
              </View>
            )}
            <View style={{ flex: 1, gap: 8 }}>
              <Pressable testID="pick-gallery" style={styles.photoBtn} onPress={() => pickImage(false)} disabled={uploading}>
                <Text style={styles.photoBtnText}>{uploading ? "Uploading…" : "Choose from Gallery"}</Text>
              </Pressable>
              <Pressable testID="pick-camera" style={styles.photoBtnAlt} onPress={() => pickImage(true)} disabled={uploading}>
                <Text style={styles.photoBtnTextAlt}>Take Photo</Text>
              </Pressable>
            </View>
          </View>

          <Field label="Name" value={name} onChange={setName} testID="worker-name" />
          <Field label="Mobile (10 digits)" value={mobile} onChange={setMobile} keyboard="number-pad" maxLength={10} testID="worker-mobile" />
          <Field label="Daily Wage (₹)" value={dailyWage} onChange={setDailyWage} keyboard="numeric" testID="worker-daily-wage" />
          <Field label="Half-time Rate (₹)" value={halfRate} onChange={setHalfRate} keyboard="numeric" testID="worker-half-rate" />
          <Field label="Overtime Rate (₹)" value={otRate} onChange={setOtRate} keyboard="numeric" testID="worker-ot-rate" />
          <Field
            label="Wages / Upad (₹)"
            value={upad}
            onChange={setUpad}
            keyboard="numeric"
            testID="worker-upad"
            hint="Advance (upad) already paid to the worker. It is subtracted from the total in the PDF and Excel."
          />

          <Pressable testID="worker-save-button" style={styles.saveBtn} onPress={save} disabled={saving}>
            {saving ? <ActivityIndicator color={colors.onBrand} /> : <Text style={styles.saveText}>{isNew ? "Add Worker" : "Save Changes"}</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, value, onChange, keyboard, multiline, maxLength, testID, hint }: any) {
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        keyboardType={keyboard}
        multiline={multiline}
        maxLength={maxLength}
        style={[styles.input, multiline && { minHeight: 70, textAlignVertical: "top" }]}
        placeholderTextColor={colors.muted}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing.lg },
  back: { fontSize: 30, color: colors.brandPrimary, fontWeight: "300", width: 24 },
  title: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  scroll: { padding: spacing.lg, paddingTop: 0, paddingBottom: 60 },
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    marginBottom: spacing.lg,
    gap: spacing.md,
    ...shadow.card,
  },
  avatar: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.brandTertiary },
  avatarInit: { fontSize: 32, fontWeight: "700", color: colors.brandPrimary },
  photoBtn: { backgroundColor: colors.brandPrimary, padding: 10, borderRadius: radius.md, alignItems: "center" },
  photoBtnText: { color: colors.onBrand, fontWeight: "600", fontSize: 12 },
  photoBtnAlt: { backgroundColor: colors.surface, padding: 10, borderRadius: radius.md, alignItems: "center", borderWidth: 1, borderColor: colors.brandPrimary },
  photoBtnTextAlt: { color: colors.brandPrimary, fontWeight: "600", fontSize: 12 },
  label: { color: colors.onSurface, fontWeight: "600", fontSize: 12, marginBottom: 6 },
  hint: { color: colors.muted, fontSize: 11, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: Platform.OS === "ios" ? 12 : 8,
    fontSize: 15,
    color: colors.onSurface,
  },
  saveBtn: {
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
    marginTop: spacing.md,
  },
  saveText: { color: colors.onBrand, fontWeight: "700", fontSize: 15 },
});