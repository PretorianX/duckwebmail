# Contributing

Thanks for your interest in improving DuckWebmail.

## Development

- GitHub Packages auth (required even though the design-system package is public):

```bash
eval "$(./scripts/ensure-github-packages-auth.sh --export)"
```

- Install dependencies: `npm ci`
- Run the app: `npm run dev`
- Run tests: `npm test`
- Run lint: `npm run lint`

## Pull requests

- Keep changes focused and straightforward.
- Add tests for behavior changes.
- Ensure `npm test` and `npm run lint` pass.


