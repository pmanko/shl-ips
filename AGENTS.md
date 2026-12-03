# Working in `shl-ips`

`shl-ips` is a SvelteKit + TypeScript web application (`pmanko/shl-ips`, forked from `uwcirg/shl-ips`).

## Architecture & Guardrails

- **Health Record Chat (`src/lib/components/app/HealthChat.svelte` + `src/routes/(common)/api/health-chat/+server.ts`):** Uses upstream `HealthChat.svelte` (`My Health -> Ask About My Data`) and `healthChatBackend.ts` to support both direct LLM gateway calls (`gateway`) and server-side FHIR condensation through `wahs-engine` (`wahs-engine`).
- **Fork PR Target Safety:** `origin` is `pmanko/shl-ips` and `upstream` is `uwcirg/shl-ips`. **Always pass `--repo pmanko/shl-ips`** to `gh pr create` / `gh pr view` unless explicitly upstreaming a change.

## Local Development & Verification

```bash
npm install
npm run check          # svelte-kit sync && svelte-check
npm run lint           # prettier --check
npm test               # vitest run
VITE_INSTANCE_ID=WAHealthSummary npm run build
npm run test:e2e       # playwright test (Chromium)
```

For local dev server preview: `npm run dev`.

## Git & PR Hygiene

- Never commit `.env` secrets, built `build/` output, or test artifacts.
- Push feature branches and open PRs against `pmanko/shl-ips` `main` early so CI workflows run immediately.
