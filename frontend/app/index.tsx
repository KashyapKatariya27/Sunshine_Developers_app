import { useEffect } from "react";
import { StyleSheet, Text, View, Dimensions } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSequence,
  withDelay,
  withRepeat,
  Easing,
} from "react-native-reanimated";

import { colors, LOGO_URL } from "@/src/theme";
import { getToken } from "@/src/api";

const { width } = Dimensions.get("window");

function Sparkle({ x, y, delay, size = 10 }: { x: number; y: number; delay: number; size?: number }) {
  const op = useSharedValue(0);
  const sc = useSharedValue(0.4);
  useEffect(() => {
    op.value = withDelay(
      delay,
      withRepeat(withSequence(withTiming(1, { duration: 500 }), withTiming(0, { duration: 500 })), -1, false),
    );
    sc.value = withDelay(
      delay,
      withRepeat(withSequence(withTiming(1.2, { duration: 500 }), withTiming(0.4, { duration: 500 })), -1, false),
    );
  }, [delay, op, sc]);
  const st = useAnimatedStyle(() => ({ opacity: op.value, transform: [{ scale: sc.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: x,
          top: y,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: "#FFD48A",
          shadowColor: "#E8892B",
          shadowOpacity: 0.9,
          shadowRadius: 8,
        },
        st,
      ]}
    />
  );
}

export default function Splash() {
  const router = useRouter();
  const rot = useSharedValue(0);
  const scale = useSharedValue(0.85);
  const titleOp = useSharedValue(0);
  const glow = useSharedValue(0.4);

  useEffect(() => {
    rot.value = withTiming(360, { duration: 1700, easing: Easing.inOut(Easing.cubic) });
    scale.value = withSequence(
      withTiming(1.12, { duration: 1000, easing: Easing.out(Easing.quad) }),
      withTiming(1.0, { duration: 700, easing: Easing.inOut(Easing.quad) }),
    );
    glow.value = withRepeat(
      withSequence(withTiming(0.95, { duration: 900 }), withTiming(0.4, { duration: 900 })),
      -1,
      true,
    );
    titleOp.value = withDelay(900, withTiming(1, { duration: 700 }));
    const t = setTimeout(async () => {
      const tok = await getToken();
      router.replace(tok ? "/home" : "/login");
    }, 3000);
    return () => clearTimeout(t);
  }, []);

  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 800 }, { rotateY: `${rot.value}deg` }, { scale: scale.value }],
  }));
  const titleStyle = useAnimatedStyle(() => ({ opacity: titleOp.value }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value, transform: [{ scale: 1 + glow.value * 0.2 }] }));

  return (
    <View style={styles.wrap} testID="splash-screen">
      <Animated.View style={[styles.glow, glowStyle]} />
      {/* sparkles */}
      <Sparkle x={width / 2 - 100} y={120} delay={200} />
      <Sparkle x={width / 2 + 90} y={160} delay={500} size={8} />
      <Sparkle x={width / 2 - 70} y={300} delay={700} size={6} />
      <Sparkle x={width / 2 + 60} y={330} delay={300} size={10} />
      <Sparkle x={width / 2 - 110} y={380} delay={900} size={7} />
      <Sparkle x={width / 2 + 100} y={280} delay={1100} size={9} />
      <Sparkle x={width / 2 - 30} y={100} delay={1500} size={7} />

      <Animated.View style={[styles.logoBox, logoStyle]}>
        <Image source={LOGO_URL} style={styles.logo} contentFit="contain" transition={200} />
      </Animated.View>
      <Animated.Text style={[styles.title, titleStyle]} testID="splash-title">Sunshine Developers</Animated.Text>
      <Animated.Text style={[styles.tagline, titleStyle]}>Worker Attendance & Wages</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  glow: {
    position: "absolute",
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: colors.brandTertiary,
  },
  logoBox: { width: 220, height: 220, alignItems: "center", justifyContent: "center" },
  logo: { width: 220, height: 220 },
  title: {
    fontSize: 24,
    fontWeight: "700",
    color: colors.onSurface,
    marginTop: 12,
    letterSpacing: 0.4,
  },
  tagline: { fontSize: 13, color: colors.muted, marginTop: 4 },
});
