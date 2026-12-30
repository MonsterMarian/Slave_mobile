/**
 * Přeloží `telefon/HovoryProgram.java`, nahraje ho do připojeného telefonu a spustí (nahrávání hovorů z linky).
 *
 *   npm run hovory              spustit / znovu spustit (nutné po každém restartu telefonu)
 *   npm run hovory -- stav      co program dělá (posledních 20 řádků záznamu)
 *   npm run hovory -- zkouska   4 s z mikrofonu, ověří uložení do appky
 *   npm run hovory -- stop      ukončit
 *   npm run hovory -- hlidej    běží na pozadí v PC a program spustí sám, kdykoli je telefon na kabelu a program
 *                               neběží (po restartu telefonu). Pouští ho úloha Windows „Slave hovory" po přihlášení,
 *                               záznam je v `hovory-hlidani.log`. Rozšíření v Kiwi přitom posílá úplný seznam tabů.
 *   npm run hovory -- taby      jen ten seznam tabů, hned
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { posliTaby } from "./kiwi-taby.mjs";

process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), "..")); // relativní cesty níž vedou z kořene repa

const SDK = process.env.ANDROID_HOME ?? "C:/Android/sdk";
const exe = process.platform === "win32" ? ".exe" : "";
const TMP = "/data/local/tmp";
const ZIP = `${TMP}/slave-hovory.zip`;
const LOG = `${TMP}/slave-hovory.log`;
const BUILD = "telefon/build";

function spust(prikaz, args) {
  const r = spawnSync(prikaz, args, { encoding: "utf8" });
  if (r.error || r.status !== 0) {
    console.error(`${path.basename(prikaz)} selhal: ${r.error?.message ?? (r.stderr || r.stdout)}`);
    process.exit(1);
  }
  return r.stdout.trim();
}
const adb = (...args) => spust(`${SDK}/platform-tools/adb${exe}`, args);
const nejnovejsi = (slozka) => {
  const verze = readdirSync(slozka).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return `${slozka}/${verze.at(-1)}`;
};

const prikaz = process.argv[2] ?? "start";
if (!["start", "stav", "zkouska", "stop", "hlidej", "taby"].includes(prikaz)) {
  console.error(`Neznámý příkaz ${prikaz}. Jde: start, stav, zkouska, stop, hlidej, taby.`);
  process.exit(1);
}

if (prikaz === "hlidej") {
  const zeptej = (prikazVTelefonu) => spawnSync(`${SDK}/platform-tools/adb${exe}`, ["shell", prikazVTelefonu], { encoding: "utf8" });
  let posledni = "";
  let tabyKdy = 0;
  for (;;) {
    // boot_completed: hned po startu telefonu ještě neběží služby, které program potřebuje
    const pripraveny = zeptej("getprop sys.boot_completed").stdout?.trim() === "1";
    const stav = !pripraveny ? "telefon nepřipojený" : zeptej("pidof slave_hovory").stdout?.trim() ? "program běží" : "spouštím program";
    let vypis = "";
    if (stav === "spouštím program") {
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "start"], { encoding: "utf8" });
      vypis = `${r.stdout}${r.stderr}`.trim();
    }
    let taby = "";
    if (pripraveny && Date.now() - tabyKdy > 60_000) {
      try {
        if ((await posliTaby(`${SDK}/platform-tools/adb${exe}`)) !== null) tabyKdy = Date.now();
      } catch (e) {
        taby = `\ntaby z Kiwi: ${e.message}`;
      }
    }
    const radek = `${stav}${vypis ? `\n${vypis}` : ""}${taby}`;
    if (radek !== posledni) appendFileSync("hovory-hlidani.log", `${new Date().toLocaleString("cs-CZ")} ${radek}\n`); // opakované nezdary jen jednou
    posledni = radek;
    await new Promise((r) => setTimeout(r, 15_000));
  }
}
if (!/\tdevice$/m.test(adb("devices").replace(/\r/g, ""))) {
  console.error("Telefon není připojený (kabel + Ladění USB).");
  process.exit(1);
}
// ne pkill: ten program podle jména nenajde
const UKONCI = "for p in $(pidof slave_hovory); do kill $p; done";
const bezi = () => adb("shell", "pidof slave_hovory || true") !== "";

if (prikaz === "taby") {
  // Rozšíření se budí jednou za minutu.
  const konec = Date.now() + 75_000;
  let pocet = null;
  while (pocet === null && Date.now() < konec) {
    pocet = await posliTaby(`${SDK}/platform-tools/adb${exe}`);
    if (pocet === null) await new Promise((r) => setTimeout(r, 1500));
  }
  console.log(pocet === null ? "Kiwi neběží nebo v něm chybí rozšíření S/_ave Taby." : `Tabů v seznamu: ${pocet}.`);
  if (pocet === null) process.exitCode = 1;
} else if (prikaz === "stav") {
  console.log(bezi() ? "Program běží." : "Program neběží.");
  console.log(adb("shell", `tail -n 20 ${LOG} 2>/dev/null || true`));
} else if (prikaz === "stop") {
  adb("shell", UKONCI);
  console.log("Program ukončený, appka zase nahrává mikrofonem.");
} else {
  const jdk = readFileSync("android/gradle.properties", "utf8").match(/^\s*org\.gradle\.java\.home\s*=\s*(.+)$/m)?.[1].trim();
  const java = jdk && existsSync(jdk) ? `${jdk}/bin/` : "";
  const androidJar = `${nejnovejsi(`${SDK}/platforms`)}/android.jar`;
  rmSync(BUILD, { recursive: true, force: true });
  mkdirSync(BUILD, { recursive: true });
  spust(`${java}javac${exe}`, ["-encoding", "UTF-8", "-nowarn", "-source", "11", "-target", "11", "-cp", androidJar, "-d", BUILD, "telefon/HovoryProgram.java"]);
  const tridy = readdirSync(BUILD).map((f) => `${BUILD}/${f}`);
  spust(`${java}java${exe}`, ["-cp", `${nejnovejsi(`${SDK}/build-tools`)}/lib/d8.jar`, "com.android.tools.r8.D8", "--lib", androidJar, "--min-api", "33", "--output", `${BUILD}/program.zip`, ...tridy]);
  adb("push", `${BUILD}/program.zip`, ZIP);

  if (prikaz === "zkouska") {
    console.log("Mluv, nahrávám 4 s…");
    console.log(adb("shell", `CLASSPATH=${ZIP} app_process / HovoryProgram zkouska 4 2>&1`));
  } else {
    // setsid + nohup: program přežije odpojení kabelu
    adb("shell", `${UKONCI}; sleep 1; CLASSPATH=${ZIP} setsid nohup app_process / --nice-name=slave_hovory HovoryProgram >${LOG} 2>&1 </dev/null &`);
    adb("shell", "sleep 4");
    console.log(adb("shell", `cat ${LOG}`));
    if (!bezi()) {
      console.error("Program se nespustil.");
      process.exit(1);
    }
    // Appka při návratu přestane nahrávat mikrofonem. Zamčený telefon po restartu ji otevřít nedovolí, převezme to při otevření.
    adb("shell", "input keyevent KEYCODE_HOME; sleep 1; am start -n cz.slave.mobil/.MainActivity >/dev/null 2>&1 || true");
    console.log("Program běží. Kabel můžeš odpojit. Po restartu telefonu ho spustí počítač, až telefon připojíš.");
  }
}
