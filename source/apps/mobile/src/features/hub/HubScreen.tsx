import { useNavigation } from "@react-navigation/native";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Modal, StatusBar, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import {
  canConverse,
  conversationTarget,
  hubEventKey,
  nextHubQueue,
  workbenchFocus,
  workbenchItems,
  type HubMachine,
  type HubProposal,
  type HubTask,
  type WorkbenchItem,
} from "@t3tools/client-runtime/hub";

import { uuidv4 } from "../../lib/uuid";
import { useThreadListOnScreen } from "../../state/threads";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { openSettings } from "../settings/settings-navigation";
import { HubConsole, type ConsoleProps } from "./HubConsole";
import { demoDetail, demoMachines, type DemoReplies } from "./demo";
import {
  answerHubQuestion,
  sendConversationTurn,
  stageHubFollowUp,
  useHubDetail,
  useHubMachines,
} from "./live";
import { palette } from "./controls";

type ModeProps = {
  readonly demo: boolean;
  readonly onMode: (mode: "live" | "demo") => void;
  readonly onExit: () => void;
};
export type Panel = "tasks" | "sound" | "keyboard" | "chooseConversation" | null;
export type DeskOptions = {
  readonly announce: boolean;
  readonly handsFree: boolean;
  readonly wake: boolean;
  readonly microphone: number;
  readonly useHostVoice: boolean;
};
type SessionProps = ModeProps & {
  readonly panel: Panel;
  readonly show: (panel: Panel) => void;
  readonly active: boolean;
  readonly awake: boolean;
};

function observeActivity(change: () => void) {
  const listener = AppState.addEventListener("change", change);
  return () => listener.remove();
}
const foreground = () => AppState.currentState === "active";

function useDeskAwake(active: boolean) {
  const [awake, setAwake] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- acquire a unique window lease only for this visible workbench and release even after a late native acknowledgement
  useEffect(() => {
    if (!active) return;
    const tag = "workbench-" + uuidv4();
    let stopped = false;
    const activation = activateKeepAwakeAsync(tag);
    void activation
      .then(() => {
        if (!stopped) setAwake(true);
      })
      .catch(() => {
        if (!stopped) setAwake(false);
      });
    return () => {
      stopped = true;
      setAwake(false);
      void activation.then(() => deactivateKeepAwake(tag)).catch(() => {});
    };
  }, [active]);
  return active && awake;
}

function LiveFocus(props: ConsoleProps & { readonly item: WorkbenchItem }) {
  const detail = useHubDetail(props.item.task);
  return <HubConsole key={detail.question?.revision ?? "status"} {...props} detail={detail} />;
}

type BoardProps = SessionProps & {
  readonly machines: readonly HubMachine[];
  readonly onMessage: ConsoleProps["onMessage"];
  readonly onSubmit: (
    task: HubTask,
    proposal: HubProposal,
  ) => Promise<"sent" | "stale" | "check" | "demo">;
  readonly sample?: string | null;
  readonly sampleReplies?: DemoReplies;
};

type Conversation = {
  readonly thread: string;
  readonly startAt: string | null;
  readonly lastMessage?: string;
};

