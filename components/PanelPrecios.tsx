"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { precioAR, type Lista } from "@/lib/formato";

export type CambioProgramadoVista = { id: number; lista: Lista; fecha: string; antes: number | null; despues: number };
export type FilaPrecio = {
  id: number;
  nombre: string;
  hoy: Record<Lista, number | null>;
  programados: CambioProgramadoVista[];
};

type PedidoAfectado = { id: number; cliente: string; fecha_entrega: string; total_actual: number; total_nuevo: number };
type Detalle = { lista: Lista; antes: number | null; despues: number; reemplaza: { id: number; fecha: string; precio: number }[] };

const LISTAS: Array<[Lista, string]> = [
  ["minorista", "Consumidor final"],
  ["mayorista", "Mayorista"],
  ["distribuidor", "Distribuidor"],
];
const NOMBRE: Record<Lista, string> = { minorista: "Consumidor final", mayorista: "Mayorista", distribuidor: "Distribuidor" };

const fechaAR = (iso: string) => {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
};
const ver = (v: number | null) => (v === null ? "Sin precio" : precioAR(v));

export default function PanelPrecios({
  filas,
  puedeEditar,
  puedeAlta,
  abrirId,
  hoy,
}: {
  filas: FilaPrecio[];
  puedeEditar: boolean;
  puedeAlta: boolean;
  abrirId: number | null;
  hoy: string;
}) {
  return (
    <section className="card flex flex-col gap-4">
      <div>
        <p className="font-display text-dulce-700">Precios</p>
        <p className="text-xs text-dulce-400 mt-1">
          {puedeEditar
            ? "Cada cambio rige desde la fecha que elijas. Los pedidos abiertos de esa fecha en adelante se recalculan; los que ya tienen remito no se tocan."
            : "Los precios los cambian Javier y Mercedes o Alejandro."}
        </p>
      </div>
      {filas.map((f) => (
        <TarjetaPrecio key={f.id} fila={f} puedeEditar={puedeEditar} abrir={abrirId === f.id} hoy={hoy} />
      ))}
      {puedeAlta && (
        <Link href="/productos/nuevo" className="btn-secundario text-center !py-3 !text-base">
          + Producto nuevo
        </Link>
      )}
    </section>
  );
}

