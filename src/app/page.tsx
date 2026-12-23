"use client";

import * as React from "react";
import { AppShell } from "@/components/app-shell";

const nic = () => () => {};

/**
 * Jediná stránka. Záložky jsou stav, ne routy.
 *
 * Do HTML se při buildu nesmí předgenerovat nic, co závisí na dni, úložišti nebo telefonu. Kalendář s datem
 * buildu se jiný den neshodl s telefonem, React kvůli tomu překreslil celý dokument a smazal z `<html>`
 * třídu `dark` - uložený tmavý režim se pak otevřel světlý. Appka se proto kreslí až v telefonu.
 * Ne přes `next/dynamic`: donačítané kusy na telefonu tiše visí (viz `native.ts`).
 *
 * shortcut: spojení s PC je v UI vypnuté (2026-11-03) - `SlaveProvider` (WebSocket na PC) se nepouští,
 * vrátit obalení `<SlaveProvider><AppShell /></SlaveProvider>`, až uživatel řekne.
 */
export default function HomePage() {
  const vTelefonu = React.useSyncExternalStore(nic, () => true, () => false);
  return vTelefonu ? <AppShell /> : null;
}
