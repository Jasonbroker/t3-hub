import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  buildHubBoard,
  checkedAnswer,
  hubEventKey,
  conversationTurn,
  hubDetailCurrent,
  hubTurnReport,
  ordinaryQuestion,
  type HubMachine,
  type HubProposal,
  type HubSource,
  type HubTask,
} from "@t3tools/client-runtime/hub";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { sanitizeLinkedPrompt } from "@t3tools/shared/promptLinks";
import { AppState } from "react-native";
import * as Atom from "effect/reactivity/Atom";
import * as Option from "effect/Option";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { uuidv4 } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { useProjects, useNavigationThreadShells, readThreadShell } from "../../state/entities";
import { environmentSession, sessionHasScope } from "../../state/session";
import { environmentShell } from "../../state/shell";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads";
import { workspaceConnections } from "../../state/workspace";
import { applyLinkedPromptToThreadDraft } from "../prompt-links/prompt-link-actions";
import { describeTurn } from "./spokenTurn";

const hubSources = Atom.make((get): readonly HubSource[] =>
  get(workspaceConnections.environmentsAtom)
    .filter((host) => host.isEnabled)
    .map((host) => {
      const environmentId = host.environmentId;
      const shell = get(environmentShell.stateValueAtom(environmentId));
      const ready = shell.status === "live" && Option.isNone(shell.error);
      const state =
        host.connectionState === "connected"
          ? ready
            ? "live"
            : "syncing"
          : host.connectionState === "connecting" || host.connectionState === "reconnecting"
            ? "syncing"
            : "offline";
      return {
        environmentId,
        label: host.environmentLabel,
        state,
        canOperate:
          state === "live" &&
          sessionHasScope(
            get(environmentSession.sessionStateAtom(environmentId)),
            AuthOrchestrationOperateScope,
          ),
      };
    }),
).pipe(Atom.withLabel("mobile:hub-sources"));

export function useHubMachines(): readonly HubMachine[] {
  const sources = useAtomValue(hubSources);
  const threads = useNavigationThreadShells();
  const projects = useProjects();
  return buildHubBoard(sources, threads, projects);
}

function refFor(task: HubTask): ScopedThreadRef {
  return { environmentId: task.environmentId, threadId: task.threadId };
}

// Only the explicitly selected task owns a detail subscription. All other rows use the shell.
export function useHubDetail(task: HubTask) {
  const ref = refFor(task);
  const synced = useAtomValue(environmentThreadDetails.statusAtom(ref)) === "live";
  const requests = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const reply = useAtomValue(environmentThreadDetails.threadAtom(ref), (thread) =>
    thread && hubDetailCurrent(task, thread)
      ? describeTurn(hubTurnReport(task, thread.projection))
      : null,
  );
  const live = synced && reply !== null;
  return {
    live,
    ready:
      live &&
      (task.status !== "question" ||
        !!requests?.userInputs.some((q) => q.requestId === task.requestId)),
    question: live ? ordinaryQuestion(task, requests) : null,
    reply: live ? (reply ?? "") : "",
  };
}

function currentTask(task: HubTask) {
  const ref = refFor(task);
  const source = appAtomRegistry
    .get(hubSources)
    .find((host) => host.environmentId === ref.environmentId);
  if (
    AppState.currentState !== "active" ||
    source?.state !== "live" ||
    !source.canOperate ||
    appAtomRegistry.get(environmentThreadDetails.statusAtom(ref)) !== "live"
  )
    return null;
  const shell = readThreadShell(ref);
  const fresh = shell && buildHubBoard([source], [shell], [])[0]?.tasks[0];
  return fresh &&
    !fresh.readOnly &&
    hubEventKey(fresh) === hubEventKey(task) &&
    hubDetailCurrent(task, appAtomRegistry.get(environmentThreadDetails.threadAtom(ref)))
    ? fresh
    : null;
}

// A voice turn is sent once while this thread is visible. It must never be replayed
// by the mobile outbox after reconnecting, nor overwrite a draft from the normal UI.
export async function sendConversationTurn(task: HubTask, text: string) {
  const fresh = currentTask(task);
  if (!fresh) return "stale";
  const ref = refFor(fresh);
  const shell = readThreadShell(ref);
  const detail = appAtomRegistry.get(environmentThreadDetails.threadAtom(ref));
  if (!shell || !detail) return "stale";
  const input = conversationTurn(
    fresh,
    shell,
    detail,
    appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(ref)),
    text,
    MessageId.make(uuidv4()),
  );
  if (!input) return "stale";
  const result = await runAtomCommand(
    appAtomRegistry,
    threadEnvironment.startTurn,
    { environmentId: fresh.environmentId, input },
    { reportFailure: false },
  );
  return result._tag === "Success" ? "sent" : "check";
}

// A lost acknowledgement must not lead to an automatic retry after leaving and re-opening Home.
const attempted = new Set<string>();

export async function answerHubQuestion(task: HubTask, proposal: HubProposal) {
  const fresh = currentTask(task);
  if (!fresh || !fresh.requestId) return "stale";
  const key = JSON.stringify([fresh.key, fresh.requestId]);
  if (attempted.has(key)) return "check";
  const question = ordinaryQuestion(
    fresh,
    appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(refFor(fresh))),
  );
  const answers = checkedAnswer(question, proposal);
  if (!answers) return "stale";
  attempted.add(key);
  try {
    const result = await runAtomCommand(
      appAtomRegistry,
      threadEnvironment.respondToUserInput,
      {
        environmentId: fresh.environmentId,
        input: { threadId: fresh.threadId, requestId: fresh.requestId, answers },
      },
      { reportFailure: false },
    );
    return result._tag === "Success" ? "sent" : "check";
  } catch {
    return "check";
  }
}

export function stageHubFollowUp(task: HubTask, text: string) {
  const fresh = currentTask(task);
  if (!fresh || fresh.requestId || fresh.status === "attention" || !text.trim()) return false;
  const prompt = sanitizeLinkedPrompt(text);
  if (!prompt.text) return false;
  void applyLinkedPromptToThreadDraft(scopedThreadKey(fresh.environmentId, fresh.threadId), prompt);
  return true;
}
