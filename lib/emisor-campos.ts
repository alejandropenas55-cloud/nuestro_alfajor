// Datos del emisor que salen en el remito. Sin base de datos: lo usan
// también los componentes del navegador.

export const CAMPOS_EMISOR = [
  { clave: "emisor_nombre", label: "Nombre o razón social" },
  { clave: "emisor_cuit", label: "CUIT" },
  { clave: "emisor_iva", label: "Condición frente al IVA" },
  { clave: "emisor_domicilio", label: "Domicilio" },
  { clave: "emisor_localidad", label: "Localidad" },
  { clave: "emisor_telefono", label: "Teléfono" },
  { clave: "emisor_email", label: "Email" },
] as const;

export type ClaveEmisor = (typeof CAMPOS_EMISOR)[number]["clave"];
export type Emisor = Record<ClaveEmisor, string>;

export const esClaveEmisor = (v: unknown): v is ClaveEmisor => CAMPOS_EMISOR.some((c) => c.clave === v);
