import { cn } from "@/lib/utils";

/**
 * Pilulka přepínače. Jen ukazuje stav - klepe se na celý řádek kolem ní
 * (tlačítko s `aria-pressed`), ať je cíl pro prst velký.
 */
export function SwitchPill({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        "relative h-7 w-12 shrink-0 rounded-full transition-colors",
        on ? "bg-brand" : "bg-muted-foreground/40",
      )}
    >
      <span
        className={cn(
          "absolute top-1 size-5 rounded-full bg-white shadow-sm transition-[left] duration-200",
          on ? "left-6" : "left-1",
        )}
      />
    </span>
  );
}

/** Řádek s přepínačem: klepnout jde kamkoli. */
export function ToggleRow({ label, hint, on, onToggle }: { label: string; hint?: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onToggle} className="flex min-h-12 w-full items-center justify-between gap-4 py-2 text-left">
      <span className="flex flex-col gap-0.5">
        <span className="text-[15px] font-medium">{label}</span>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <SwitchPill on={on} />
    </button>
  );
}
