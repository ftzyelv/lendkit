# Try the $36 decision

Run `node serve.mjs` with Node.js 22+ and open [LendKit](http://127.0.0.1:4816/). Local rules are sufficient.

1. **Start with Saturday.** The lowest rental fee is $6. The $35 refundable deposit brings the pickup total to $41.
2. **Choose Compare $36 options.** Look for `read_plan` and the unchanged $41 plan. Two stops require $9 plus $27, leaving $0. One stop requires $10 plus $22, leaving $4. Choose **Keep current plan** to dismiss the preview without applying a limit, then compare again.
3. **Choose 1 stop.** Check that the pickup limit is now $36 and the total is $32. The extra dollar in fees buys one fewer stop and leaves four more dollars in hand.
4. **Review demo pass.** On a narrow screen, open **More** first. Cancel once and check that no pass appears. Review again and confirm. Only the current plan gets a demo pass.
5. **Switch to Sun.** The old pass is invalid. The $36 limit stays in place. The minimum is $46, leaving a $10 shortfall. The planner does not raise the limit.

## Further checks after Reset

- Type **I only have $31**. The minimum is $32 and the gap is $1. The original plan stays in place.
- Choose **Preview a $25 deposit limit** and check that the current deposit limit is still $60. Choose **Apply $25 deposit limit** and inspect the proposal. Cancel to keep $60 or confirm to set $25.
- Ask **What’s the deposit?** or **How far apart are the two branches?** The demo assumes an on-time return in good condition and has no route-distance or transportation cost data.
- Use the footer to inspect the manifest and network. **Source & tests** opens the [GitHub repository](https://github.com/ftzyelv/lendkit). Clone it or download and extract the [source ZIP](https://lendkit.clean-tang-3661.chatgpt.site/LendKit-v5-Source.zip). Run `node verify-plans.mjs` from the source directory for the independent grid.
