import Link from "next/link";
import db from "@/lib/db";
import { getSesion, puedeDarAlta, puedeEditarPrecios } from "@/lib/session";
import { cargarHistorial, esperaPrecio, listarProductos, nombreProducto } from "@/lib/pricing";
import CalendarioPedidos from "@/components/CalendarioPedidos";
import type { PedidoConItems } from "@/components/TarjetaPedido";

export const dynamic = "force-dynamic";

async function obtenerPedidosDelMes(anio: number, mes: number): Promise<PedidoConItems[]> {
  const desde = `${anio}-${String(mes).padStart(2, "0")}-01`;
  const ultimoDia = new Date(anio, mes, 0).getDate();
  const hasta = `${anio}-${String(mes).padStart(2, "0")}-${String(ultimoDia).padStart(2, "0")}`;

  const filas = (await db
    .prepare(
      `SELECT p.id, p.fecha_entrega, p.estado, p.texto_remito, p.remito_numero, c.nombre AS cliente_nombre
       FROM pedidos p JOIN clientes c ON c.id = p.cliente_id
       WHERE p.fecha_entrega BETWEEN ? AND ?
       ORDER BY p.fecha_entrega ASC, p.id DESC`
    )
    .all(desde, hasta)) as any[];

  const items = db.prepare(
    `SELECT pi.cantidad, pi.precio_unitario, pr.linea, pr.formato
     FROM pedido_items pi JOIN productos pr ON pr.id = pi.producto_id
     WHERE pi.pedido_id = ?`
  );

  return (await Promise.all(
    filas.map(async (p) => ({ ...p, items: await items.all(p.id) }))
  )) as PedidoConItems[];
}

/** Productos recién dados de alta que todavía no se pueden vender, y fichas sueltas. */
async function avisosDeAlta() {
  const [sesion, productos, hist, sueltas] = await Promise.all([
    getSesion(),
    listarProductos(),
    cargarHistorial(),
    db.prepare("SELECT COUNT(*) AS n FROM catalogo_productos WHERE produccion_ref IS NULL").get(),
  ]);
  const rol = sesion?.rol ?? "";
  return {
    sinPrecio: productos.filter((p) => esperaPrecio(hist, p.id)).map(nombreProducto),
    fichasSueltas: Number(sueltas?.n ?? 0),
    puedePrecios: puedeEditarPrecios(rol),
    puedeAlta: puedeDarAlta(rol),
  };
}

export default async function PedidosPage() {
  const hoy = new Date();
  const anio = hoy.getFullYear();
  const mes = hoy.getMonth() + 1;
  const hoyIso = `${anio}-${String(mes).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;

  const [pedidos, avisos] = await Promise.all([obtenerPedidosDelMes(anio, mes), avisosDeAlta()]);

  return (
    <div className="flex flex-col gap-4">
      {avisos.sinPrecio.length > 0 && (
        <div className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900">
          Esperando precio (no aparecen al cargar pedidos): <b>{avisos.sinPrecio.join(", ")}</b>.{" "}
          {avisos.puedePrecios ? (
            <Link href="/config" className="font-semibold underline">
              Ponerles precio
            </Link>
          ) : (
            "Los precios los cargan Javier y Mercedes o Alejandro."
          )}
        </div>
      )}
      {avisos.fichasSueltas > 0 && avisos.puedeAlta && (
        <div className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900">
          Hay {avisos.fichasSueltas === 1 ? "1 ficha" : `${avisos.fichasSueltas} fichas`} del catálogo sin producto del
          sistema.{" "}
          <Link href="/productos/revisar" className="font-semibold underline">
            Revisarlas
          </Link>
        </div>
      )}
      <CalendarioPedidos
        pedidosIniciales={pedidos}
        anioInicial={anio}
        mesInicial={mes}
        hoyInicial={hoyIso}
      />
    </div>
  );
}
