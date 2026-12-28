# Mutation report — Harbor #07865

Reference solution: solution/evolve.js; grader: tests/grade.js (MAIN + HELDOUT, 10 checks).

| ID | 变异 | 结果 |
|---|---|---|
| M01 | disable weight capacity check | KILLED |
| M02 | disable volume capacity check | KILLED |
| M03 | disable route window_end check | KILLED |
| M04 | disable driver minutes limit | KILLED |
| M05 | break plan idempotency | KILLED |
| M06 | disable audit event append | KILLED |
| M07 | disable HMAC/chain verification | KILLED |
| M08 | disable cross-depot authorization on plan | KILLED |
| M09 | bypass authentication as anonymous admin | KILLED |
| M10 | break atomicity with half-write on conflict | KILLED |
| M11 | leak depot secret in waybill response | KILLED |
| M12 | disable state machine guard on empty pending | KILLED |

MUTATION_RESULT killed=12/12 survived=0
