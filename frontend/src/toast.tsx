import { createContext, PropsWithChildren, useCallback, useContext, useRef, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { F, makeStyles } from "@/src/theme";

type Tone = "default" | "error" | "success";
type Msg = { text: string; tone: Tone } | null;
const Ctx = createContext<{ show: (m: string, t?: Tone) => void; msg: Msg }>({ show: () => {}, msg: null });

export function ToastProvider({ children }: PropsWithChildren) {
  const [msg, setMsg] = useState<Msg>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, tone: Tone = "default") => {
    setMsg({ text, tone });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 3200);
  }, []);
  return (
    <Ctx.Provider value={{ show, msg }}>
      {children}
      <ToastView />
    </Ctx.Provider>
  );
}

// Rendered at the app root and inside every Sheet (Modals draw above the root).
export function ToastView({ top }: { top?: boolean }) {
  const { msg } = useContext(Ctx);
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  if (!msg) return null;
  return (
    <Animated.View entering={FadeInDown} exiting={FadeOutDown} pointerEvents="none" style={[styles.wrap, top ? { top: insets.top + 12 } : { bottom: insets.bottom + 96 }]}>
      <View testID="toast" style={[styles.toast, msg.tone === "error" && styles.err, msg.tone === "success" && styles.ok]}>
        <Text style={[styles.text, msg.tone === "error" && styles.errText, msg.tone === "success" && styles.okText]}>{msg.text}</Text>
      </View>
    </Animated.View>
  );
}

export const useToast = () => useContext(Ctx);

const useStyles = makeStyles((c) => ({
  wrap: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  toast: { backgroundColor: c.surfaceInverse, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 12, maxWidth: 520 },
  text: { color: c.onSurfaceInverse, fontFamily: F.regular, fontSize: 14, textAlign: "center" },
  err: { backgroundColor: c.error },
  errText: { color: c.onError },
  ok: { backgroundColor: c.success },
  okText: { color: c.onSuccess },
}));
