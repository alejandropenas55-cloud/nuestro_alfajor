import db from "./db";
import {
  cargarHistorial,
  esperaPrecio,
  getProducto,
  hoyAR,
  listarProductos,
  nombreProducto,
  normalizarCanal,
  precioParaPedido,
  type Historial,
  type Producto,
  type RegistroPrecio,
} from "./pricing";
import { generarTextoRemito, type ItemRemito } from "./remito";
import type { Lista } from "./formato";

// ---------------------------------------------------------------------------
// Valorizar pedidos con el historial de precios.
// ---------------------------------------------------------------------------

/**
 * Pedido congelado: ya tiene remito emitido o ya salió de Pendiente. Sus
 * precios no se recalculan y no se puede editar.
 */
export function pedidoCongelado(p: { estado: string; remito_numero?: string | null }): boolean {
  return Boolean(p.remito_numero) || p.estado !== "Pendiente";
}

export type ResultadoValorizar =
  | { ok: true; items: ItemRemito[] }
  | { ok: false; error: string };

/** Resuelve los renglones de un pedido nuevo o editado con su precio. */
export async function valorizarItems(
  items: { producto_id: number; cantidad: number }[],
  canal: Lista,
  fechaEntrega: string
): Promise<ResultadoValorizar> {
  const hist = await cargarHistorial();
  const out: ItemRemito[] = [];
  for (const it of items) {
    const cantidad = Number(it.cantidad);
    if (!(cantidad > 0)) continue;
    const producto = await getProducto(Number(it.producto_id));
    if (!producto) return { ok: false, error: "Producto no encontrado." };
    const precio = precioParaPedido(hist, producto.id, canal, fechaEntrega);
    if (precio === null || esperaPrecio(hist, producto.id)) {
      return {
        ok: false,
        error: `${nombreProducto(producto)} todavía no tiene precio: no se puede usar en pedidos.`,
      };
    }
    out.push({ producto, cantidad, precioUnitario: precio });
  }
  return { ok: true, items: out };
}

/**
 * Aplica un cambio de precio a una copia del historial, sin tocar la base:
 * en las listas que cambian se descartan los registros de esa fecha en
 * adelante y se agrega el nuevo. Sirve para la vista previa y para recalcular
 * los pedidos con exactamente lo mismo que se va a grabar.
 */
export function historialConCambio(
  hist: Historial,
  productoId: number,
  cambios: { lista: Lista; precio: number }[],
  fecha: string
): Historial {
  const nuevo: Historial = new Map(hist);
  for (const c of cambios) {
    const k = `${productoId}|${c.lista}`;
    const serie = (hist.get(k) ?? []).filter((r) => r.vigente_desde < fecha);
    const registro: RegistroPrecio = { id: -1, producto_id: productoId, lista: c.lista, precio: c.precio, vigente_desde: fecha };
    nuevo.set(k, [...serie, registro]);
  }
  return nuevo;
}

/** Saca un registro (cambio programado anulado) de una copia del historial. */
export function historialSin(hist: Historial, registroId: number): Historial {
  const nuevo: Historial = new Map();
  hist.forEach((serie, k) => {
    nuevo.set(k, serie.filter((r) => r.id !== registroId));
  });
  return nuevo;
}

export type PedidoAfectado = {
  id: number;
  cliente: string;
  fecha_entrega: string;
  total_actual: number;
  total_nuevo: number;
};

/**
 * Pedidos abiertos (Pendiente, sin remito) con entrega desde `desde` que
 * llevan el producto, recalculados con `histNuevo`. Devuelve qué cambia en
 * cada uno y las sentencias para grabarlo (precios de los renglones y texto
 * del remito). Los pedidos congelados no se tocan nunca.
 */
