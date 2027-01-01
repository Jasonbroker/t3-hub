import IconDeviceDesktop from "@tabler/icons-react-native/IconDeviceDesktop";
import { lazy, Suspense, useState } from "react";
import { Keyboard, Pressable } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { hubCopy } from "./zh-CN";

const Screen = lazy(() => import("./HubScreen"));

export function WorkbenchEntry({ compact = false }: { readonly compact?: boolean }) {
  const [mode, setMode] = useState<"closed" | "demo" | "live">("closed");
  const { colors } = useControlTheme();
  const tint = colors["--color-header-foreground"];
  const enter = (next: "demo" | "live") => {
    Keyboard.dismiss();
    setMode(next);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={hubCopy.board}
        accessibilityHint={hubCopy.entryHint}
        onPress={() => enter("live")}
        onLongPress={() => enter("demo")}
        style={({ pressed }) => ({
          minWidth: 48,
          minHeight: compact ? 48 : 54,
          paddingHorizontal: compact ? 6 : 20,
          borderRadius: 28,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: 8,
          opacity: pressed ? 0.63 : 1,
          backgroundColor: compact ? "transparent" : colors["--color-primary"],
        })}
      >
        <IconDeviceDesktop
          color={compact ? tint : colors["--color-primary-foreground"]}
          size={compact ? 23 : 24}
          strokeWidth={1.9}
        />
        {!compact ? (
          <AppText className="text-primary-foreground" style={{ fontSize: 18, fontWeight: "600" }}>
            {hubCopy.board}
          </AppText>
        ) : null}
      </Pressable>
      {mode !== "closed" ? (
        <Suspense fallback={null}>
          <Screen demo={mode === "demo"} onMode={enter} onExit={() => setMode("closed")} />
        </Suspense>
      ) : null}
    </>
  );
}
