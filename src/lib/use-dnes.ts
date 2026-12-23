import * as React from "react";
import { klicDne } from "./udalosti";

/** Dnešní den `YYYY-MM-DD`, který se po půlnoci a po návratu do appky sám přetočí; `priZmene` dostane nový a starý den. */
export function useDnes(priZmene: (novy: string, stary: string) => void): string {
  const [dnes, setDnes] = React.useState(() => klicDne(new Date()));
  const naposled = React.useRef(priZmene);
  naposled.current = priZmene;
  React.useEffect(() => {
    const over = () => {
      const d = klicDne(new Date());
      if (d === dnes) return;
      setDnes(d);
      naposled.current(d, dnes);
    };
    const t = setInterval(over, 30_000);
    document.addEventListener("visibilitychange", over);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", over);
    };
  }, [dnes]);
  return dnes;
}
