# Relevamiento — Alta unificada de productos, precios con vigencia y remito en PDF

**Fecha:** 28/11/2026 · **Spec:** SPEC_Alta_Unificada_Productos_NuestroAlfajor.md (v2)
**Alcance:** lectura del código (ramas `main` y `publicado` tienen el mismo código de la app) y consulta de **solo lectura** a la base de **desarrollo** (`nuestroalfajor-dev-alepen`). No se modificó nada. Staging y producción **no** se pudieron consultar (ver punto 9).

> **Resultado:** el relevamiento encontró varias cosas distintas a lo que supone el spec. Como pide la sección 9, **no se empezó a implementar**. Abajo están las respuestas y, al final, las decisiones que hacen falta.

---

## Respuestas a la sección 2

### 1. ¿Catálogo y pedidos usan la misma base?
**Sí, en el código.** Es una sola app con una sola conexión a Turso. El catálogo público se separa por dirección web (`middleware.ts`), no por base. Las fotos del catálogo están guardadas dentro de la misma base.
Pendiente de confirmar: en Vercel parece haber dos proyectos (`nuestro-alfajor` y `nuestro-alfajor-ese9`). Hay que verificar que los dos usen la misma `TURSO_DATABASE_URL` (no tengo acceso a Vercel desde acá).

### 2. Tabla de productos del sistema y campos obligatorios
Tabla `productos`:

| Campo | Obligatorio | Para qué |
|---|---|---|
| `linea` (Maicena, Frutal, Pepas DDL…) | sí | nombre en pedido y remito; producción |
| `formato` (`x7`, `x14`, `bandeja18`) | sí | nombre; producción; recetas (de acá saca cuántas unidades tiene) |
| `unidad` (default "paquete") | sí | — |
| `precio_hasta`, `precio_desde`, `fecha_corte` | sí | precio mayorista (ver punto 6) |

El nombre que ve la gente se arma solo: "Maicena x7", "Pepas DDL (bandeja x18)". No existe un campo "nombre" libre. Hoy no puede haber dos productos con la misma línea y formato.

### 3. ¿Producción lee datos del producto?
Sí, pero **por texto fijo**: busca exactamente `linea = "Maicena"` + `formato = "x7"`, etc. (`lib/produccion.ts`, `lib/planilla.ts`, `lib/receta.ts`).
Qué pasa hoy con un producto nuevo:
- Con una línea que el código no conoce → **queda fuera de los cálculos de producción sin ningún aviso** (no rompe nada, pero no se cuenta).
- **Excepción que sí afecta un cálculo:** cualquier producto con formato `bandeja18` se suma a los amasijos de Pepas, sin importar la línea. Un producto nuevo en bandeja x18 cambiaría el número de amasijos.
- La planilla semanal tiene columnas fijas; un producto nuevo no aparece ahí.

### 4. Tipo de `produccion_ref`
`INTEGER` con referencia a `productos(id)`, que también es `INTEGER`. **Coinciden.** No tiene índice único todavía.

**Distinto al spec:** el spec dice que `produccion_ref` "hasta ahora no se usaba". **Sí se usa**: se elige a mano en el editor del catálogo ("Producto del sistema al que corresponde") y lo usan los precios por canal y el "pegar pedido de WhatsApp". En la base de dev, **los 9 productos del catálogo ya están vinculados**. La conciliación inicial (4.3), al menos en dev, ya está hecha.

### 5. Roles y permisos
Tabla `usuarios` con `rol` = `javier`, `mercedes`, `francisco` o `alejandro` (un usuario por persona). Los permisos se validan en el servidor con dos funciones de `lib/session.ts`:
- `puedeEditarPrecios`: **Alejandro, Javier y Mercedes**. Cubre precios, alta de productos **y toda la edición del catálogo**.
- `puedeVerCostos`: los mismos tres (insumos, recetas, orden de compra).

**Distinto al spec:**
- D4 dice que los precios son "solo Javier y Mercedes"; hoy Alejandro también puede.
- D3 le da altas a Francisco; hoy Francisco no puede dar de alta productos ni tocar nada del catálogo.

### 6. Precios
**Esta es la diferencia más grande con el spec.** No hay un precio por producto: hay **tres listas**.

| Lista | Dónde vive | Dónde se ve |
|---|---|---|
| **Mayorista** | `productos` (sistema), con `precio_hasta` / `precio_desde` / `fecha_corte` | pedidos mayoristas, `/mayoristas` (pero desde la copia del catálogo) |
| **Consumidor final** | solo en `catalogo_productos.precio_minorista` | **`/catalogo`** y pedidos de canal minorista |
| **Distribuidor** | solo en `catalogo_productos.precio_distribuidor` | `/distribuidor` y pedidos de canal distribuidor |

- El sistema **ya tiene una "vigencia"**, pero limitada a la lista mayorista y a un solo cambio programado: un precio "hasta", un precio "desde" y la fecha de corte, **por fecha de entrega** (igual que D2).
- El precio mayorista está **duplicado** (en el sistema y en el catálogo) y en dev **no coincide** en dos productos:

  | Producto | Sistema (lo que cobran los pedidos) | Catálogo (lo que se ve en `/mayoristas`) |
  |---|---|---|
  | Frutal x7 | $2.500 | $2.800 |
  | Santafesino x7 | $2.500 | $2.800 |

  Es la base de desarrollo; falta ver si en producción pasa lo mismo.
