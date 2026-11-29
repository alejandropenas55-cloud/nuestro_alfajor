import db, { hoyAR } from "./db";
import { nombreProducto, type Producto } from "./producto-types";
import type { Lista } from "./formato";

export type { Producto };
export { nombreProducto, hoyAR };

/**
 * Canal comercial del pedido. Es la misma idea que las tres listas de precios
 * del catálogo: minorista = consumidor final, mayorista = reventa, y
 * distribuidor. Los pedidos viejos (sin canal guardado) se leen como
 * mayoristas, que es la lista con la que se cargaron.
 */
export const CANAL_POR_DEFECTO: Lista = "mayorista";

export const LISTAS: Lista[] = ["minorista", "mayorista", "distribuidor"];

export function normalizarCanal(valor: unknown): Lista {
  return valor === "minorista" || valor === "distribuidor" || valor === "mayorista"
    ? valor
    : CANAL_POR_DEFECTO;
}

export function esLista(valor: unknown): valor is Lista {
  return valor === "minorista" || valor === "distribuidor" || valor === "mayorista";
}

export const NOMBRE_CANAL: Record<Lista, string> = {
  minorista: "Consumidor final",
  mayorista: "Mayorista",
  distribuidor: "Distribuidor",
};

// ---------------------------------------------------------------------------
// Historial de precios (tabla precios_historial).
//
// Cada producto tiene hasta tres listas y cada lista una serie de precios con
// fecha "vigente desde". El precio de un pedido es el de su lista en la fecha
// de ENTREGA (regla de negocio de siempre: manda la entrega, no la carga).
// Los registros cancelados no cuentan.
// ---------------------------------------------------------------------------

export type RegistroPrecio = {
  id: number;
  producto_id: number;
  lista: Lista;
  precio: number;
  vigente_desde: string;
};

/** Historial ya indexado: "productoId|lista" -> registros de fecha más vieja a más nueva. */
export type Historial = Map<string, RegistroPrecio[]>;

const clave = (productoId: number, lista: Lista) => `${productoId}|${lista}`;

export async function cargarHistorial(productoId?: number): Promise<Historial> {
  const filas = (await db
    .prepare(
      `SELECT id, producto_id, lista, precio, vigente_desde FROM precios_historial
       WHERE cancelado = 0 ${productoId ? "AND producto_id = ?" : ""}
       ORDER BY vigente_desde, id`
    )
    .all(...(productoId ? [productoId] : []))) as RegistroPrecio[];
  const hist: Historial = new Map();
  for (const f of filas) {
    const r = {
      id: Number(f.id),
      producto_id: Number(f.producto_id),
      lista: f.lista,
      precio: Number(f.precio),
      vigente_desde: String(f.vigente_desde),
    };
    const k = clave(r.producto_id, r.lista);
    const serie = hist.get(k) ?? [];
    // Dos registros con la misma fecha: manda el último cargado (id mayor,
    // que viene después por el ORDER BY).
    if (serie.length && serie[serie.length - 1].vigente_desde === r.vigente_desde) {
      serie[serie.length - 1] = r;
    } else {
      serie.push(r);
    }
    hist.set(k, serie);
  }
  return hist;
}

/**
 * Precio de una lista en una fecha. Si la fecha es anterior a todos los
 * registros (un pedido viejo que se edita) se usa el más viejo: es el precio
 * con el que el producto entró al historial. null = esa lista no tiene precio.
 */
export function precioEn(hist: Historial, productoId: number, lista: Lista, fechaISO: string): number | null {
  const serie = hist.get(clave(productoId, lista));
  if (!serie || serie.length === 0) return null;
  let elegido = serie[0];
  for (const r of serie) {
    if (r.vigente_desde <= fechaISO) elegido = r;
    else break;
  }
  return elegido.precio;
}

/**
 * Precio unitario de un renglón del pedido: el de la lista del canal en la
 * fecha de entrega; si esa lista no tiene precio para el producto, el
 * mayorista (la lista de siempre). null = el producto está esperando precio y
 * no se puede vender.
 */
