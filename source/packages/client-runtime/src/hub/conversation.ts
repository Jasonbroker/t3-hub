import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { StartThreadTurnInput } from "../operations/commands.ts";
import type { EnvironmentThread, EnvironmentThreadShell } from "../state/models.ts";
import { threadHandoffClosesComposer } from "../state/peerLinks.ts";
import { deriveLatestThreadRun, deriveResumableRunId } from "../state/threadExecution.ts";
import type { PendingThreadRequests } from "../state/threadRequests.ts";
import {
  hubStatus,
  hubTurnEnded,
  needsAttention,
  type HubTask,
  type WorkbenchItem,
} from "./board.ts";
import { parseHubSpeech, proposeAnswer, type HubProposal, type HubQuestion } from "./dialogue.ts";

function writable(item: WorkbenchItem) {
  return (
    item.machine.state === "live" &&
    item.machine.canOperate &&
    item.machine.environmentId === item.task.environmentId &&
    !item.task.readOnly
  );
}

export function canConverse(item: WorkbenchItem) {
  return writable(item) && item.task.status !== "approval" && item.task.status !== "attention";
}

/** Unlike a card pinned to one event, a conversation spans runs on exactly one machine. */
export function conversationTarget(items: readonly WorkbenchItem[], threadKey: string | null) {
  return threadKey === null
    ? undefined
    : items.find((item) => item.task.key === threadKey && writable(item));
}

export function hubDetailCurrent(task: HubTask, detail: EnvironmentThread | null) {
  if (
    !detail ||
    detail.environmentId !== task.environmentId ||
    detail.projection.thread.id !== task.threadId ||
    detail.projection.thread.archivedAt ||
    detail.projection.thread.deletedAt
  )
    return false;
  const run = deriveLatestThreadRun(detail.projection);
  if ((run?.runId ?? null) !== task.runId) return false;
  return !hubTurnEnded(task.status) || run?.status === task.status;
}

export type ConversationIntent =
  | { kind: "end" | "cancel" | "repeat" | "brief" | "invalid" }
  | { kind: "answer"; proposal: HubProposal }
  | { kind: "message"; text: string };

/** Free speech is intentionally scoped to the opt-in conversation. Outside it the
 * workbench still has a closed command vocabulary. */
export function conversationIntent(raw: string, question: HubQuestion | null): ConversationIntent {
  const text = raw.trim().replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/gu, "$1");
  const normalized = text.replace(/[\s，,。.!！]+/gu, "");
  if (
    !normalized ||
    /^(取消|取消发送|算了|(?:不对)?先?(?:别|不要)发(?:送|出去)?)$/u.test(normalized)
  )
    return { kind: "cancel" };
  if (/^(结束|停止|退出|暂停|关闭)(语音|本次)?(对话|聊天|连续对话|收音|录音)?$/u.test(normalized))
    return { kind: "end" };
  const intent = parseHubSpeech(text);
  if (intent.kind === "cancel" || intent.kind === "repeat" || intent.kind === "brief")
    return { kind: intent.kind };
  if (intent.kind === "confirm" || /^(你好工作台|你好小助手|我在请说)$/u.test(normalized))
    return { kind: "invalid" };
  if (!question) return { kind: "message", text };
  const option = question.question.options.findIndex((opt) => opt.label.trim() === text);
  const choice =
    intent.kind === "select" || intent.kind === "answer"
      ? intent
      : option >= 0
        ? { kind: "select" as const, index: option }
        : { kind: "answer" as const, text };
  const proposal = proposeAnswer(question, choice);
  return proposal ? { kind: "answer", proposal } : { kind: "invalid" };
}

/** Keep a spoken follow-up out of the composer's existing draft and its deferred outbox.
 * Recheck both the list and the live thread at the moment of dispatch. */
export function conversationTurn(
  task: HubTask,
  shell: EnvironmentThreadShell,
  detail: EnvironmentThread,
  requests: PendingThreadRequests | null,
  text: string,
  messageId: MessageId,
): StartThreadTurnInput | null {
  if (
    !text.trim() ||
    task.environmentId !== shell.environmentId ||
    task.threadId !== shell.id ||
    shell.archivedAt ||
    shell.source.deletedAt ||
    threadHandoffClosesComposer(shell.handoff) ||
    shell.lineage.relationshipToParent === "subagent" ||
    shell.source.pendingRuntimeRequest ||
    shell.hasPendingApprovals ||
    shell.hasPendingUserInput ||
    task.requestId ||
    task.readOnly ||
    !requests ||
    requests.approvals.length ||
    requests.userInputs.length ||
    detail.projection.runtimeRequests.some((request) => request.status === "pending") ||
    needsAttention(task.status) ||
    hubStatus(shell) !== task.status ||
    (shell.latestRun?.runId ?? null) !== task.runId ||
    !hubDetailCurrent(task, detail)
  )
    return null;
  const resume =
    task.runId &&
    /^(继续|接着做|继续执行|继续吧)[。！!]?$/u.test(text.trim()) &&
    deriveResumableRunId(detail.projection, shell.runtime) === task.runId
      ? task.runId
      : null;
  return {
    creationSource: "mobile",
    threadId: task.threadId,
    ...(resume ? { manualContinuationOfRunId: resume } : {}),
    message: { messageId, role: "user", text: resume ? "" : text.trim(), attachments: [] },
    runtimeMode: shell.runtimeMode,
    interactionMode: shell.interactionMode,
    modelSelection: shell.modelSelection,
    dispatchMode: task.status === "working" ? "auto" : "start",
    resendAfterSocketLoss: false,
  };
}
