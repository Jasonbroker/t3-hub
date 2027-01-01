import IconCheck from "@tabler/icons-react-native/IconCheck";
import IconX from "@tabler/icons-react-native/IconX";
import IconKeyboard from "@tabler/icons-react-native/IconKeyboard";
import IconMicrophone from "@tabler/icons-react-native/IconMicrophone";
import IconPlayerStop from "@tabler/icons-react-native/IconPlayerStop";
import IconVolume from "@tabler/icons-react-native/IconVolume";
import IconWaveSine from "@tabler/icons-react-native/IconWaveSine";
import {
  canConverse,
  conversationIntent,
  hubTurnEnded,
  hubEventKey,
  parseHubSpeech,
  proposeAnswer,
  type HubMachine,
  type HubProposal,
  type HubTask,
  type WorkbenchItem,
} from "@t3tools/client-runtime/hub";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, ScrollView, View } from "react-native";
import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { spokenFocus, type WorkbenchDetail } from "./spokenTurn";
import { Action, brief, palette as p, styles as s } from "./controls";
import { hubCopy as c } from "./zh-CN";
import { useHubVoice } from "./useHubVoice";
import { useWakePhrase } from "./useWakePhrase";
import { DeskHeader, TaskRail, TaskPicker, PanelFrame } from "./WorkbenchLayout";
import { FocusCard } from "./FocusCard";
import { SoundPanel } from "./SoundPanel";
import type { DeskOptions, Panel } from "./HubScreen";

export interface ConsoleProps {
  readonly demo: boolean;
  readonly active: boolean;
  readonly awake: boolean;
  readonly machines: readonly HubMachine[];
  readonly items: readonly WorkbenchItem[];
  readonly item?: WorkbenchItem;
  readonly detail?: WorkbenchDetail;
  readonly conversation: boolean;
  readonly startConversation: (item?: WorkbenchItem) => void;
  readonly endConversation: () => void;
  readonly initialListen: boolean;
  readonly lastMessage?: string;
  readonly rememberMessage: (text: string) => void;
  readonly onMessage: (task: HubTask, text: string) => Promise<"sent" | "stale" | "check" | "demo">;
  readonly waiting?: WorkbenchItem;
  readonly pinned: boolean;
  readonly autoRead: boolean;
  readonly panel: Panel;
  readonly options: DeskOptions;
  readonly changeOptions: (patch: Partial<DeskOptions>) => void;
  readonly show: (panel: Panel) => void;
  readonly step: (delta: 1 | -1, read?: boolean) => void;
  readonly choose: (item: WorkbenchItem | null) => void;
  readonly pin: () => void;
  readonly onLeave: () => void;
  readonly onExit: () => void;
  readonly onMode: (mode: "demo" | "live") => void;
  readonly onAdd: () => void;
  readonly onOpen?: (task: HubTask) => void;
  readonly onFollowUp?: (task: HubTask, text: string) => boolean;
  readonly onVoiceSettings: () => void;
  readonly onSubmit: (
    task: HubTask,
    proposal: HubProposal,
  ) => Promise<"sent" | "stale" | "check" | "demo">;
}

