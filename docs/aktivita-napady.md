# Aktivita – návrhy zlepšení

Sledování: PC `BIG_brother/tracker.py`, telefon plugin `android/.../aktivita/`, přehled záložka Aktivita
(`src/components/aktivita-view.tsx`, logika `src/lib/aktivita.ts`). ✅ = hotové 2026-12-21.

## Menší zátěž a rychlost

| Návrh | Přínos | Stav |
|---|---|---|
| PC: konec okna držet v paměti, na disk jen při přepnutí okna, před odesláním a nejpozději po 30 s | ~15× méně zápisů do SQLite (dřív commit každé 2 s) | ✅ |
| PC: odesílat jen, když přibylo něco nového | žádné zbytečné HTTP požadavky, když je PC v klidu | ✅ |
| Telefon: nezaznamenávat plochu (launcher) a systémové UI | méně řádků, osa ukazuje jen skutečné aplikace | ✅ |
| Telefon: jména aplikací načítat z mezipaměti v rámci jednoho odeslání | méně volání PackageManageru | ✅ |
| PC: místo dotazování každé 2 s naslouchat `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)` | skoro nulová zátěž CPU v klidu; složitější (smyčka zpráv Windows) | později |
| Přehled: týden počítat agregací v databázi (SQL view / RPC) místo stahování všech řádků | rychlejší při tisících záznamů; vyžaduje změnu schématu | později |
| Starší data (> 90 dní) slučovat po hodinách | menší databáze; vyžaduje plánovanou funkci v Supabase | později |

## Víc informací o tom, co jsem dělal

| Návrh | Stav |
|---|---|
| **Kategorie** aplikací a webů: Práce/vývoj, Komunikace, Sociální sítě, Zábava/video, Hudba, Hry, Vzdělávání, Nakupování, Zprávy, Systém, Ostatní (pravidla podle názvu aplikace, webu a titulku) | ✅ |
| **Web z titulku prohlížeče** na PC (Gmail, GitHub, YouTube… místo jen `chrome.exe`) | ✅ |
| **Kategorie YouTube videí** – rychle podle klíčových slov (návod, hudba, gameplay, podcast, zprávy…) | ✅ |
| **Třídění videí přes AI (Gemini)** – tlačítko, výsledek se pamatuje v telefonu, klíč z Nastavení → Hovory | ✅ |
| **Týdenní přehled** – čas po dnech a kategoriích, nejsledovanější videa týdne | ✅ |
| **Statistiky dne** – celkový čas po zařízeních, první a poslední aktivita, nejdelší soustředění, počet přepnutí | ✅ |
| Hledání v historii (název videa, okna, aplikace) přes více dní | později |
| Denní/týdenní shrnutí textem od AI („dopoledne vývoj, odpoledne 2 h YouTube…“) | později |
| Cíle a limity (např. max 1 h sociálních sítí denně) s upozorněním | později |
| Ruční úprava kategorie u aplikace/webu (uložit do Supabase) | později |
| Rozšíření prohlížeče pro přesné URL místo titulku okna | později |
| Vynechat anonymní okna a vybrané aplikace (soukromí) | později |
| Export do CSV / tabulky v appce | později |
