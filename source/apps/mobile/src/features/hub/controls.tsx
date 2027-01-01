import type { Icon } from "@tabler/icons-react-native";
import type { HubMachine, HubStatus } from "@t3tools/client-runtime/hub";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { hubCopy as c } from "./zh-CN";

export const palette = {
  canvas: "#0B1017",
  panel: "#151D27",
  edge: "#2A3541",
  tint: "#20312F",
  ink: "#F4F7FA",
  mute: "#ABBBCC",
  dim: "#8B9BAD",
  accent: "#90F1CF",
  darkInk: "#0C2925",
  warn: "#FFD085",
  error: "#FF9A92",
  blue: "#93BAFF",
  soft: "#222E3B",
  purple: "#BEB5FF",
} as const;

export const labels: Record<HubStatus, string> = {
  question: c.question,
  approval: c.approval,
  attention: c.attention,
  working: c.working,
  completed: c.completed,
  failed: c.failed,
  interrupted: c.interrupted,
  cancelled: c.taskCancelled,
  rolled_back: c.rolledBack,
  idle: c.idle,
};

export function taskColor(status: HubStatus) {
  switch (status) {
    case "question":
    case "approval":
    case "attention":
      return palette.warn;
    case "failed":
    case "interrupted":
      return palette.error;
    case "working":
      return palette.blue;
    case "completed":
      return palette.accent;
    default:
      return palette.mute;
  }
}

export function brief(machines: readonly HubMachine[]) {
  if (!machines.length) return c.unpaired;
  return machines
    .map((m) => {
      if (m.state !== "live")
        return m.label + (m.state === "offline" ? c.offlineSummary : c.syncingSummary);
      return m.label + "，" + m.pending + c.pendingSuffix + m.working + c.workingSuffix;
    })
    .join("");
}

export function Action(props: {
  readonly label: string;
  readonly onPress: () => void;
  readonly icon?: Icon;
  readonly iconOnly?: boolean;
  readonly primary?: boolean;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly small?: boolean;
  readonly style?: ViewStyle;
  readonly tone?: string;
}) {
  const IconView = props.icon;
  const color = props.primary
    ? palette.darkInk
    : (props.tone ?? (props.active ? palette.accent : palette.ink));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      accessibilityState={{ disabled: !!props.disabled }}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.action,
        {
          minHeight: props.small ? 50 : 68,
          minWidth: props.small ? 50 : 62,
          paddingHorizontal: props.iconOnly ? 0 : props.small ? 14 : 20,
          backgroundColor: props.primary
            ? palette.accent
            : props.active
              ? palette.tint
              : palette.soft,
          opacity: props.disabled ? 0.45 : pressed ? 0.7 : 1,
        },
        props.style,
      ]}
    >
      {IconView ? <IconView size={props.small ? 24 : 29} strokeWidth={2.05} color={color} /> : null}
      {!props.iconOnly ? (
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.77}
          style={{ color, fontSize: props.small ? 17 : 22, fontWeight: "700", flexShrink: 1 }}
        >
          {props.label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function Indicator({ color }: { readonly color: string }) {
  return <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: color }} />;
}

export const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1, minWidth: 0 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  label: { fontSize: 18, lineHeight: 26, color: palette.mute, fontWeight: "500" },
  sub: { fontSize: 16, lineHeight: 23, color: palette.mute },
  headline: { fontSize: 23, lineHeight: 32, color: palette.ink, fontWeight: "700" },
  action: {
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  separator: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.edge },
});
