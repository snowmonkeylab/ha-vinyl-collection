---
name: feature-intake
description: Turn a feature description into a spec'd GitHub Issue in snowmonkeylab/ha-vinyl-collection and queue it for the Claude worker. Use when James says "add feature", "/feature", "queue this", or describes a change he wants built for the vinyl collection integration.
---

# Feature intake

Turns James's plain-language description into a GitHub Issue that the cloud worker
can build without further questions, then queues it by adding `claude:ready`.

Repo: `snowmonkeylab/ha-vinyl-collection`. Use `gh` (Claude Code) or the connected
GitHub tools (chat).

## Steps

1. **Understand the ask.** Read the description. If something essential is missing
   (what the user sees, or which part: card, service, sensor, config), ask at most
   two short questions. Otherwise decide sensibly and list the decision under Notes.
2. **Look at the code** enough to write realistic acceptance criteria: which files
   are likely involved, existing patterns to follow. Don't design the implementation.
3. **Check for overlap.** List open issues and open PRs from `claude/` branches. If
   this touches the same area as one of them, add `Depends on #N` and tell James. If
   it duplicates one, say so and stop.
4. **Write the issue** in this format:

   ```markdown
   ## User story
   As a <who>, I want <what>, so that <why>.

   ## Acceptance criteria
   - [ ] <observable, testable outcome>
   - [ ] ...

   ## Notes
   - Likely areas: <files/components>
   - Decisions made at intake: <any>
   - Depends on #N   <!-- only if needed -->

   ## Out of scope
   - <anything explicitly not included>
   ```

   Title: short and imperative, e.g. "Add sort by year to the collection view".
5. **Show James the draft** (title and body) and file it once he's happy. If he
   said "just file it", file it straight away.
6. **File and queue:** create the issue, then add the `claude:ready` label. Adding
   the label starts the build automatically.
7. **Reply** with the issue number and link, plus any dependency you added. Keep it
   to two lines.

## Rules

- One feature per issue. Split large asks into several issues linked with
  `Depends on`.
- Acceptance criteria describe behaviour, not code.
- Never add `claude:ready` to an issue labelled `claude:hands-off`.
- Don't add the `<!-- claude-worker -->` marker: intake is James's own action.
