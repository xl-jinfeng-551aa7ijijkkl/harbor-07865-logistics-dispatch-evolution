# 检查点清单 — Harbor #07865

由 `npm run checkpoint`（`tests/checkpoint.js`）自动核对 M1–M6：

| 检查点 | 核对内容 | 判定命令 |
|---|---|---|
| M1 | `task.md`、`environment/Dockerfile`、`environment/package.json`、`environment/server.js`、`policy.json`、6 类 JSONL 夹具齐全且非空 | 文件存在性与数量 |
| M2 | 缺陷版 starter `npm test` 为 2/10 失败；参考解 `verify:solution` 为 10/10 通过 | 实跑 `tests/grade.js` |
| M3 | `tests/mutate.js` 与 `tests/MUTATION_REPORT.md` 存在，报告含 `killed=12/12 survived=0` | 报告断言 |
| M4 | `MILESTONES.md`、`DEPENDENCIES.md`、`CHECKPOINTS.md`、`tests/checkpoint.js` 齐全，依赖图含 M1..M6 | 文本断言 |
| M5 | `trial_log.md`、`anti_cheat_audit.md` 齐全，含 `verify:solution` 与 `A1` 审计项 | 文本断言 |
| M6 | `SOURCES.md`、`LICENSE.md`、`uniqueness.json`、`uniqueness.sha256` 齐全，清单中每个文件 SHA-256 逐条复算一致 | 逐文件 SHA-256 校验 |

一键复现：
```bash
npm run checkpoint     # CHECKPOINT_RESULT ALL_PASS (6/6)
sha256sum -c uniqueness.sha256
```
