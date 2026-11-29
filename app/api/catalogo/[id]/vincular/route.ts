import { NextRequest, NextResponse } from "next/server";
import db, { hoyAR } from "@/lib/db";
import { getSesion, puedeDarAlta } from "@/lib/session";
import { cargarHistorial, getProducto, LISTAS, sentenciasSincronizarColumnasViejas } from "@/lib/pricing";
import { refrescarPaginas } from "@/lib/alta-servidor";
import type { Lista } from "@/lib/formato";

export const dynamic = "force-dynamic";

const COLUMNA: Record<Lista, "precio" | "precio_minorista" | "precio_distribuidor"> = {
  mayorista: "precio",
  minorista: "precio_minorista",
  distribuidor: "precio_distribuidor",
};

/**
 * Vincula una ficha del catálogo (sin producto) con un producto que no tiene
 * ficha. Desde ese momento la ficha muestra los precios del sistema. Si el
 * producto no tiene precio en alguna lista y la ficha sí, ese precio de la
 * ficha entra al historial con fecha de hoy (es el que ya se publicaba).
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  if (!puedeDarAlta(sesion.rol)) {
    return NextResponse.json({ error: "No tenés permiso para vincular productos." }, { status: 403 });
  }

  const catalogoId = Number(params.id);
  const body = await req.json().catch(() => ({}));
  const productoId = Number(body?.producto_id);

  const tarjeta = (await db
    .prepare("SELECT id, precio, precio_minorista, precio_distribuidor, produccion_ref FROM catalogo_productos WHERE id = ?")
    .get(catalogoId)) as Record<string, any> | undefined;
  if (!tarjeta) return NextResponse.json({ error: "No se encontró la ficha del catálogo." }, { status: 404 });
  if (tarjeta.produccion_ref !== null) {
    return NextResponse.json({ error: "Esa ficha ya está vinculada a un producto." }, { status: 409 });
  }
  const producto = await getProducto(productoId);
  if (!producto) return NextResponse.json({ error: "Elegí un producto." }, { status: 400 });
  const ocupado = await db.prepare("SELECT id FROM catalogo_productos WHERE produccion_ref = ?").get(productoId);
  if (ocupado) return NextResponse.json({ error: "Ese producto ya tiene su ficha en el catálogo." }, { status: 409 });

  const hoy = hoyAR();
  const hist = await cargarHistorial(productoId);
  const nuevos: { lista: Lista; precio: number }[] = [];
  for (const lista of LISTAS) {
    const tiene = (hist.get(`${productoId}|${lista}`) ?? []).length > 0;
    const enFicha = Number(tarjeta[COLUMNA[lista]]);
    if (!tiene && enFicha > 0) nuevos.push({ lista, precio: Math.round(enFicha) });
  }

  // El historial como va a quedar, para dejar las columnas viejas al día.
  const histFinal = new Map(hist);
  for (const n of nuevos) {
    histFinal.set(`${productoId}|${n.lista}`, [{ id: -1, producto_id: productoId, lista: n.lista, precio: n.precio, vigente_desde: hoy }]);
  }

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  try {
    const r = await tx.execute({
      sql: `UPDATE catalogo_productos SET produccion_ref = ?, actualizado_en = datetime('now')
            WHERE id = ? AND produccion_ref IS NULL`,
      args: [productoId, catalogoId],
    });
    if (r.rowsAffected !== 1) {
      await tx.rollback();
      return NextResponse.json({ error: "Esa ficha se vinculó recién desde otro lado. Recargá la página." }, { status: 409 });
    }
    for (const n of nuevos) {
      await tx.execute({
        sql: "INSERT INTO precios_historial (producto_id, lista, precio, vigente_desde, creado_por) VALUES (?, ?, ?, ?, ?)",
        args: [productoId, n.lista, n.precio, hoy, sesion.id],
      });
    }
    for (const s of sentenciasSincronizarColumnasViejas(histFinal, productoId, hoy)) await tx.execute(s);
    await tx.commit();
  } catch (e: any) {
    try {
      await tx.rollback();
    } catch {}
    if (String(e?.message ?? "").includes("UNIQUE")) {
      return NextResponse.json({ error: "Ese producto ya tiene su ficha en el catálogo." }, { status: 409 });
    }
    throw e;
  } finally {
    tx.close();
  }

  refrescarPaginas();
  return NextResponse.json({ ok: true, precios_agregados: nuevos });
}
