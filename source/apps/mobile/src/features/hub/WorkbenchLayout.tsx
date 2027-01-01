import IconX from "@tabler/icons-react-native/IconX";
import IconBell from "@tabler/icons-react-native/IconBell";
import IconBellOff from "@tabler/icons-react-native/IconBellOff";
import IconAdjustmentsHorizontal from "@tabler/icons-react-native/IconAdjustmentsHorizontal";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import IconDeviceDesktop from "@tabler/icons-react-native/IconDeviceDesktop";
import IconPlayerSkipForward from "@tabler/icons-react-native/IconPlayerSkipForward";
import IconMicrophone from "@tabler/icons-react-native/IconMicrophone";
import IconWaveSine from "@tabler/icons-react-native/IconWaveSine";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { HubMachine, WorkbenchItem } from "@t3tools/client-runtime/hub";
import { AppText as Text } from "../../components/ui/AppText";
import { Action, Indicator, labels, palette as p, styles as s, taskColor } from "./controls";
import { hubCopy as c } from "./zh-CN";

function Clock() {
  const [now, setTime] = useState(() => new Date());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- update on minute boundaries without running a per-frame timer
  useEffect(() => {
    const tick = setTimeout(() => setTime(new Date()), 60_000 - (now.getTime() % 60_000));
    return () => clearTimeout(tick);
  }, [now]);
  return (
    <Text
      style={{
        color: p.ink,
        fontWeight: "600",
        fontSize: 36,
        letterSpacing: -1,
        fontVariant: ["tabular-nums"],
      }}
    >
      {String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0")}
    </Text>
  );
}

export function DeskHeader(props: {
  readonly machines: readonly HubMachine[];
  readonly compact: boolean;
  readonly demo: boolean;
  readonly muted: boolean;
  readonly voiceStatus: string;
  readonly readBrief?: () => void;
  readonly toggle: () => void;
  readonly configure: () => void;
  readonly exit: () => void;
}) {
  const live = props.machines.filter((m) => m.state === "live").length;
  return (
    <View style={[s.row, { gap: props.compact ? 6 : 14 }]}>
      {!props.compact ? <Clock /> : null}
      <View style={[s.grow, { gap: 1 }]}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={{ color: p.ink, fontSize: props.compact ? 14 : 17, fontWeight: "600" }}
        >
          {c.overline}
        </Text>
        <View style={[s.row, { gap: 7 }]}>
          <Indicator color={props.demo ? p.warn : live > 0 ? p.accent : p.dim} />
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color: props.demo ? p.warn : p.mute,
              fontSize: props.compact ? 14 : 16,
            }}
          >
            {props.demo
              ? c.demoBadge
              : live + "/" + props.machines.length + (props.compact ? "" : c.onlineCount)}
          </Text>
        </View>
      </View>
      {props.voiceStatus && !props.compact ? (
        <View style={[s.row, { flexShrink: 1, gap: 6 }]}>
          <IconMicrophone color={p.accent} size={23} />
          <Text style={[s.label, { flexShrink: 1, color: p.accent }]} numberOfLines={1}>
            {props.voiceStatus}
          </Text>
        </View>
      ) : null}
      {props.readBrief && !props.compact ? (
        <Action small icon={IconWaveSine} label={c.readBrief} onPress={props.readBrief} />
      ) : null}
      <Action
        small
        icon={props.muted ? IconBellOff : IconBell}
        iconOnly
        label={props.muted ? c.soundOn : c.soundOff}
        active={!props.muted}
        onPress={props.toggle}
      />
      <Action
        small
        iconOnly
        label={c.controls}
        icon={IconAdjustmentsHorizontal}
        onPress={props.configure}
      />
      <Action small iconOnly label={c.exit} icon={IconX} onPress={props.exit} />
    </View>
  );
}

function Count(props: { readonly count: number; readonly title: string; readonly color: string }) {
  return (
    <View style={[s.row, s.grow, { alignItems: "baseline", gap: 8 }]}>
      <Text
        style={{
          fontSize: 39,
          fontWeight: "700",
          color: props.count ? props.color : p.mute,
          fontVariant: ["tabular-nums"],
        }}
      >
        {props.count}
      </Text>
      <Text numberOfLines={1} style={[s.sub, { fontSize: 17 }]}>
        {props.title}
      </Text>
    </View>
  );
}

