# Hub App

Statická PWA pro správu [task-manager hubu](https://github.com/SuperEddie17/task-manager). Běží na GitHub Pages, čte a zapisuje hub přes GitHub API a přihlašuje se fine-grained tokenem, který zůstává v prohlížeči. Nemá server ani databázi.

Aplikace: https://supereddie17.github.io/hub-app/

## Stack

Vite + TypeScript + Preact, PWA přes `vite-plugin-pwa`, testy ve Vitest.

## Lokální vývoj

Potřebuješ Node.js 22+.

```bash
npm install
npm run dev
```

Dev server běží na http://localhost:5173/hub-app/.

## Příkazy

| Příkaz              | Co dělá                    |
| ------------------- | -------------------------- |
| `npm run dev`       | dev server s HMR           |
| `npm test`          | testy (Vitest)             |
| `npm run lint`      | ESLint                     |
| `npm run typecheck` | kontrola typů              |
| `npm run format`    | Prettier                   |
| `npm run build`     | produkční build do `dist/` |
| `npm run preview`   | náhled buildu              |
| `npm run check`     | všechno výše, jako v CI    |

## Struktura

```
src/
├── app/   # obrazovky a skládání aplikace
├── lib/   # logika bez UI (GitHub API, parser položek)
└── ui/    # styly a sdílené komponenty
```

## Nasazení

Každý push do `main` spustí workflow `deploy.yml`, který aplikaci sestaví a nasadí na GitHub Pages. V nastavení repa musí být Settings → Pages → Source: **GitHub Actions**. CI (`ci.yml`) běží na každém PR.

## Bezpečnost

- Produkční build má Content Security Policy: skripty jen z vlastního originu, síťová spojení jen na `api.github.com`.
- Service worker cachuje jen soubory aplikace, nikdy odpovědi GitHub API.
- Žádné skripty ani služby třetích stran.

## Práce na projektu

Backlog je v hubu v `projects/hub-app/`. Agenti postupují podle `AGENTS.md` v hubu.