- **Las líneas de pedido guardan el precio** (`pedido_items.precio_unitario`), calculado al cargar según la fecha de entrega y el canal. No hay que agregar la columna ni rellenar nada.
- **Fecha de entrega:** obligatoria en la base y en la app. En dev no hay ningún pedido sin fecha.
- **Se puede cambiar la fecha de entrega** editando el pedido. Al guardar una edición **se recalculan todos los precios**, en cualquier estado, **incluso si ya está "Entregado"**.
- Un cambio de precio hoy **no** recalcula los pedidos ya cargados.

### 7. Remito
- **No existe un botón "Enviar remito".** Lo que hay es **"Copiar remito"**: copia un texto para WhatsApp con cliente, fecha de entrega, lista de precios, cada producto con precio unitario y subtotal, y el total.
- El estado se cambia a mano con tres botones: **Pendiente → Remito Enviado → Entregado**. Se puede volver para atrás libremente; no queda registrado quién ni cuándo.
- **Los remitos no tienen número.** No hay fecha de emisión guardada.
- **Datos del cliente disponibles:** solo nombre, ciudad y lista de difusión. **No hay dirección ni teléfono.** Los pedidos **no tienen observaciones ni modalidad** (entrega o retiro). El PDF va a mostrar solo nombre, ciudad y fecha de entrega.

### 8. Logo
`public/logo-nuestro-alfajor.png` (158 KB). Es el mismo que usa el catálogo. Entra bien en un PDF de menos de 500 KB.
El WhatsApp del catálogo es el `5493435078807` (está en el código, `lib/catalogo.ts`, y se puede cambiar con una variable de entorno).

---

## 9. Lo que no se pudo revisar
Las consultas de solo lectura a **staging** y **producción** se bloquearon por permisos. Faltan, de esas dos bases: cuántos productos del catálogo están vinculados, si los precios mayoristas coinciden y cuántos pedidos pendientes hay. Se puede hacer con un permiso puntual de lectura, o cuando se aplique la conciliación.

---

## 10. Decisiones que hacen falta antes de implementar

1. **Tres listas de precios.** ¿El historial con fecha de vigencia es para las tres listas (consumidor final, mayorista y distribuidor) o solo para la mayorista?
   *Propuesta:* las tres. El historial guarda también la lista, el formulario de cambio de precio muestra las tres juntas, y el catálogo deja de guardar su propia copia del precio en los productos vinculados. Así se termina la duplicación del punto 6.
   **✅ Decidido (28/11, Alejandro): las tres listas.**
2. **Precios que no coinciden.** Frutal x7 y Santafesino x7: ¿el mayorista es $2.500 o $2.800? (Javier y Mercedes; confirmar también en producción.)
3. **Qué es "emitir el remito".** Hoy el estado es un botón manual que va y vuelve.
   *Propuesta:* el botón nuevo "Enviar remito" asigna el número, guarda la fecha, pasa el pedido a "Remito Enviado" y congela los precios. Desde ahí el pedido no se puede editar ni volver a "Pendiente" (hoy sí se puede). "Entregado" queda como paso posterior.
   **✅ Decidido (28/11): congelar y bloquear.**
4. **Alejandro y los precios.** D4 dice "solo Javier y Mercedes". ¿Alejandro sigue pudiendo cambiar precios, como hoy (sirve para dar soporte), o se lo saca?
   **✅ Decidido (28/11): Alejandro sigue pudiendo.**
5. **Productos nuevos y producción.** Cambiar producción está fuera de alcance, así que un producto nuevo con una línea que el código no conoce va a quedar fuera de los cálculos.
   *Propuesta:* el formulario avisa "Este producto no entra en el cálculo de producción ni en la planilla" y no deja crear productos nuevos en bandeja x18 con una línea desconocida, porque eso sí cambiaría los amasijos de Pepas.
   **✅ Decidido (28/11): avisar y frenar bandeja x18.**
6. **Nombre del producto.** El sistema no tiene un campo de nombre: lo arma con línea y formato. ¿Alcanza con eso? El nombre comercial distinto ya existe en el catálogo.
   **✅ Decidido (28/11): alcanza con línea + formato.**
7. **Migración del precio mayorista.** Si un producto tiene un aumento programado (fecha de corte futura), la migración crearía dos registros (el precio actual y el programado) en vez de uno, para no perderlo. En dev todas las fechas de corte ya pasaron (01/07/2026).
   **✅ Se adopta la propuesta.**
8. **Datos del cliente en el remito.** Hoy son nombre y ciudad. El spec dice no pedir datos nuevos; queda así salvo que quieran sumar dirección o teléfono más adelante.
   **✅ Queda así (nombre y ciudad).**

**Sigue abierta:** la 2 (precio de Frutal y Santafesino, la definen Javier y Mercedes) y la revisión de staging y producción.