function TarjetaPrecio({ fila, puedeEditar, abrir, hoy }: { fila: FilaPrecio; puedeEditar: boolean; abrir: boolean; hoy: string }) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [abierto, setAbierto] = useState(abrir && puedeEditar);
  const [desde, setDesde] = useState(hoy);
  const [nuevos, setNuevos] = useState<Record<Lista, string>>({ minorista: "", mayorista: "", distribuidor: "" });
  const [preview, setPreview] = useState<{ cambios: Detalle[]; pedidos: PedidoAfectado[] } | null>(null);
  const [anulando, setAnulando] = useState<{ cambio: CambioProgramadoVista; pedidos: PedidoAfectado[] } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (abrir) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [abrir]);

  const sinPrecio = LISTAS.some(([l]) => fila.hoy[l] === null);

  function cambiosElegidos() {
    return LISTAS.filter(([l]) => nuevos[l].trim() !== "").map(([l]) => ({
      lista: l,
      precio: Number(nuevos[l].replace(/[.\s$]/g, "").replace(",", ".")),
    }));
  }

  async function pedir(confirmar: boolean) {
    const cambios = cambiosElegidos();
    if (!cambios.length) {
      setError("Poné al menos un precio nuevo.");
      return;
    }
    setOcupado(true);
    setError("");
    try {
      const r = await fetch("/api/precios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ producto_id: fila.id, desde, cambios, confirmar }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) setError(data.error || "No se pudo cambiar el precio.");
      else if (!confirmar) setPreview(data.preview);
      else {
        cerrar();
        router.refresh();
      }
    } catch {
      setError("No hay conexión. Probá de nuevo.");
    } finally {
      setOcupado(false);
    }
  }

  async function anular(cambio: CambioProgramadoVista, confirmar: boolean) {
    setOcupado(true);
    setError("");
    try {
      const r = await fetch(`/api/precios/${cambio.id}${confirmar ? "?confirmar=1" : ""}`, { method: "DELETE" });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) setError(data.error || "No se pudo anular.");
      else if (!confirmar) setAnulando({ cambio, pedidos: data.preview.pedidos });
      else {
        setAnulando(null);
        router.refresh();
      }
    } catch {
      setError("No hay conexión. Probá de nuevo.");
    } finally {
      setOcupado(false);
    }
  }

  function cerrar() {
    setAbierto(false);
    setPreview(null);
    setNuevos({ minorista: "", mayorista: "", distribuidor: "" });
    setDesde(hoy);
    setError("");
  }

  return (
    <div ref={ref} className={`rounded-2xl border-2 p-3 flex flex-col gap-2 ${abrir ? "border-masa-300" : "border-masa-100"}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-dulce-700 font-semibold">{fila.nombre}</p>
        {sinPrecio && <span className="text-xs rounded-full bg-amber-50 border border-amber-200 text-amber-900 px-2 py-0.5">Falta precio</span>}
      </div>

      <div className="grid grid-cols-3 gap-1 text-sm">
        {LISTAS.map(([l, label]) => (
          <div key={l} className="flex flex-col">
            <span className="text-xs text-dulce-400">{label}</span>
            <span className={`tabular-nums font-display ${fila.hoy[l] === null ? "text-amber-700" : "text-dulce-700"}`}>{ver(fila.hoy[l])}</span>
          </div>
        ))}
      </div>

      {fila.programados.length > 0 && (
        <div className="rounded-xl bg-masa-50 p-2 flex flex-col gap-1 text-sm">
          <p className="text-xs text-dulce-500">Cambios programados</p>
          {fila.programados.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-2">
              <span className="text-dulce-700">
                {fechaAR(c.fecha)} · {NOMBRE[c.lista]}: {ver(c.antes)} → <b>{precioAR(c.despues)}</b>
              </span>
              {puedeEditar && (
                <button onClick={() => anular(c, false)} disabled={ocupado} className="text-xs text-red-700 underline underline-offset-2 shrink-0">
                  Anular
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {anulando && (
        <div className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900 flex flex-col gap-2">
          <p>
            Anular el cambio del {fechaAR(anulando.cambio.fecha)} ({NOMBRE[anulando.cambio.lista]} a {precioAR(anulando.cambio.despues)}).
          </p>
          <ListaPedidos pedidos={anulando.pedidos} />
          <div className="flex gap-2">
            <button onClick={() => anular(anulando.cambio, true)} disabled={ocupado} className="btn-confirmar flex-1 !py-2 !text-base disabled:opacity-50">
              {ocupado ? "Anulando…" : "Sí, anular"}
            </button>
            <button onClick={() => setAnulando(null)} className="btn-secundario flex-1 !py-2 !text-base">
              No
            </button>
          </div>
        </div>
      )}

      {puedeEditar && !abierto && (
        <button onClick={() => setAbierto(true)} className="btn-secundario !py-2 !text-base">
          Cambiar precio
        </button>
      )}

      {abierto && (
        <div className="flex flex-col gap-3 border-t-2 border-masa-100 pt-3">
          <label className="flex flex-col gap-1 text-sm text-dulce-600">
            Rige desde
            <input
              type="date"
              min={hoy}
              className="input-grande !text-base !py-3"
              value={desde}
              onChange={(e) => {
                setDesde(e.target.value);
                setPreview(null);
              }}
            />
          </label>
          {LISTAS.map(([l, label]) => (
            <label key={l} className="flex flex-col gap-1 text-sm text-dulce-600">
              {label} nuevo <span className="text-xs text-dulce-400">(vacío = no cambia)</span>
              <input
                inputMode="numeric"
                className="input-grande !text-base !py-3"
                placeholder={fila.hoy[l] === null ? "Sin precio" : String(fila.hoy[l])}
                value={nuevos[l]}
                onChange={(e) => {
                  setNuevos({ ...nuevos, [l]: e.target.value });
                  setPreview(null);
                }}
              />
            </label>
          ))}

          {preview && (
            <div className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900 flex flex-col gap-2">
              <p className="font-semibold">Desde el {fechaAR(desde)}:</p>
              {preview.cambios.map((c) => (
                <div key={c.lista}>
                  {NOMBRE[c.lista]}: {ver(c.antes)} → <b>{precioAR(c.despues)}</b>
                  {c.reemplaza.length > 0 && (
                    <p className="text-xs">
                      Reemplaza lo programado: {c.reemplaza.map((r) => `${fechaAR(r.fecha)} ${precioAR(r.precio)}`).join(", ")}
                    </p>
                  )}
                </div>
              ))}
              <ListaPedidos pedidos={preview.pedidos} />
            </div>
          )}

          {error && <p className="rounded-xl bg-red-50 border-2 border-red-200 p-3 text-sm text-red-800">{error}</p>}

          <div className="flex gap-2">
            {preview ? (
              <button onClick={() => pedir(true)} disabled={ocupado} className="btn-confirmar flex-1 !py-3 !text-base disabled:opacity-50">
                {ocupado ? "Guardando…" : "Confirmar"}
              </button>
            ) : (
              <button onClick={() => pedir(false)} disabled={ocupado} className="btn-confirmar flex-1 !py-3 !text-base disabled:opacity-50">
                {ocupado ? "Revisando…" : "Ver qué cambia"}
              </button>
            )}
            <button onClick={cerrar} className="btn-secundario flex-1 !py-3 !text-base">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ListaPedidos({ pedidos }: { pedidos: PedidoAfectado[] }) {
  const cambian = pedidos.filter((p) => p.total_actual !== p.total_nuevo);
  if (!cambian.length) return <p className="text-xs">Ningún pedido abierto cambia de total.</p>;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs">
        {cambian.length === 1 ? "1 pedido abierto se recalcula:" : `${cambian.length} pedidos abiertos se recalculan:`}
      </p>
      {cambian.map((p) => (
        <div key={p.id} className="flex justify-between gap-2 text-xs">
          <span>
            {p.cliente} · {fechaAR(p.fecha_entrega)}
          </span>
          <span className="tabular-nums">
            {precioAR(p.total_actual)} → <b>{precioAR(p.total_nuevo)}</b>
          </span>
        </div>
      ))}
    </div>
  );
}
