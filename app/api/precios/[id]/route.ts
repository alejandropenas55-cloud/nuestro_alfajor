import { NextRequest, NextResponse } from "next/server";
import db, { hoyAR } from "@/lib/db";
import { getSesion, puedeEditarPrecios } from "@/lib/session";
import { cargarHistorial, sentenciasSincronizarColumnasViejas } from "@/lib/pricing";
import { historialSin, recalcularPedidosAbiertos } from "@/lib/pedidos-precios";
import { refrescarPaginas } from "@/lib/alta-servidor";

export const dynamic = "force-dynamic";

/**
 * Anula un cambio de precio programado (que todavía no empezó a regir).
 * Sin ?confirmar=1 devuelve la vista previa: qué pedidos abiertos vuelven al
 * precio anterior. Con ?confirmar=1 lo graba.
 */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  if (!puedeEditarPrecios(sesion.rol)) {
    return NextResponse.json({ error: "Los precios los cambian Javier y Mercedes o Alejandro." }, { status: 403 });
  }

  const id = Number(params.id);
  const hoy = hoyAR();
  const registro = (await db
    .prepare("SELECT id, producto_id, lista, precio, vigente_desde, cancelado FROM precios_historial WHERE id = ?")
    .get(id)) as { id: number; producto_id: number; lista: string; precio: number; vigente_desde: string; cancelado: number } | undefined;
  if (!registro || Number(registro.cancelado)) {
    return NextResponse.json({ error: "Ese cambio de precio ya no existe." }, { status: 404 });
  }
  if (registro.vigente_desde <= hoy) {
    return NextResponse.json(
      { error: "Ese precio ya está rigiendo: para cambiarlo cargá un precio nuevo." },
      { status: 400 }
    );
  }

  const productoId = Number(registro.producto_id);
  const hist = await cargarHistorial();
  const histNuevo = historialSin(hist, id);
  const { afectados, sentencias } = await recalcularPedidosAbiertos(histNuevo, productoId, registro.vigente_desde);

  if (req.nextUrl.searchParams.get("confirmar") !== "1") {
    return NextResponse.json({ ok: true, preview: { pedidos: afectados } });
  }

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  try {
    const r = await tx.execute({
      sql: "UPDATE precios_historial SET cancelado = 1 WHERE id = ? AND cancelado = 0",
      args: [id],
    });
    if (r.rowsAffected !== 1) {
      await tx.rollback();
      return NextResponse.json({ error: "Ese cambio de precio ya se anuló." }, { status: 409 });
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
