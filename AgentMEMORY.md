# AgentMEMORY — SlaveMobil (S/_ave)
Aktualizováno: 2026-12-24 00:19

## Cíl repa
Android appka Slave (Capacitor): Kalendář, Tabulky (mini Excel) a Příkaz pro PC. Data v localStorage
a synchronizovaná přes Supabase s PC (`pc/most.mjs` provádí příkazy z telefonu přes Claude Code). Dřív klient k PC (Rozhovor / Přehled / spárování) - kód zůstává, UI je vypnuté.

## Stav / jak spustit
- Next.js 15 static export + Capacitor 8, React 19, Tailwind 4, shadcn/ui (+ `@radix-ui/react-dialog`), lucide, vitest.
- `npx tsc --noEmit`, `npx vitest run`, `npm run build`. APK do telefonu: `npm run android:apk` (DEBUG, podpis tohohle PC 601fcceb…).
  Release `Slave.apk` (13a69039…) do telefonu NE: přes debug verzi nejde a není debuggable, program hovorů by přes `run-as` neukládal.
- Repo: https://github.com/MonsterMarian/Slave_mobile (veřejné, remote `origin`, větev `main`). Po ověřeném commitu push.
- Vydání webu (OTA): `npm run ota:bundle` → commit `ota/` → push; appka si balík stáhne (Nastavení → Aktualizace).
  `android:release` dělá ota:bundle sám - po APK vždy commitnout a pushnout `ota/`.
- **Nahrávání hovorů: `npm run hovory`** (`-- stav | zkouska | stop | hlidej`). Po restartu telefonu ho spustí sama úloha Windows
  „Slave hovory" (po přihlášení, skrytě `hovory.mjs hlidej`, záznam `hovory-hlidani.log`), jakmile je telefon na kabelu.
  Nové APK jen při nativní změně (plugin, oprávnění, ikona/splash, capacitor.config).
- Telefon: Xiaomi `ace40f277d77`, `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` (data zůstanou).
- Kód: `src/components/kalendar-view.tsx`, `tabulky-view.tsx`, `ui/dialog.tsx`; logika `src/lib/udalosti.ts`,
  `tabulky.ts`, `uloziste.ts`, `vzorce.ts` (kopie z repa Slave) + testy `*.test.ts`.

## Supabase (od 2026-11-03)
- Od 2026-11-16 společný projekt s MicroWins a BetterNotes https://mgxbvayypbrrbdzurgcj.supabase.co; URL + publishable
  klíč natvrdo v `src/lib/supabase.ts` (a `pc/db.mjs`), v Nastavení už nejsou. `prejdiNaProjekt()` jednou po přechodu
  smaže staré `slave:supabase`, relaci `sb-tvttqesgnzzrtfecrqjt-auth-token` a základ `slave:sync:*` (příznak `slave:projekt`).
  Starý projekt tvttqesgnzzrtfecrqjt už appka nepoužívá (níže popsané platí pro něj historicky).
- Schéma `supabase/schema.sql` (tabulky, udalosti, prikazy; RLS user_id = auth.uid(); realtime) - v projektu SPUŠTĚNO
  2026-11-03 (SQL Editor přes Chrome, monaco setValue). Účet uživatele: mar1anmoon@seznam.cz (registrace z appky,
  potvrzen SQL `update auth.users set email_confirmed_at`). „Confirm email“: od 2026-12-30 se nové účty potvrzují e-mailem (viz Hotovo),
  registrace zapnuté. Uživatel nechce dotazy na drobná nastavení - rovnou dělat.
- Telefon: `src/lib/sync.ts` tříbodové sloučení (místní / vzdálené / základ `slave:sync:<kolekce>`), při konfliktu vyhraje PC;
  běží po uložení, při startu, návratu do appky a na realtime. Přihlášení v Nastavení → Synchronizace s PC.
- PC: `npm run most` (pc/most.mjs) - fronta `prikazy` → `claude -p` s `pc/navod.md`, smí jen `Bash(node pc/db.mjs:*)`;
  účet v `pc/.env` (SLAVE_EMAIL, SLAVE_HESLO; vzor `pc/.env.example`). Ručně: `node pc/db.mjs seznam tabulky`.
- Past: v Node na Windows `process.exit()` se supabase klientem padá na libuv assert → `process.exitCode`.

