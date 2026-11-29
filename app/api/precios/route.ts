import { NextRequest, NextResponse } from "next/server";
import db, { hoyAR } from "@/lib/db";
import { getSesion, puedeEditarPrecios } from "@/lib/session";
import {
  cargarHistorial,
  esLista,
  getProducto,
  NOMBRE_CANAL,
  precioEn,
  sentenciasSincronizarColumnasViejas,
} from "@/lib/pricing";
import { historialConCambio, recalcularPedidosAbiertos } from "@/lib/pedidos-precios";
import { refrescarPaginas } from "@/lib/alta-servidor";
import type { Lista } from "@/lib/formato";

export const dynamic = "force-dynamic";

/**
 * Cambio de precio con fecha de vigencia.
 * Body: { producto_id, desde: "AAAA-MM-DD", cambios: [{ lista, precio }], confirmar?: true }
 * Sin `confirmar` no graba nada: devuelve la vista previa (qué precio cambia,
 * qué cambios programados se reemplazan y qué pedidos abiertos se recalculan).
 * Con `confirmar` graba todo junto en una transacción.
 */
export async function POST(req: NextRequest) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  if (!puedeEditarPrecios(sesion.rol)) {
    return NextResponse.json({ error: "Los precios los cambian Javier y Mercedes o Alejandro." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const productoId = Number(body?.producto_id);
  const desde = String(body?.desde ?? "");
  const confirmar = body?.confirmar === true;
  const hoy = hoyAR();

  const producto = await getProducto(productoId);
  if (!producto) return NextResponse.json({ error: "Producto no encontrado." }, { status: 404 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || Number.isNaN(Date.parse(desde))) {
    return NextResponse.json({ error: "Elegí desde qué fecha rige." }, { status: 400 });
  }
  if (desde < hoy) {
    return NextResponse.json(
      { error: "La fecha no puede ser anterior a hoy: los pedidos ya entregados no se recalculan." },
      { status: 400 }
    );
  }

  const crudos: any[] = Array.isArray(body?.cambios) ? body.cambios : [];
  const cambios: { lista: Lista; precio: number }[] = [];
  for (const c of crudos) {
    if (!esLista(c?.lista)) return NextResponse.json({ error: "Lista de precios inválida." }, { status: 400 });
    const precio = Math.round(Number(c?.precio));
    if (!Number.isFinite(precio) || precio <= 0) {
      return NextResponse.json({ error: `El precio ${NOMBRE_CANAL[c.lista as Lista]} no es válido.` }, { status: 400 });
    }
    if (cambios.some((x) => x.lista === c.lista)) {
      return NextResponse.json({ error: "Una lista aparece dos veces." }, { status: 400 });
    }
    cambios.push({ lista: c.lista, precio });
  }
  if (!cambios.length) return NextResponse.json({ error: "Poné al menos un precio nuevo." }, { status: 400 });

  const hist = await cargarHistorial();
  for (const c of cambios) {
    const serie = hist.get(`${productoId}|${c.lista}`) ?? [];
    // Una lista sin ningún precio: el primero rige desde hoy. Si arrancara en el
    // futuro, los pedidos anteriores a esa fecha también lo tomarían.
    if (!serie.length && desde !== hoy) {
      return NextResponse.json(
        { error: `${NOMBRE_CANAL[c.lista]} todavía no tiene precio: el primero rige desde hoy.` },
        { status: 400 }
      );
    }
  }

  const histNuevo = historialConCambio(hist, productoId, cambios, desde);
  const { afectados, sentencias } = await recalcularPedidosAbiertos(histNuevo, productoId, desde);

  const detalle = cambios.map((c) => {
    const serie = hist.get(`${productoId}|${c.lista}`) ?? [];
    return {
      lista: c.lista,
      antes: serie.length ? precioEn(hist, productoId, c.lista, desde) : null,
      despues: c.precio,
      reemplaza: serie
        .filter((r) => r.vigente_desde >= desde)
        .map((r) => ({ id: r.id, fecha: r.vigente_desde, precio: r.precio })),
    };
  });

  if (!confirmar) {
    return NextResponse.json({ ok: true, preview: { desde, cambios: detalle, pedidos: afectados } });
  }

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  try {
    for (const c of cambios) {
      await tx.execute({
        sql: `UPDATE precios_historial SET cancelado = 1
              WHERE producto_id = ? AND lista = ? AND vigente_desde >= ? AND cancelado = 0`,
        args: [productoId, c.lista, desde],
      });
      await tx.execute({
        sql: "INSERT INTO precios_historial (producto_id, lista, precio, vigente_desde, creado_por) VALUES (?, ?, ?, ?, ?)",
        args: [productoId, c.lista, c.precio, desde, sesion.id],
      });
    }
    for (const s of sentencias) await tx.execute(s);
    for (const s of sentenciasSincronizarColumnasViejas(histNuevo, productoId, hoy)) await tx.execute(s);
    await tx.commit();
  } catch (e) {
    try {
      await tx.rollback();
    } catch {}
    throw e;
  } finally {
    tx.close();
  }

  refrescarPaginas();
  return NextResponse.json({ ok: true, pedidos_recalculados: afectados.length });
}
