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

import { api } from "@/src/api";
import { useToast } from "@/src/toast";
import { colors, LOGO_URL, radius, shadow, spacing } from "@/src/theme";

export default function ForgotPassword() {
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    const e = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) {
      toast.show("Enter a valid email address", "error");
      return;
    }
    setLoading(true);
    try {
      await api("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email: e }) });
      setEmail(e);
      setStep("reset");
      setCooldown(60);
      toast.show("If this email is registered, a code is on its way", "success");
    } catch (err: any) {
      toast.show(err.message || "Could not send the code", "error");
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      toast.show("Enter the 6-digit code from your email", "error");
      return;
    }
    if (password.length < 8) {
      toast.show("Password must be at least 8 characters", "error");
      return;
    }
    if (password !== confirm) {
      toast.show("Passwords do not match", "error");
      return;
    }
    setLoading(true);
    try {
      await api("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ email, code: code.trim(), new_password: password }),
      });
      toast.show("Password changed. Please sign in.", "success");
      router.replace("/login");
    } catch (err: any) {
      toast.show(err.message || "Could not reset the password", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <View style={styles.logoRow}>
              <Image source={LOGO_URL} style={styles.logo} contentFit="contain" />
            </View>
            <Text style={styles.brand}>Reset password</Text>
            <Text style={styles.hint}>
              {step === "email"
                ? "Enter the email you used to sign up. We will send you a 6-digit code."
                : `Enter the code sent to ${email} and choose a new password.`}
            </Text>

            {step === "email" ? (
              <>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  testID="forgot-email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  style={styles.input}
                  placeholder="name@example.com"
                  placeholderTextColor={colors.muted}
                />
                <Pressable testID="forgot-send" onPress={sendCode} disabled={loading} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}>
                  {loading ? <ActivityIndicator color={colors.onBrand} /> : <Text style={styles.btnText}>Send code</Text>}
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.label}>Code</Text>
                <TextInput
                  testID="forgot-code"
                  value={code}
                  onChangeText={setCode}
                  keyboardType="number-pad"
                  maxLength={6}
                  style={[styles.input, styles.codeInput]}
                  placeholder="123456"
                  placeholderTextColor={colors.muted}
                />
                <Text style={styles.label}>New password</Text>
                <TextInput
                  testID="forgot-password"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  style={styles.input}
                  placeholder="At least 8 characters"
                  placeholderTextColor={colors.muted}
                />
                <Text style={styles.label}>Confirm new password</Text>
                <TextInput
                  testID="forgot-confirm"
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry
                  style={styles.input}
                  placeholder="Type the password again"
                  placeholderTextColor={colors.muted}
                />
                <Pressable testID="forgot-reset" onPress={resetPassword} disabled={loading} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}>
                  {loading ? <ActivityIndicator color={colors.onBrand} /> : <Text style={styles.btnText}>Change password</Text>}
                </Pressable>
                <Pressable testID="forgot-resend" onPress={sendCode} disabled={cooldown > 0 || loading} style={styles.linkRow}>
                  <Text style={[styles.linkText, cooldown > 0 && { color: colors.muted }]}>
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                  </Text>
                </Pressable>
              </>
            )}

            <Pressable testID="forgot-back" onPress={() => router.replace("/login")} style={styles.linkRow}>
              <Text style={styles.mutedLink}>Back to sign in</Text>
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
  label: { color: colors.onSurface, fontWeight: "600", fontSize: 12, marginBottom: 6, marginTop: spacing.md },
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