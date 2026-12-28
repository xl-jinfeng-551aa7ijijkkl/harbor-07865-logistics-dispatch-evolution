# Harbor 任务说明 — 物流调度·跨模块功能演进（#07865）

- **场景标签**：`B4/跨模块功能演进/物流调度/#07865`
- **难度**：专家（Ultra Long Horizon；复杂度来自运单、路由、运力、调度、事件日志五模块间的相互依赖）
- **授权**：原创合成虚构素材，CC0-1.0 + MIT（覆盖 AI 模型训练与评测并允许改写加工）
- **离线可复现**：Node 20，零外部 npm 依赖，无外网调用；所有站点编号、车辆、司机、手机号、运单均为虚构测试值，不含真实生产数据或有效凭证

## 1. 任务目标

`environment/server.js` 是物流调度系统 v1 的只读服务（运单、车队、路线、事件查询），已实现稳定的既有业务契约。请在不破坏 v1 契约（状态码、字段、排序/过滤语义、脱敏规则）的前提下，完成**跨模块功能演进**，使下列要求同时成立：

1. **新增批次调度规划**：实现 `POST /api/dispatch/plan`（body `{batch_id, depot_id, plan_date}`）与 `GET /api/dispatch/plan/:id`。按 `priority DESC, waybill_id ASC` 的确定性顺序，将指定站点的 `pending` 运单分配到同站点车辆；同时满足车辆载重、容积、司机工时（含等待时长）、路线时间窗（`window_start`/`window_end`）四类约束。
2. **跨模块原子一致性**：一次规划要么全部运单分配成功，要么整体回滚并返回 409；不得出现半写入（运单已变 `planned`、运力已扣减但计划未落库）。成功时一次性更新运单 `status=planned` 与 `plan_id`、车辆 `used_kg`/`used_m3`/`used_minutes`、`plans` 与事件日志。
3. **幂等性**：相同 `(batch_id, depot_id, plan_date)` 重复调用必须返回同一 `plan_id` 与相同指派，且不得二次扣减运力或重复追加事件。
4. **权限与输入校验**：`X-Actor-Id`/`X-Actor-Role` 须与 `actors.jsonl` 一致（否则 401）；规划角色限 `dispatcher`/`supervisor`/`admin` 且站点归属匹配（否则 403）；`batch_id` `^B-\d{4}$`、`depot_id` `^D-\d{4}$`、`plan_date` `^\d{4}-\d{2}-\d{2}$` 且无控制字符（否则 400）；无待规划运单返回 409。
5. **防篡改事件日志**：`events.jsonl` 以 `seq`/`prev_hash`/HMAC-SHA256 串行追加；`GET /api/events/verify` 逐条校验序号、链节、HMAC，并重放所有 `plan.created` 事件核对运单状态与车队消耗；任意历史条目被篡改后返回 `ok:false`，恢复后返回 `ok:true`。
6. **数据脱敏**：任何响应不得出现完整 `driver_phone`、`recipient_phone` 或站点 `depot_secret`；手机号仅保留后 4 位，其余以 `*` 掩码。

## 2. 输入素材与 API 契约

`environment/data/`：`policy.json`（任务码 `07865`、正则、角色白名单、480 分钟工时上限、合成审计密钥）、`depots.jsonl`（3 站点）、`routes.jsonl`（6 路线，含时间窗与时长）、`fleet.jsonl`（8 车辆，含载重/容积/工时上限与虚构司机电话）、`actors.jsonl`（6 操作者）、`waybills.jsonl`（18 运单，14 `pending` + 4 历史态）。认证头 `X-Actor-Id`、`X-Actor-Role` 仅为演示身份，非真实凭证。

| 方法 | 路径 | 契约 |
|---|---|---|
| GET | `/api/health` | 200 `{ok:true, task:"07865"}` |
| GET | `/api/waybills?depot=&status=&sort=&order=` | 200 `{items,count}`；排序字段 `waybill_id/weight_kg/volume_m3/priority` |
| GET | `/api/waybills/:id` | 200 单条；越权 403；不存在 404；非法 ID 400 |
| GET | `/api/fleet?depot=` / `/api/routes?depot=` | 200 `{items,count}` |
| GET | `/api/events?limit=` | 200 `{items,count}` |
| POST | `/api/dispatch/plan` | 201 新建计划 / 200 幂等命中 / 400 非法输入 / 403 权限 / 409 不可行或无待规划 |
| GET | `/api/dispatch/plan/:id` | 200 计划详情；越权 403；不存在 404 |
| GET | `/api/events/verify` | 200 `{ok:true,count,replay_ok:true}` 或 `{ok:false,broken_at,reason}` |

规划算法参考：`start = max(vehicle.clock, route.window_start)`，`finish = start + route.duration_minutes`，工时增量 `finish - vehicle.clock`，要求 `used_minutes + 增量 <= min(max_minutes, 480)` 且 `finish <= route.window_end`。

## 3. 判分与复现

`tests/grade.js` 黑盒启动任意 `HARBOR_SOLVER` 指向的服务，在 **MAIN** 与 **HELDOUT**（站点 D-1→D-2、路线 R-2→R-3、车辆 V-3→V-4、运单 WB-4→WB-5、容量×3、操作者 u_→v_、任务码加 `-H` 的扰动集）各跑 5 组检查（C1 既有契约回归、C2 跨模块规划正确性、C3 幂等与 4 类不可行回滚、C4 安全/输入/状态机/脱敏、C5 事件日志重放与篡改检测），共 10 项。

```bash
npm test                  # 缺陷版 starter：2/10 PASS，EXIT=1
npm run verify:solution   # 参考解 solution/evolve.js：10/10 PASS，EXIT=0
npm run mutate            # 12 个单缺陷变异体：12/12 KILLED
npm run checkpoint        # M1..M6 逐检查点核对
sha256sum -c uniqueness.sha256
```

Docker 等价复现（需 Docker 守护进程）：
```bash
docker build -t harbor-07865 -f environment/Dockerfile .
docker run --rm harbor-07865 npm test
```

## 4. Rubric（与订单验收标准逐条对应）

| 验收 | 判定依据 |
|---|---|
| 1. 四部分齐全、稳定复现 | `task.md` + `environment/`（Dockerfile + starter + 6 类离线夹具）+ `solution/evolve.js` + `tests/grade.js`；固定数据、零外网、随机端口 |
| 2. 参考解通过、空提交不通过 | `npm run verify:solution` 10/10；`npm test` 2/10（仅 C1 既有契约通过，跨模块演进 8 项全失败） |
| 3. 变异测试附结果 | `tests/mutate.js` + `tests/MUTATION_REPORT.md`，12/12 KILLED |
| 4. 里程碑/依赖图/检查点 | `MILESTONES.md`（含时间戳/等待时长/token 记录）、`DEPENDENCIES.md`、`CHECKPOINTS.md`、`tests/checkpoint.js` |
| 5. 模型试做与反作弊审计 | `trial_log.md`、`anti_cheat_audit.md`（如实单 agent 试做） |
| 6. 来源与授权、唯一性 | `SOURCES.md`、`LICENSE.md`、`uniqueness.json`、`uniqueness.sha256` |
