// ---------------------------------------------------------------------------
// Reglas del alta de productos que comparten el formulario (navegador) y la
// API (servidor). No importa la base: se puede usar de los dos lados.
// ---------------------------------------------------------------------------

export const FORMATOS: Array<{ valor: string; nombre: string }> = [
  { valor: "x7", nombre: "Paquete x7" },
  { valor: "x14", nombre: "Paquete x14" },
  { valor: "bandeja18", nombre: "Bandeja x18" },
];

/**
 * Las combinaciones que Producción y la planilla semanal saben calcular. Están
 * escritas a mano en lib/produccion.ts y lib/planilla.ts (cambiar producción
 * queda fuera de este trabajo): un producto nuevo fuera de esta lista no se
 * cuenta en esos cálculos.
 */
const PRODUCCION_CONOCE = new Set([
  "Maicena|x7",
  "Maicena|x14",
  "Frutal|x7",
  "Santafesino|x7",
  "Pepas DDL|bandeja18",
  "Pepas Membrillo|bandeja18",
  "Pepas Arándano|bandeja18",
  "Pepas Batata|bandeja18",
  "Pepas Frutos del Bosque|bandeja18",
]);

/** Saca espacios de más: " Pepas   Limón " → "Pepas Limón". */
export function limpiarLinea(v: unknown): string {
  return String(v ?? "").trim().replace(/\s+/g, " ");
}

export function esFormato(v: unknown): v is "x7" | "x14" | "bandeja18" {
  return v === "x7" || v === "x14" || v === "bandeja18";
}

export type RevisionAlta = { error: string | null; aviso: string | null };

/**
 * Qué pasa con producción si se crea este producto.
 * - Bandeja x18 de una línea que no es de Pepas: se frena. Producción suma
 *   toda bandeja x18 a los amasijos de Pepas, así que cambiaría ese número.
 * - Cualquier otra combinación que producción no conoce: se avisa.
 */
export function revisarAlta(lineaCruda: string, formato: string): RevisionAlta {
  const linea = limpiarLinea(lineaCruda);
  if (!linea || !esFormato(formato)) return { error: null, aviso: null };
  if (formato === "bandeja18" && !/^pepas\b/i.test(linea)) {
    return {
      error:
        "La bandeja x18 es solo para Pepas: Producción suma toda bandeja x18 a los amasijos de Pepas, y este producto cambiaría ese número. Elegí otro formato o una línea de Pepas.",
      aviso: null,
    };
  }
  if (PRODUCCION_CONOCE.has(`${linea}|${formato}`)) return { error: null, aviso: null };
  if (formato === "bandeja18") {
    return {
      error: null,
      aviso:
        "Este producto suma a los amasijos de Pepas, pero su relleno no entra en el cálculo de producción ni en la planilla semanal. Eso hay que agregarlo aparte.",
    };
  }
  return {
    error: null,
    aviso:
      "Este producto no entra en el cálculo de producción ni en la planilla semanal. Se puede vender igual, pero lo que haya que fabricar hay que contarlo aparte.",
  };
}

/** Nombre del producto como lo arma el sistema (igual que nombreProducto). */
export function nombreSistema(linea: string, formato: string): string {
  const l = limpiarLinea(linea);
  if (formato === "bandeja18") return `${l} (bandeja x18)`;
  return `${l} ${formato}`;
}

/** Precio que llega del formulario: "" = sin precio, número > 0, o inválido. */
export function leerPrecio(v: unknown): number | null | undefined {
  const s = String(v ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n);
}
