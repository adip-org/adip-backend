---
name: commit-and-pr
description: Use when committing, pushing or opening a pull request in adip-backend. Applies the team's branch, Conventional Commit and PR rules from CONTRIBUTING.md.
---

# Commit and open a pull request

Full rules: `CONTRIBUTING.md`. This is the short version. **Ask the person before you push or open a PR.**

## 1. Branch

- Work on `feature/<feature>` from the latest `develop`. Never commit on `main` or `develop`.
- Approved change request: `bugfix/CR-xxx`. Emergency from main: `hotfix/<name>`.

```bash
git switch develop
git pull --ff-only
git switch -c feature/<feature>        # or: git switch feature/<feature> if it exists
```

## 2. Check before committing (all must pass, paste the real output)

```bash
npm run lint
npm run build                # or npx nest build <service> for each service you touched
npm test
npm run test:e2e             # if your service has HTTP tests
```

## 3. Stage only your files

```bash
git status
git add apps/<service> database/migrations/<your files>   # only what you changed
git diff --cached                                         # read it
```

Never stage: `.env`, keys, `uploads/`, `dist/`, `node_modules/`, logs, or another owner's app.
`package.json` and `package-lock.json` change together, and only with Daniel's OK.

## 4. Commit message

```text
type(scope): imperative summary under 72 chars

Task: <real Trello task ID>
CI: <real CI ID(s)>
Reason: <why, if not obvious>
Tests: npm test → 42 passed; npm run test:e2e → 9 passed
```

- **type**: feat, fix, docs, refactor, test, chore, build, perf, style, ci
- **scope**: auth, crop, ai, review, notifications, reports, db, contracts, backend, docker, ci
- Add ` [CR-xxx]` to the subject only for a **real** approved change request.
- One logical change per commit.
- Never invent task IDs, CI IDs, CR numbers or test results. If you don't know one, leave the line out and tell the person.

Examples: `feat(crop): persist case before assessment`, `fix(review): deduplicate referral creation`.

## 5. Push and open the PR (after the person says yes)

```bash
git push -u origin feature/<feature>
gh pr create --base develop --title "<same as commit subject>" --body-file <filled template>
```

Fill **every** section of `.github/pull_request_template.md`: task, CI IDs, contract revision,
compatible mobile SHA, migrations, test commands **with real results**, limitations.
Request a reviewer who is not the author. Contract, migration, `libs/common` or Compose
changes need the owner's review too. Before asking for review, follow
`.agents/skills/superpowers/requesting-code-review/SKILL.md`.

## 6. After review

Follow `.agents/skills/superpowers/receiving-code-review/SKILL.md`. Re-run the checks after
changes. Never force-push a shared branch. Never merge without an independent approval.
