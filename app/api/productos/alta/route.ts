import { NextRequest, NextResponse } from "next/server";
import db, { hoyAR } from "@/lib/db";
import { getSesion, puedeDarAlta, puedeEditarPrecios } from "@/lib/session";
import { esFormato, leerPrecio, limpiarLinea, nombreSistema, revisarAlta } from "@/lib/alta-producto";
import { claveLinea, leerFicha, refrescarPaginas, sentenciaInsertFicha, type FichaNueva } from "@/lib/alta-servidor";
import { listarProductos } from "@/lib/pricing";
import type { Lista } from "@/lib/formato";

export const dynamic = "force-dynamic";

/**
 * Alta unificada: crea el producto (lo que usan pedidos y producción) y, si
 * se pide, su ficha del catálogo ya vinculada, todo en una sola operación.
 *
 * Modos:
 * - normal: producto + precios (solo quien puede editar precios) + ficha opcional.
 * - vincular (catalogo_id): la ficha ya existe sin producto. Se crea el
 *   producto y sus precios salen de los que la ficha ya publica.
 */
export async function POST(req: NextRequest) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  if (!puedeDarAlta(sesion.rol)) {
    return NextResponse.json({ error: "No tenés permiso para dar de alta productos." }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "No se pudo leer el formulario." }, { status: 400 });
  }

  const linea = limpiarLinea(form.get("linea"));
  const formato = String(form.get("formato") ?? "");
  if (!linea) return NextResponse.json({ error: "Falta la línea (por ejemplo: Maicena)." }, { status: 400 });
  if (!esFormato(formato)) return NextResponse.json({ error: "Elegí un formato." }, { status: 400 });
  const revision = revisarAlta(linea, formato);
  if (revision.error) return NextResponse.json({ error: revision.error }, { status: 400 });

  const existentes = await listarProductos();
  const repetido = existentes.find((p) => claveLinea(p.linea) === claveLinea(linea) && p.formato === formato);
  if (repetido) {
    return NextResponse.json(
      { error: `Ya existe ${nombreSistema(repetido.linea, repetido.formato)}. No se crea dos veces.` },
      { status: 409 }
    );
  }

  const catalogoId = Number(form.get("catalogo_id")) || null;
  const hoy = hoyAR();

  // Precios del producto nuevo.
  let precios: Record<Lista, number | null> = { minorista: null, mayorista: null, distribuidor: null };
  let ficha: FichaNueva | null = null;

  if (catalogoId) {
    // Vincular: los precios son los que la ficha ya publica (no son precios
    // nuevos, por eso no hace falta el permiso de precios).
    const tarjeta = (await db
      .prepare("SELECT id, precio, precio_minorista, precio_distribuidor, produccion_ref FROM catalogo_productos WHERE id = ?")
      .get(catalogoId)) as
      | { id: number; precio: number | null; precio_minorista: number | null; precio_distribuidor: number | null; produccion_ref: number | null }
      | undefined;
    if (!tarjeta) return NextResponse.json({ error: "No se encontró la ficha del catálogo." }, { status: 404 });
    if (tarjeta.produccion_ref !== null) {
      return NextResponse.json({ error: "Esa ficha ya está vinculada a un producto." }, { status: 409 });
    }
    const num = (v: number | null) => (v !== null && Number(v) > 0 ? Math.round(Number(v)) : null);
    precios = { mayorista: num(tarjeta.precio), minorista: num(tarjeta.precio_minorista), distribuidor: num(tarjeta.precio_distribuidor) };
  } else {
    const leidos = {
      minorista: leerPrecio(form.get("precio_minorista")),
      mayorista: leerPrecio(form.get("precio_mayorista")),
      distribuidor: leerPrecio(form.get("precio_distribuidor")),
    };
    if (Object.values(leidos).some((v) => v === undefined)) {
      return NextResponse.json({ error: "Algún precio no es un número válido." }, { status: 400 });
    }
    const traePrecios = Object.values(leidos).some((v) => v !== null);
    if (traePrecios && !puedeEditarPrecios(sesion.rol)) {
      return NextResponse.json({ error: "Los precios los cargan Javier y Mercedes o Alejandro." }, { status: 403 });
    }
    precios = leidos as Record<Lista, number | null>;

    if (form.get("publicar") === "1") {
      const r = await leerFicha(form);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
      ficha = r.ficha;
    }
  }

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  let productoId: number;
  try {
    const mayorista = precios.mayorista ?? 0;
    const info = await tx.execute({
      sql: `INSERT INTO productos (linea, formato, unidad, precio_hasta, precio_desde, fecha_corte)
            VALUES (?, ?, 'paquete', ?, ?, ?)`,
      args: [linea, formato, mayorista, mayorista, hoy],
    });
    productoId = Number(info.lastInsertRowid!);

    for (const lista of ["minorista", "mayorista", "distribuidor"] as Lista[]) {
      const precio = precios[lista];
      if (precio === null) continue;
      await tx.execute({
        sql: `INSERT INTO precios_historial (producto_id, lista, precio, vigente_desde, creado_por) VALUES (?, ?, ?, ?, ?)`,
        args: [productoId, lista, precio, hoy, sesion.id],
      });
    }

    if (catalogoId) {
      const r = await tx.execute({
        sql: `UPDATE catalogo_productos SET produccion_ref = ?, actualizado_en = datetime('now')
              WHERE id = ? AND produccion_ref IS NULL`,
        args: [productoId, catalogoId],
      });
      if (r.rowsAffected !== 1) {
        await tx.rollback();
        return NextResponse.json({ error: "Esa ficha se vinculó recién desde otro lado. Recargá la página." }, { status: 409 });
      }
    } else if (ficha) {
      await tx.execute(sentenciaInsertFicha(ficha, productoId, precios));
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
  return NextResponse.json({
    ok: true,
    producto_id: productoId,
    nombre: nombreSistema(linea, formato),
    espera_precio: precios.mayorista === null,
    aviso: revision.aviso,
  });
}
