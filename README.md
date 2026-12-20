[Live demo](https://lendkit.clean-tang-3661.chatgpt.site/) · [Agent manifest](https://lendkit.clean-tang-3661.chatgpt.site/agent-manifest.json) · [Agent network](https://lendkit.clean-tang-3661.chatgpt.site/lendkit.network.json) · Offline check `node verify-plans.mjs`

# LendKit

A $6 rental fee can mean **$41 due at pickup**. With $36 in hand, would you pay another dollar in rental fees to skip a stop and leave with four dollars more? LendKit puts both quotes side by side and waits for your choice.

This is the **LendKit v5** source release. Inspect [the manifest](agent-manifest.json) and [the network](lendkit.network.json) locally, or use the public links above. The [source ZIP](https://lendkit.clean-tang-3661.chatgpt.site/LendKit-v5-Source.zip) includes the planner, browser runtime, sample data, tests, licenses and walkthrough.

## Run in a browser

Use Node.js 22 or later. No package install, account, hosted backend or model key is required.

```sh
node serve.mjs
```

Open [the local site](http://127.0.0.1:4816/). Choose **Compare $36 options**. The tool trace shows `read_plan` and the $41 plan stays in place. Choose either card to apply the $36 limit, or keep the current plan. See the [short walkthrough](DEMO.md) for the confirmation and invalidation steps.

| Saturday sample | Stops | Rental fee | Refundable deposit | Due at pickup | Left from $36 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lowest fee without a pickup limit | 2 | $6 | $35 | $41 | Over by $5 |
| Fewer stops without a pickup limit | 1 | $9 | $40 | $49 | Over by $13 |
| Lowest fee within $36 | 2 | $9 | $27 | $36 | $0 |
| Fewer stops within $36 | 1 | $10 | $22 | $32 | $4 |

The one-stop kit within budget requires a $5 smaller deposit and a $1 higher fee. The $4 difference is money available immediately after pickup. The fee is nonrefundable. The deposit comes back when the kit is returned on time and in good condition.

One fictional tool library has two pickup branches and ten sample items. Prices are whole US dollars per rental. Distance, travel time and transportation costs are excluded. No live stock queries, reservations or payments occur.

## Reproduce the checks

```sh
node verify-plans.mjs
node --test --test-reporter=spec tests/*.test.mjs
node build.mjs
```

- **Independent grid.** [verify-plans.mjs](verify-plans.mjs) only needs [planner.mjs](planner.mjs) beside it and Node.js 18+. It enumerates all available item subsets independently, compares the best and fewer-stop results, and checks the minimum due and shortfall for cash-only failures. A mismatch exits nonzero and prints the inputs.
- **Coverage.** Two days × 15 nonempty task sets × two stop limits × five fee budgets × three deposit limits × four pickup limits = **3,600** cases. The bundled catalog gives 2,168 feasible and 1,432 infeasible cases, 402 with a fewer-stop alternative and 100 cash-only shortfalls. The $36 limit appears in 900 cases, the $25 deposit limit in 1,200, and both in 300. This is a bounded grid.
- **Automated tests.** The 63 Node tests cover planning, discovery, browser entry syntax, chat policy, provider configuration, stale revisions, consent and the verifier. The suite uses no live provider.
- **Portable build.** Open the generated `LendKit.html` directly for the manual planner only. Run the server above to use the agent, guided examples and JSON links.

## How it works

1. [One front agent](lendkit.network.json) named `move_planner` uses the Cognizant browser [runtime](runtime/README.md) and [four website tools](site-actions.js). The [manifest](agent-manifest.json) advertises network metadata. The peer policy is closed. No external agent is connected.
2. [Guided chat](local.mjs) recognizes a bounded set of phrases. [Chat policy](chat.mjs) restricts tools and validates calls and arguments for the current turn. A comparison can call only `read_plan`. [The UI](agent.mjs) renders verified tool results for both local and model chat.
3. [The planner](planner.mjs) covers all requested tasks with nonredundant items, enforces day, stop, rental fee, deposit and pickup limits, then ranks feasible kits by fee, stops, deposit and item count. A lower stop count is offered only when it fits the same limits.
4. Chat requests to change limits or routes require an on-page decision for an actual change. Choosing a card applies that exact quote after [the store](store.mjs) rechecks its revision. Manual controls and the separate direct-tool buttons act on a click. `issue_pickup_pass` requires confirmation for the current revision. Changing the plan invalidates the demo pass.
5. Optional model chat uses the visitor's browser and selected [provider](providers.mjs). The key, messages and demo plan go directly to the chosen endpoint. Provider charges may apply. The page keeps the key in memory for this tab. Disconnect or reload to clear it. A provider must support browser access, streaming and tool calls. The scripted checks do not verify live provider availability.

## Adapt the catalog

For a tool library with the same moving tasks, edit the ten `ITEMS` rows and the two branch display names in [planner.mjs](planner.mjs). Keep unique IDs and valid branch, task and day references. Each row specifies the tasks it covers, rental fee, refundable deposit, illustrative purchase price and available pickup days.

For a campus equipment desk, change `TASKS`, `BRANCHES` and `ITEMS` together. Update sample limits in `store.mjs`, task icons and labels, prompts, example amounts, and the corresponding tests. Use trusted catalog text. The demo's `cashCap` value 999 represents no limit, so explicit pickup limits run from $0 to $998. Keep the catalog small because the subset search grows exponentially.

Run the independent grid again. [The camera example](tests/verifier.test.mjs) exercises a one-task catalog with 240 cases and checks that a $1 error in the shortfall fails the test.

## Stage One and licensing

Start the loopback server, then run the organizer's [checker](https://github.com/cognizant-ai-labs/agentic-web/tree/295c757a81b70408c2fc8dce4f69ebde1fa45461/conformance) from the root of its own checkout with its prerequisites installed.

```sh
node conformance/check_site.mjs http://127.0.0.1:4816/ --local-site --scripted-only --timeout 90000
```

Local HTTP produces an HTTPS warning. This command skips the real model check. The public site serves a separate source ZIP. To host a fork, update the site links in the docs and point the footer at your own repository. Keep test files and development tools out of the live module graph.

Original LendKit code, sample data, tests and documentation use the [MIT license](LICENSE). The unchanged upstream browser runtime has its own [Apache-2.0 license](LICENSE.runtime) and embedded notices. See [third-party notices](THIRD_PARTY_NOTICES.md) for provenance and attribution.
