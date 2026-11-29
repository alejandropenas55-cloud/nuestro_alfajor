import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getSesion, puedeDarAlta } from "@/lib/session";
import { cargarHistorial, getProducto, preciosHoy } from "@/lib/pricing";
import { leerFicha, refrescarPaginas, sentenciaInsertFicha } from "@/lib/alta-servidor";

export const dynamic = "force-dynamic";

/**
 * Publica en el catálogo un producto que ya existe y no tiene ficha. Los
 * precios de la ficha salen del historial del producto (no se cargan acá).
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  if (!puedeDarAlta(sesion.rol)) {
    return NextResponse.json({ error: "No tenés permiso para publicar productos." }, { status: 403 });
  }

  const productoId = Number(params.id);
  const producto = await getProducto(productoId);
  if (!producto) return NextResponse.json({ error: "Producto no encontrado." }, { status: 404 });

  const yaTiene = await db.prepare("SELECT id FROM catalogo_productos WHERE produccion_ref = ?").get(productoId);
  if (yaTiene) return NextResponse.json({ error: "Este producto ya tiene su ficha en el catálogo." }, { status: 409 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "No se pudo leer el formulario." }, { status: 400 });
  }
  const r = await leerFicha(form);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });

  const precios = preciosHoy(await cargarHistorial(productoId), productoId);
  try {
    await db.client.execute(sentenciaInsertFicha(r.ficha, productoId, precios));
  } catch (e: any) {
    // El índice único de produccion_ref frena una segunda ficha del mismo producto.
    if (String(e?.message ?? "").includes("UNIQUE")) {
      return NextResponse.json({ error: "Este producto ya tiene su ficha en el catálogo." }, { status: 409 });
    }
    throw e;
  }

  refrescarPaginas();
  return NextResponse.json({ ok: true });
}
