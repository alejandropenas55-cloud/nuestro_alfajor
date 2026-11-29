import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getSesion, puedeEditarPrecios } from "@/lib/session";
import { CAMPOS_EMISOR } from "@/lib/emisor-campos";
import { leerEmisor } from "@/lib/emisor";

export const dynamic = "force-dynamic";

/** Guarda los datos del emisor que salen en el remito. */
export async function PUT(req: NextRequest) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  if (!puedeEditarPrecios(sesion.rol)) {
    return NextResponse.json({ error: "Estos datos los cambian Javier y Mercedes o Alejandro." }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  try {
    for (const c of CAMPOS_EMISOR) {
      if (!(c.clave in body)) continue;
      const valor = String(body[c.clave] ?? "").trim().slice(0, 200);
      await tx.execute({
        sql: `INSERT INTO configuracion (clave, valor, actualizado_en) VALUES (?, ?, datetime('now'))
              ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
        args: [c.clave, valor],
      });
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
  return NextResponse.json({ ok: true, emisor: await leerEmisor() });
}
