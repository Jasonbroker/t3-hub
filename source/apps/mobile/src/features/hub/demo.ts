import { hubCopy } from "./zh-CN";
import { EnvironmentId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  ordinaryQuestion,
  type HubMachine,
  type HubStatus,
  type HubTask,
} from "@t3tools/client-runtime/hub";

const demoRequest = RuntimeRequestId.make("demo-choose-layout");

function demoTask(
  host: string,
  id: string,
  title: string,
  project: string,
  status: HubStatus,
): HubTask {
  return {
    key: "demo/" + host + "/" + id,
    environmentId: EnvironmentId.make(host),
    threadId: ThreadId.make(id),
    runId: RunId.make("demo-run-" + id),
    requestId: status === "question" ? demoRequest : null,
    title,
    project,
    status,
    updatedAt: "",
  };
}

export type DemoReplies = Readonly<Record<string, { turn: number; text: string }>>;

export function demoMachines(
  answer: string | null,
  replies: DemoReplies = {},
): readonly HubMachine[] {
  const hosts: HubMachine[] = [
    {
      environmentId: EnvironmentId.make("demo-a"),
      label: hubCopy.study,
      canOperate: true,
      state: "live",
      pending: answer ? 0 : 1,
      working: 1,
      tasks: [
        demoTask(
          "demo-a",
          "home",
          hubCopy.sampleQuestion,
          hubCopy.product,
          answer ? "completed" : "question",
        ),
        demoTask("demo-a", "case", hubCopy.sampleWork, hubCopy.sampleDesign, "working"),
      ],
    },
    {
      environmentId: EnvironmentId.make("demo-b"),
      label: hubCopy.studio,
      canOperate: false,
      state: "live",
      pending: 1,
      working: 0,
      tasks: [
        demoTask("demo-b", "approval", hubCopy.sampleApproval, hubCopy.sampleProject, "approval"),
        demoTask("demo-b", "home", hubCopy.sampleReport, hubCopy.product, "completed"),
      ],
    },
  ];
  return hosts.map((host) => {
    const tasks = host.tasks.map((task) => {
      const reply = replies[task.key];
      return reply
        ? {
            ...task,
            runId: RunId.make("demo-follow-" + String(reply.turn)),
            requestId: null,
            status: "completed" as const,
          }
        : task;
    });
    return { ...host, tasks, working: tasks.filter((task) => task.status === "working").length };
  });
}

export function demoDetail(task: HubTask, answer: string | null, followUp?: string) {
  const question = ordinaryQuestion(task, {
    approvals: [],
    userInputs: [
      {
        requestId: demoRequest,
        createdAt: "demo",
        responseCapability: "live",
        dismissible: false,
        questions: [
          {
            id: "layout",
            header: hubCopy.layout,
            question: hubCopy.sampleQuestion,
            multiSelect: false,
            allowCustomAnswer: true,
            options: [
              { label: hubCopy.portrait, description: hubCopy.narrow },
              { label: hubCopy.landscape, description: hubCopy.sideBySide },
            ],
          },
        ],
      },
    ],
  });
  return {
    question,
    live: true,
    ready: true,
    reply: followUp
      ? hubCopy.demoSpoken + followUp + "。" + hubCopy.demoOnly
      : task.status !== "completed"
        ? ""
        : task.environmentId === "demo-a"
          ? hubCopy.demoSelection + (answer ?? "") + hubCopy.demoResult
          : hubCopy.sampleResult,
  };
}
