/**
 * Pošle rozšíření S/_ave Taby v Kiwi (repo Slave, desktop-agent/kiwi-taby) úplný seznam otevřených tabů.
 *
 * Rozšíření vidí jen taby načtené v paměti. Ladicí rozhraní prohlížeče vidí všechny, ale Android k němu pustí jen
 * spojení přes ADB, takže tohle běží na PC, když je telefon na kabelu (`npm run hovory -- hlidej`). Mezitím si
 * rozšíření změny hlídá samo.
 */
import { spawnSync } from "node:child_process";

const ROZSIRENI = "chrome-extension://gnikpafjebldpggggiejafigdebbgneh/"; // pevné díky "key" v manifestu
const OZNAMENI = "incognito_tabs_open"; // Kiwi ho drží, dokud je otevřený aspoň jeden anonymní tab

/** Je otevřený anonymní tab? V seznamu tabů označený není; načtený prozradí jiný browserContextId, než má rozšíření. */
export function jeAnonymni(cile, oznameni) {
  const kontext = cile.find((c) => c.url.startsWith(ROZSIRENI))?.browserContextId;
  return oznameni.includes(OZNAMENI) || !kontext || cile.some((c) => c.type === "page" && c.browserContextId !== kontext);
}

/** Jeden dotaz přes WebSocket ladicího rozhraní. */
function zeptej(adresa, method, params = {}) {
  return new Promise((hotovo, chyba) => {
    const ws = new WebSocket(adresa);
    const konec = (fn, v) => {
      clearTimeout(cas);
      ws.close();
      fn(v);
    };
    const cas = setTimeout(() => konec(chyba, new Error(`${method}: bez odpovědi`)), 10_000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
    ws.onerror = () => konec(chyba, new Error(`${method}: spojení selhalo`));
    ws.onmessage = (m) => {
      const j = JSON.parse(m.data);
      if (j.id !== 1) return;
      const potiz = j.error?.message ?? j.result?.exceptionDetails?.exception?.description;
      if (potiz) konec(chyba, new Error(potiz));
      else konec(hotovo, j.result);
    };
  });
}

/** Vrátí počet tabů, které si rozšíření zapsalo, nebo null, když Kiwi neběží nebo rozšíření spí (budí se jednou za minutu). */
export async function posliTaby(adbExe) {
  const adb = (...args) => {
    const r = spawnSync(adbExe, args, { encoding: "utf8", timeout: 10_000, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`adb ${args[0]}: ${r.stderr?.trim() || r.error?.message}`);
    return r.stdout.trim();
  };
  const oznameni = () => adb("shell", "dumpsys notification");
  const port = adb("forward", "tcp:0", "localabstract:chrome_devtools_remote");
  try {
    const nacti = async () => {
      const stranky = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.json(), () => []);
      return { stranky, rozsireni: stranky.find((s) => s.type === "service_worker" && s.url.startsWith(ROZSIRENI)) };
    };
    if (!(await nacti()).rozsireni) return null;
    // Oznámení před seznamem i po něm: anonymní tab se mohl mezitím zavřít nebo otevřít.
    const pred = oznameni();
    const { stranky, rozsireni } = await nacti();
    if (!rozsireni) return null;
    const { targetInfos } = await zeptej(`ws://127.0.0.1:${port}/devtools/browser`, "Target.getTargets");
    const anonymni = jeAnonymni(targetInfos, pred + oznameni());
    const taby = stranky
      .filter((s) => s.type === "page" && /^https?:\/\//.test(s.url))
      .map((s) => ({ id: s.id, titulek: s.title, url: s.url }));
    const { result } = await zeptej(rozsireni.webSocketDebuggerUrl, "Runtime.evaluate", {
      expression: `prijmi(${JSON.stringify(taby)}, ${anonymni})`,
      awaitPromise: true,
      returnByValue: true,
    });
    return result.value;
  } finally {
    adb("forward", "--remove", `tcp:${port}`);
  }
}
