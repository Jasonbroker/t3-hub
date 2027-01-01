import {
  hubTurnEnded,
  type hubTurnReport,
  type HubMachine,
  type HubQuestion,
  type WorkbenchItem,
} from "@t3tools/client-runtime/hub";
import { brief, labels } from "./controls";
import { hubCopy as c } from "./zh-CN";

export function describeTurn(report: ReturnType<typeof hubTurnReport>): string {
  if (!report) return "";
  if (report.final) return report.final;
  const notes: string[] = [];
  const clean = (text: string) => text.replace(/[.。]+$/u, "");
  if (report.progress) notes.push(c.lastProgress + clean(report.progress));
  const steps = report.completedSteps.map(clean).filter((step) => !report.progress.includes(step));
  if (steps.length) notes.push(c.finishedSteps + steps.slice(-3).join("，"));
  if (report.files.length) {
    const names = report.files
      .slice(0, 3)
      .map((path) => path.split(/[/\\]/u).pop())
      .join("、");
    notes.push(c.changedFiles + names + (report.files.length > 3 ? c.andOthers : ""));
  }
  // Raw provider errors can contain credentials or command output.
  switch (report.failure) {
    case "usage_limit":
      notes.push(c.limitReached);
      break;
    case "transport_error":
      notes.push(c.networkError);
      break;
    case "permission_error":
      notes.push(c.permissionError);
      break;
    case "validation_error":
      notes.push(c.validationError);
      break;
    case "provider_error":
      notes.push(c.providerError);
      break;
  }
  return notes.join("。");
}

export interface WorkbenchDetail {
  readonly question: HubQuestion | null;
  readonly live: boolean;
  readonly ready: boolean;
  readonly reply: string;
}

export function spokenFocus({
  item,
  detail,
  machines,
}: {
  readonly item?: WorkbenchItem;
  readonly detail?: WorkbenchDetail;
  readonly machines: readonly HubMachine[];
}) {
  if (!item) return brief(machines);
  const { machine, task } = item;
  const name = [machine.label, task.project, task.title || c.unnamed].filter(Boolean).join("，");
  if (machine.state !== "live") return name + c.offlinePrompt;
  if (task.status === "approval" || task.status === "attention") return name + c.restrictedPrompt;
  if (detail?.question) {
    const q = detail.question.question;
    const subject =
      q.question === task.title ? [machine.label, task.project].filter(Boolean).join("，") : name;
    return (
      subject +
      "。" +
      q.question +
      " " +
      q.options.map((opt, i) => c.ordinal + (i + 1) + "，" + opt.label + "。").join("")
    );
  }
  if (task.status === "question") return name + (detail?.ready ? c.fullQuestion : c.checkingPrompt);
  const intro = name + "，" + labels[task.status] + "。";
  if (!hubTurnEnded(task.status)) return intro;
  return intro + (detail?.reply || (detail?.ready ? c.noReport : c.unsyncedReport));
}
