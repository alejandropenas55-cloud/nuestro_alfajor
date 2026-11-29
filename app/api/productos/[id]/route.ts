import { NextResponse } from "next/server";
import { getSesion } from "@/lib/session";

/**
 * Antes cambiaba precio_hasta / precio_desde / fecha_corte a mano. Ahora el
 * precio vive en el historial (tres listas, con fecha de vigencia) y se cambia
 * con "Cambiar precio" (/api/precios), que además recalcula los pedidos
 * abiertos. Esta ruta queda cerrada para que nadie pise el historial.
 */
export async function PATCH() {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  return NextResponse.json(
    { error: "Los precios se cambian con el botón Cambiar precio." },
    { status: 410 }
  );
}
