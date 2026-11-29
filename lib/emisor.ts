import db from "@/lib/db";
import { CAMPOS_EMISOR, type Emisor } from "@/lib/emisor-campos";

export async function leerEmisor(): Promise<Emisor> {
  const filas = (await db
    .prepare("SELECT clave, valor FROM configuracion WHERE clave LIKE 'emisor_%'")
    .all()) as { clave: string; valor: string }[];
  const e = {} as Emisor;
  for (const c of CAMPOS_EMISOR) e[c.clave] = String(filas.find((f) => f.clave === c.clave)?.valor ?? "");
  return e;
}
