import { NextResponse } from "next/server";
import { getSesion } from "@/lib/session";

/**
 * El alta de productos pasa por el formulario unificado "Nuevo producto"
 * (/productos/nuevo → /api/productos/alta): crea el producto, su precio en el
 * historial y, si se quiere, la ficha del catálogo, todo junto.
 */
export async function POST() {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  return NextResponse.json(
    { error: "Los productos nuevos se cargan desde Nuevo producto (/productos/nuevo)." },
    { status: 410 }
  );
}
