import {
  EnvironmentId,
  MessageId,
  PlanId,
  RunId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import { presentThreadShell } from "../state/models.ts";
import {
  v2MessageRow,
  v2Now,
  v2Project,
  v2Projection,
  v2ThreadShell,
} from "../state/orchestrationV2TestFixtures.ts";
import type { ThreadPendingUserInput } from "../state/threadRequests.ts";
import {
  buildHubBoard,
  hubChanges,
  hubEventKey,
  hubReply,
  hubStatus,
  hubTurnReport,
  nextHubQueue,
  workbenchFocus,
  workbenchItems,
  type HubSource,
} from "./board.ts";
import { checkedAnswer, ordinaryQuestion, parseHubSpeech, proposeAnswer } from "./dialogue.ts";
import {
  canConverse,
  conversationIntent,
  conversationTarget,
  conversationTurn,
} from "./conversation.ts";

const a = EnvironmentId.make("host-a");
const b = EnvironmentId.make("host-b");
const runId = RunId.make("r1");
const requestId = RuntimeRequestId.make("q1");
const host = (environmentId: EnvironmentId): HubSource => ({
  environmentId,
  label: "Test host",
  state: "live",
  canOperate: true,
});
const task = { ...v2ThreadShell, latestRunId: runId };
const waiting = presentThreadShell(a, {
  ...task,
  status: "running",
  pendingRuntimeRequest: { id: requestId, kind: "user_input", createdAt: v2Now },
});
const input: ThreadPendingUserInput = {
  requestId,
  createdAt: "2026-01-01",
  responseCapability: "live",
  dismissible: false,
  questions: [
    {
      id: "surface",
      header: "界面",
      question: "先看哪一版？",
      multiSelect: false,
      options: [
        { label: "窄屏", description: "单列", value: "compact" },
        { label: "横屏", description: "双列", value: " wide " },
      ],
    },
  ],
};
const [machine] = buildHubBoard([host(a)], [waiting], []);
const pending = machine!.tasks[0]!;
const active = ordinaryQuestion(pending, { approvals: [], userInputs: [input] })!;

describe("Hub routing", () => {
  it("keeps colliding project and thread ids on different hosts separate", () => {
    const board = buildHubBoard(
      [host(a), host(b)],
      [
        waiting,
        presentThreadShell(b, { ...task, status: "running" }),
        waiting,
        presentThreadShell(b, {
          ...task,
          lineage: { ...task.lineage, relationshipToParent: "subagent" },
        }),
      ],
      [
        { ...v2Project, environmentId: a, title: "A" },
        { ...v2Project, environmentId: b, title: "B" },
      ],
    );
    expect(board.map((m) => [m.pending, m.working, m.tasks[0]?.project])).toEqual([
      [1, 0, "A"],
      [0, 1, "B"],
    ]);
    expect(board[0]!.tasks[0]!.key).not.toBe(board[1]!.tasks[0]!.key);
    const rows = workbenchItems([...board].reverse());
    const otherRun = hubEventKey(board[1]!.tasks[0]!);
    expect(workbenchFocus(rows, null, []).focus?.task.environmentId).toBe(a);
    const current = workbenchFocus(rows, otherRun, [hubEventKey(pending)]);
    expect(current.focus?.task.environmentId).toBe(b);
    expect(current.incoming?.task.environmentId).toBe(a);
    const pinned = board[1]!.tasks[0]!.key;
    expect(conversationTarget(rows, pinned)?.task.environmentId).toBe(b);
    const later = {
      ...board[1]!.tasks[0]!,
      runId: RunId.make("later"),
      status: "interrupted" as const,
    };
    expect(
      conversationTarget(workbenchItems([board[0]!, { ...board[1]!, tasks: [later] }]), pinned)
        ?.task,
    ).toBe(later);
    const afterDisconnect = workbenchItems([board[0]!, { ...board[1]!, state: "offline" }]);
    expect(workbenchFocus(afterDisconnect, otherRun, [otherRun]).focus?.task.environmentId).toBe(a);
    expect(conversationTarget(afterDisconnect, pinned)).toBeUndefined();
    expect(
      conversationTarget(workbenchItems([{ ...board[1]!, canOperate: false }]), pinned),
    ).toBeUndefined();
  });

  it("shows the active run instead of old results and allows reviewing a past result explicitly", () => {
    const previous = { ...pending, requestId: null, status: "completed" as const };
    const current = { ...previous, key: "current", status: "working" as const };
    const results = workbenchItems([{ ...machine!, tasks: [previous] }]);
    expect(workbenchFocus(results, null, []).focus).toBeUndefined();
    expect(workbenchFocus(results, hubEventKey(previous), []).focus?.task).toBe(previous);
    const items = workbenchItems([{ ...machine!, tasks: [previous, current] }]);
    expect(workbenchFocus(items, null, []).focus?.task).toBe(current);
    expect(workbenchFocus(items, null, [hubEventKey(previous)]).focus?.task).toBe(previous);
  });

  it("announces an observed completion once and drops it when that run restarts", () => {
    const working = { ...pending, requestId: null, status: "working" as const };
    const done = { ...working, status: "completed" as const };
    const before = [{ ...machine!, tasks: [working] }];
    const after = [{ ...machine!, tasks: [done] }];
    const key = hubEventKey(done);
    expect(nextHubQueue([], [{ ...machine!, tasks: [] }], after)).toEqual([]);
    const queue = nextHubQueue([], before, after);
    expect(queue).toEqual([key]);
    expect(nextHubQueue(queue, after, after)).toBe(queue);
    const restart = [{ ...machine!, tasks: [{ ...working, runId: RunId.make("new-run") }] }];
    expect(nextHubQueue(queue, after, restart)).toEqual([]);
  });

  it("does not announce cached work, reconnections, or the same event twice", () => {
    const empty = buildHubBoard([host(a)], [], []);
    const offline = [{ ...machine!, state: "offline" as const }];
    expect(hubChanges([], [machine!])).toEqual([]);
    expect(hubChanges(empty, offline)).toEqual([]);
    expect(hubChanges(offline, [machine!])).toEqual([]);
    expect(
      workbenchFocus(workbenchItems(offline), hubEventKey(pending), [hubEventKey(pending)]).focus,
    ).toBeUndefined();
    const replacement = { ...pending, requestId: RuntimeRequestId.make("new-question") };
    const changed = workbenchItems([{ ...machine!, tasks: [replacement] }]);
    const stale = workbenchFocus(changed, hubEventKey(pending), [hubEventKey(pending)]);
    expect(stale.focus?.task).toBe(replacement);
    expect(stale.manual).toBeUndefined();
    expect(stale.incoming).toBeUndefined();
    expect(hubChanges(empty, [machine!])).toEqual([pending]);
    expect(hubChanges([machine!], [machine!])).toEqual([]);
    expect(hubChanges([machine!], empty)).toEqual([]);
    const queued = nextHubQueue([], empty, [machine!]);
    expect(queued).toEqual([hubEventKey(pending)]);
    expect(nextHubQueue(queued, [machine!], [machine!])).toBe(queued);
    const disconnected = nextHubQueue(queued, [machine!], offline);
    expect(disconnected).toEqual([]);
    expect(nextHubQueue(disconnected, offline, [machine!])).toEqual([]);
    expect(nextHubQueue(queued, [machine!], empty)).toEqual([]);
  });

  it("never treats a cancellation, an interruption, a rollback or a failure as success", () => {
    for (const status of [
      "interrupted",
      "failed",
      "cancelled",
      "rolled_back",
      "completed",
    ] as const) {
      expect(hubStatus(presentThreadShell(a, { ...task, status }))).toBe(status);
    }
  });

  it("only quotes the final assistant answer from the chosen run", () => {
    const ended = { ...pending, status: "completed" as const, requestId: null };
    const base = v2MessageRow("result", 1).item;
    if (base.type !== "user_message") throw new Error("unexpected fixture");
    const answer = {
      ...base,
      type: "assistant_message" as const,
      messageId: MessageId.make("m1"),
      text: "本轮完成。",
      runId,
      streaming: false,
    };
    expect(hubReply(ended, [answer])).toBe("本轮完成。");
    expect(
      hubReply(ended, [
        { ...answer, runId: RunId.make("old") },
        { ...answer, streaming: true },
        { ...answer, delivery: "async" },
        { ...answer, phase: "commentary" },
      ]),
    ).toBe("");
    expect(hubReply(pending, [answer])).toBe("");
    const body = "回复原文。".repeat(80) + "这是最后一句。";
    const message = {
      ...answer,
      id: answer.messageId,
      role: "assistant" as const,
      text: body,
      createdAt: v2Now,
    };
    const omitted = { ...answer, textOmitted: true as const, text: "" };
    expect(hubReply(ended, [omitted], [message])).toBe(body);
    expect(hubReply(ended, [omitted], [{ ...message, runId: RunId.make("prior") }])).toBe("");
  });

  it("reports visible progress of an interrupted run without reading private reasoning, previous answers or tools", () => {
    const stopped = { ...pending, status: "interrupted" as const, requestId: null };
    const row = v2MessageRow("progress", 1).item;
    if (row.type !== "user_message") throw new Error("unexpected fixture");
    const base = { ...row, runId };
    const progress = {
      ...base,
      type: "assistant_message" as const,
      messageId: MessageId.make("m"),
      text: "已完成检查。",
      streaming: false,
    };
    expect(
      hubTurnReport(stopped, {
        messages: [],
        turnItems: [
          { ...progress, runId: RunId.make("old"), text: "历史结论" },
          { ...progress, phase: "commentary" },
          { ...progress, threadId: ThreadId.make("child"), text: "子任务" },
          { ...progress, delivery: "async", text: "旁路消息" },
          { ...progress, streaming: true, text: "尚未完成" },
          { ...base, type: "reasoning", text: "private", streaming: false },
          { ...base, type: "file_change", fileName: "app.ts", diffStr: "sensitive diff" },
          {
            ...base,
            type: "todo_list",
            planId: PlanId.make("p"),
            steps: [
              { id: "1", text: "安装依赖。", status: "completed" },
              { id: "2", text: "发布", status: "running" },
            ],
          },
        ],
      }),
    ).toEqual({
      final: "",
      progress: "已完成检查。",
      completedSteps: ["安装依赖。"],
      files: ["app.ts"],
      failure: null,
    });
  });
});

describe("Opt-in workbench conversation", () => {
  const messageId = MessageId.make("voice");
  const requests = { approvals: [], userInputs: [] };
  const detail = { environmentId: a, projection: v2Projection };
  const shell = presentThreadShell(a, v2ThreadShell);
  const idle = buildHubBoard([host(a)], [shell], [])[0]!.tasks[0]!;

  it("keeps ordinary dictation and local stop controls separate from a structured answer", () => {
    expect(conversationIntent("帮 我 跑 npm test", null)).toEqual({
      kind: "message",
      text: "帮我跑 npm test",
    });
    expect(conversationIntent("继续，先改第二个问题。", null)).toEqual({
      kind: "message",
      text: "继续，先改第二个问题。",
    });
    expect(conversationIntent("结束 对话。", null).kind).toBe("end");
    expect(conversationIntent("取消发送", active).kind).toBe("cancel");
    expect(conversationIntent("不对，先 别 发。", null).kind).toBe("cancel");
    expect(conversationIntent("确认 发送", null).kind).toBe("invalid");
    expect(conversationIntent("你好 工作台", null).kind).toBe("invalid");
    const answer = conversationIntent("选 第 二 个", active);
    if (answer.kind !== "answer") throw new Error("expected an answer");
    expect(checkedAnswer(active, answer.proposal)).toEqual({ surface: " wide " });
    expect(conversationIntent("选第三个", active).kind).toBe("invalid");
    expect(conversationIntent("横屏", active)).toEqual(answer);
    expect(ordinaryQuestion(pending, { ...requests, userInputs: [input, input] })).toBeNull();
  });

  it("dispatches once using this thread's settings and refuses stale, restricted and pending requests", () => {
    const speak = (message: string) =>
      conversationTurn(idle, shell, detail, requests, message, messageId);
    expect(speak("继续")).toMatchObject({
      threadId: shell.id,
      message: { text: "继续", role: "user", messageId },
      dispatchMode: "start",
      resendAfterSocketLoss: false,
      modelSelection: shell.modelSelection,
      interactionMode: shell.interactionMode,
      runtimeMode: shell.runtimeMode,
    });
    expect(speak("  ")).toBeNull();
    for (const status of ["approval", "attention"] as const) {
      const protectedTask = { ...pending, status };
      expect(canConverse({ task: protectedTask, machine: machine! })).toBe(false);
    }
    for (const stale of [
      { ...idle, environmentId: b },
      { ...idle, runId },
      { ...idle, readOnly: true },
      pending,
    ])
      expect(conversationTurn(stale, shell, detail, requests, "继续", messageId)).toBeNull();
    expect(
      conversationTurn(idle, shell, { ...detail, environmentId: b }, requests, "继续", messageId),
    ).toBeNull();
    expect(
      conversationTurn(
        idle,
        shell,
        detail,
        { ...requests, userInputs: [input] },
        "继续",
        messageId,
      ),
    ).toBeNull();
    expect(conversationTurn(idle, shell, detail, null, "继续", messageId)).toBeNull();
  });

  it("uses the original run id for a bare resume, but keeps specific follow-ups verbatim", () => {
    const run = {
      id: runId,
      threadId: shell.id,
      ordinal: 1,
      providerInstanceId: v2ThreadShell.providerInstanceId,
      modelSelection: v2ThreadShell.modelSelection,
      providerThreadId: null,
      userMessageId: MessageId.make("original"),
      rootNodeId: null,
      activeAttemptId: null,
      status: "interrupted" as const,
      requestedAt: v2Now,
      startedAt: v2Now,
      completedAt: v2Now,
      checkpointId: null,
      contextHandoffId: null,
    };
    const stoppedShell = presentThreadShell(a, { ...task, status: "interrupted" });
    const stopped = buildHubBoard([host(a)], [stoppedShell], [])[0]!.tasks[0]!;
    const context = { ...detail, projection: { ...v2Projection, runs: [run] } };
    const send = (text: string) =>
      conversationTurn(stopped, stoppedShell, context, requests, text, messageId);
    expect(send("继续")).toMatchObject({ manualContinuationOfRunId: runId, message: { text: "" } });
    expect(send("继续，补上测试")?.message.text).toBe("继续，补上测试");
    expect(send("继续，补上测试")?.manualContinuationOfRunId).toBeUndefined();
    expect(conversationTurn(stopped, stoppedShell, detail, requests, "继续", messageId)).toBeNull();
  });
});

describe("Hub voice answer", () => {
  it("keeps the wake phrase separate from explicit commands and a separate confirmation", () => {
    expect(parseHubSpeech("汇报 进度")).toEqual({ kind: "brief" });
    expect(parseHubSpeech("下 一 条")).toEqual({ kind: "next" });
    expect(parseHubSpeech("再 读 一 遍")).toEqual({ kind: "repeat" });
    expect(parseHubSpeech("你好小助手，确认发送")).toEqual({ kind: "unknown" });
    expect(parseHubSpeech("你好 工作台")).toEqual({ kind: "unknown" });
    expect(parseHubSpeech("不要 确认 发送")).toEqual({ kind: "unknown" });
  });

  it("accepts segmented Mandarin without turning a mixed-language transcript into a command", () => {
    expect(parseHubSpeech("选 第 二 个")).toEqual({ kind: "select", index: 1 });
    expect(parseHubSpeech("下 一 项")).toEqual({ kind: "next" });
    expect(parseHubSpeech("上一条")).toEqual({ kind: "previous" });
    expect(parseHubSpeech("下 一 步 运行 npm test")).toEqual({
      kind: "followUp",
      text: "运行 npm test",
    });
    expect(parseHubSpeech("回 答 先 做 横 屏")).toEqual({ kind: "answer", text: "先做横屏" });
    expect(parseHubSpeech("确 认 发 送")).toEqual({ kind: "confirm" });
    expect(parseHubSpeech("我 还 没 确 认 发 送")).toEqual({ kind: "unknown" });
  });
  it("keeps requests for explanation and denials out of the send path", () => {
    for (const speech of [
      "选二有什么影响？",
      "别选第一个",
      "不确认发送",
      "选二，确认发送",
      "确认",
      "批准",
      "选一还是选二",
    ]) {
      expect(parseHubSpeech(speech).kind).toBe("unknown");
    }
    expect(parseHubSpeech("确认发送。").kind).toBe("confirm");
    expect(parseHubSpeech("按我说的回，不要打印 3 份。")).toEqual({
      kind: "answer",
      text: "不要打印 3 份。",
    });
    expect(parseHubSpeech("下一步，继续测试")).toEqual({ kind: "followUp", text: "继续测试" });
  });

  it("requires valid ordinals and preserves the exact wire value instead of the visible label", () => {
    const choice = parseHubSpeech("平板工作台，选第２个。");
    expect(choice).toEqual({ kind: "select", index: 1 });
    if (choice.kind !== "select") throw new Error("expected selection");
    const proposal = proposeAnswer(active, choice)!;
    expect(proposal.label).toBe("横屏");
    expect(checkedAnswer(active, proposal)).toEqual({ surface: " wide " });
    expect(proposeAnswer(active, { kind: "select", index: 2 })).toBeNull();
  });

  it("invalidates confirmation after a host, run, option, or pending request change", () => {
    const proposal = proposeAnswer(active, { kind: "select", index: 0 })!;
    const requests = { approvals: [], userInputs: [input] };
    expect(checkedAnswer(null, proposal)).toBeNull();
    for (const next of [
      { ...pending, key: "other" },
      { ...pending, runId: RunId.make("r2") },
      { ...pending, requestId: RuntimeRequestId.make("q2") },
    ]) {
      expect(checkedAnswer(ordinaryQuestion(next, requests), proposal)).toBeNull();
    }
    const changed = {
      ...input,
      questions: [{ ...input.questions[0]!, options: [...input.questions[0]!.options].reverse() }],
    };
    expect(
      checkedAnswer(ordinaryQuestion(pending, { approvals: [], userInputs: [changed] }), proposal),
    ).toBeNull();
  });

  it("reserves user-only cards, approval requests and compound questions for the original client", () => {
    const privateCard = presentThreadShell(a, {
      ...task,
      pendingRuntimeRequest: {
        kind: "user_input",
        id: requestId,
        userOnly: true,
        createdAt: v2Now,
      },
    });
    expect(hubStatus(privateCard)).toBe("attention");
    expect(
      ordinaryQuestion({ ...pending, status: "approval" }, { approvals: [], userInputs: [input] }),
    ).toBeNull();
    for (const q of [
      { ...input, questions: [...input.questions, ...input.questions] },
      { ...input, questions: [{ ...input.questions[0]!, multiSelect: true }] },
      { ...input, responseCapability: "not_resumable" as const },
    ]) {
      expect(ordinaryQuestion(pending, { approvals: [], userInputs: [q] })).toBeNull();
    }
    const restricted = {
      ...input,
      questions: [{ ...input.questions[0]!, allowCustomAnswer: false }],
    };
    expect(
      proposeAnswer(ordinaryQuestion(pending, { approvals: [], userInputs: [restricted] })!, {
        kind: "answer",
        text: "test",
      }),
    ).toBeNull();
  });
});
