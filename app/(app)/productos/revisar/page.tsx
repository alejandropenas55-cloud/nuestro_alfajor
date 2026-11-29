import Link from "next/link";
import db from "@/lib/db";
import { getSesion, puedeDarAlta } from "@/lib/session";
import { cargarHistorial, listarProductos, nombreProducto, preciosHoy } from "@/lib/pricing";
import PanelVincular, { type FichaSuelta, type ProductoSinFicha } from "@/components/PanelVincular";

export const dynamic = "force-dynamic";

const num = (v: unknown) => (v !== null && v !== undefined && Number(v) > 0 ? Math.round(Number(v)) : null);

export default async function RevisarProductosPage() {
  const sesion = await getSesion();
  if (!puedeDarAlta(sesion?.rol ?? "")) {
    return <p className="card text-sm text-dulce-500">No tenés permiso para vincular productos.</p>;
  }

  const [tarjetas, productos, hist] = await Promise.all([
    db
      .prepare(
        "SELECT id, nombre, precio, precio_minorista, precio_distribuidor, produccion_ref FROM catalogo_productos ORDER BY orden, id"
      )
      .all() as Promise<Record<string, any>[]>,
    listarProductos(),
    cargarHistorial(),
  ]);

  const conFicha = new Set(tarjetas.filter((t) => t.produccion_ref !== null).map((t) => Number(t.produccion_ref)));
  const sueltas: FichaSuelta[] = tarjetas
    .filter((t) => t.produccion_ref === null)
    .map((t) => ({
      id: Number(t.id),
      nombre: String(t.nombre),
      precios: { mayorista: num(t.precio), minorista: num(t.precio_minorista), distribuidor: num(t.precio_distribuidor) },
    }));
  const sinFicha: ProductoSinFicha[] = productos
    .filter((p) => !conFicha.has(p.id))
    .map((p) => ({ id: p.id, nombre: nombreProducto(p), precios: preciosHoy(hist, p.id) }));

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-display text-touch-xl text-dulce-700">Productos sin vincular</h1>
        <p className="text-sm text-dulce-500 mt-1">
          Cada producto del sistema va con su ficha del catálogo. Acá aparecen los que todavía no están unidos.
        </p>
        <Link href="/editar-catalogo" className="inline-block mt-2 text-sm text-dulce-600 underline underline-offset-2">
          ← Volver al catálogo
        </Link>
      </div>
      <PanelVincular sueltas={sueltas} sinFicha={sinFicha} />
    </div>
  );
}
