import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { api, setToken } from "@/src/api";
import { useToast } from "@/src/toast";
import { colors, LOGO_URL, radius, shadow, spacing } from "@/src/theme";

export default function Login() {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const onSubmit = async () => {
    if (!username || !password) {
      toast.show("Enter username and password", "error");
      return;
    }
    setLoading(true);
    try {
      const data = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      await setToken(data.access_token);
      toast.show("Welcome back!", "success");
      router.replace("/home");
    } catch (e: any) {
      toast.show(e.message || "Login failed", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.wrap}>
          <View style={styles.card}>
            <View style={styles.logoRow}>
              <Image source={LOGO_URL} style={styles.logo} contentFit="contain" />
            </View>
            <Text style={styles.brand}>Sunshine Developers</Text>
            <Text style={styles.hint}>Owner Login</Text>

            <Text style={styles.label}>Username</Text>
            <TextInput
              testID="login-username"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              style={styles.input}
              placeholder="admin"
              placeholderTextColor={colors.muted}
            />
            <Text style={styles.label}>Password</Text>
            <TextInput
              testID="login-password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              style={styles.input}
              placeholder="••••••••"
              placeholderTextColor={colors.muted}
            />
            <Pressable
              testID="login-submit-button"
              onPress={onSubmit}
              style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={colors.onBrand} />
              ) : (
                <Text style={styles.btnText}>Sign In</Text>
              )}
            </Pressable>
            <Text style={styles.footer}>Default: admin / sunshine123</Text>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  wrap: { flex: 1, padding: spacing.lg, justifyContent: "center" },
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
  footer: { textAlign: "center", color: colors.muted, fontSize: 11, marginTop: spacing.lg },
});
