import db, { hoyAR } from "@/lib/db";
import { cambiosProgramados, cargarHistorial, listarProductos, nombreProducto, preciosHoy } from "@/lib/pricing";
import { getSesion, puedeDarAlta, puedeEditarPrecios } from "@/lib/session";
import { leerEmisor } from "@/lib/emisor";
import PanelPrecios, { type FilaPrecio } from "@/components/PanelPrecios";
import PanelEmisor from "@/components/PanelEmisor";
import PanelCambiarPin from "@/components/PanelCambiarPin";

export const dynamic = "force-dynamic";

export default async function ConfigPage({ searchParams }: { searchParams: { precio?: string } }) {
  const sesion = await getSesion();
  const rol = sesion?.rol ?? "";
  const hoy = hoyAR();
  const [productos, hist, emisor] = await Promise.all([listarProductos(), cargarHistorial(), leerEmisor()]);
  const clientes = (await db.prepare("SELECT * FROM clientes ORDER BY nombre").all()) as any[];

  const filas: FilaPrecio[] = productos.map((p) => ({
    id: p.id,
    nombre: nombreProducto(p),
    hoy: preciosHoy(hist, p.id, hoy),
    programados: cambiosProgramados(hist, p.id, hoy),
  }));
  const abrirId = Number(searchParams.precio) || null;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="font-display text-touch-xl text-dulce-700">Config</h1>

      <PanelCambiarPin nombre={sesion?.nombre ?? ""} />

      <PanelPrecios
        filas={filas}
        puedeEditar={puedeEditarPrecios(rol)}
        puedeAlta={puedeDarAlta(rol)}
        abrirId={abrirId}
        hoy={hoy}
      />

      <PanelEmisor inicial={emisor} puedeEditar={puedeEditarPrecios(rol)} />

      <section className="card">
        <p className="font-display text-dulce-700 mb-3">Clientes ({clientes.length})</p>
        {clientes.length === 0 ? (
          <p className="text-dulce-500 text-sm">
            Todavía no hay clientes cargados. Se agregan solos al cargar un pedido nuevo.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {clientes.map((c) => (
              <div key={c.id} className="flex justify-between text-dulce-700 text-sm border-b border-masa-100 py-1.5 last:border-0">
                <span>{c.nombre}</span>
                <span className="text-dulce-400">{c.lista_difusion ?? "—"}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
