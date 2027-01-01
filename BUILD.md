# 平板工作台构建与验证

这是独立维护的非官方 Android 扩展，与 T3 Tools, Inc. 无隶属关系，未获其背书。源码基于 T3 Code v0.1.18。本说明验证补丁、共享逻辑和 Android 前端打包，所有命令均可在未连接设备的情况下执行。

## 1. 固定基线

| 项目 | 复现值 |
| --- | --- |
| 公开上游 | [pingdotgg/t3code · v0.1.18](https://github.com/pingdotgg/t3code/tree/v0.1.18) |
| 上游提交 | [`54edf6af83e72fefa86c2977afdd762b9075101c`](https://github.com/pingdotgg/t3code/commit/54edf6af83e72fefa86c2977afdd762b9075101c) |
| 补丁 | [`tablet-workbench-v0.1.18.patch`](patches/tablet-workbench-v0.1.18.patch) |
| 补丁 SHA-256 | `2de32f3e5e3fc4359c96fbea327d7a2a765dea1966628ef382879e779b40eb07` |
| 环境 | macOS arm64，Git，Node.js 26.15.1，pnpm 12.26.0 |

按 [README 的复现命令](README.md#在干净基线上复现) 在空目录中取得两个独立副本，检查、应用并测试补丁。后续命令均在 `client` 根目录运行。使用上游锁文件和仓库内的依赖补丁。无需个人配置、登录、签名或 Android SDK。安装会从软件源下载依赖。

[校验脚本](verify.mjs) 只读取文件和 Git 状态。第一次须在干净基线上运行。第二次须在 `git apply --index` 之后、提交变更之前运行。若版本不符或有其他改动，请换用新的干净副本，不要覆盖自己的工作。

## 2. 核对改动

```sh
git diff --cached --stat
git diff --cached --check
node ../workbench/verify.mjs .
```

预期新增 19 个移动端文件、5 个共享逻辑和测试文件，另在 `packages/client-runtime/package.json` 的导出表中增加 `./hub`。没有依赖或锁文件改动。[`source/`](source/) 逐文件展示这 24 个新增文件，完整补丁还包含导出表改动。应用补丁后无需再复制源码目录。

## 3. 运行相关回归

仅运行工作台测试的命令见 README。下列命令同时检查语音输入、朗读、待答问题、会话执行和中断恢复。

```sh
pnpm exec vp test run \
  packages/client-runtime/src/hub/hub.test.ts \
  packages/client-runtime/src/state/threadExecution.test.ts \
  packages/client-runtime/src/state/threadRequests.test.ts \
  packages/client-runtime/src/state/pendingUserInput.test.ts \
  packages/client-runtime/src/state/resumeThread.test.ts \
  packages/client-runtime/src/voice-input/ \
  packages/client-runtime/src/readAloud.test.ts \
  packages/client-runtime/src/readAloudEmoji.test.ts \
  packages/shared/src/readAloud.test.ts \
  apps/mobile/src/features/read-aloud/ \
  apps/mobile/src/features/voice-input/
```

本版验证通过 18 个文件，共 254 项，包含工作台的 16 项测试。覆盖两台主机使用相同会话编号、问题变化后旧确认失效、审批留在原对话、断线不自动重发，以及中断恢复时保留原轮次等情况。

若要核对格式、类型、未用依赖、国际化和 React 编译器，还可运行上游的变更检查。该过程会解析依赖并检查受影响的工作区，需要网络和更多内存。

```sh
pnpm exec vp run check:changed 54edf6af83e72fefa86c2977afdd762b9075101c --compact --concurrency 1
```

## 4. 导出 Android 前端

在 macOS 或 Linux 的 shell 中运行以下命令。输出目录在仓库外。请勿上传生成的资源、源码映射或字节码。

```sh
build_dir="$(mktemp -d)"
mkdir -p "$build_dir/home"
env -i PATH="$PATH" HOME="$build_dir/home" TMPDIR="${TMPDIR:-/tmp}" \
  LANG=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 \
  EXPO_NO_DOTENV=1 DO_NOT_TRACK=1 NODE_ENV=production \
  pnpm --dir apps/mobile exec expo export --platform android \
  --max-workers 2 --source-maps --output-dir "$build_dir/android"
```

在同一终端核对两个安卓入口、工作台界面、跨主机逻辑和中文标题确实进入产物。

```sh
node --input-type=module - "$build_dir/android" <<'JS'
import { readFileSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2];
const meta = JSON.parse(readFileSync(join(out, "metadata.json"), "utf8"));
const bundle = join(out, meta.fileMetadata.android.bundle);
const bytes = readFileSync(bundle);
if (!bundle.endsWith(".hbc") || bytes.length === 0) throw Error("Missing Hermes bundle");
const { sources } = JSON.parse(readFileSync(bundle + ".map", "utf8"));
for (const suffix of [
  "WorkspaceBrandTitle.android.tsx", "WorkspaceEmptyDetail.android.tsx",
  "hub/WorkbenchEntry.tsx", "hub/HubScreen.tsx", "hub/HubConsole.tsx",
  "hub/board.ts", "hub/dialogue.ts", "hub/conversation.ts"
]) {
  if (!sources.some(s => s.endsWith(suffix))) throw Error("Missing " + suffix);
}
if (!bytes.includes(Buffer.from("平板工作台 · 非官方", "utf16le"))) {
  throw Error("Missing workbench title");
}
console.log("Android workbench entry points, runtime and title verified.");
JS
```

本版的 Metro 在解析 `@noble/hashes/crypto.js` 时报告一次导出路径警告并回退到文件解析，随后成功导出 Hermes 字节码。此步骤没有生成或签署 APK。

## 5. 使用边界

- **演示**　安卓会话列表顶部的显示器按钮可进入工作台。长按该按钮打开模拟任务。选「横屏双列」并点「确认演示」，也可以用键盘输入「选第二个」。演示只更新本地示例，不向真实会话发送回答。
- **语音**　真实会话使用客户端已配置的语音输入和朗读服务。仅在确认目标主机、会话和周围环境后开启连续对话。说出的话可直接发送。退出工作台或切换任务会解除连续对话。审批、本人处理的请求和复杂多选题回原对话处理。
- **可选能力**　补丁内保留可选原生语音接口定义。公开基线不带该实现，不提供离线中文模型、唤醒词、麦克风设备选择或熄屏试答。默认演示使用触屏或键盘，不能据此认定语音链路已实测。
- **尚未验证**　没有连接平板或真实主机，未实测收音、回声、扬声器播报、锁屏和网络中断下的行为。未运行上游完整 CI，未验证其他版本或平台。
- **再分发**　保留 [MIT 版权和许可](LICENSE)。工作台界面使用独立名称。上游客户端其他部分仍可能包含原有名称、图标和品牌资产。发布完整客户端前请核对并落实[品牌政策](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md)，另行核实各依赖的许可。

## English build notes

Use the commands in the [README](README.md) first, then run the blocks above from the patched client root. The 24 files under `source/` match the additions in the patch. One export in the existing shared package connects them. The checks exercise routing, stale answers, approval boundaries, voice input and read-aloud logic. The Android export is a local Hermes bundle check, not an installable application.

Long-press the monitor button in the Android thread list to try the touch and keyboard demo. Live dictation requires a configured client and may send nearby speech to the selected thread. This patch ships no optional offline speech service, wake-word model, signing material or upstream brand assets. Physical devices and live voice round trips were not tested.
