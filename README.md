# 平板工作台 / Tablet Workbench

**非官方 Android 扩展，基于 T3 Code v0.1.18。** 本项目独立维护，与 T3 Tools, Inc. 无隶属关系，未获其背书。

在一块平板上查看多台主机的任务。工作台优先显示需要回答的问题，能朗读本轮结果，也能在用户主动开启连续对话后将语音发到选定的会话。切换主机或问题后，旧的回答确认会失效。

[下载源码补丁](https://raw.githubusercontent.com/Jasonbroker/t3-hub/main/patches/tablet-workbench-v0.1.18.patch) · [浏览源码](source/) · [构建和测试](BUILD.md) · [需求池](https://github.com/Jasonbroker/t3-hub/issues/1) · [MIT 许可](LICENSE)

## 在干净基线上复现

准备 Git、Node.js `26.15.1` 和 pnpm `12.26.0`。在空目录中运行以下命令。工作台通过补丁接入已有客户端，依赖和测试从客户端目录运行。

```sh
git clone --depth 1 -c core.autocrlf=false https://github.com/Jasonbroker/t3-hub.git workbench
git clone --depth 1 --branch v0.1.18 -c core.autocrlf=false https://github.com/pingdotgg/t3code.git client
node workbench/verify.mjs client
git -C client apply --index --whitespace=error-all ../workbench/patches/tablet-workbench-v0.1.18.patch
node workbench/verify.mjs client
cd client
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec vp test run packages/client-runtime/src/hub/hub.test.ts
```

首次校验检查上游提交、许可证和补丁校验和。再次校验逐一比对 24 个新增文件和一处共享包导出。预期工作台测试通过 16 项。完整基线、Android 导出步骤和验证边界见[构建说明](BUILD.md)。

## 从哪里读起

| 想了解的行为 | 对应源码 |
| --- | --- |
| 从安卓侧栏进入工作台，长按试用模拟任务 | [入口](source/apps/mobile/src/features/hub/WorkbenchEntry.tsx) · [模拟数据](source/apps/mobile/src/features/hub/demo.ts) |
| 两台主机出现同名会话，怎样区分任务 | [任务列表与提醒](source/packages/client-runtime/src/hub/board.ts) |
| 语音迟到、选项变化或断线后，怎样阻止误发 | [回答确认](source/packages/client-runtime/src/hub/dialogue.ts) · [连续对话](source/packages/client-runtime/src/hub/conversation.ts) · [发送前复核](source/apps/mobile/src/features/hub/live.ts) |
| 如何验证主机切换、恢复和审批边界 | [离线回归测试](source/packages/client-runtime/src/hub/hub.test.ts) |

模拟任务支持点选和键盘输入，不发送到真实会话。真实语音需要先配置客户端的语音输入。开启连续对话后，附近人的声音也可能被识别并发送。请在合适的环境中使用，结束时退出连续对话。

## 许可与发布范围

[上游源码](https://github.com/pingdotgg/t3code/tree/54edf6af83e72fefa86c2977afdd762b9075101c) 和工作台新增代码采用 [MIT 许可](LICENSE)。本仓保留上游版权、许可条件和免责声明。新增工作台代码、测试、校验脚本和说明由 Tablet Workbench 贡献者按同一许可提供。

交付物为源码和补丁，不含 APK、签名、离线模型或额外原生服务。MIT 不授予上游品牌、字标、图标或商标使用权。分发衍生客户端前，须按[上游品牌政策](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md)替换客户端其余界面的品牌资产，明确项目的非官方身份。

## English

Tablet Workbench is an unofficial Android extension based on T3 Code v0.1.18. It is independently maintained, with no affiliation with or endorsement by T3 Tools, Inc. The workbench shows tasks across hosts, validates answers against the current request and supports opt-in voice follow-ups. Its interface and command vocabulary are in Simplified Chinese.

Run the commands above in an empty directory to check the pinned base, apply the patch, compare the source files and run 16 offline tests. See the [build guide](BUILD.md) for Android bundle checks and limitations. The [MIT license](LICENSE) covers the source code. Upstream trademarks and brand assets remain outside its scope.
