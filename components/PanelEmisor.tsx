"use client";

import { useState } from "react";
import { CAMPOS_EMISOR, type Emisor } from "@/lib/emisor-campos";

export default function PanelEmisor({ inicial, puedeEditar }: { inicial: Emisor; puedeEditar: boolean }) {
  const [datos, setDatos] = useState(inicial);
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);

  async function guardar() {
    setGuardando(true);
    setError("");
    setOk(false);
    try {
      const r = await fetch("/api/config/emisor", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datos),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) setError(data.error || "No se pudo guardar.");
      else {
        setDatos(data.emisor);
        setEditando(false);
        setOk(true);
      }
    } catch {
      setError("No hay conexión. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="card flex flex-col gap-3">
      <div>
        <p className="font-display text-dulce-700">Datos que salen en el remito</p>
        <p className="text-xs text-dulce-400 mt-1">Los que están vacíos no se imprimen.</p>
      </div>
      {CAMPOS_EMISOR.map((c) =>
        editando ? (
          <label key={c.clave} className="flex flex-col gap-1 text-sm text-dulce-600">
            {c.label}
            <input
              className="input-grande !text-base !py-3"
              value={datos[c.clave]}
              onChange={(e) => setDatos({ ...datos, [c.clave]: e.target.value })}
            />
          </label>
        ) : (
          <div key={c.clave} className="flex justify-between gap-3 text-sm border-b border-masa-100 py-1.5 last:border-0">
            <span className="text-dulce-500">{c.label}</span>
            <span className="text-dulce-700 text-right">{datos[c.clave] || "—"}</span>
          </div>
        )
      )}
      {error && <p className="rounded-xl bg-red-50 border-2 border-red-200 p-3 text-sm text-red-800">{error}</p>}
      {ok && <p className="text-sm text-dulce-600">Guardado.</p>}
      {puedeEditar &&
        (editando ? (
          <div className="flex gap-2">
            <button onClick={guardar} disabled={guardando} className="btn-confirmar flex-1 !py-3 !text-base disabled:opacity-50">
              {guardando ? "Guardando…" : "Guardar"}
            </button>
            <button
              onClick={() => {
                setDatos(inicial);
                setEditando(false);
              }}
              className="btn-secundario flex-1 !py-3 !text-base"
            >
              Cancelar
            </button>
          </div>
        ) : (
          <button onClick={() => { setEditando(true); setOk(false); }} className="btn-secundario !py-3 !text-base">
            Cambiar datos
          </button>
        ))}
    </section>
  );
}
