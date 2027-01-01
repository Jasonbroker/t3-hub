import IconArrowUpRight from "@tabler/icons-react-native/IconArrowUpRight";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import IconKeyboard from "@tabler/icons-react-native/IconKeyboard";
import IconX from "@tabler/icons-react-native/IconX";
import {
  hubTurnEnded,
  type HubProposal,
  type HubQuestion,
  type HubTask,
} from "@t3tools/client-runtime/hub";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Action, Indicator, labels, palette as p, styles as s, taskColor } from "./controls";
import type { ConsoleProps } from "./HubConsole";
import { Horizon } from "./Horizon";
import { hubCopy as c } from "./zh-CN";

type CardProps = {
  readonly desk: ConsoleProps;
  readonly question: HubQuestion | null;
  readonly compact: boolean;
  readonly large: boolean;
  readonly pick: (index: number) => void;
  readonly submit: () => void;
  readonly cancel: () => void;
  readonly canAnswer: boolean;
  readonly proposal: HubProposal | null;
  readonly sending: boolean;
  readonly disabled: boolean;
  readonly onOpen: (task: HubTask) => void;
  readonly onType: () => void;
};

function QuestionActions(props: CardProps) {
  const { question, compact, proposal, desk, canAnswer } = props;
  if (!question || !canAnswer) return null;
  if (proposal)
    return (
      <View style={{ gap: 14 }}>
        <Text
          style={[
            s.headline,
            { fontSize: compact ? 23 : 29, lineHeight: compact ? 33 : 41, color: p.accent },
          ]}
        >
          {proposal.label}
        </Text>
        <View style={s.wrap}>
          <Action
            primary
            icon={IconCheck}
            label={props.sending ? c.sending : desk.demo ? c.confirmDemo : c.confirmSend}
            disabled={props.disabled}
            onPress={props.submit}
          />
          <Action icon={IconX} label={c.cancel} disabled={props.sending} onPress={props.cancel} />
        </View>
      </View>
    );
  const options = question.question.options;
  const inline =
    !compact && options.length === 2 && options.every((option) => option.label.length <= 9);
  return (
    <View style={{ flexDirection: inline ? "row" : "column", gap: 12 }}>
      {options.map((option, index) => (
        <Pressable
          key={JSON.stringify([option.value, option.label, index])}
          accessibilityRole="button"
          accessibilityLabel={String(index + 1) + "，" + option.label}
          accessibilityHint={option.description || undefined}
          disabled={props.disabled}
          onPress={() => props.pick(index)}
          style={({ pressed }) => [
            s.row,
            {
              minHeight: compact ? 60 : 74,
              borderColor: "#48605E",
              borderWidth: 1,
              paddingVertical: 10,
              paddingHorizontal: compact ? 12 : 16,
              borderRadius: 19,
              backgroundColor: pressed ? p.tint : "#25353B",
              flex: inline ? 1 : undefined,
              opacity: props.disabled ? 0.6 : 1,
            },
          ]}
        >
          <View
            style={{
              borderRadius: 11,
              backgroundColor: "#34504E",
              width: 38,
              height: 38,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontWeight: "700", fontSize: 22, color: p.accent }}>{index + 1}</Text>
          </View>
          <Text
            style={[
              s.grow,
              {
                color: p.ink,
                fontWeight: "600",
                fontSize: compact ? 21 : 24,
                lineHeight: compact ? 30 : 34,
              },
            ]}
          >
            {option.label}
          </Text>
        </Pressable>
      ))}
      {question.question.allowCustomAnswer !== false && !options.length ? (
        <Action
          icon={IconKeyboard}
          label={c.enterText}
          disabled={props.disabled}
          onPress={props.onType}
        />
      ) : null}
    </View>
  );
}

