---
id: hub-x39b6
title: Zakládání a refinement položek v aplikaci
status: todo
priority: high
parent: hub-2mp4y
assignee:
blocked:
labels: [ui]
created: 2026-11-29
---
# Zakládání a refinement položek v aplikaci

## Popis
Jako Owner chci v aplikaci založit Task, Story nebo Epic a doplnit mu popis, AC, prioritu a rodiče, abych nápad zachytil hned a připravil ho pro agenty bez ruční editace markdownu v gitu.

## Acceptance Criteria
- [ ] Novou položku jde založit jen s názvem, vznikne v `refinement` podle šablony z `templates/` hubu.
- [ ] Title, priorita, labels, parent, Popis a AC jdou upravit z detailu.
- [ ] Každá akce je jeden commit ve formátu `<id>: <akce>` a nic jiného v souboru se nezmění.
- [ ] Konflikt nic nepřepíše a nabídne načtení znovu, stejně jako u změny stavu.
- [ ] Funguje na šířce telefonu.

## Log
- 2026-11-29 agent:claude-code: Založeno na pokyn Ownera, epic Správa backlogu jde před Hierarchii.
- 2026-11-29 me: todo
