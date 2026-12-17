# Skills for agents

Each folder is a skill: a method, written so that an agent can follow it. Claude Code reads them from
`.claude/skills/`. Copy the ones you want there:

```bash
mkdir -p .claude/skills
cp -r node_modules/@oroi-games-studios/proofbook/skills/write-an-extension .claude/skills/
```

They name the guides by file (`writing-pages.md`, `choosing-checks.md`). Those are in
`node_modules/@oroi-games-studios/proofbook/docs/`.

## Making pages better

Run on one product, in this order. Value comes first, since a feature that is dropped needs no other work.

| Skill | It asks |
|---|---|
| [value-check](value-check/SKILL.md) | Who is each feature for, and would they miss it? |
| [requirement-quality](requirement-quality/SKILL.md) | Is each requirement one statement that could fail? |
| [find-contradictions](find-contradictions/SKILL.md) | Do the pages agree? |
| [proof-strength](proof-strength/SKILL.md) | Would the checks fail if people stopped getting the value? |
| [build-readiness](build-readiness/SKILL.md) | Could someone build from this without asking? |
| [plain-language](plain-language/SKILL.md) | Is it short, clear and to the point? |

Have each done by an agent that did not do the one before.

## Proving them

| Skill | It does |
|---|---|
| [write-an-extension](write-an-extension/SKILL.md) | Writes or extends a product's extension, from its pages, and shows that it can be believed |
