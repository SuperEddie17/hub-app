---
id: hub-h4bn9
title: Úprava hlavičky položky
status: done
priority: high
parent: hub-x39b6
assignee: agent:claude-code
repo:
pr: https://github.com/SuperEddie17/hub-app/pull/11
blocked:
plan-approval: false
claimed-at: 2026-11-29T17:01:31Z
labels: [ui]
created: 2026-11-29
---
# Úprava hlavičky položky

## Popis
V detailu jde upravit `title` (i s nadpisem `#`), `priority`, `labels` a `parent` (UC-04). Zápis jde přes stávající `setField` a `setList` a společnou logiku zápisu s ochranou před konfliktem z hub-g7z49. Pole workflow (`status`, `assignee`, `claimed-at`, `blocked`, `pr`) se tu needitují, na ně jsou akce z první fáze.

Závisí na: hub-xhfjg (výběr rodiče sdílí stejnou komponentu).

## Acceptance Criteria
- [ ] Změna title upraví pole `title` i nadpis `#`, nic jiného.
- [ ] Priorita jen `high`, `medium`, `low`. Labels jako seznam `[a, b]`.
- [ ] Parent jde vybrat jen podle pravidel README a jde smazat. Soubor se nepřesouvá.
- [ ] Jedna úprava = jeden commit `<id>: úprava <pole>` a záznam do Logu `me: <pole>: <stará> → <nová>`.
- [ ] Pokryto testy (přesný rozdíl v souboru, konflikt).

## Implementation Plan
1. `src/lib/edit.ts`: čisté funkce `editTitle`, `editPriority`, `editLabels`, `editParent` nad textem souboru. Každá vrací `{ content, message }` s commitem `<id>: úprava <pole>` a připíše do Logu `<datum> me: <pole>: <stará> → <nová>` (prázdná hodnota jako `—`, labels jako `[a, b]`). Beze změny = chyba, nic se nezapíše.
   - title: `setField('title')` + `setHeading`, mezery se znormalizují, prázdný název se odmítne.
   - priority: jen `high | medium | low`.
   - labels: vstup `a, b` → `setList`, ořez, bez duplicit a prázdných, odmítne `[ ] ,` a nový řádek.
   - parent: kontrola `canHaveParent` podle typu položky (README), ne sama sebe, Epic rodiče nemá; prázdný = smazání. Soubor se nepřesouvá.
2. Společná logika zápisu: z `ItemActions` vytáhnu hook `useItemWrite` (příprava změny, `writeFile` se `sha`, konflikt → „Načíst znovu“, rozepsané hodnoty zůstanou). Použijí ho akce i úprava hlavičky.
3. `src/app/HeaderEditor.tsx`: v detailu tlačítko „Upravit hlavičku“ otevře panel s poli Název, Priorita, Labels a Rodič (sdílený `ParentPicker` s `exclude` = vlastní ID). Každé pole má vlastní „Uložit“, aktivní jen při změně → jedna úprava = jeden commit. Workflow pole (`status`, `assignee`, `claimed-at`, `blocked`, `pr`) panel nenabízí. Rozložení funguje na šířce telefonu.
4. Testy: `edit.test.ts` s přesným rozdílem souboru (jen dotčené řádky + Log, zachované komentáře šablony), validace; `App.test.tsx` pro úpravu z detailu jedním commitem, smazání rodiče, nabídku rodičů podle typu a konflikt bez přepsání.
5. `npm run check`, větev `hub-h4bn9-uprava-hlavicky`, PR.

## Log
- 2026-11-29 agent:claude-code: Založeno na pokyn Ownera, epic Správa backlogu jde před Hierarchii.
- 2026-11-29 me: todo
- 2026-11-29 agent:claude-code: Claim, začínám plán.
- 2026-11-29 agent:claude-code: Implementation Plan zapsán, plan-approval není potřeba, pokračuju implementací.
- 2026-11-29 agent:claude-code: Odevzdáno v PR #11. Panel „Úprava hlavičky“ v detailu: title (i nadpis #), priorita, labels, parent přes sdílený ParentPicker. Každé pole = jeden commit `<id>: úprava <pole>` + Log. Zápis s ochranou konfliktu vytažen do hooku useItemWrite (používají ho i akce). npm run check OK.
- 2026-11-29 me: testing
- 2026-11-29 me: done
