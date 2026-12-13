# Contributing to the FarmWise backend

Follow the original approved SCMP, [README](README.md) and [parallel development guide](docs/development/parallel-development.md). Each owner works inside their assigned app; Daniel coordinates workspace, Docker and CI; Habib coordinates auth/security; Eyobed approves contract coordination; Dureti updates configuration records; Robel supports QA and reports. Robel is SCM-only; Eyobed must make substantive assessed SCD report integration contributions and instructor acceptance is to be confirmed.

## Branch and review rules

| Branch | Use |
|---|---|
| main | Approved snapshots/releases |
| develop | Reviewed integrated development |
| feature/<feature> | Normal development from develop |
| bugfix/CR-xxx | Approved change request |
| hotfix/<name> | Authorized emergency correction from main; reconcile develop |

No direct development pushes to main/develop, force push on shared branches, retagging or self-approval. Obtain at least one independent review and passing checks before merge. If rulesets cannot be enforced, record actual manual approval. Follow existing CCB rules: quorum four including Eyobed and Daniel for baseline changes; emergency CR within 48 hours. Capture evidence before deleting branches. No manufactured CRs or history.

## Commit rules

Conventional Commits: `type(scope): imperative summary` (aim 72 characters). Use feat, fix, docs, refactor, test, chore, build, ci, perf or style. Scope auth, crop, ai, review, notifications, reports, db, contracts, backend, docker or ci. One logical change; commit dependency manifest and lockfile together. Link actual task ID, CI IDs and approved CR in body or PR. Do not invent IDs. Examples:

```text
feat(auth): add seeded account login
feat(crop): persist case before assessment
fix(review): deduplicate referral creation [CR-001]
refactor(ai): isolate model provider adapter
test(notifications): verify event replay
ci(backend): build all six services
```

CR-001 is illustrative only. Body or PR records Task, CI, Reason, Tests (command and actual result), full ADIP-CR identifier if applicable.

## Daily workflow

```bash
git status
git switch develop
git pull --ff-only
git switch -c feature/expert-review
# implement your assigned slice
cd src/backend
npm ci
npx nest build expert-review
npm test -- --runInBand
cd ../..
git status
git add src/backend/apps/expert-review
git diff --cached
git commit -m "feat(review): implement referral queue"
git push -u origin feature/expert-review
```

Adjust to actual paths and scripts. Run lint and relevant HTTP/integration tests; inspect scripts before running format/fix commands that affect unrelated files. PR to develop, link Trello, CIs, contract revision and related mobile SHA, request reviewer, resolve comments, rerun checks, merge only after approval. Update CI register with actual revision and task board evidence. Shared migration/contract/dependency changes need owners' review before integration. Coordinate both repository SHAs in BL1/BL2/BL3 and release manifests; do not move existing tags.
