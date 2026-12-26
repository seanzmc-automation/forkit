# Findings and verification

Use one record for the task. On a PR, keep the outcome with the existing thread or PR description. For an audit, plan or task without a PR, use its report. Link existing evidence instead of copying it. Keep private details in the authorized private report. Writing a report grants no permission to post it.

## Review and handoff

1. Read the [review checklist](../AGENTS.md#review-guidelines) and relevant [decisions](decisions.md). Compare the base, reviewed commit and current head. Use read-only mode with automatic fixes off. Return findings without editing, posting or resolving threads.
2. Account for each review thread, each P0, P1 or P2 from summaries or audits, and each accepted requirement. Use its source link or a stable item ID. Identify the affected path, reachable scenario, impact, confidence and what would prove the claim.
3. The implementation owner keeps the same items through revisions and handoffs. For each, record the decision, target or fix commit, [verification result](verification.md) and next action. Carry unverified items forward with an owner. Explain changed, rejected or deferred recommendations. Reconcile the original list before declaring the work complete.

One line per item is enough when it links to the details. Use `source · decision · target or fix · check and result · remaining action and owner`. If there are no findings, report the checks and any gaps.

## Remediation

Verify the defect and the proposed remedy separately. Fix confirmed in-scope regressions on the same branch. Ask the project owner before a change involving a meaningful architectural, behavioral, security or release tradeoff. Continue unaffected work.

| Outcome | Evidence to record |
|---|---|
| Open or awaiting verification | Missing step, effect and next owner. A change without a passing check stays here. |
| Fixed | Fix commit and passing regression check on the current head. |
| Invalid or no longer applicable | Test, reachable code path or authoritative requirement that disproves the claim. |
| Duplicate | Original item, its evidence and current outcome. Preserve any open blocker. |
| Deferred | Only for a nonblocking P2 or suggestion. Give the reason, evidence of limited impact and tracked follow-up. |
| Accepted risk | Explicit project owner decision, scope and conditions for reconsideration. Never accept a blocker on the owner's behalf. |

Resolve a thread only with explicit authority and a supported outcome. Green CI, an outdated diff, silence or a resolved flag alone cannot establish that a defect was addressed.

## Before merge

- Re-read the current head, PR comments, reviews and all review threads, including outdated ones. Require zero unresolved threads at every severity. An open P0 or P1 blocks merge even outside GitHub. Report missing evidence or inaccessible history.
- Confirm that the acceptance criteria are met, the branch is up to date, [required checks](../CONTRIBUTING.md#repo-settings-maintainer-one-time) pass on the current head and no blockers remain.
- Compare the commit Codex reviewed with the current head. Codex reviews when a PR opens or leaves draft, not after each push. List later commits in the PR description. If any of them does more than apply a reviewed remedy with a passing regression check or merge `main` without conflicts, ask the project owner to comment `@codex review` and wait for that result before recommending a merge.
- For material risks to access, privacy, data integrity, room behavior, client compatibility or releases, require one independent review covering that risk and revision. Identify the reviewer, commit and conclusion. The implementer, its forks, its own review commands and its planner or executor cannot supply it.
- If the head changes, recheck affected evidence. A correction matching the reviewed remedy with a passing regression check needs no second review unless new risk emerges. Stop at the recommendation unless merge is authorized.
