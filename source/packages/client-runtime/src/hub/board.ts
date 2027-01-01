import type { EnvironmentId, RunId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { readAloudText } from "@t3tools/shared/read-aloud";

import { projectKey, threadKey } from "../state/entities.ts";
import type { EnvironmentProject, EnvironmentThreadShell } from "../state/models.ts";
import { resolveThreadListStatus } from "../state/threadStatus.ts";
import { threadHandoffClosesComposer } from "../state/peerLinks.ts";

export type HubStatus =
  | "question"
  | "approval"
  | "attention"
  | "working"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "rolled_back"
  | "idle";

export interface HubSource {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly state: "live" | "syncing" | "offline";
  readonly canOperate: boolean;
}

export interface HubTask extends ScopedThreadRef {
  readonly readOnly?: boolean;
  readonly key: string;
  readonly title: string;
  readonly project: string;
  readonly status: HubStatus;
  readonly updatedAt: string;
  readonly runId: RunId | null;
  readonly requestId: RuntimeRequestId | null;
}

export interface HubMachine extends HubSource {
  readonly tasks: readonly HubTask[];
  readonly pending: number;
  readonly working: number;
}

export function hubStatus(thread: EnvironmentThreadShell): HubStatus {
  const request = thread.source.pendingRuntimeRequest;
  if (request?.userOnly) return "attention";
  const status = resolveThreadListStatus(thread);
  switch (status) {
    case "approval":
      return "approval";
    case "action":
    case "request":
      return "attention";
    case "input":
      return request?.kind === "user_input" ? "question" : "attention";
    case "working":
    case "waiting":
    case "preparing":
      return "working";
    case "failed":
    case "limited":
      return "failed";
    case "ready": {
      const run = thread.latestRun;
      if (!run || thread.source.latestRunQuiet) return "idle";
      switch (run.status) {
        case "failed":
        case "cancelled":
        case "rolled_back":
        case "interrupted":
          return run.status;
        case "completed":
          return run.completedAt ? "completed" : "idle";
        default:
          return "working";
      }
    }
    default:
      return "idle";
  }
}

const priority: Record<HubStatus, number> = {
  question: 0,
  approval: 1,
  attention: 2,
  failed: 3,
  working: 4,
  completed: 5,
  interrupted: 6,
  cancelled: 6,
  rolled_back: 6,
  idle: 7,
};

export function needsAttention(status: HubStatus) {
  return status === "question" || status === "approval" || status === "attention";
}

export function hubTurnEnded(status: HubStatus) {
  return (
    status === "completed" ||
    status === "failed" ||
    status === "interrupted" ||
    status === "cancelled" ||
    status === "rolled_back"
  );
}

export type WorkbenchItem = { readonly machine: HubMachine; readonly task: HubTask };

/** A disconnected host's last snapshot is never a current instruction. */
export function workbenchItems(machines: readonly HubMachine[]): WorkbenchItem[] {
  return machines
    .filter((machine) => machine.state === "live")
    .flatMap((machine) => machine.tasks.map((task) => ({ machine, task })))
    .sort((a, b) => {
      const rank = (task: HubTask) =>
        needsAttention(task.status) ? priority[task.status] : task.status === "working" ? 3 : 4;
      return rank(a.task) - rank(b.task) || b.task.updatedAt.localeCompare(a.task.updatedAt);
    });
}

/** Manual review lasts for one event only. A new run or a changed request releases the pin. */
export function workbenchFocus(
  items: readonly WorkbenchItem[],
  selected: string | null,
  queue: readonly string[],
) {
  const byEvent = new Map(items.map((item) => [hubEventKey(item.task), item]));
  const manual = selected ? byEvent.get(selected) : undefined;
  const next = queue.find((key) => byEvent.has(key));
  const incoming = next ? byEvent.get(next) : undefined;
  const first = items[0];
  const active = first && (needsAttention(first.task.status) || first.task.status === "working");
  return { focus: manual ?? incoming ?? (active ? first : undefined), manual, incoming };
}

export function buildHubBoard(
  sources: readonly HubSource[],
  threads: readonly EnvironmentThreadShell[],
  projects: readonly Pick<EnvironmentProject, "environmentId" | "id" | "title">[],
): readonly HubMachine[] {
  const names = new Map(
    projects.map((project) => [
      projectKey({ environmentId: project.environmentId, projectId: project.id }),
      project.title,
    ]),
  );
  const byHost = new Map(
    sources.map((source) => [source.environmentId, new Map<string, HubTask>()]),
  );
  for (const thread of threads) {
    const tasks = byHost.get(thread.environmentId);
    if (
      !tasks ||
      thread.archivedAt ||
      thread.source.deletedAt ||
      thread.lineage.relationshipToParent === "subagent"
    )
      continue;
    const ref = { environmentId: thread.environmentId, threadId: thread.id };
    const key = threadKey(ref);
    const request = thread.source.pendingRuntimeRequest;
    tasks.set(key, {
      ...ref,
      key,
      title: thread.title,
      readOnly: threadHandoffClosesComposer(thread.handoff),
      project: names.get(projectKey(thread)) ?? "",
      status: hubStatus(thread),
      updatedAt: thread.updatedAt,
      runId: thread.latestRun?.runId ?? null,
      requestId: request?.id ?? null,
    });
  }
  return sources.map((source) => {
    const tasks = Array.from(byHost.get(source.environmentId)?.values() ?? []);
    tasks.sort(
      (a, b) => priority[a.status] - priority[b.status] || b.updatedAt.localeCompare(a.updatedAt),
    );
    return {
      ...source,
      tasks,
      pending: tasks.filter((t) => needsAttention(t.status)).length,
      working: tasks.filter((t) => t.status === "working").length,
    };
  });
}

export function hubEventKey(task: HubTask): string {
  return JSON.stringify([task.key, task.runId, task.requestId, task.status]);
}

/** Baseline a host on first sync. Missing and cached rows are never evidence of completion. */
export function hubChanges(
  previous: readonly HubMachine[],
  next: readonly HubMachine[],
): HubTask[] {
  const changes: HubTask[] = [];
  for (const source of next) {
    if (source.state !== "live") continue;
    const prior = previous.find((item) => item.environmentId === source.environmentId);
    if (prior?.state !== "live") continue;
    const before = new Map(prior.tasks.map((task) => [task.key, task]));
    for (const task of source.tasks) {
      const old = before.get(task.key);
      if (old && hubEventKey(old) === hubEventKey(task)) continue;
      if (needsAttention(task.status) || (old && task.runId && hubTurnEnded(task.status))) {
        changes.push(task);
      }
    }
  }
  return changes.sort((a, b) => priority[a.status] - priority[b.status]);
}

/** Retire an announcement as soon as its host or request goes away, even if the same
 * event key reappears after reconnecting. Keep the current speaker first. */
export function nextHubQueue(
  queue: readonly string[],
  previous: readonly HubMachine[],
  next: readonly HubMachine[],
): readonly string[] {
  const available = new Set(
    next.flatMap((host) => (host.state === "live" ? host.tasks.map(hubEventKey) : [])),
  );
  const items = new Set(queue.filter((key) => available.has(key)));
  for (const task of hubChanges(previous, next)) items.add(hubEventKey(task));
  const result = Array.from(items);
  return result.length === queue.length && result.every((key, index) => key === queue[index])
    ? queue
    : result;
}

/** Read the final reply of this run only. Never substitute the most recent unrelated answer. */
export function hubReply(
  task: HubTask,
  items: OrchestrationV2ThreadProjection["turnItems"],
  messages: OrchestrationV2ThreadProjection["messages"] = [],
): string {
  if (!task.runId || !hubTurnEnded(task.status)) return "";
  const final = items.findLast(
    (item) =>
      item.threadId === task.threadId &&
      item.runId === task.runId &&
      item.type === "assistant_message" &&
      !item.streaming &&
      item.status === "completed" &&
      item.delivery !== "async" &&
      (item.phase === undefined || item.phase === "final_answer"),
  );
  return final?.type === "assistant_message" ? assistantBody(final, messages) : "";
}

function assistantBody(
  item: Extract<
    OrchestrationV2ThreadProjection["turnItems"][number],
    { type: "assistant_message" }
  >,
  messages: OrchestrationV2ThreadProjection["messages"],
) {
  const text = item.textOmitted
    ? messages.find(
        (msg) =>
          msg.id === item.messageId &&
          msg.role === "assistant" &&
          msg.threadId === item.threadId &&
          msg.runId === item.runId &&
          !msg.streaming,
      )?.text
    : item.text;
  return text ? readAloudText(text, true).trim() : "";
}

/** A stop often has no final answer. Only use visible progress from this run, never
 * reasoning, request payloads, tool output, or a previous run's final response. */
export function hubTurnReport(
  task: HubTask,
  projection: Pick<OrchestrationV2ThreadProjection, "turnItems" | "messages">,
) {
  if (!task.runId || !hubTurnEnded(task.status)) return null;
  const { turnItems, messages } = projection;
  const final = hubReply(task, turnItems, messages);
  const files = new Set<string>();
  let progress = "";
  let completedSteps: string[] = [];
  let failure: string | null = null;
  for (const item of turnItems) {
    if (item.threadId !== task.threadId || item.runId !== task.runId) continue;
    switch (item.type) {
      case "assistant_message":
        if (
          !final &&
          item.delivery !== "async" &&
          !item.streaming &&
          (item.status === "completed" ||
            item.status === "interrupted" ||
            item.status === "cancelled" ||
            item.status === "failed")
        ) {
          progress = assistantBody(item, messages) || progress;
        }
        break;
      case "todo_list":
        completedSteps = item.steps
          .filter((step) => step.status === "completed")
          .map((step) => readAloudText(step.text, true).trim())
          .filter(Boolean);
        break;
      case "file_change":
        if (item.status !== "completed") break;
        if (item.changes?.length) {
          for (const change of item.changes) files.add(change.path);
        } else files.add(item.fileName);
        break;
      case "error":
        if (task.status === "failed" && !item.retry) failure = item.failure.class;
        break;
    }
  }
  return { final, progress, completedSteps, files: [...files], failure };
}
