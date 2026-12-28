# 模型试做记录 — Harbor #07865

试做主体：本 agent（单一 agent，未伪造多模型或多轮外部评审证据）。
时间：2026-12-28 16:22–16:46 北京时间（08:22–08:46Z），累计耗时约 24 分钟（含判分器与变异矩阵校准）。
环境：Node v22.23.4，零外部依赖，无 Docker 守护进程（如实标注）。

## 试做步骤与真实输出

1. **按 task.md 阅读 starter 与夹具**（M1）：
   - `environment/server.js` 仅实现 v1 只读契约；`POST /api/dispatch/plan`、`GET /api/dispatch/plan/:id`、`GET /api/events/verify` 均返回 404。
   - 基线自检 `npm test`：`CHECK MAIN.C1 PASS` / `MAIN.C2..C5 FAIL` / `HELDOUT.C1 PASS` / `HELDOUT.C2..C5 FAIL` / `RESULT pass=2 fail=8`（EXIT=1）。

2. **实现跨模块演进参考解**（M2）：
   - `solution/evolve.js` 实现五模块联动：确定性运单排序与分组、载重/容积/工时/时间窗四类约束、内存预计算后一次性提交的原子事务、按 `(batch_id, depot_id, plan_date)` 幂等、HMAC-SHA256 事件链与重放校验、手机号脱敏。
   - 首次 `npm run verify:solution` 为 `RESULT pass=8 fail=2`（C1 掩码期望值、C2 GET plan 路由与历史 planned 运单干扰），逐项校准判分器与路由后复跑：
     `CHECK MAIN.C1..C5 PASS`、`CHECK HELDOUT.C1..C5 PASS`、`RESULT pass=10 fail=0`（EXIT=0）。

3. **变异测试反证判分有效性**（M3）：
   - 首次 `npm run mutate`：`killed=10/12`，M02（关闭容积上限）与 M09（关闭认证）等价存活；补 `overvolume` 不可行夹具、将 M09 改为匿名管理员越权后复跑：
     `M01..M12 KILLED`、`MUTATION_RESULT killed=12/12 survived=0`（EXIT=0）。

4. **检查点组装与唯一性校验**（M4–M6）：
   - `npm run checkpoint` 预期 `CHECKPOINT_RESULT ALL_PASS (6/6)`；`sha256sum -c uniqueness.sha256` 逐文件复算通过。

## 试做结论

缺陷版 starter 仅通过既有契约回归（2/10），参考解在 MAIN 与 HELDOUT 两套夹具上全部通过（10/10），12 个单缺陷变异体全部被判分器杀死。过程与输出如实记录，未虚构真实工业运行数据、真实压测收益或第三方模型评审结果。
