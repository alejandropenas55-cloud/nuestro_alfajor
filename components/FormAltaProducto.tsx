"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FORMATOS, nombreSistema, revisarAlta } from "@/lib/alta-producto";
import { comprimir } from "@/lib/comprimir-foto";
import { precioAR } from "@/lib/formato";
import { COLORES } from "./PanelCatalogo";

// ---------------------------------------------------------------------------
// Formulario único de "Producto nuevo". Tres usos:
// - nuevo: producto + precios + (opcional) ficha del catálogo.
// - vincular: la ficha del catálogo ya existe; se crea el producto que le falta.
// - publicar: el producto ya existe; se crea solo su ficha del catálogo.
// ---------------------------------------------------------------------------

type Precios = { minorista: number | null; mayorista: number | null; distribuidor: number | null };

export type ModoAlta =
  | { tipo: "nuevo" }
  | { tipo: "vincular"; catalogoId: number; nombreFicha: string; precios: Precios }
  | { tipo: "publicar"; productoId: number; nombreProducto: string; precios: Precios };

export default function FormAltaProducto({
  modo,
  lineas,
  puedePrecios,
}: {
  modo: ModoAlta;
  lineas: string[];
  puedePrecios: boolean;
}) {
  const router = useRouter();
  const [linea, setLinea] = useState("");
  const [formato, setFormato] = useState("");
  const [precio, setPrecio] = useState({ minorista: "", mayorista: "", distribuidor: "" });
  const [publicar, setPublicar] = useState(modo.tipo === "publicar");
  const [ficha, setFicha] = useState({
    nombre: modo.tipo === "publicar" ? modo.nombreProducto : "",
    peso: "",
    descripcion: "",
    badge: "",
    minimo_propio: "",
    tag_color: COLORES[0][0],
  });
  const [foto, setFoto] = useState<File | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [listo, setListo] = useState<{ nombre: string; esperaPrecio: boolean; aviso: string | null } | null>(null);

  const pideProducto = modo.tipo !== "publicar";
  const revision = useMemo(() => revisarAlta(linea, formato), [linea, formato]);
  const nombre = linea.trim() && formato ? nombreSistema(linea, formato) : "";

  const setF = (k: keyof typeof ficha, v: string) => setFicha((f) => ({ ...f, [k]: v }));

  const puedeGuardar =
    !ocupado &&
    (pideProducto ? Boolean(linea.trim() && formato && !revision.error) : true) &&
    (publicar ? Boolean(ficha.nombre.trim()) : true);

  async function guardar() {
    setOcupado(true);
    setError("");
    try {
      const form = new FormData();
      if (pideProducto) {
        form.append("linea", linea);
        form.append("formato", formato);
      }
      if (modo.tipo === "vincular") form.append("catalogo_id", String(modo.catalogoId));
      if (modo.tipo === "nuevo" && puedePrecios) {
        form.append("precio_minorista", precio.minorista);
        form.append("precio_mayorista", precio.mayorista);
        form.append("precio_distribuidor", precio.distribuidor);
      }
      if (publicar && modo.tipo !== "vincular") {
        form.append("publicar", "1");
        form.append("ficha_nombre", ficha.nombre);
        form.append("ficha_peso", ficha.peso);
        form.append("ficha_descripcion", ficha.descripcion);
        form.append("ficha_badge", ficha.badge);
        form.append("ficha_minimo_propio", ficha.minimo_propio);
        form.append("ficha_tag_color", ficha.tag_color);
        if (foto) {
          try {
            form.append("foto", await comprimir(foto), "foto.jpg");
          } catch {
            setError("No se pudo procesar la foto. Probá con otra imagen.");
            return;
          }
        }
      }

      const url = modo.tipo === "publicar" ? `/api/productos/${modo.productoId}/publicar` : "/api/productos/alta";
      const r = await fetch(url, { method: "POST", body: form });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(data.error || "No se pudo guardar.");
        return;
      }
      setListo({
        nombre: modo.tipo === "publicar" ? modo.nombreProducto : data.nombre,
        esperaPrecio: Boolean(data.espera_precio),
        aviso: data.aviso ?? null,
      });
      router.refresh();
    } catch {
      setError("No hay conexión. Probá de nuevo.");
    } finally {
      setOcupado(false);
    }
  }

  if (listo) {
    return (
      <div className="card flex flex-col gap-3">
        <p className="font-display text-touch-lg text-dulce-700">Listo: {listo.nombre}</p>
        {modo.tipo === "publicar" ? (
          <p className="text-sm text-dulce-600">Ya tiene su ficha en el catálogo, con los precios del sistema.</p>
        ) : modo.tipo === "vincular" ? (
          <p className="text-sm text-dulce-600">
            El producto quedó creado y la ficha del catálogo vinculada. Sus precios son los que la ficha ya mostraba.
          </p>
        ) : (
          <p className="text-sm text-dulce-600">
            El producto quedó creado{publicar ? " y publicado en el catálogo" : ""}.
          </p>
        )}
        {listo.esperaPrecio && (
          <p className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900">
            Todavía no tiene precio mayorista: no aparece al cargar pedidos hasta que Javier y Mercedes o Alejandro le
            pongan precio en Configuración.
          </p>
        )}
        {listo.aviso && (
          <p className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900">{listo.aviso}</p>
        )}
        <div className="flex flex-col gap-2 mt-1">
          <Link href="/editar-catalogo" className="btn-confirmar text-center !py-3 !text-base">
            Volver al catálogo
          </Link>
          <Link href="/productos/revisar" className="btn-secundario text-center !py-3 !text-base">
            Ver productos sin vincular
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {modo.tipo === "vincular" && (
        <div className="card text-sm text-dulce-600">
          Vas a crear el producto del sistema para la ficha <b>{modo.nombreFicha}</b>. Sus precios serán los que la
          ficha ya muestra:
          <ResumenPrecios precios={modo.precios} />
        </div>
      )}
      {modo.tipo === "publicar" && (
        <div className="card text-sm text-dulce-600">
          <b>{modo.nombreProducto}</b> ya existe en el sistema. Acá le armás su ficha del catálogo; los precios salen
          del sistema:
          <ResumenPrecios precios={modo.precios} />
        </div>
      )}

      {pideProducto && (
        <div className="card flex flex-col gap-3">
          <p className="font-display text-dulce-700">El producto</p>
          <Campo label="Línea">
            <input
              className="input-grande !text-base !py-3"
              value={linea}
              list="lineas-existentes"
              onChange={(e) => setLinea(e.target.value)}
              placeholder="Maicena, Frutal, Pepas Limón…"
            />
            <datalist id="lineas-existentes">
              {lineas.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </Campo>
          <Campo label="Formato">
            <select
              className="input-grande !text-base !py-3"
              value={formato}
              onChange={(e) => setFormato(e.target.value)}
            >
              <option value="">Elegí…</option>
              {FORMATOS.map((f) => (
                <option key={f.valor} value={f.valor}>
                  {f.nombre}
                </option>
              ))}
            </select>
          </Campo>
          {nombre && !revision.error && (
            <p className="text-sm text-dulce-500">
              En pedidos va a aparecer como <b className="text-dulce-700">{nombre}</b>.
            </p>
          )}
          {revision.error && (
            <p className="rounded-xl bg-red-50 border-2 border-red-200 p-3 text-sm text-red-800">{revision.error}</p>
          )}
          {revision.aviso && (
            <p className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900">
              {revision.aviso}
            </p>
          )}
        </div>
      )}

      {modo.tipo === "nuevo" && (
        <div className="card flex flex-col gap-3">
          <p className="font-display text-dulce-700">Precios por paquete</p>
          {puedePrecios ? (
            <>
              <PrecioCanal label="Consumidor final" detalle="Lo que ve el cliente en el catálogo" valor={precio.minorista} onChange={(v) => setPrecio((p) => ({ ...p, minorista: v }))} />
              <PrecioCanal label="Mayorista" detalle="Escuelas, clubes, empresas y revendedores" valor={precio.mayorista} onChange={(v) => setPrecio((p) => ({ ...p, mayorista: v }))} />
              <PrecioCanal label="Distribuidor" detalle="Compra mínima: 15 cajas" valor={precio.distribuidor} onChange={(v) => setPrecio((p) => ({ ...p, distribuidor: v }))} />
              <p className="text-xs text-dulce-400">
                Rigen desde hoy. Sin precio mayorista el producto no aparece al cargar pedidos.
              </p>
            </>
          ) : (
            <p className="text-sm text-dulce-500">
              Los precios los cargan Javier y Mercedes o Alejandro. El producto queda creado y espera su precio: hasta
              entonces no aparece al cargar pedidos.
            </p>
          )}
        </div>
      )}

      {modo.tipo === "nuevo" && (
        <label className="card flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            className="w-6 h-6 accent-dulce-600"
            checked={publicar}
            onChange={(e) => setPublicar(e.target.checked)}
          />
          <span className="text-dulce-700 font-semibold">Publicarlo también en el catálogo</span>
        </label>
      )}

      {publicar && modo.tipo !== "vincular" && (
        <div className="card flex flex-col gap-3">
          <p className="font-display text-dulce-700">La ficha del catálogo</p>
          <Campo label="Nombre en el catálogo">
            <input className="input-grande !text-base !py-3" value={ficha.nombre} onChange={(e) => setF("nombre", e.target.value)} placeholder="Alfajor de Maicena x7" />
          </Campo>
          <Campo label="Peso / contenido">
            <input className="input-grande !text-base !py-3" value={ficha.peso} onChange={(e) => setF("peso", e.target.value)} placeholder="350 g · 7 unidades" />
          </Campo>
          <Campo label="Descripción">
            <textarea className="input-grande !text-base !py-3" rows={3} value={ficha.descripcion} onChange={(e) => setF("descripcion", e.target.value)} />
          </Campo>
          <Campo label="Foto (opcional)">
            <input
              type="file"
              accept="image/*"
              className="text-sm text-dulce-600"
              onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
            />
          </Campo>
          <Campo label="Mínimo de compra propio (opcional)">
            <input
              className="input-grande !text-base !py-3"
              inputMode="numeric"
              value={ficha.minimo_propio}
              onChange={(e) => setF("minimo_propio", e.target.value.replace(/\D/g, ""))}
              placeholder="Vacío = entra en el mínimo general"
            />
          </Campo>
          <Campo label="Etiqueta destacada (opcional)">
            <input className="input-grande !text-base !py-3" value={ficha.badge} onChange={(e) => setF("badge", e.target.value)} placeholder="Nuevo / Bajo pedido" />
          </Campo>
          <Campo label="Color del producto">
            <div className="flex flex-wrap gap-2">
              {COLORES.map(([hex, n]) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setF("tag_color", hex)}
                  title={n}
                  aria-label={n}
                  className={`w-10 h-10 rounded-xl border-4 ${ficha.tag_color === hex ? "border-dulce-600" : "border-transparent"}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </Campo>
          {modo.tipo === "nuevo" && (
            <p className="text-xs text-dulce-400">Los precios de la ficha son los de arriba: no se cargan dos veces.</p>
          )}
        </div>
      )}

      {error && <p className="rounded-xl bg-red-50 border-2 border-red-200 p-3 text-sm text-red-800">{error}</p>}

      <div className="flex gap-2">
        <button onClick={guardar} disabled={!puedeGuardar} className="btn-confirmar flex-1 !py-3 !text-base disabled:opacity-50">
          {ocupado ? "Guardando…" : modo.tipo === "publicar" ? "Publicar" : "Crear producto"}
        </button>
        <Link href="/editar-catalogo" className="btn-secundario !py-3 !text-base !px-5 text-center">
          Cancelar
        </Link>
      </div>
    </div>
  );
}

function ResumenPrecios({ precios }: { precios: Precios }) {
  const fila = (label: string, v: number | null) => (
    <div className="flex justify-between">
      <span>{label}</span>
      <span className="tabular-nums font-display text-dulce-700">{v === null ? "A confirmar" : precioAR(v)}</span>
    </div>
  );
  return (
    <div className="mt-2 flex flex-col gap-1">
      {fila("Consumidor final", precios.minorista)}
      {fila("Mayorista", precios.mayorista)}
      {fila("Distribuidor", precios.distribuidor)}
    </div>
  );
}

function PrecioCanal({
  label,
  detalle,
  valor,
  onChange,
}: {
  label: string;
  detalle: string;
  valor: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-dulce-700">{label}</p>
        <p className="text-xs text-dulce-400 leading-tight">{detalle}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <span className="text-dulce-500 font-display">$</span>
        <input
          className="input-grande !text-base !py-2.5 !px-3 w-28 text-right"
          inputMode="numeric"
          value={valor}
          aria-label={`Precio ${label}`}
          onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ""))}
        />
      </div>
    </div>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-dulce-600 mb-1.5">{label}</p>
      {children}
    </div>
  );
}
