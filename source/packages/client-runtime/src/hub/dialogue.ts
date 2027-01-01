import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";

import { buildPendingUserInputAnswers } from "../state/pendingUserInput.ts";
import type { PendingThreadRequests, ThreadUserInputQuestion } from "../state/threadRequests.ts";
import { hubEventKey, type HubTask } from "./board.ts";

export interface HubQuestion {
  readonly requestId: RuntimeRequestId;
  readonly question: ThreadUserInputQuestion;
  readonly revision: string;
}

export function ordinaryQuestion(
  task: HubTask,
  requests: PendingThreadRequests | null,
): HubQuestion | null {
  if (
    task.status !== "question" ||
    !task.requestId ||
    !requests ||
    requests.approvals.length ||
    requests.userInputs.length !== 1
  )
    return null;
  const input = requests.userInputs.find((item) => item.requestId === task.requestId);
  if (!input || input.responseCapability === "not_resumable" || input.questions.length !== 1)
    return null;
  const question = input.questions[0];
  if (!question || question.multiSelect || question.initialAnswer !== undefined) return null;
  return {
    requestId: input.requestId,
    question,
    revision: JSON.stringify([
      hubEventKey(task),
      input.createdAt,
      input.responseCapability,
      question,
    ]),
  };
}

type HubChoice = { kind: "select"; index: number } | { kind: "answer"; text: string };

export type HubIntent =
  | HubChoice
  | { kind: "followUp"; text: string }
  | { kind: "confirm" | "cancel" | "repeat" | "brief" | "open" | "next" | "previous" | "unknown" };

const numbers = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

/** Deliberately closed vocabulary. An inquiry about an option never selects it. */
export function parseHubSpeech(raw: string): HubIntent {
  // Android's Mandarin recognizer separates individual Chinese words with spaces.
  const words = raw
    .trim()
    .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/gu, "$1")
    .replace(/^(?:平板工作台|工作台|Tablet\s+Workbench)[，,。\s]+/iu, "");
  const command = words
    .replace(/[\s，,。！!]+/gu, "")
    .replace(/[０-９]/gu, (n) => String(n.charCodeAt(0) - 0xff10));
  if (/^(确认发送|确认提交)$/u.test(command)) return { kind: "confirm" };
  if (/^(下一项|下一条|下一个任务)$/u.test(command)) return { kind: "next" };
  if (/^(上一项|上一条|上一个任务)$/u.test(command)) return { kind: "previous" };
  if (/^(取消|算了|先放着|不要发送|停止|停一下)$/u.test(command)) return { kind: "cancel" };
  if (/^(重读|再读一遍|再说一遍|读一下|读题|读总结)$/u.test(command)) return { kind: "repeat" };
  if (/^(打开原对话|打开对话|打开会话)$/u.test(command)) return { kind: "open" };
  if (/^(读简报|工作简报|两台电脑有哪些任务|哪些在等我|有哪些待答|汇报进度)[？?]?$/u.test(command))
    return { kind: "brief" };
  const ordinal =
    /^(?:(?:我?选(?:择)?|改成|改选)第?|第)([一二两三四五六七八九十]|[1-9]\d?)(?:个|项|种|号|个选项|选项)?$/u.exec(
      command,
    )?.[1];
  if (ordinal) {
    const value = ordinal === "两" ? 2 : Number(ordinal) || numbers.indexOf(ordinal);
    return { kind: "select", index: value - 1 };
  }
  const reply = /^(按我说的回|回答|回复|追加指令|接着说|下一步)[，,：:\s]*(.+)$/su.exec(words);
  if (reply?.[2]?.trim()) {
    const text = reply[2].trim();
    return /^(追加指令|接着说|下一步)$/u.test(reply[1]!)
      ? { kind: "followUp", text }
      : { kind: "answer", text };
  }
  return { kind: "unknown" };
}

export interface HubProposal {
  readonly revision: string;
  readonly label: string;
  readonly choice: HubChoice;
}

export function proposeAnswer(input: HubQuestion, choice: HubChoice): HubProposal | null {
  const { question, revision } = input;
  if (choice.kind === "select") {
    const option = question.options[choice.index];
    if (!option) return null;
    return { revision, choice, label: option.label };
  }
  if (question.allowCustomAnswer === false || !choice.text.trim()) return null;
  return { revision, choice, label: choice.text.trim() };
}

export function checkedAnswer(fresh: HubQuestion | null, proposal: HubProposal) {
  if (!fresh || fresh.revision !== proposal.revision) return null;
  const check = proposeAnswer(fresh, proposal.choice);
  if (check?.label !== proposal.label) return null;
  const { choice } = proposal;
  const { question } = fresh;
  const option = choice.kind === "select" ? question.options[choice.index] : undefined;
  const draft = option
    ? { selectedOptionValues: [option.value ?? option.label] }
    : { customAnswer: proposal.label };
  return buildPendingUserInputAnswers([question], { [question.id]: draft });
}
