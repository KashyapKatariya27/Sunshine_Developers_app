import { useState } from "react";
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

import { api, setToken } from "@/src/api";
import { useToast } from "@/src/toast";
import { colors, LOGO_URL, radius, shadow, spacing } from "@/src/theme";

export default function Login() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();

  const isSignup = mode === "signup";

  const switchMode = () => {
    setMode(isSignup ? "login" : "signup");
    setPassword("");
    setConfirm("");
  };

  const onSubmit = async () => {
    const u = username.trim().toLowerCase();
    if (!u || !password) {
      toast.show("Enter username and password", "error");
      return;
    }
    if (isSignup) {
      if (!/^[a-z0-9_]{3,30}$/.test(u)) {
        toast.show("Username: 3-30 letters, numbers or underscore", "error");
        return;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
        toast.show("Enter a valid email address", "error");
        return;
      }
      if (!/^\d{10}$/.test(mobile.trim())) {
        toast.show("Enter a 10-digit mobile number", "error");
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
    }
    setLoading(true);
    try {
      const payload = isSignup
        ? { username: u, email: email.trim().toLowerCase(), mobile: mobile.trim(), password }
        : { username: u, password };
      const data = await api(isSignup ? "/auth/signup" : "/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      await setToken(data.access_token);
      qc.clear(); // never show another account's cached data
      toast.show(isSignup ? "Account created!" : "Welcome back!", "success");
      router.replace(data.email_verified === false ? ("/verify-email" as any) : "/home");
    } catch (e: any) {
      toast.show(e.message || (isSignup ? "Sign up failed" : "Login failed"), "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={styles.wrap}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.logoRow}>
              <Image source={LOGO_URL} style={styles.logo} contentFit="contain" />
            </View>
            <Text style={styles.brand}>Sunshine Developers</Text>
            <Text style={styles.hint}>{isSignup ? "Create your account" : "Login to your account"}</Text>

            <Text style={styles.label}>Username</Text>
            <TextInput
              testID="login-username"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              placeholder="your_username"
              placeholderTextColor={colors.muted}
            />

            {isSignup && (
              <>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  testID="signup-email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  style={styles.input}
                  placeholder="name@example.com"
                  placeholderTextColor={colors.muted}
                />
                <Text style={styles.label}>Mobile (10 digits)</Text>
                <TextInput
                  testID="signup-mobile"
                  value={mobile}
                  onChangeText={setMobile}
                  keyboardType="number-pad"
                  maxLength={10}
                  style={styles.input}
                  placeholder="9876543210"
                  placeholderTextColor={colors.muted}
                />
              </>
            )}

            <Text style={styles.label}>Password</Text>
            <TextInput
              testID="login-password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              style={styles.input}
              placeholder={isSignup ? "At least 8 characters" : "••••••••"}
              placeholderTextColor={colors.muted}
            />
            {!isSignup && (
              <Pressable
                testID="login-forgot"
                onPress={() => router.push("/forgot-password" as any)}
                style={styles.forgotRow}
              >
                <Text style={styles.forgotText}>Forgot password?</Text>
              </Pressable>
            )}

            {isSignup && (
              <>
                <Text style={styles.label}>Confirm password</Text>
                <TextInput
                  testID="signup-confirm"
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry
                  style={styles.input}
                  placeholder="Type the password again"
                  placeholderTextColor={colors.muted}
                />
                <Text style={styles.note}>We will email you a 6-digit code to verify your email address.</Text>
              </>
            )}

            <Pressable
              testID="login-submit-button"
              onPress={onSubmit}
              style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={colors.onBrand} />
              ) : (
                <Text style={styles.btnText}>{isSignup ? "Sign Up" : "Sign In"}</Text>
              )}
            </Pressable>

            <Pressable testID="login-switch-mode" onPress={switchMode} disabled={loading} style={styles.switchRow}>
              <Text style={styles.switchText}>
                {isSignup ? "Already have an account? " : "New here? "}
                <Text style={styles.switchLink}>{isSignup ? "Sign in" : "Create an account"}</Text>
              </Text>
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
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    ...shadow.card,
  },
  logoRow: { alignItems: "center", marginBottom: spacing.md },
  logo: { width: 120, height: 80 },
  brand: {
    textAlign: "center",
    fontSize: 20,
    fontWeight: "700",
    color: colors.onSurface,
  },
  hint: { textAlign: "center", color: colors.muted, marginBottom: spacing.xl, marginTop: 2 },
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
  btn: {
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: "center",
    marginTop: spacing.xl,
  },
  btnText: { color: colors.onBrand, fontWeight: "700", fontSize: 15 },
  forgotRow: { alignSelf: "flex-end", marginTop: spacing.sm, paddingVertical: 4 },
  forgotText: { color: colors.brandPrimary, fontSize: 12, fontWeight: "600" },
  note: { color: colors.muted, fontSize: 11, marginTop: spacing.md },
  switchRow: { alignItems: "center", marginTop: spacing.lg, paddingVertical: 4 },
  switchText: { color: colors.muted, fontSize: 13 },
  switchLink: { color: colors.brandPrimary, fontWeight: "700" },
});