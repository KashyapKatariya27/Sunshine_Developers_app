import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";

import { api, clearToken } from "@/src/api";
import { useToast } from "@/src/toast";
import { colors, LOGO_URL, radius, shadow, spacing } from "@/src/theme";

export default function VerifyEmail() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    api("/auth/me")
      .then((me) => {
        if (me.email_verified !== false) router.replace("/home");
        else setEmail(me.email || "");
      })
      .catch((e) => toast.show(e.message || "Could not load your account", "error"));
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const verify = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      toast.show("Enter the 6-digit code from your email", "error");
      return;
    }
    setLoading(true);
    try {
      await api("/auth/verify-email", { method: "POST", body: JSON.stringify({ code: code.trim() }) });
      qc.removeQueries({ queryKey: ["me"] });
      toast.show("Email verified!", "success");
      router.replace("/home");
    } catch (e: any) {
      toast.show(e.message || "Verification failed", "error");
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    try {
      await api("/auth/resend-verification", { method: "POST" });
      setCooldown(60);
      toast.show("A new code has been sent", "success");
    } catch (e: any) {
      toast.show(e.message || "Could not send the code", "error");
    }
  };

  const useAnotherAccount = async () => {
    await clearToken();
    qc.clear();
    router.replace("/login");
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <View style={styles.logoRow}>
              <Image source={LOGO_URL} style={styles.logo} contentFit="contain" />
            </View>
            <Text style={styles.brand}>Verify your email</Text>
            <Text style={styles.hint}>
              We sent a 6-digit code to{"\n"}
              <Text style={styles.email}>{email || "your email"}</Text>
              {"\n"}It is valid for 10 minutes. Check the spam folder too.
            </Text>

            <Text style={styles.label}>Verification code</Text>
            <TextInput
              testID="verify-code"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              maxLength={6}
              style={[styles.input, styles.codeInput]}
              placeholder="123456"
              placeholderTextColor={colors.muted}
            />

            <Pressable
              testID="verify-submit"
              onPress={verify}
              disabled={loading}
              style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
            >
              {loading ? <ActivityIndicator color={colors.onBrand} /> : <Text style={styles.btnText}>Verify</Text>}
            </Pressable>

            <Pressable testID="verify-resend" onPress={resend} disabled={cooldown > 0} style={styles.linkRow}>
              <Text style={[styles.linkText, cooldown > 0 && { color: colors.muted }]}>
                {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
              </Text>
            </Pressable>
            <Pressable testID="verify-other-account" onPress={useAnotherAccount} style={styles.linkRow}>
              <Text style={styles.mutedLink}>Use a different account</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  wrap: { flexGrow: 1, padding: spacing.lg, justifyContent: "center" },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, ...shadow.card },
  logoRow: { alignItems: "center", marginBottom: spacing.md },
  logo: { width: 120, height: 80 },
  brand: { textAlign: "center", fontSize: 20, fontWeight: "700", color: colors.onSurface },
  hint: { textAlign: "center", color: colors.muted, marginTop: 6, marginBottom: spacing.lg, lineHeight: 20 },
  email: { color: colors.onSurface, fontWeight: "700" },
  label: { color: colors.onSurface, fontWeight: "600", fontSize: 12, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: Platform.OS === "ios" ? 14 : 10,
    fontSize: 15,
    color: colors.onSurface,
  },
  codeInput: { textAlign: "center", fontSize: 22, letterSpacing: 8, fontWeight: "700" },
  btn: {
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
    marginTop: spacing.xl,
  },
  btnText: { color: colors.onBrand, fontWeight: "700", fontSize: 15 },
  linkRow: { alignItems: "center", marginTop: spacing.lg, paddingVertical: 4 },
  linkText: { color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },
  mutedLink: { color: colors.muted, fontSize: 13 },
});