export async function recalcularPedidosAbiertos(
  histNuevo: Historial,
  productoId: number,
  desde: string
): Promise<{ afectados: PedidoAfectado[]; sentencias: { sql: string; args: any[] }[] }> {
  const pedidos = (await db
    .prepare(
      `SELECT p.id, p.fecha_entrega, p.canal, c.nombre AS cliente
       FROM pedidos p JOIN clientes c ON c.id = p.cliente_id
       WHERE p.estado = 'Pendiente' AND p.remito_numero IS NULL AND p.fecha_entrega >= ?
         AND EXISTS (SELECT 1 FROM pedido_items pi WHERE pi.pedido_id = p.id AND pi.producto_id = ?)
       ORDER BY p.fecha_entrega, p.id`
    )
    .all(desde, productoId)) as Array<{ id: number; fecha_entrega: string; canal: string | null; cliente: string }>;
  if (!pedidos.length) return { afectados: [], sentencias: [] };

  const productos = new Map<number, Producto>((await listarProductos()).map((p) => [p.id, p]));
  const afectados: PedidoAfectado[] = [];
  const sentencias: { sql: string; args: any[] }[] = [];

  for (const p of pedidos) {
    const canal = normalizarCanal(p.canal);
    const items = (await db
      .prepare("SELECT id, producto_id, cantidad, precio_unitario FROM pedido_items WHERE pedido_id = ? ORDER BY id")
      .all(p.id)) as Array<{ id: number; producto_id: number; cantidad: number; precio_unitario: number }>;
    let totalActual = 0;
    let totalNuevo = 0;
    let cambia = false;
    const itemsRemito: ItemRemito[] = [];
    for (const it of items) {
      const actual = Number(it.precio_unitario);
      const nuevo = precioParaPedido(histNuevo, Number(it.producto_id), canal, p.fecha_entrega) ?? actual;
      totalActual += actual * Number(it.cantidad);
      totalNuevo += nuevo * Number(it.cantidad);
      const producto = productos.get(Number(it.producto_id));
      if (producto) itemsRemito.push({ producto, cantidad: Number(it.cantidad), precioUnitario: nuevo });
      if (nuevo !== actual) {
        cambia = true;
        sentencias.push({ sql: "UPDATE pedido_items SET precio_unitario = ? WHERE id = ?", args: [nuevo, it.id] });
      }
    }
    if (cambia) {
      afectados.push({ id: p.id, cliente: p.cliente, fecha_entrega: p.fecha_entrega, total_actual: totalActual, total_nuevo: totalNuevo });
      sentencias.push({
        sql: "UPDATE pedidos SET texto_remito = ? WHERE id = ? AND remito_numero IS NULL AND estado = 'Pendiente'",
        args: [generarTextoRemito({ clienteNombre: p.cliente, fechaEntrega: p.fecha_entrega, items: itemsRemito, canal }), p.id],
      });
    }
  }
  return { afectados, sentencias };
}

/** Para el formulario de pedido: qué cambio de precio cae en qué fecha. */
export type CambioParaPedido = { fecha: string; antes: number; despues: number };

/**
 * Por producto y canal, los cambios programados que afectan el precio de un
 * pedido (mirando la lista del canal y, si no tiene, la mayorista). El
 * formulario del pedido avisa cuando la fecha de entrega cae después.
 */
export async function cambiosProgramadosParaPedidos(): Promise<Record<string, CambioParaPedido[]>> {
  const hist = await cargarHistorial();
  const hoy = hoyAR();
  const fechasFuturas = new Set<string>();
  hist.forEach((serie) => serie.forEach((r) => r.vigente_desde > hoy && fechasFuturas.add(r.vigente_desde)));
  const out: Record<string, CambioParaPedido[]> = {};
  if (!fechasFuturas.size) return out;
  const fechas = Array.from(fechasFuturas).sort();
  const productos = await listarProductos();
  for (const p of productos) {
    for (const canal of ["minorista", "mayorista", "distribuidor"] as Lista[]) {
      const lista: CambioParaPedido[] = [];
      let previo = precioParaPedido(hist, p.id, canal, hoy);
      for (const f of fechas) {
        const ahora = precioParaPedido(hist, p.id, canal, f);
        if (ahora !== null && previo !== null && ahora !== previo) lista.push({ fecha: f, antes: previo, despues: ahora });
        previo = ahora;
      }
      if (lista.length) out[`${p.id}|${canal}`] = lista;
    }
  }
  return out;
}
