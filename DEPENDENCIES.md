# 子任务依赖图 — Harbor #07865

```mermaid
graph TD
  M1[M1 环境与夹具<br/>Dockerfile + starter + 虚构 JSONL + task.md] --> M2[M2 参考解与黑盒判分器<br/>evolve.js + grade.js]
  M2 --> M3[M3 变异测试<br/>12 单缺陷变异体]
  M2 --> M4[M4 里程碑/依赖图/检查点<br/>checkpoint.js]
  M1 --> M4
  M2 --> M5[M5 模型试做与反作弊审计<br/>trial_log + anti_cheat_audit]
  M3 --> M5
  M3 --> M6[M6 组装自检与唯一性清单<br/>uniqueness.json/.sha256]
  M4 --> M6
  M5 --> M6
```

## ASCII 依赖图

```
M1 ──┬──> M2 ──┬──> M3 ──┬──> M5 ──┐
     │         │         ├──> M6 <─┤
     └─────────┴──> M4 ──┴─────────┘
```

## 关键依赖说明

- **M1 → M2**：参考解与判分器共享 `environment/data/` 的同一业务契约与 `policy.json`；夹具结构（站点/路线/车辆/运单字段）变更同时影响两者。
- **M2 → M3**：变异体由 `solution/evolve.js` 精确字符串替换生成，依赖参考解稳定形态；判分器新增 overvolume 夹具后才可杀死 M02，新增匿名管理员变异形态后才可杀死 M09。
- **M2 → M4**：`tests/checkpoint.js` 的 M2 检查点实跑 `grade.js` 与 `verify:solution`。
- **M3 → M5**：反作弊审计引用 12/12 变异矩阵证明判分器对 12 类单缺陷敏感，排除“判分形同虚设”。
- **M4/M5 → M6**：`uniqueness.json` 在全部文档与检查点定稿后才计算 SHA-256，避免自指与清单漂移。
