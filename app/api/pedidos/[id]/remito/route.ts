import { NextRequest, NextResponse } from "next/server";
import db, { hoyAR } from "@/lib/db";
import { getSesion } from "@/lib/session";
import { cargarDatosRemito, generarPdfRemito } from "@/lib/remito-pdf";
import { refrescarPaginas } from "@/lib/alta-servidor";

export const dynamic = "force-dynamic";

/**
 * Enviar remito: le da número (R-000001, correlativo y sin repetir), guarda la
 * fecha, pasa el pedido a "Remito Enviado" y desde ahí sus precios quedan
 * congelados. Si el pedido ya tenía número, devuelve el mismo (no genera otro).
 */
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  const id = Number(params.id);

  const pedido = (await db.prepare("SELECT id, estado, remito_numero FROM pedidos WHERE id = ?").get(id)) as
    | { id: number; estado: string; remito_numero: string | null }
    | undefined;
  if (!pedido) return NextResponse.json({ error: "Pedido no encontrado." }, { status: 404 });
  if (pedido.remito_numero) return NextResponse.json({ ok: true, numero: pedido.remito_numero, nuevo: false });
  if (pedido.estado !== "Pendiente") {
    return NextResponse.json(
      { error: "Este pedido ya pasó de Pendiente sin número de remito: para emitirlo, volvelo a Pendiente." },
      { status: 409 }
    );
  }
  const cantItems = (await db.prepare("SELECT COUNT(*) AS n FROM pedido_items WHERE pedido_id = ?").get(id)) as { n: number };
  if (!Number(cantItems?.n)) return NextResponse.json({ error: "El pedido no tiene productos." }, { status: 400 });

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  let numero = "";
  try {
    const c = await tx.execute({
      sql: `INSERT INTO contadores (nombre, valor) VALUES ('remito', 1)
            ON CONFLICT(nombre) DO UPDATE SET valor = valor + 1
            RETURNING valor`,
      args: [],
    });
    numero = `R-${String(Number(c.rows[0].valor)).padStart(6, "0")}`;
    const r = await tx.execute({
      sql: `UPDATE pedidos SET remito_numero = ?, remito_emitido_en = ?, remito_emitido_por = ?, estado = 'Remito Enviado'
            WHERE id = ? AND estado = 'Pendiente' AND remito_numero IS NULL`,
      args: [numero, hoyAR(), sesion.id, id],
    });
    if (r.rowsAffected !== 1) {
      // Otro lo emitió al mismo tiempo: no se gasta el número.
      await tx.rollback();
      const ya = (await db.prepare("SELECT remito_numero FROM pedidos WHERE id = ?").get(id)) as { remito_numero: string | null };
      if (ya?.remito_numero) return NextResponse.json({ ok: true, numero: ya.remito_numero, nuevo: false });
      return NextResponse.json({ error: "El pedido cambió mientras tanto. Probá de nuevo." }, { status: 409 });
    }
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
  return NextResponse.json({ ok: true, numero, nuevo: true });
}

/** Descarga el PDF de un remito ya emitido: siempre el mismo número y los mismos datos. */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await getSesion())) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  const datos = await cargarDatosRemito(Number(params.id));
  if (!datos) return NextResponse.json({ error: "Este pedido todavía no tiene remito emitido." }, { status: 404 });
  const bytes = await generarPdfRemito(datos);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Remito-${datos.numero}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
