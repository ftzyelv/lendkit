# Third-party notices

The [LendKit MIT license](LICENSE) covers original LendKit code, sample data,
tests and documentation. Third-party materials retain their own licenses and
attribution, including the entire `runtime/` directory.

## Cognizant Agentic Web browser runtime

LendKit includes an unchanged copy of
[`examples/marrow_point_pizza_agentified/runtime/`](https://github.com/cognizant-ai-labs/agentic-web/tree/295c757a81b70408c2fc8dce4f69ebde1fa45461/examples/marrow_point_pizza_agentified/runtime)
from `cognizant-ai-labs/agentic-web` at commit
`295c757a81b70408c2fc8dce4f69ebde1fa45461`. All 39 files are included under
[`runtime/`](runtime/). The [runtime README](runtime/README.md) documents
its origin in [nsdeploy](https://github.com/cognizant-ai-lab/nsdeploy)
at revision `53a787c` and the changes made by the upstream Agentic Web project.
LendKit keeps its own action handlers and confirmation logic outside this tree.

The Apache License, Version 2.0 is included in both
[`LICENSE.runtime`](LICENSE.runtime) (the upstream repository license) and
[`runtime/LICENSE.txt`](runtime/LICENSE.txt) (the runtime copy).
The cited Agentic Web revision contains no separate `NOTICE` file.
Retain the applicable license texts, attribution and change notices when
redistributing the runtime. Mark any files you modify as changed.

## Notices embedded in the browser bundle

[`runtime/generated/agent-runner.bundle.js`](runtime/generated/agent-runner.bundle.js)
retains the following third-party MIT notices.

- [JSON-Patch](https://github.com/Starcounter-Jack/JSON-Patch) — (c) 2013-2021 Joachim Wester and (c) 2017-2022 Joachim Wester.
- [js-sha256](https://github.com/emn178/js-sha256) 0.11.1 — Copyright Chen, Yi-Cyuan 2014-2025.

The MIT permission, inclusion condition and warranty disclaimer reproduced in
[`LICENSE`](LICENSE) apply to those components under their respective
copyright notices above. This list records the explicit MIT notices in the
bundle. The upstream snapshot does not supply a complete dependency lockfile.

## External services

LendKit's local scripts and tests use Node.js built-ins. The browser runtime
is distributed with the project. Optional model services are external and
subject to their providers' terms.