## Hotovo
- 2026-12-30 — Nový účet se potvrzuje odkazem v e-mailu (rozhodl uživatel, nahrazuje „žádné e-maily"). Registrace umí zapnuté i vypnuté „Confirm email"; obsazenou adresu pozná podle prázdných `identities` (Supabase ji se zapnutým potvrzováním nehlásí chybou). Odkaz vede na slashunderscore.com/bn. Ověřeno v Chromu proti podvrženému Supabase, v telefonu NEOVĚŘENO.
- 2026-12-30 — Hovory na PC: web je čte z tabulky `hovory-vodafone` (`hovoryZTabulky`), jen ke čtení; přehrát jde to, co je v cloudu.
  Dřív otevření záložky na webu tabulku přepsalo prázdnou a ta se synchronizovala - `synchronizujTabulkuHovoru` teď píše jen v telefonu.
- 2026-12-30 — Taby z Kiwi: rozšíření vidí jen načtené taby (změřeno 1 ze 13), zbytek je paměť i se zavřenými. Úplný seznam dává USB ladění
  (`chrome_devtools_remote` `/json`) a posílá ho `scripts/kiwi-taby.mjs`: sám při `hovory hlidej`, ručně `npm run hovory -- taby`.
  Program v telefonu (účet shell) to číst neumí, Android ho k ladicímu rozhraní nepustí (Permission denied), jde to jen přes ADB.
  Anonymní taby `/json` neoznačuje: pozná je oznámení `incognito_tabs_open`, pak projdou jen adresy, které rozšíření už zná.
- 2026-12-30 — Nahrávky hovorů jdou do Supabase Storage `hovory` samy (záložka Hovory v telefonu, `dalsiDoCloudu`), smazání hovoru
  smaže i kopii. Úložiště zakládá konec `supabase/schema.sql`, spouští se ručně v SQL Editoru.
  V projektu založené 2026-12-30, ověřeno: 4 nahrávky v úložišti hrají na PC, bez přihlášení ani do cizí složky se nedá.
- 2026-12-30 — Úloha Windows „Slave hovory“ na PC chyběla, založená znovu: po přihlášení `conhost.exe --headless node scripts\hovory.mjs hlidej`
  ve složce repa, bez časového limitu. Ověřeno: ukončený program v telefonu obnovila za 14 s. Zastavení úlohy node neukončí, ten je třeba ukončit zvlášť.
- 2026-12-30 — `SlaveMobil.exe` na ploše PC (`pc/prehled.cs`, `npm run pc:exe`): web verze ve vlastním okně Chromu. Web na Pages
  se nasazuje zvlášť (`npm run pages`), OTA ho neaktualizuje - po vydání OTA nasadit i web, jinak je PC pozadu.
- 2026-12-23 — Hovory se nahrávají z linky programem mimo appku: `telefon/HovoryProgram.java` (app_process pod účtem shell, zdroj
  VOICE_CALL), spouští `scripts/hovory.mjs`. Ověřeno skutečným hovorem na Vodafone: protistrana čistě bez reproduktoru, přepis,
  číslo, jméno. Obě strany v nahrávce potvrdil uživatel poslechem; příchozí hovor a vytažení kabelu nevyzkoušené. Odorik odstraněný celý (web, plugin, Supabase funkce v repu).
- 2026-12-23 — Nový vzhled všech obrazovek + oprava chyb (OTA 2026.12.23.21.17). Velký nadpis v hlavičce (`NADPIS` v app-shell), karty místo
  tabulky v Hovorech, nahrávání / Gemini ve sbalených kartách, hlavní akce plovoucím tlačítkem; společné díly
  `ui/casti.tsx`. Ověřeno v headless Chromu (390×844, tmavý i světlý) s falešným mostem Capacitoru a falešnou databází;
  v telefonu NEOVĚŘENO (nebyl připojený).
- 2026-12-21 — Aktivita v3: hodnocení času Kvalitní / Hudba / Neutrální / Waste (`KVALITA_VIDEA`, `KVALITA_KATEGORIE`,
  `hodnotitel()` v aktivita.ts; telefonní okno YouTube bere video z překrývajícího se přehrávání), skóre dne/týdne,
  časová osa barvená kvalitou s detailem po klepnutí, graf po hodinách, YouTube po kategoriích s kvalitou, AI třídí
  sama, když je Gemini klíč. Barvy `--kv-*` v globals.css ověřené validátorem dataviz. OTA 2026.12.21.18.21, web na Pages.
  Ověřeno v prohlížeči na reálných datech dne; v telefonu NEOVĚŘENO (nebyl připojený).
- 2026-12-21 — Aktivita v2: kategorie aplikací/webů (`aktivita-kategorie.ts`), weby z titulku prohlížeče, kategorie
  YouTube videí + třídění přes Gemini (`aktivita-ai.ts`, cache `slave:aktivita:videa-ai`), Den/Týden, statistiky
  (aktivní čas, přepnutí, nejdelší soustředění). Sloupec `druh` (okno/media) v `aktivita`: řádky z oznámení přehrávání
  se nepočítají do času. Telefon nezapisuje plochu a systemui. PC tracker zapisuje na disk jen při změně / po 30 s.
  Návrhy dalších kroků: `docs/aktivita-napady.md`. BIG_brother/web/index.html smazán, přehled na PC = tahle appka.
- 2026-12-21 — Tabulka `aktivita` založena v Supabase (projekt mgxbvayypbrrbdzurgcj, RLS `vlastni`, ostatní tabulky beze
  změny). Web: https://monstermarian.github.io/Slave_mobile/ = větev `gh-pages`, nasazení `npm run pages`
  (build s PAGES_BASE_PATH, push bez --force). GitHub Actions workflow nejde: token `gh` nemá scope `workflow`.
- 2026-12-21 — Záložka Aktivita (časová osa PC + telefon, aplikace, YouTube videa) + nativní plugin `aktivita/`
  (UsageStats, názvy médií z oznámení, JobScheduler 15 min, vlastní relace - přihlásí se spolu s Nastavením).
  PC část je repo BIG_brother (`tracker.py`). Tabulka `aktivita` přidaná do `supabase/schema.sql`, ale v Supabase
  ZATÍM NESPUŠTĚNÁ (chce přihlášení do dashboardu). Instalace přes kabel: `scripts/install-apk.ps1 <apk>` odklikne
  MIUI potvrzení (10 s). Release klíč `android/slave.jks` na PC chybí - telefon má debug build (stejný debug klíč).
  V telefonu ověřeno: instalace, start bez pádu, job naplánovaný, záložka se vykreslí; odesílání NEOVĚŘENO (appka nepřihlášená).
- 2026-12-11 — Offline změny tabulek/kalendáře odejdou hned po připojení: posluchač `online` + při chybě sítě a neodeslaných změnách (`neodeslane`) nový pokus každých 5 s. OTA 2026.12.11.14.01. V telefonu NEOVĚŘENO.
- 2026-12-10 — Taby a Příkaz bez přihlášení vysvětlují, že přihlášení z BN/MW se nepřenáší (červená poznámka „Další Ai projekt“), prázdné Taby říkají, kde se přihlásit rozšíření v Kiwi. OTA 2026.12.10.08.16.
- 2026-11-03 — Tabulky: šířka sloupce podle textu (canvas measureText, 48–280 px) nebo ruční tažením úchytu v záhlaví
  (`List.sirky`, 48–600 px, dvojí ťuknutí = zpět podle textu); export .xlsx s `<cols>` a `_xlfn.` u CONCAT/TEXTJOIN/IFS/XLOOKUP.
  Vzorce rozšířené o ~45 funkcí (SUMIF(S), COUNTIF(S), VLOOKUP/XLOOKUP/INDEX/MATCH, IFERROR, textové…); chyba v argumentu
  je hodnota (IFERROR funguje). vzorce.ts se tím odchýlil od kopie v repu Slave. Nápověda funkcí (tlačítka pod
  řádkem vzorce, `napoveda()`). Ověřeno v Chromu (out/ přes python http.server): šířky, tažení, reset, COUNTIF.
- 2026-11-03 — Kalendář (měsíc od pondělí, události přidat/upravit/smazat, vícedenní, celodenní) a Tabulky
  (seznam, editor s listy, vzorce) offline; spojení s PC z UI pryč.

- 2026-11-03 — Nové logo (jantarové oko z Gemini): ikony, splash, hlavička.

- 2026-11-03 — Nastavení vpravo nahoře (ozubené kolo), OTA z GitHubu zapnuté (repo MonsterMarian/Slave_mobile).

- 2026-11-03 — Jméno S/_ave (wordmark v hlavičce bez loga, appName, strings.xml, title); jediný akcent S/_ave modrá; logo přebarvené do modré.

## Rozpracováno
- 2026-11-03 — export .xlsx (`src/lib/xlsx.ts`, bez knihovny, v telefonu do Dokumenty/S_ave přes Filesystem),
  mazání listu (koš v liště listů, jen když je jich víc), Zpět zavře otevřený dialog (`native.ts` zavriDialog).
  Testy 68/68, build, soubor ověřen v openpyxl; APK nainstalováno do telefonu, ale proklikání NEDOKONČENO
  (uživatel: „skipni mobilní apku"). Ověřit: export na telefonu (zápis do veřejných Dokumentů na Androidu 13+
  bez oprávnění?), Zpět u dialogu, smazání listu.

## Další kroky
- Ověřit na telefonu export, mazání listu a Zpět (viz Rozpracováno); virtualizace velké mřížky; import .xlsx.
- V localStorage telefonu zůstal mrtvý klíč `slave:accent` z testu výběru barev (nic ho nečte).

## Rozhodnutí a poznámky
- 2026-12-24 — Po restartu je telefon do odemknutí zamčený: appku (am start) ani `run-as` nejde použít. Program nahrává, doručí
  do appky až po odemknutí; předání appce proběhne při jejím otevření (prefs `monitoring_enabled` přežije restart).
- 2026-12-23 — Samospouštění nahrávání z linky v APK (bez PC po restartu) se NEDĚLÁ: vyžadovalo by dát appce systémová práva. Místo toho úloha „Slave hovory" v PC program spustí po připojení kabelem; bez PC appka nahrává mikrofonem.
- 2026-12-23 — Hovory: appka sama druhou stranu z linky nedostane (VOICE_CALL chce CAPTURE_AUDIO_OUTPUT), UNPROCESSED dává při hovoru
  samé nuly (4 nahrávky ze 17. 12. jsou ticho). Program ukládá do dat appky přes `run-as` = jen debug APK. Nahrává vždy jeden:
  `hovory-program.ts` se ptá na 127.0.0.1:47811 a hlídání appky vypne / po konci programu vrátí. Po restartu telefonu nenahrává
  nikdo, dokud se appka neotevře (pak mikrofonem) nebo nespustí program. Jen SIM Vodafone, druhá SIM ne.
  Pasti: AudioRecord potřebuje AttributionSource com.android.shell (jinak read = -3); telefonní služby až po
  initializeMainlineModules; `pkill slave_hovory` proces nenajde, `pidof` ano.
- 2026-12-23 — PAST: `src/app/page.tsx` kreslí appku až na klientu. Předgenerovaný kalendář měl datum buildu, jiný den se
  neshodl s telefonem → React překreslil dokument a smazal třídu `dark` z `<html>` (uložený tmavý režim se otevřel
  světlý). Nic závislého na dni, úložišti nebo telefonu nesmí do statického HTML; hlídá `page.test.ts`. Ne `next/dynamic`.
- 2026-12-23 — PAST: synchronizace mazala databázi, když v telefonu chyběla nebo byla poškozená místní data či bylo plné
  úložiště (základ bez místních dat = „uživatel smazal"). `probehni` teď bez čitelných místních dat základ nepoužije; hlídá
  `sync-beh.test.ts`. Zápis do kolekce mimo její pohled dělat přes `upravMimoPohled`, jinak ho otevřený pohled přepíše.
- 2026-12-23 — Odhlášení je `scope: "local"`: účet je společný, globální odhlášení vyhodilo i MicroWins, BetterNotes a PC.
- 2026-12-10 — Přihlášení se mezi BN/MW/SlaveMobil/Kiwi rozšířením NESDÍLÍ a sdílet nemá: každá appka má vlastní WebView úložiště a Supabase refresh token rotuje (druhá appka by po obnově tu první odhlásila). Každý klient se přihlásí jednou sám. Po přechodu na společný projekt (2026-11-16) `prejdiNaProjekt()` starou relaci smazal, proto se appka po aktualizaci ptala znovu.
- 2026-11-03 — Úložiště `localStorage` (`slave:kalendar`, `slave:tabulky`), stejně jako téma a spárování.
  Poškozený JSON appku neshodí, zkopíruje se do `<klíč>:zaloha`, ať ho další uložení nesmaže.
- 2026-11-03 — Buňka se píše rovnou do dat při každém znaku (žádný „draft"), ukládá se 400 ms po změně
  a hned při `visibilitychange: hidden` / `pagehide` - force-stop nic neztratí.
- 2026-11-03 — Kód spojení s PC (socket, api, settings, provider, chat, přehled) nemazat; má komentář
  `shortcut: spojení s PC je v UI vypnuté` - vrátit, až uživatel řekne.

- 2026-11-03 — Logo: originál `assets/logo_source.jpg` (tmavé nejednolité pozadí) → `npm run logo:source`
  (`scripts/logo-from-source.mjs`: alfa podle jasu, smoothstep 32..150, barva odmíchaná z černé, ořez na čtverec)
  → `assets/logo_mark.png` → `npm run android:assets` (ikony, splash, `src/lib/logo-image.ts`).
  Výměna loga = nový obrázek do `assets/logo_source.jpg` a ty dva příkazy; pak nové APK (ikona je nativní).
  Popředí adaptivní ikony se samo zmenší do bezpečné zóny 66 dp (vyšlo 59,5 % plátna).

- 2026-11-03 — `OTA_RAW_BASE` v release.mjs je BEZ lomítka na konci (skript přidává `/bundle-…`).
- 2026-11-03 — Hláška „Máš nejnovější verzi" podle opravy mpL 5d58c02: když balík čeká, říká „stačí ji nasadit".

- 2026-11-03 — Jméno appky je **S/_ave** (firma slashunderscore), wordmark `S` + `/_` v akcentu + `ave`.
  Logo jen na ikoně a splashi, ne v hlavičce. Změna appName/strings.xml = nové APK.
- 2026-11-03 — Akcent: jen **S/_ave modrá** (tmavý #38BDF8 / text #09090B, světlý #0369A1 / bílý text) v
  `globals.css`; `src/lib/barvy.ts` + test hlídají WCAG ≥ 4,5 a shodu s CSS. Výběr 7 barev uživatel zrušil
  (kód v commitu c4af6d6). `--brand-muted` = color-mix 15 % do pozadí (neprůhledné kvůli sticky záhlaví).
- 2026-11-03 — Logo modré: `logo-from-source.mjs` mapuje jas na modrý přechod (`PRECHOD`), ne `modulate({hue})`
  (to dávalo tyrkysovou a zelenavé pozadí). Ikony/splash přes `npm run android:assets`.

## Log (posledních ~30)
- 2026-12-24 00:19 — „srovnej APK“ → APK z jiného PC odinstalováno po ověřené záloze dat (tar přes run-as, md5), nainstalován debug build odsud
  (2026.12.24.0017), data vrácena (3 hovory, přihlášení, tabulky), povolení + usnadnění + čtení oznámení + využití znovu nastavené
  přes pm grant / appops / settings. Program ukládá do nové appky (ověřeno zkouškou). Záloha zůstala jen v PC (scratchpad).
- 2026-12-24 00:14 — „ukliď kód i data“ → v telefonu smazány 4 tiché hovory ze 17. 12. (ověřeno: samé nuly), 2 zkušební záznamy a osiřelý WAV; z Javy pryč volba zdroje zvuku (UNPROCESSED). Nativní změna se do telefonu dostane až s APK.
- 2026-12-24 00:05 — „ano, ať to počítač spustí sám“ → `hovory.mjs hlidej` + úloha Windows po přihlášení; ověřeno ukončením programu (znovu běží do ~20 s). Restart telefonu ověřen 2026-12-24: program běžel ~1,5 min po restartu, ještě před odemknutím.
- 2026-12-23 23:59 — „dej to do APK, ať to vždy funguje“ → odmítnuto (systémová práva pro appku), změny ze zkoušení vráceny, program znovu spuštěn.
- 2026-12-23 23:47 — „oprav nahrávání hovorů, udělej na to program, Odorik nepoužívat“ → program z linky, předávání appka/program, Odorik pryč, OTA 2026.12.23.22.41.
- 2026-12-23 23:28 — „Připojeno, instaluj“ → telefon už má APK 2026.12.21.1549 z JINÉHO počítače (debug podpis 27e732e5…), se všemi nativními částmi. `Slave.apk` odsud (podpis 13a69039…) přes ni NEJDE nainstalovat a odinstalace = ztráta dat. Web dodala OTA 2026.12.23.21.17, na telefonu ověřeno: Aktivita, Hovory, Kalendář. Appku nezabíjet přes force-stop (hlídání hovorů).
- 2026-12-23 22:20 — „pořádně vylepšit design, dark se otevře jako light, projít a opravit bugy“ → opraven dark režim u kořene,
  pád Aktivity při přechodu na jiný den (RangeError), ztráta dat v synchronizaci, ztracené hovory v otevřené tabulce, skryté
  hlášky v detailu hovoru a další; nový vzhled; OTA 2026.12.23.21.17.
- 2026-11-04 12:29 — „updejtni MD soubory“ → README, NOTES a ANDROID srovnané se Supabase, záložkou Příkaz a zapnutým OTA; 87 testů prošlo, žádný balík (jen dokumentace).
- 2026-11-03 18:52 — „pokračuj“ → nápověda funkcí při psaní vzorce, vizuální kontrola v Chromu, OTA 2026.11.03.17.50.
- 2026-11-03 18:49 — „šířky sloupců podle textu / tažením + další Excel funkce“ → hotovo, 86 testů, OTA balík; na telefonu neověřeno (bez kabelu).
- 2026-11-03 17:48 — „hoď tam data“ → pc/.env, most spuštěný, příkaz z fronty → Claude založil tabulku Kontakty (id, jméno,
  telefonní číslo, status, web; jen záhlaví, NECHAT) za ~30 s. Ověřeno v DB; zobrazení v telefonu neověřeno (bez kabelu).
- 2026-11-03 17:46 — chyba při přihlášení = nepotvrzený e-mail → účet potvrzen SQL, Confirm email vypnut (na výslovný pokyn).
- 2026-11-03 17:35 — „hoď tam data“ → schéma spuštěno v Supabase; účet chybí → na přání uživatele registrace z appky, OTA balík.
- 2026-11-03 17:19 — příkazy z telefonu na PC přes Supabase + synchronizace tabulek/kalendáře → schéma, sync (8 testů), záložka
  Příkaz, Nastavení přihlášení, pc/most.mjs + db.mjs; OTA balík 2026.11.03.16.15. E2E NEOVĚŘENO: v Supabase chybí
  schéma a uživatel; tabulka Kontakty (id, jméno, telefon, status, web) se má založit příkazem z telefonu.
- 2026-11-03 11:08 — appka bez PC: Kalendář + Tabulky offline, testy a build zelené.
- 2026-11-03 11:11 — nové logo appky (oko z Gemini) přes skript, ikony a splash přegenerované.
- 2026-11-03 11:18 — Nastavení do hlavičky, OTA z GitHubu, remote origin, docs.
- 2026-11-03 11:27 — test na telefonu: kalendář, tabulky, force-stop OK; oprava: vybraná buňka se posune do zobrazení, české uvozovky; OTA balík 2026.11.03.10.26.
- 2026-11-03 11:37 — S/_ave wordmark, volba barvy akcentu (7 palet, WCAG test), docs/barvy.md, APK + OTA 2026.11.03.10.32.
- 2026-11-03 11:44 — jen modrá (výběr barev pryč), logo přebarvené do modré, APK + OTA 2026.11.03.10.40.
- 2026-11-03 11:47 — test na telefonu (APK 2026.11.03.10.40): ikona S/_ave, modrá v obou režimech, OTA „Máš nejnovější verzi"; testovací data smazána, appka na Kalendáři.
- 2026-11-03 13:54 — export .xlsx, mazání listu, Zpět zavře dialog; testy + build + openpyxl OK, APK + OTA 2026.11.03.12.51
  v telefonu, ruční test na telefonu přerušen na pokyn uživatele.
- 2026-12-10 09:17 — taby z Kiwi chtějí přihlášení i s BN/MW → není chyba, sdílet nejde; lepší hlášky v Taby/Příkaz, OTA 2026.12.10.08.16.