export function precioParaPedido(hist: Historial, productoId: number, canal: Lista, fechaEntregaISO: string): number | null {
  return precioEn(hist, productoId, canal, fechaEntregaISO) ?? precioEn(hist, productoId, "mayorista", fechaEntregaISO);
}

/** Un producto sin precio mayorista no se puede usar en pedidos. */
export function esperaPrecio(hist: Historial, productoId: number): boolean {
  return !hist.get(clave(productoId, "mayorista"))?.length;
}

/** Cambio programado: el próximo registro con fecha posterior a hoy. */
export type CambioProgramado = {
  id: number;
  lista: Lista;
  fecha: string;
  antes: number | null;
  despues: number;
};

export function cambiosProgramados(hist: Historial, productoId: number, hoy = hoyAR()): CambioProgramado[] {
  const out: CambioProgramado[] = [];
  for (const lista of LISTAS) {
    const serie = hist.get(clave(productoId, lista)) ?? [];
    for (const r of serie) {
      if (r.vigente_desde > hoy) {
        // Fecha-ayer del cambio: el precio que regía justo antes.
        const antes = serie.filter((x) => x.vigente_desde < r.vigente_desde).pop()?.precio ?? null;
        out.push({ id: r.id, lista, fecha: r.vigente_desde, antes, despues: r.precio });
      }
    }
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Los tres precios vigentes hoy de un producto. */
export function preciosHoy(hist: Historial, productoId: number, hoy = hoyAR()): Record<Lista, number | null> {
  const r = {} as Record<Lista, number | null>;
  for (const lista of LISTAS) {
    // Hoy se usa solo lo que ya rige: si el primer precio arranca en el
    // futuro, hoy no hay precio.
    const serie = hist.get(clave(productoId, lista)) ?? [];
    const vigente = serie.filter((x) => x.vigente_desde <= hoy).pop();
    r[lista] = vigente ? vigente.precio : null;
  }
  return r;
}

/** Precio mayorista de hoy (lo usan las recetas para el margen). */
export async function precioMayoristaHoy(productoId: number): Promise<number | null> {
  const hist = await cargarHistorial(productoId);
  return preciosHoy(hist, productoId).mayorista;
}

// ---------------------------------------------------------------------------
// Productos
// ---------------------------------------------------------------------------

export async function listarProductos(): Promise<Producto[]> {
  return (await db.prepare("SELECT * FROM productos ORDER BY id").all()) as Producto[];
}

export async function getProducto(id: number): Promise<Producto | undefined> {
  return (await db.prepare("SELECT * FROM productos WHERE id = ?").get(id)) as
    | Producto
    | undefined;
}

/** Productos que ya se pueden usar en pedidos (tienen precio mayorista). */
export async function listarProductosVendibles(): Promise<Producto[]> {
  const [productos, hist] = await Promise.all([listarProductos(), cargarHistorial()]);
  return productos.filter((p) => !esperaPrecio(hist, p.id));
}

/**
 * Sentencias que dejan las columnas viejas (precio_hasta / precio_desde /
 * fecha_corte del producto y los precios de su ficha del catálogo) iguales a
 * lo que dice el historial. La app ya no las lee para cobrar; se mantienen al
 * día para que volver a la versión anterior no deje precios viejos.
 */
export function sentenciasSincronizarColumnasViejas(hist: Historial, productoId: number, hoy = hoyAR()) {
  const actual = preciosHoy(hist, productoId, hoy);
  const proximo = cambiosProgramados(hist, productoId, hoy).find((c) => c.lista === "mayorista");
  const hasta = actual.mayorista ?? 0;
  return [
    {
      sql: "UPDATE productos SET precio_hasta = ?, precio_desde = ?, fecha_corte = ? WHERE id = ?",
      args: [hasta, proximo ? proximo.despues : hasta, proximo ? proximo.fecha : hoy, productoId],
    },
    {
      sql: `UPDATE catalogo_productos SET precio = ?, precio_minorista = ?, precio_distribuidor = ?,
              actualizado_en = datetime('now') WHERE produccion_ref = ?`,
      args: [actual.mayorista, actual.minorista, actual.distribuidor, productoId],
    },
  ];
}
