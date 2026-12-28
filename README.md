# Harbor #07865 — 物流调度·跨模块功能演进

订单 #16877（B4·专家·题号 #07865，$113）完整 Harbor 任务环境。全部素材原创虚构，离线可复现，CC0-1.0 + MIT（覆盖 AI 模型训练与评测并允许改写加工）。

## 目录结构

- `task.md`：任务目标、业务契约、Rubric 与验收映射
- `environment/`：Dockerfile、零依赖 Node 20 starter 服务与 6 类虚构夹具（`data/`）
- `solution/evolve.js`：参考解（批次规划、幂等、原子性、HMAC 事件日志重放、脱敏）
- `tests/grade.js`：黑盒判分器（MAIN + HELDOUT，10 项）
- `tests/mutate.js` / `tests/MUTATION_REPORT.md`：12 个单缺陷变异体与结果矩阵
- `tests/checkpoint.js`、`MILESTONES.md`、`DEPENDENCIES.md`、`CHECKPOINTS.md`：里程碑拆解、依赖图与检查点
- `trial_log.md`、`anti_cheat_audit.md`：模型试做与反作弊审计
- `SOURCES.md`、`LICENSE.md`、`uniqueness.json`、`uniqueness.sha256`：来源授权与唯一性清单

## 一键复现

```bash
npm test                  # 缺陷版 starter：2/10 PASS，EXIT=1
npm run verify:solution   # 参考解：10/10 PASS，EXIT=0
npm run mutate            # 12/12 KILLED
npm run checkpoint        # M1..M6 ALL_PASS (6/6)
sha256sum -c uniqueness.sha256

# Docker 等价复现（需 Docker 守护进程）
docker build -t harbor-07865 -f environment/Dockerfile .
docker run --rm harbor-07865 npm test
```

## 环境说明

本机验证使用 Node v22.23.4，零外部 npm 依赖、无网络调用；Dockerfile 指定官方 `node:20-alpine`，未在容器内构建（本机无 Docker 守护进程）。所有站点、车辆、司机、运单与手机号均为虚构测试值。