export function TaskRow({
  item,
  open,
}: {
  readonly item: WorkbenchItem;
  readonly open: () => void;
}) {
  const { task, machine } = item;
  const color = taskColor(task.status);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={open}
      style={({ pressed }) => [
        s.row,
        s.separator,
        { paddingVertical: 13, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      <View style={[s.grow, { gap: 5 }]}>
        <View style={[s.row, { gap: 8 }]}>
          <Indicator color={color} />
          <Text style={{ color, fontSize: 16, fontWeight: "600" }}>{labels[task.status]}</Text>
          <Text style={[s.sub, s.grow]} numberOfLines={1}>
            {[machine.label, task.project].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Text
          style={{ color: p.ink, fontSize: 20, lineHeight: 28, fontWeight: "600" }}
          numberOfLines={1}
        >
          {task.title || c.unnamed}
        </Text>
      </View>
      <IconChevronRight size={22} color={p.dim} />
    </Pressable>
  );
}

export function TaskRail(props: {
  readonly machines: readonly HubMachine[];
  readonly items: readonly WorkbenchItem[];
  readonly current?: WorkbenchItem;
  readonly choose: (item: WorkbenchItem | null) => void;
  readonly expand: () => void;
  readonly wide: boolean;
  readonly tall: boolean;
  readonly waiting?: WorkbenchItem;
  readonly pinned: boolean;
}) {
  const others = props.items.filter((row) => row !== props.current);
  const pending = props.machines.reduce(
    (count, m) => (m.state === "live" ? count + m.pending : count),
    0,
  );
  const working = props.machines.reduce(
    (count, m) => (m.state === "live" ? count + m.working : count),
    0,
  );
  return (
    <View style={{ flexBasis: props.wide ? "33%" : undefined, gap: 6, justifyContent: "center" }}>
      <View style={[s.row, { gap: 10, paddingBottom: 5 }]}>
        <Count count={pending} title={c.pending} color={p.warn} />
        <View style={{ height: 30, width: 1, backgroundColor: p.edge, marginRight: 6 }} />
        <Count count={working} title={c.working} color={p.blue} />
      </View>
      <View style={[s.row, s.separator, { justifyContent: "space-between", minHeight: 52 }]}>
        {props.pinned && !props.waiting ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => props.choose(null)}
            style={[s.row, { minHeight: 48 }]}
          >
            <Text style={[s.label, { color: p.accent }]}>{c.resume}</Text>
          </Pressable>
        ) : (
          <Text style={[s.label, { fontWeight: "600" }]}>
            {props.current ? c.activity : c.latest}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={props.expand}
          style={[s.row, { minHeight: 48, gap: 4 }]}
        >
          <Text style={[s.label, { color: p.accent }]}>{c.more}</Text>
          <IconChevronRight size={19} color={p.accent} />
        </Pressable>
      </View>
      {props.waiting ? (
        <Action
          small
          icon={IconPlayerSkipForward}
          label={c.nextAlert}
          active
          onPress={() => props.choose(null)}
        />
      ) : null}
      {!others.length ? (
        <View style={{ gap: 12, paddingVertical: 15 }}>
          {props.machines.slice(0, 2).map((m) => (
            <View key={m.environmentId} style={s.row}>
              <IconDeviceDesktop size={23} color={m.state === "live" ? p.accent : p.mute} />
              <Text style={[s.label, s.grow]} numberOfLines={1}>
                {m.label}
              </Text>
              <Text style={s.sub}>
                {m.state === "live"
                  ? m.canOperate
                    ? c.online
                    : c.viewOnly
                  : m.state === "syncing"
                    ? c.syncing
                    : c.offline}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <View>
          {others.slice(0, props.tall ? 3 : 2).map((item) => (
            <TaskRow key={item.task.key} item={item} open={() => props.choose(item)} />
          ))}
        </View>
      )}
    </View>
  );
}

export function PanelFrame(props: {
  readonly label: string;
  readonly wide?: boolean;
  readonly exit: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <View
      style={{ flex: 1, backgroundColor: p.canvas, paddingHorizontal: 22, paddingVertical: 12 }}
    >
      <View style={[s.row, { paddingBottom: 10, justifyContent: "space-between" }]}>
        <Text accessibilityRole="header" style={[s.headline, { fontSize: 27 }]}>
          {props.label}
        </Text>
        <Action icon={IconX} iconOnly small label={c.back} onPress={props.exit} />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          width: "100%",
          maxWidth: props.wide ? 1100 : 880,
          alignSelf: "center",
          gap: 16,
          paddingBottom: 28,
        }}
      >
        {props.children}
      </ScrollView>
    </View>
  );
}

export function TaskPicker(props: {
  readonly conversation: boolean;
  readonly error: string | null;
  readonly items: readonly WorkbenchItem[];
  readonly machines: readonly HubMachine[];
  readonly choose: (item: WorkbenchItem | null) => void;
  readonly exit: () => void;
}) {
  const [filter, setFilter] = useState<string | null>(null);
  const [limit, setLimit] = useState(24);
  const rows = props.items.filter((row) => !filter || row.machine.environmentId === filter);
  return (
    <PanelFrame label={props.conversation ? c.chooseConversation : c.more} exit={props.exit}>
      {props.conversation ? <Text style={s.label}>{c.selectAndTalk}</Text> : null}
      {props.error ? <Text style={[s.label, { color: p.warn }]}>{props.error}</Text> : null}
      <View style={s.wrap}>
        <Action small label={c.allHosts} active={!filter} onPress={() => setFilter(null)} />
        {props.machines.map((m) => (
          <Action
            key={m.environmentId}
            small
            label={
              m.label +
              " · " +
              (m.state !== "live"
                ? m.state === "offline"
                  ? c.offline
                  : c.syncing
                : m.canOperate
                  ? c.online
                  : c.viewOnly)
            }
            active={filter === m.environmentId}
            onPress={() => setFilter(m.environmentId)}
          />
        ))}
      </View>
      <View>
        {rows.slice(0, limit).map((item) => (
          <TaskRow key={item.task.key} item={item} open={() => props.choose(item)} />
        ))}
      </View>
      {!rows.length ? <Text style={s.label}>{c.empty}</Text> : null}
      {rows.length > limit ? (
        <Action small label={c.showMore} onPress={() => setLimit(limit + 24)} />
      ) : null}
    </PanelFrame>
  );
}
