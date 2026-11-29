import { NextRequest, NextResponse } from "next/server";
import { getSesion, puedeEditarPrecios } from "@/lib/session";
import { listarCatalogoCompleto } from "@/lib/catalogo";

// Mismo criterio que los precios de venta: cualquier usuario logueado puede
// VER el catálogo completo (incluidos inactivos); editar solo el trío que
// edita precios (Alejandro/Javier/Mercedes). Francisco ve, no toca.

export async function GET() {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  const productos = await listarCatalogoCompleto();
  return NextResponse.json({ productos, puedeEditar: puedeEditarPrecios(sesion.rol) });
}

/**
 * Ya no se crean fichas sueltas desde el editor del catálogo: el producto
 * nuevo se carga una sola vez desde "Nuevo producto" (/productos/nuevo), que
 * crea el producto del sistema, su precio y, si se quiere, la ficha publicada.
 */
export async function POST() {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  return NextResponse.json(
    { error: "Los productos nuevos se cargan desde Nuevo producto (/productos/nuevo)." },
    { status: 410 }
  );
}
