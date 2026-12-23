# Verification evidence

For each [finding or accepted requirement](workflow.md), show what was checked, against which revision or live target, what happened and what remains unverified. Reuse the relevant test, run or source link. If a check cannot run, state the failed step and the next check.

| Claim | Useful proof |
|---|---|
| A bug was fixed | Reproduce the failure where practical. Run a focused regression check on the current head. For a shared contract, include older and current clients. |
| A rule or setting changed | Compare before and after on the intended target. Read the saved value back. Record observed enforcement separately from configuration. |
| Instructions changed | Check the entry points, links, commands and stopping conditions. Record whether a fresh session actually followed them. |
| A screen or interaction changed | Use native screenshots for UI and a short local recording for user-facing behavior. Capture both when both apply. Identify the revision, platform, device, OS and build. |
| A release reached users | Follow the [release guide](release.md). Distinguish builds, submissions, approvals, distribution and device verification by platform. |

For ordinary shared UI, use one representative platform. Test affected platforms for native changes and both for cross-platform risk or major release candidates. Inspect the images and replay the video or inspect extracted frames. Disclose any timing limitations. Use audio for sound changes and both participants for multiplayer behavior.

Use fictional data. Keep raw captures and sensitive details outside Git. Hosting, attaching or uploading evidence requires separate permission. Summarize the result safely when the evidence must remain private.

Run the [normal local checks](../CONTRIBUTING.md#flow) before a PR. Passing CI covers the checks it ran. Verify each specific claim separately.
