# 里程碑拆解与过程记录 — Harbor #07865

订单 #16877（B4 跨模块功能演进·物流调度·专家·#07865，$113），中标时间 2026-12-28 08:03:25Z（16:03 北京时间），72 小时交付窗口至 2026-12-31 08:03:25Z（16:03 北京时间）。

| 里程碑 | 时间（UTC / 北京时间） | 距上一步等待 | 累计 token 估算 | 内容 |
|---|---|---|---|---|
| M1 环境与夹具 | 08:22Z / 16:22 | 中标后 19 分钟 | ~2,500 | Dockerfile、starter 只读服务 `environment/server.js`、6 类原创虚构夹具（3 站点/6 路线/8 车辆/6 操作者/18 运单/policy.json）、`task.md` |
| M2 参考解与判分器 | 08:28Z / 16:28 | 6 分钟 | ~9,000 | `solution/evolve.js`（五模块规划/幂等/原子性/HMAC 事件日志重放/脱敏）、`tests/grade.js`（MAIN + HELDOUT，10 项黑盒检查） |
| M3 变异测试 | 08:35Z / 16:35 | 7 分钟 | ~13,000 | 12 个单缺陷变异体；首轮 M02/M09 等价存活，补 overvolume 夹具与匿名 admin 越权变异后 12/12 KILLED |
| M4 里程碑/依赖图/检查点 | 08:39Z / 16:39 | 4 分钟 | ~15,500 | `MILESTONES.md`、`DEPENDENCIES.md`、`CHECKPOINTS.md`、`tests/checkpoint.js` |
| M5 试做与反作弊审计 | 08:42Z / 16:42 | 3 分钟 | ~18,000 | `trial_log.md`（按 task.md 完整试做的真实命令与输出）、`anti_cheat_audit.md`（A1–A7） |
| M6 组装与唯一性校验 | 08:46Z / 16:46 | 4 分钟 | ~20,000 | `uniqueness.json`、`uniqueness.sha256`、`sha256sum -c`、`npm run checkpoint` 全绿 |

**token 记录说明（如实）**：运行时未暴露精确 token 计量接口，上表为按本会话上下文增长量级给出的估算值，非精确账单；平台提交表单的 `token_usage` 同属估算并已注明。

**等待时长说明**：M1 前的 19 分钟为中标派单到本轮开工的调度间隔；M2–M6 为连续工程实施，无外部依赖等待。本机无 Docker 守护进程，所有验证在 Node v22.23.4 实跑，Dockerfile 仅指定官方 `node:20-alpine` 与零依赖文件，未在容器内构建。
