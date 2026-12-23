# Security Policy

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security or privacy vulnerabilities.

Instead, report issues privately using either:
- **GitHub Private Vulnerability Reporting:** use the *Report a vulnerability* button under the **Security** tab of `seanzmc/forkit` (when enabled), or
- **Email:** [support.forkit@seanzmc.com](mailto:support.forkit@seanzmc.com) with the subject prefix `[ForkIt Security]`.

Please include steps to reproduce, the affected route/screen or file, and the potential impact. Reports are acknowledged within 7 days.

## Scope notes

ForkIt has no user accounts. Room state (aliases, swipes, notification tokens, shared recipes and dine-out search coordinates) lives in server memory only for the life of a session. The one persistent server store is a private SQLite database of recipe reports and author suspensions, described in [recipe moderation](docs/recipe-moderation.md). Reports involving room/member impersonation, unauthorized data exposure in logs or responses, API/WebSocket abuse or resource exhaustion, HTML/header injection, or leaked provider credentials are highest priority.
