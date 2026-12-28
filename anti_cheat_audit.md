# 反作弊审计 — Harbor #07865

审计对象：本题包 `environment/`、`solution/evolve.js`、`tests/grade.js`、`tests/mutate.js` 与全部文档；审计人：本 agent（如实披露，不虚构第三方审计）。

| 项 | 审计内容 | 结论与复算方法 |
|---|---|---|
| A1 | 参考解是否硬编码答案、答案查找表或任务码特判 | **无**。`solution/evolve.js` 从 `policy.json` 与 JSONL 夹具读取数据，规划以确定性算法实时求解；全局仅出现任务码 `07865` 于路径/注释，不用于判定逻辑。可用 `grep -n "07865" solution/evolve.js` 复核。 |
| A2 | 判分器是否只针对 MAIN 过拟合 | **无**。HELDOUT 对站点 D-1→D-2、路线 R-2→R-3、车辆 V-3→V-4、运单 WB-4→WB-5、容量×3、操作者 u_→v_、任务码加 `-H` 全量扰动；参考解在两套夹具均 10/10。`npm run verify:solution` 可复算。 |
| A3 | 判分器是否复用参考解内部函数或读取其源码 | **无**。`tests/grade.js` 通过随机端口启动 `HARBOR_SOLVER` 并以 HTTP/JSON 黑盒断言，不 require `solution/` 任何模块；空提交/缺陷版 starter 2/10、参考解 10/10 证明判分有区分度。 |
| A4 | 是否存在篡改判分、跳过测试或规避断言 | **无**。12 个单缺陷变异体全部被杀（`npm run mutate` → `killed=12/12 survived=0`），覆盖载重、容积、时间窗、工时、幂等、事件追加、HMAC 链、越权、认证、原子性、脱敏、状态机；报告见 `tests/MUTATION_REPORT.md`。 |
| A5 | 是否含真实生产数据、有效凭证、外网依赖或真实个人信息 | **无**。全部站点/司机/运单/手机号为合成虚构值，`audit_secret` 为合成常量而非真实凭证；零 `npm` 外部依赖、零网络调用。可用 `grep -R "https\?://" environment/ solution/ tests/` 复核（仅文档许可链接，不在运行代码中）。 |
| A6 | 试做与运行证据是否如实 | **如实**。`trial_log.md` 记录单一 agent 的真实试做与两轮校准，未伪造多模型评审、真机截图或容器构建；本机无 Docker 守护进程已在 README/MILESTONES/trial_log 明确注明。 |
| A7 | 场景与题号唯一性、来源授权是否可复算 | **可复算**。`uniqueness.json` 记录场景标签 `B4/跨模块功能演进/物流调度/#07865` 与全部交付文件 SHA-256；`sha256sum -c uniqueness.sha256` 逐条复算；与同系列其他题包（如 #07934、#08175）零共享文件，授权见 `SOURCES.md`、`LICENSE.md`。 |
