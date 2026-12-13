## What changes?

<!-- Short description. Related issue: #... -->

## For a new or changed bank parser

- Bank and file type:
- Export it mimics (channel, period):

## Checklist

- [ ] Tests, lint and type check pass (`npm run lint && npm run typecheck && npm test`)
- [ ] A test was added for the behavior change or fix
- [ ] **Test data is entirely made up: no real names, IBANs, card numbers, national ID numbers or amounts**
- [ ] If the output format changed, `schema/statement.schema.json` and `docs/format.md` were updated
- [ ] User-facing changes were added to `CHANGELOG.md`