function Board(props: BoardProps) {
  const { machines, active, panel, demo, onExit, show } = props;
  const navigation = useNavigation();
  const select = useSelectWorkspaceDetail();
  const [selected, setSelected] = useState<string | null>(null);
  const [requestedRead, setRequestedRead] = useState<string | null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [options, setOptions] = useState<DeskOptions>({
    announce: true,
    handsFree: false,
    wake: false,
    microphone: 0,
    useHostVoice: false,
  });
  const [queue, setQueue] = useState<readonly string[]>([]);
  const previous = useRef<readonly HubMachine[] | null>(null);
  const items = workbenchItems(machines);
  const notify = active && options.announce;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the first live snapshot after returning or unmuting is a baseline, never a backlog to speak
  useEffect(() => {
    const baseline = previous.current;
    previous.current = notify ? machines : null;
    if (notify && baseline) setQueue((current) => nextHubQueue(current, baseline, machines));
    else setQueue((current) => (current.length ? [] : current));
  }, [machines, notify]);

  const target = active ? conversationTarget(items, conversation?.thread ?? null) : undefined;
  // Dropping a disconnected target also disarms the microphone on reconnect.
  if (conversation && !target) setConversation(null);
  const normal = workbenchFocus(items, selected, notify ? queue : []);
  const focus = target ?? normal.focus;
  const manual = target ?? normal.manual;
  const incoming = normal.incoming;
  const key = focus ? hubEventKey(focus.task) : "brief";
  const choose = (item: WorkbenchItem | null, read = false) => {
    setConversation(null);
    const event = item ? hubEventKey(item.task) : null;
    setSelected(event);
    setRequestedRead(read ? event : null);
    setQueue((prev) => prev.filter((id) => id !== event && id !== key));
    show(null);
  };
  const startConversation = (item?: WorkbenchItem) => {
    if (!active) return;
    if (!item || !canConverse(item)) {
      show("chooseConversation");
      return;
    }
    const event = hubEventKey(item.task);
    setConversation({ thread: item.task.key, startAt: event });
    setOptions((current) => ({ ...current, announce: true }));
    setSelected(event);
    setRequestedRead(null);
    setQueue((prev) => prev.filter((id) => id !== event));
    show(null);
  };
  const step = (delta: 1 | -1, read = false) => {
    const i = focus ? items.indexOf(focus) : delta === 1 ? -1 : 0;
    if (items.length) choose(items[(i + delta + items.length) % items.length] ?? null, read);
  };

  const common: ConsoleProps = {
    ...props,
    items,
    item: focus,
    options,
    changeOptions: (patch) => {
      if (patch.announce === false || patch.useHostVoice !== undefined) setConversation(null);
      setOptions((current) => ({ ...current, ...patch }));
    },
    conversation: !!target,
    startConversation,
    initialListen: !!target && conversation?.startAt === key,
    lastMessage: target ? conversation?.lastMessage : undefined,
    rememberMessage: (text) =>
      setConversation((current) =>
        current && current.thread === target?.task.key
          ? { ...current, lastMessage: text }
          : current,
      ),
    endConversation: () => {
      setConversation(null);
      setSelected(focus ? key : null);
      setQueue((prev) => prev.filter((id) => id !== key));
    },
    autoRead:
      active &&
      panel === null &&
      (target ? queue.includes(key) : manual ? requestedRead === key : !!incoming && notify),
    pinned: !!manual,
    waiting: manual && incoming && manual !== incoming ? incoming : undefined,
    pin: () => {
      if (!focus) return;
      setConversation((current) => (current?.startAt ? { ...current, startAt: null } : current));
      setSelected(key);
      setRequestedRead(null);
      setQueue((prev) => (prev.includes(key) ? prev.filter((id) => id !== key) : prev));
    },
    step,
    choose,
    onLeave: () => choose(null),
    onOpen: demo
      ? undefined
      : (task) => {
          onExit();
          select({
            name: "Thread",
            params: { environmentId: task.environmentId, threadId: task.threadId },
          });
        },
    onFollowUp: demo ? undefined : stageHubFollowUp,
    onVoiceSettings: () => {
      onExit();
      openSettings(navigation, "SettingsVoice");
    },
    onAdd: () => {
      onExit();
      openSettings(navigation, "SettingsEnvironmentNew");
    },
  };
  const owner = (target ? "conversation/" : "board/") + key;
  return focus && !demo ? (
    <LiveFocus key={owner} {...common} item={focus} />
  ) : (
    <HubConsole
      key={owner}
      {...common}
      detail={
        focus
          ? demoDetail(
              focus.task,
              props.sample ?? null,
              props.sampleReplies?.[focus.task.key]?.text,
            )
          : undefined
      }
    />
  );
}

function Demo(props: SessionProps) {
  const [answer, setAnswer] = useState<string | null>(null);
  const [replies, setReplies] = useState<DemoReplies>({});
  return (
    <Board
      {...props}
      sample={answer}
      sampleReplies={replies}
      machines={demoMachines(answer, replies)}
      onMessage={async (task, text) => {
        setReplies((prior) => ({
          ...prior,
          [task.key]: { turn: (prior[task.key]?.turn ?? 0) + 1, text },
        }));
        return "demo";
      }}
      onSubmit={async (_task, proposal) => {
        setAnswer(proposal.label);
        return "demo";
      }}
    />
  );
}

function Live(props: SessionProps) {
  useThreadListOnScreen(props.active);
  const machines = useHubMachines();
  return (
    <Board
      {...props}
      machines={machines}
      onSubmit={answerHubQuestion}
      onMessage={sendConversationTurn}
    />
  );
}

function Surface(props: SessionProps) {
  const { top, bottom, left, right } = useSafeAreaInsets();
  return (
    <View
      accessibilityViewIsModal
      style={{
        flex: 1,
        backgroundColor: palette.canvas,
        paddingTop: top,
        paddingBottom: bottom,
        paddingLeft: left,
        paddingRight: right,
      }}
    >
      {props.demo ? <Demo {...props} /> : <Live {...props} />}
    </View>
  );
}

export default function HubScreen(props: ModeProps) {
  const [panel, show] = useState<Panel>(null);
  const active = useSyncExternalStore(observeActivity, foreground);
  const awake = useDeskAwake(active);
  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={() => (panel ? show(null) : props.onExit())}
    >
      <StatusBar hidden />
      <SafeAreaProvider style={{ flex: 1, backgroundColor: palette.canvas }}>
        <Surface
          {...props}
          active={active}
          awake={awake}
          panel={panel}
          show={show}
          onMode={(mode) => {
            show(null);
            props.onMode(mode);
          }}
        />
      </SafeAreaProvider>
    </Modal>
  );
}