export function FocusCard(props: CardProps) {
  const { desk, question, proposal, compact, large } = props;
  const { item, detail, machines } = desk;
  const task = item?.task;
  const live = machines.some((m) => m.state === "live");
  const syncing = machines.some((m) => m.state === "syncing");
  const blocked =
    task?.status === "approval" ||
    task?.status === "attention" ||
    (task?.status === "question" && detail?.ready && !question);
  const pending =
    !!task && (task.status === "question" || hubTurnEnded(task.status)) && !detail?.ready;
  const color = proposal ? p.accent : task ? taskColor(task.status) : live ? p.accent : p.mute;
  const status = proposal
    ? c.waitingForYou
    : task
      ? labels[task.status]
      : live
        ? c.title
        : syncing
          ? c.syncing
          : c.offline;
  const empty = live
    ? c.allQuiet
    : syncing
      ? c.checkingConnections
      : machines.length
        ? c.disconnected
        : c.unpaired;
  const title = proposal
    ? question?.question.question
    : question?.question.question || (task ? task.title || c.unnamed : empty);
  const font = proposal ? 24 : compact ? 30 : large ? 48 : 40;
  const instruction = blocked
    ? c.onlyOpen
    : pending
      ? c.detailPending
      : task && (task.readOnly || !item?.machine.canOperate)
        ? c.readOnly
        : !task && live
          ? desk.options.announce
            ? c.activeHint
            : c.quietHint
          : null;
  const reply = detail?.reply;
  const sent = desk.conversation && !blocked && !question ? desk.lastMessage : undefined;
  const showArtwork = !question && !blocked && !reply && !sent;
  return (
    <View
      style={{
        overflow: "hidden",
        flexGrow: 1,
        borderWidth: 1,
        borderColor: p.edge,
        borderRadius: compact ? 24 : 32,
        backgroundColor: p.panel,
        padding: compact ? 20 : large ? 34 : 28,
        gap: compact ? 16 : 22,
        justifyContent: "space-between",
        minHeight: compact ? 270 : large ? 380 : 330,
      }}
    >
      {showArtwork ? <Horizon color={color} /> : null}
      <View style={[s.row, { flexWrap: "wrap" }]}>
        <Indicator color={color} />
        <Text style={{ color, fontSize: compact ? 18 : 21, lineHeight: 29, fontWeight: "700" }}>
          {status}
        </Text>
        {item ? (
          <Text
            style={[s.label, s.grow, { textAlign: "right", fontSize: compact ? 15 : 18 }]}
            numberOfLines={1}
          >
            {[item.machine.label, question && desk.conversation ? task?.title : task?.project]
              .filter(Boolean)
              .join("  ·  ")}
          </Text>
        ) : null}
      </View>
      <View style={{ gap: 14, justifyContent: "center", flexGrow: 1 }}>
        <Text
          accessibilityRole="header"
          style={{
            color: p.ink,
            fontSize: font,
            lineHeight: Math.ceil(font * 1.32),
            fontWeight: "700",
            letterSpacing: -0.85,
          }}
          numberOfLines={question ? undefined : 3}
          adjustsFontSizeToFit={!question}
          minimumFontScale={0.73}
        >
          {title}
        </Text>
        {sent ? (
          <Text
            numberOfLines={reply ? 1 : 2}
            style={{ color: p.accent, fontSize: compact ? 18 : 21, lineHeight: compact ? 26 : 30 }}
          >
            {c.lastSaid + sent}
          </Text>
        ) : null}
        {reply ? (
          <Text
            numberOfLines={4}
            style={{ color: "#D2DEEB", fontSize: compact ? 21 : 24, lineHeight: compact ? 31 : 36 }}
          >
            {reply}
          </Text>
        ) : null}
        {instruction ? (
          <Text style={[s.label, { fontSize: compact ? 17 : 20, lineHeight: 29 }]}>
            {instruction}
          </Text>
        ) : null}
      </View>
      <QuestionActions {...props} />
      {!machines.length ? (
        <Action label={c.connectFirst} primary onPress={desk.onAdd} />
      ) : (
        <View style={[s.row, { minHeight: 48, justifyContent: "space-between" }]}>
          {task && desk.onOpen ? (
            <Pressable
              accessibilityRole="button"
              style={[s.row, { minHeight: 48, gap: 6 }]}
              onPress={() => props.onOpen(task)}
              disabled={props.sending}
            >
              <Text style={[s.label, { color: blocked ? p.accent : p.ink }]}>{c.openFull}</Text>
              <IconArrowUpRight size={21} color={blocked ? p.accent : p.ink} />
            </Pressable>
          ) : (
            <Text style={[s.sub, s.grow]} numberOfLines={1}>
              {desk.demo ? c.demoNote : c.overline}
            </Text>
          )}
          {desk.items.length > 1 && !proposal ? (
            <Pressable
              accessibilityRole="button"
              style={[s.row, { minHeight: 48, gap: 2 }]}
              onPress={() => desk.step(1)}
            >
              <Text style={[s.label, { color: p.ink }]}>{c.next}</Text>
              <IconChevronRight size={22} color={p.ink} />
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}