export function HubConsole(desk: ConsoleProps) {
  const { item, detail, demo, panel, show, options, conversation } = desk;
  const [layout, resize] = useState({ wide: false, compact: false, tall: false, large: false });
  const { wide, compact, tall, large } = layout;
  const [typed, setTyped] = useState("");
  const [notice, setNotice] = useState("");
  const [proposal, setProposal] = useState<HubProposal | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const attempted = useRef(false);
  const question = detail?.question ?? null;
  const canAnswer = !!(item && canConverse(item) && detail?.live && question && !done);
  const text = spokenFocus(desk);
  const sendingMessage = useRef(false);
  const canTalk = !!(
    item &&
    canConverse(item) &&
    detail?.ready &&
    (item.task.status !== "question" || canAnswer)
  );
  const voice = useHubVoice(
    (demo ? "demo" : "live") +
      (conversation ? "/conversation/" : "/board/") +
      (item ? hubEventKey(item.task) : "brief"),
    command,
    demo,
    desk.machines,
    options,
    conversation,
  );
  const busy = voice.isBusy || submitting;
  const recording = voice.phase === "recording";
  const free = desk.active && !busy && !voice.speaking && panel === null;
  const listeningForWake =
    free &&
    voice.isAvailable &&
    voice.useLocal &&
    options.wake &&
    (!conversation || canTalk) &&
    !desk.initialListen &&
    !desk.autoRead;
  useWakePhrase(
    listeningForWake,
    options.microphone,
    () => {
      desk.pin();
      setNotice("");
      voice.read(c.wakeAck, true);
    },
    () => {
      desk.changeOptions({ wake: false });
      setNotice(options.microphone ? c.micUnavailable : c.wakeFailed);
    },
  );
  const release = useEffectEvent(() => desk.onLeave());
  const autoAdvance = !conversation && free && !!desk.waiting && !proposal;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a manually selected item must not silence the other computer indefinitely
  useEffect(() => {
    if (!autoAdvance) return;
    const id = setTimeout(release, 10_000);
    return () => clearTimeout(id);
  }, [autoAdvance]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a later conversation in the room cannot confirm an abandoned answer
  useEffect(() => {
    if (!proposal || submitting) return;
    const lock = AppState.addEventListener("change", (state) => {
      if (state !== "active") setProposal(null);
    });
    const id = free
      ? setTimeout(() => {
          setProposal(null);
          setNotice(c.expired);
        }, 45_000)
      : undefined;
    return () => {
      lock.remove();
      clearTimeout(id);
    };
  }, [proposal, submitting, free]);
  const readOnce = useRef<"waiting" | "done" | null>(null);
  const startListening = useEffectEvent(() => {
    desk.pin();
    if (canAnswer) voice.read(text, true);
    else voice.listen();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only the user's explicit conversation start can open the microphone before any reply
  useEffect(() => {
    if (desk.initialListen && free && canTalk && voice.isAvailable) startListening();
  }, [desk.initialListen, free, canTalk, voice.isAvailable]);

  const ready =
    !item ||
    (!hubTurnEnded(item.task.status) && item.task.status !== "question") ||
    (detail?.ready && (!hubTurnEnded(item.task.status) || !!detail.reply));
  const listenAfter =
    canTalk && (conversation || (canAnswer && options.handsFree && voice.useLocal));
  const readEvent = useEffectEvent(() => {
    if (readOnce.current === "done" || !desk.autoRead || !free || desk.initialListen) return;
    // A slow projection isn't the answer. Keep the event pending for the real text.
    if (
      conversation &&
      !detail?.ready &&
      item &&
      (hubTurnEnded(item.task.status) || item.task.status === "question")
    ) {
      if (readOnce.current !== "waiting") voice.read(text);
      readOnce.current = "waiting";
      return;
    }
    readOnce.current = "done";
    if (canAnswer || desk.pinned) desk.pin();
    voice.read(
      text,
      listenAfter && voice.isAvailable,
      canAnswer || desk.pinned ? undefined : desk.onLeave,
    );
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- wait for the detail projection to catch up with the shell before reading this exact run
  useEffect(() => {
    if (!desk.autoRead || !free || desk.initialListen || readOnce.current === "done") return;
    if (readOnce.current === "waiting" && !detail?.ready) return;
    if (ready && (!listenAfter || voice.isAvailable)) {
      readEvent();
      return;
    }
    const id = setTimeout(readEvent, detail?.ready ? 2_500 : 12_000);
    return () => clearTimeout(id);
  }, [
    desk.autoRead,
    desk.initialListen,
    free,
    ready,
    detail?.ready,
    listenAfter,
    voice.isAvailable,
  ]);

  function say(message: string, wait = false) {
    setNotice(message);
    voice.read(message, wait);
  }
  function choose(next: HubProposal | null, listenAfter: boolean) {
    if (!next || !item || !canAnswer) {
      setProposal(null);
      say(c.invalidAnswer);
      return;
    }
    desk.pin();
    setProposal(next);
    const suffix = (demo ? c.demoScope : c.liveScope) + (listenAfter ? c.confirmPrompt : "");
    setNotice("");
    voice.read(
      item.machine.label +
        "，" +
        (item.task.project || item.task.title) +
        c.replyPrefix +
        next.label +
        "」" +
        suffix,
      listenAfter,
    );
  }
  async function confirm() {
    if (!item || !proposal || !canAnswer || attempted.current || submitting || !desk.active) return;
    attempted.current = true;
    setSubmitting(true);
    voice.cancel();
    const result = await desk.onSubmit(item.task, proposal).catch(() => "check" as const);
    setSubmitting(false);
    setProposal(null);
    setDone(true);
    if (result === "demo") return;
    say(result === "sent" ? c.sent : result === "check" ? c.uncertain : c.stale);
  }

  function endConversation() {
    voice.cancel();
    setNotice("");
    desk.endConversation();
  }

  async function converse(raw: string) {
    if (sendingMessage.current || !item || !desk.active) return;
    const intent = conversationIntent(raw, question);
    if (intent.kind === "end") {
      endConversation();
      return;
    }
    if (intent.kind === "cancel") {
      voice.cancel();
      setNotice(c.cancelled);
      return;
    }
    if (intent.kind === "repeat" || intent.kind === "brief") {
      voice.read(intent.kind === "brief" ? brief(desk.machines) : text, canTalk);
      return;
    }
    if (!canTalk) {
      setNotice(c.conversationUnavailable);
      return;
    }
    if (intent.kind !== "message" && intent.kind !== "answer") {
      say(question ? c.invalidAnswer : c.tryAgain, true);
      return;
    }
    sendingMessage.current = true;
    setSubmitting(true);
    setNotice(c.sending);
    voice.cancel();
    const phrase = intent.kind === "message" ? intent.text : intent.proposal.label;
    const result = await (
      intent.kind === "message"
        ? desk.onMessage(item.task, intent.text)
        : desk.onSubmit(item.task, intent.proposal)
    ).catch(() => "check" as const);
    sendingMessage.current = false;
    setSubmitting(false);
    if (result === "sent" || result === "demo") {
      if (intent.kind === "answer") setDone(true);
      desk.rememberMessage(phrase);
      setNotice(c.conversationAwaiting);
    } else {
      say(result === "check" ? c.uncertain : c.stale);
    }
  }

  function command(raw: string, spoken = true) {
    if (submitting || !raw.trim() || !desk.active) return;
    setTyped("");
    if (conversation && !proposal) {
      void converse(raw);
      return;
    }
    const intent = parseHubSpeech(raw);
    switch (intent.kind) {
      case "cancel":
        voice.cancel();
        setProposal(null);
        say(c.cancelled);
        return;
      case "repeat":
        voice.read(text, spoken && canAnswer);
        return;
      case "brief":
        voice.read(brief(desk.machines));
        return;
      case "confirm":
        if (proposal && canAnswer) void confirm();
        else say(c.noProposal);
        return;
      case "next":
      case "previous":
        if (spoken && desk.items.length <= 1) voice.read(text);
        else desk.step(intent.kind === "next" ? 1 : -1, spoken);
        return;
      case "open":
        if (item && desk.onOpen) desk.onOpen(item.task);
        else say(c.selectTask);
        return;
      case "answer":
      case "select":
        choose(question ? proposeAnswer(question, intent) : null, spoken);
        return;
      case "followUp":
        setProposal(null);
        if (demo) {
          say(c.demoDraft + intent.text + c.unsent);
          return;
        }
        if (item && desk.onOpen && desk.onFollowUp?.(item.task, intent.text))
          desk.onOpen(item.task);
        else say(c.selectWritable);
        return;
      case "unknown":
        setProposal(null);
        say(c.unknown);
    }
  }

  function panelFor(next: Panel) {
    voice.cancel();
    show(next);
  }
  const eligible = (next: WorkbenchItem) =>
    canConverse(next) &&
    !(next === item && next.task.status === "question" && detail?.ready && !canAnswer);
  function beginConversation(next?: WorkbenchItem) {
    voice.cancel();
    if (!next || !eligible(next)) {
      desk.startConversation();
      return;
    }
    if (next === item) desk.pin();
    void voice.authorizeConversation(() => desk.startConversation(next));
  }
  if (panel === "tasks" || panel === "chooseConversation")
    return (
      <TaskPicker
        items={panel === "chooseConversation" ? desk.items.filter(eligible) : desk.items}
        error={panel === "chooseConversation" ? voice.error : null}
        machines={desk.machines}
        conversation={panel === "chooseConversation"}
        choose={
          panel === "chooseConversation" ? (task) => task && beginConversation(task) : desk.choose
        }
        exit={() => show(null)}
      />
    );
  if (panel === "sound")
    return (
      <SoundPanel desk={desk} voice={voice} beginConversation={() => beginConversation(item)} />
    );
  if (panel === "keyboard") {
    const direct = conversation && !proposal;
    const apply = () => {
      show(null);
      command(typed, false);
    };
    return (
      <PanelFrame label={c.enterText} exit={() => show(null)}>
        <AppTextInput
          autoFocus
          accessibilityLabel={c.commandInput}
          placeholder={direct ? c.talkPlaceholder : c.inputExample}
          value={typed}
          onChangeText={setTyped}
          returnKeyType="done"
          onSubmitEditing={apply}
          style={{
            fontSize: 24,
            color: p.ink,
            backgroundColor: p.panel,
            borderColor: p.edge,
            minHeight: 70,
          }}
        />
        <Action
          primary
          icon={IconCheck}
          disabled={!typed.trim() || busy}
          label={direct ? c.sendDirect : c.recognize}
          onPress={apply}
        />
        <Text style={s.label}>
          {direct
            ? c.conversationHint
            : proposal
              ? c.sendHelp
              : canAnswer
                ? c.selectHelp
                : c.speakHint}
        </Text>
      </PanelFrame>
    );
  }
  const offer = !proposal && desk.items.some(eligible);
  const startDirect = !conversation && offer && !recording && !voice.isBusy && voice.isAvailable;
  const talkHint = !detail?.ready
    ? c.conversationLoading
    : !canTalk
      ? c.conversationUnavailable
      : recording
        ? canAnswer
          ? c.conversationQuestion
          : c.conversationListening
        : voice.speaking
          ? c.readAndListen
          : notice || c.conversationReady;
  const hint =
    voice.error ||
    (conversation && !proposal
      ? talkHint
      : recording
        ? proposal
          ? c.sendHelp
          : canAnswer
            ? c.selectHelp
            : c.speakHint
        : voice.speaking
          ? c.reading
          : notice ||
            (proposal
              ? c.confirmHelp
              : startDirect
                ? c.conversationDisclosure
                : compact && listeningForWake
                  ? c.wakeActive
                  : ""));
  const idle = !item || !canAnswer;
  const startInput = () => {
    if (recording) {
      voice.stop();
      return;
    }
    if (!voice.isAvailable) {
      panelFor("sound");
      return;
    }
    desk.pin();
    setNotice("");
    voice.listen();
  };
  const readItem = () => {
    setNotice("");
    if (voice.speaking) voice.stopSpeech();
    else voice.read(text, conversation && canTalk && !proposal);
  };
  const speakLabel = recording
    ? c.finish
    : voice.isBusy
      ? c.processing
      : !voice.isAvailable
        ? c.voiceOptions
        : proposal
          ? c.listen
          : canAnswer
            ? c.replyNow
            : c.listen;
  const pad = compact ? 14 : wide ? 30 : 24;
  return (
    <View
      style={{
        flex: 1,
        paddingHorizontal: pad,
        paddingTop: compact ? 8 : 14,
        paddingBottom: compact ? 12 : 20,
        gap: compact ? 10 : 16,
      }}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        const next = {
          wide: width >= 850 && width > height,
          compact: width < 520 || height < 490,
          tall: height >= 800,
          large: width >= 960 || height >= 960,
        };
        if (
          next.wide !== wide ||
          next.compact !== compact ||
          next.tall !== tall ||
          next.large !== large
        )
          resize(next);
      }}
    >
      <DeskHeader
        demo={demo}
        compact={compact}
        voiceStatus={
          conversation
            ? recording
              ? c.conversationMic
              : c.conversation
            : listeningForWake
              ? c.wakeActive
              : ""
        }
        readBrief={
          wide && item && !busy && (startDirect || conversation)
            ? () => voice.read(brief(desk.machines), conversation && canTalk && !proposal)
            : undefined
        }
        machines={desk.machines}
        muted={!options.announce}
        toggle={() => {
          voice.cancel();
          desk.changeOptions({ announce: !options.announce, handsFree: false });
        }}
        configure={() => panelFor("sound")}
        exit={desk.onExit}
      />
      <ScrollView
        style={s.grow}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingVertical: 4 }}
      >
        <View style={{ flexGrow: 1, flexDirection: wide ? "row" : "column", gap: wide ? 30 : 16 }}>
          <View style={{ flexGrow: 1, flexBasis: wide ? 0 : undefined, minWidth: 0 }}>
            <FocusCard
              desk={desk}
              question={question}
              compact={compact}
              large={large}
              canAnswer={canAnswer}
              proposal={proposal}
              disabled={busy}
              sending={submitting}
              pick={(index) =>
                choose(question ? proposeAnswer(question, { kind: "select", index }) : null, false)
              }
              submit={() => void confirm()}
              cancel={() => command(c.cancel)}
              onType={() => panelFor("keyboard")}
              onOpen={(task) => desk.onOpen?.(task)}
            />
          </View>
          <TaskRail
            machines={desk.machines}
            items={desk.items}
            current={item}
            wide={wide}
            tall={tall}
            choose={desk.choose}
            expand={() => panelFor("tasks")}
            waiting={desk.waiting}
            pinned={desk.pinned && !conversation && !proposal && !busy}
          />
        </View>
      </ScrollView>
      {hint ? (
        <Text
          accessibilityLiveRegion="polite"
          numberOfLines={2}
          style={[
            s.label,
            { textAlign: "center", color: voice.error ? p.warn : recording ? p.accent : p.mute },
          ]}
        >
          {hint}
        </Text>
      ) : null}
      <View style={[s.row, { gap: compact ? 8 : 14 }]}>
        <Action
          style={compact ? undefined : s.grow}
          iconOnly={compact}
          icon={voice.speaking ? IconPlayerStop : IconVolume}
          label={
            voice.speaking
              ? c.stopReading
              : item
                ? canAnswer
                  ? c.readQuestion
                  : c.readCurrent
                : c.readBrief
          }
          disabled={busy}
          onPress={readItem}
        />
        <Action
          primary
          style={{ flex: compact ? 1 : 1.35 }}
          icon={recording ? IconPlayerStop : IconMicrophone}
          label={
            startDirect
              ? item && eligible(item)
                ? c.conversation
                : c.chooseConversation
              : conversation && !recording && !voice.isBusy && !proposal
                ? c.continueSpeaking
                : speakLabel
          }
          onPress={() => {
            if (startDirect) beginConversation(item);
            else startInput();
          }}
          disabled={
            submitting || (conversation && !canTalk && !recording) || (voice.isBusy && !recording)
          }
        />
        {conversation ? (
          <Action
            iconOnly={compact}
            style={compact ? undefined : s.grow}
            label={c.endConversation}
            icon={IconX}
            tone={p.error}
            onPress={endConversation}
          />
        ) : item || startDirect ? (
          <Action
            iconOnly={compact}
            style={compact ? undefined : s.grow}
            label={
              startDirect && idle
                ? c.voiceCommands
                : idle || proposal || !voice.isAvailable
                  ? c.readBrief
                  : c.interactive
            }
            icon={IconWaveSine}
            disabled={busy}
            onPress={() => {
              setNotice("");
              if (startDirect && idle) startInput();
              else if (idle || proposal || !voice.isAvailable) voice.read(brief(desk.machines));
              else {
                desk.pin();
                voice.read(text, true);
              }
            }}
          />
        ) : null}
        <Action
          iconOnly
          icon={IconKeyboard}
          label={c.enterText}
          disabled={busy}
          onPress={() => panelFor("keyboard")}
        />
      </View>
    </View>
  );
}
