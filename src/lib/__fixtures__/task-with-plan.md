---
id: hub-gjqt4
title: Kostra aplikace a nasazení na GitHub Pages
status: review
priority: high
parent: hub-w8m3d
assignee: agent:claude-code
repo:
pr: https://github.com/SuperEddie17/hub-app/pull/1
blocked:
plan-approval: true
claimed-at: 2026-11-29T13:21:00Z
labels: [infra]
created: 2026-11-29
---
# Kostra aplikace a nasazení na GitHub Pages

## Popis
Založit repo `hub-app`: výběr stacku, struktura projektu, PWA manifest a service worker, spouštění testů a automatické nasazení z `main` na GitHub Pages.

Je to první task. Na něm stojí všechny ostatní.

## Acceptance Criteria
- [ ] Aplikace je dostupná na GitHub Pages a jde nainstalovat jako PWA na telefonu.
- [ ] Push do `main` aplikaci automaticky nasadí.
- [ ] README popisuje lokální spuštění a testy.
- [ ] Testy běží jedním příkazem a v CI na každém PR.

## Implementation Plan
**Stack (návrh):** Vite + TypeScript + Preact. Preact (~4 kB) dává komponenty pro nástěnku a detail bez váhy Reactu. TypeScript pomůže agentům i u parseru hlavičky a API klienta. Alternativa bez build kroku (čisté ES moduly) je jednodušší na start, ale hůř se testuje a roste.

1. **Výchozí stav repa.** `hub-app` je prázdné a PR potřebuje cílovou větev `main`. Owner vytvoří první commit (např. README přes GitHub UI), nebo mi výslovně povolí jeden úvodní prázdný commit do `main`.
2. **Větev `hub-gjqt4-kostra`:** `npm create vite` (preact-ts), struktura `src/` (`app/`, `lib/`, `ui/`), ESLint + Prettier, `strict` TypeScript.
3. **PWA:** `vite-plugin-pwa`: manifest (název „Hub“, ikony, `display: standalone`, tmavá/světlá theme-color), service worker cachuje jen statické soubory aplikace, nikdy odpovědi GitHub API.
4. **Testy:** Vitest + `@testing-library/preact`, jeden smoke test, `npm test`.
5. **CI:** GitHub Actions `ci.yml` na každý PR: install, lint, typecheck, test, build.
6. **Nasazení:** `deploy.yml` na push do `main`: build a `actions/deploy-pages`. Vite `base: '/hub-app/'`. Owner jednorázově zapne v Settings → Pages zdroj „GitHub Actions“.
7. **Bezpečnost:** CSP v `index.html` s `connect-src https://api.github.com`, žádné skripty třetích stran.
8. **README:** lokální spuštění (`npm i`, `npm run dev`), testy, nasazení.
9. Otevřít PR, do tasku `pr:` a `status: review`.

**Mimo rozsah:** přihlášení, API klient a UI nástěnky (samostatné tasky).

## Log
- 2026-11-29 agent:claude-code: Založeno při rozpadu jádra aplikace.
- 2026-11-29 agent:claude-code: Posunuto do todo na pokyn Ownera.
- 2026-11-29 agent:claude-code: Claim, začínám plán.
- 2026-11-29 agent:claude-code: Implementation Plan zapsán, čeká na schválení. Otázky: stack Vite + TS + Preact? Kdo vytvoří první commit v prázdném `hub-app`?
- 2026-11-29 agent:claude-code: Owner v chatu schválil plán (Vite + TS + Preact), povolil úvodní commit do `main` hub-app a zapnul GitHub Pages. Pokračuji implementací.
- 2026-11-29 agent:claude-code: Odevzdáno v PR. Kostra Vite + TS + Preact, PWA (manifest, SW jen pro soubory aplikace), CSP, Vitest, CI na PR, deploy na Pages z `main`. `npm run check` prochází, build ověřen v prohlížeči. Instalace z Pages se ověří po mergi.
- 2026-11-29 agent:claude-code: Owner v chatu: PR mergnut, testing v pořádku. Stav nechávám na Ownerovi.
