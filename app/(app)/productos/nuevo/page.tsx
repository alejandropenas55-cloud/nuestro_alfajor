import Link from "next/link";
import db from "@/lib/db";
import { getSesion, puedeDarAlta, puedeEditarPrecios } from "@/lib/session";
import { cargarHistorial, getProducto, listarProductos, nombreProducto, preciosHoy } from "@/lib/pricing";
import FormAltaProducto, { type ModoAlta } from "@/components/FormAltaProducto";

export const dynamic = "force-dynamic";

const num = (v: unknown) => (v !== null && v !== undefined && Number(v) > 0 ? Math.round(Number(v)) : null);

export default async function NuevoProductoPage({
  searchParams,
}: {
  searchParams: { vincular?: string; publicar?: string };
}) {
  const sesion = await getSesion();
  const rol = sesion?.rol ?? "";
  if (!puedeDarAlta(rol)) {
    return <p className="card text-sm text-dulce-500">No tenés permiso para dar de alta productos.</p>;
  }

  let modo: ModoAlta = { tipo: "nuevo" };
  let titulo = "Producto nuevo";
  let problema = "";

  if (searchParams.vincular) {
    const t = (await db
      .prepare("SELECT id, nombre, precio, precio_minorista, precio_distribuidor, produccion_ref FROM catalogo_productos WHERE id = ?")
      .get(Number(searchParams.vincular))) as Record<string, any> | undefined;
    if (!t) problema = "No se encontró esa ficha del catálogo.";
    else if (t.produccion_ref !== null) problema = "Esa ficha ya está vinculada a un producto.";
    else {
      titulo = "Crear el producto de una ficha";
      modo = {
        tipo: "vincular",
        catalogoId: Number(t.id),
        nombreFicha: String(t.nombre),
        precios: { mayorista: num(t.precio), minorista: num(t.precio_minorista), distribuidor: num(t.precio_distribuidor) },
      };
    }
  } else if (searchParams.publicar) {
    const p = await getProducto(Number(searchParams.publicar));
    const ficha = p ? await db.prepare("SELECT id FROM catalogo_productos WHERE produccion_ref = ?").get(p.id) : null;
    if (!p) problema = "No se encontró ese producto.";
    else if (ficha) problema = "Ese producto ya tiene su ficha en el catálogo.";
    else {
      titulo = "Publicar en el catálogo";
      modo = {
        tipo: "publicar",
        productoId: p.id,
        nombreProducto: nombreProducto(p),
        precios: preciosHoy(await cargarHistorial(p.id), p.id),
      };
    }
  }

  const lineas = Array.from(new Set((await listarProductos()).map((p) => p.linea))).sort((a, b) => a.localeCompare(b, "es"));

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-display text-touch-xl text-dulce-700">{titulo}</h1>
        <p className="text-sm text-dulce-500 mt-1">
          Un solo formulario: el producto que se usa en pedidos y su ficha del catálogo quedan unidos.
        </p>
      </div>
      {problema ? (
        <div className="card flex flex-col gap-3">
          <p className="text-sm text-dulce-600">{problema}</p>
          <Link href="/productos/revisar" className="btn-secundario text-center">
            Ver productos sin vincular
          </Link>
        </div>
      ) : (
        <FormAltaProducto modo={modo} lineas={lineas} puedePrecios={puedeEditarPrecios(rol)} />
      )}
    </div>
  );
}
