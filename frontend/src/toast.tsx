import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { StyleSheet, Text, View, Animated, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Kind = "success" | "error" | "info";
type ToastCtx = { show: (msg: string, kind?: Kind) => void };

const Ctx = createContext<ToastCtx>({ show: () => {} });

export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ msg: string; kind: Kind } | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const hideTimer = useRef<any>(null);

  const show = useCallback(
    (msg: string, kind: Kind = "success") => {
      setState({ msg, kind });
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() =>
          setState(null),
        );
      }, 2600);
    },
    [opacity],
  );

  const bg = state?.kind === "error" ? "#FF3B30" : state?.kind === "info" ? "#007AFF" : "#34C759";

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {state && (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.container, { top: insets.top + 12, opacity }]}
          testID="toast"
        >
          <Pressable style={[styles.toast, { backgroundColor: bg }]} onPress={() => setState(null)}>
            <Text style={styles.text} testID="toast-text">{state.msg}</Text>
          </Pressable>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

const styles = StyleSheet.create({
  container: { position: "absolute", left: 16, right: 16, zIndex: 1000 },
  toast: { padding: 14, borderRadius: 12, alignItems: "center" },
  text: { color: "#FFFFFF", fontSize: 14, fontWeight: "500" },
});
