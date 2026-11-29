"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { precioAR } from "@/lib/formato";

type Precios = { minorista: number | null; mayorista: number | null; distribuidor: number | null };
export type FichaSuelta = { id: number; nombre: string; precios: Precios };
export type ProductoSinFicha = { id: number; nombre: string; precios: Precios };

const LISTAS: Array<[keyof Precios, string]> = [
  ["minorista", "Consumidor final"],
  ["mayorista", "Mayorista"],
  ["distribuidor", "Distribuidor"],
];

const ver = (v: number | null) => (v === null ? "A confirmar" : precioAR(v));

export default function PanelVincular({ sueltas, sinFicha }: { sueltas: FichaSuelta[]; sinFicha: ProductoSinFicha[] }) {
  if (!sueltas.length && !sinFicha.length) {
    return <p className="card text-sm text-dulce-600">Todo está vinculado: cada producto tiene su ficha del catálogo.</p>;
  }
  return (
    <div className="flex flex-col gap-5">
      {sueltas.length > 0 && (
        <section className="flex flex-col gap-3">
          <p className="font-display text-dulce-700">Fichas del catálogo sin producto</p>
          {sueltas.map((f) => (
            <TarjetaSuelta key={f.id} ficha={f} productos={sinFicha} />
          ))}
        </section>
      )}
      {sinFicha.length > 0 && (
        <section className="flex flex-col gap-3">
          <p className="font-display text-dulce-700">Productos sin ficha en el catálogo</p>
          {sinFicha.map((p) => (
            <div key={p.id} className="card flex items-center justify-between gap-3">
              <span className="text-dulce-700 font-semibold">{p.nombre}</span>
              <Link href={`/productos/nuevo?publicar=${p.id}`} className="btn-secundario !py-2 !px-4 !text-sm shrink-0">
                Publicar
              </Link>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function TarjetaSuelta({ ficha, productos }: { ficha: FichaSuelta; productos: ProductoSinFicha[] }) {
  const router = useRouter();
  const [elegido, setElegido] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const producto = productos.find((p) => String(p.id) === elegido);

  async function vincular() {
    if (!producto) return;
    setOcupado(true);
    setError("");
    try {
      const r = await fetch(`/api/catalogo/${ficha.id}/vincular`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ producto_id: producto.id }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) setError(data.error || "No se pudo vincular.");
      else router.refresh();
    } catch {
      setError("No hay conexión. Probá de nuevo.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="card flex flex-col gap-3">
      <p className="text-dulce-700 font-semibold">{ficha.nombre}</p>
      {productos.length > 0 && (
        <select className="input-grande !text-base !py-3" value={elegido} onChange={(e) => setElegido(e.target.value)}>
          <option value="">¿Qué producto del sistema es?</option>
          {productos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
      )}

      {producto && (
        <div className="rounded-2xl border-2 border-masa-100 p-3 text-sm">
          <div className="grid grid-cols-3 gap-1 text-xs text-dulce-400 mb-1">
            <span />
            <span className="text-right">Hoy en el catálogo</span>
            <span className="text-right">Queda</span>
          </div>
          {LISTAS.map(([k, label]) => {
            // Si el producto no tiene precio en esa lista, se queda el de la ficha.
            const queda = producto.precios[k] ?? ficha.precios[k];
            const cambia = queda !== ficha.precios[k];
            return (
              <div key={k} className="grid grid-cols-3 gap-1">
                <span className="text-dulce-700">{label}</span>
                <span className="text-right tabular-nums">{ver(ficha.precios[k])}</span>
                <span className={`text-right tabular-nums font-display ${cambia ? "text-amber-700" : "text-dulce-700"}`}>
                  {ver(queda)}
                </span>
              </div>
            );
          })}
          <p className="text-xs text-dulce-400 mt-2">
            Desde que se vinculan, el catálogo muestra los precios del sistema.
          </p>
        </div>
      )}

      {error && <p className="rounded-xl bg-red-50 border-2 border-red-200 p-3 text-sm text-red-800">{error}</p>}

      <div className="flex flex-col gap-2">
        {productos.length > 0 && (
          <button
            onClick={vincular}
            disabled={!producto || ocupado}
            className="btn-confirmar !py-3 !text-base disabled:opacity-50"
          >
            {ocupado ? "Vinculando…" : "Vincular"}
          </button>
        )}
        <Link href={`/productos/nuevo?vincular=${ficha.id}`} className="btn-secundario text-center !py-3 !text-base">
          Es un producto nuevo: crearlo
        </Link>
      </div>
    </div>
  );
}
