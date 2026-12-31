# Working on Fun Roads

- Ask the user instead of guessing, and build in steps.
- Give each update its own `feature/<name>` branch, then merge it into `main` with `git merge --no-ff`. Run the tests and build first.
- `main` is what Vercel publishes.
- After every couple of updates, ask the user whether to tag a release and what version to use. Never tag without asking. The first release is `v1-beta`.
- Design follows the skills in `.claude/skills` (apple-design, unslop, impeccable).
