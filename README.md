# Automatización Inteligente de Facturas y Garantías con Google Workspace y Gemini AI

Sistema **100 % en la nube (sin servidores que mantener)** y de **coste operativo 0 €** construido sobre **Google Drive**, **Google Sheets**, **Google Apps Script** y la **API multimodal de Gemini** para digitalizar facturas y tickets sin formato estándar, validar su aritmética de forma determinista y controlar garantías legales y devoluciones.

![Arquitectura del sistema](docs/01_diagrama_arquitectura.png)

---

## El problema

Equipar una vivienda desde cero acumula decenas de justificantes en formatos dispares: PDFs nominales, tickets térmicos cuya tinta se borra, capturas de pantalla y correos de confirmación.

Gestionar este volumen manualmente implica tres fricciones principales:

- **Trazabilidad legal y garantías:** en España la garantía legal es de **3 años** y los plazos de devolución varían entre 14 y 365 días según la tienda.
- **Carga operativa y errores tipográficos:** transcribir producto, tienda, fecha, unidades, base imponible e IVA línea a línea es lento y propenso a fallos.
- **Control de embalajes:** saber qué artículos exigen conservar la caja original durante el periodo de devolución o servicio técnico evita acumular cajas innecesarias.

---

## Vista del resultado (datos 100 % ficticios)

![Hoja de cálculo de ejemplo](docs/02_captura_google_sheets_demo.png)

En la carpeta `docs/` se incluyen también las muestras anonimizadas empleadas en la demostración (aritmética exacta al 21 % de IVA, 0,00 € de desviación):

| Factura formal ficticia (`NorteHogar Mobiliario y Bricolaje S.L.`, total `314,60 €`) | Ticket térmico comercial ficticio (`ElectroCasa Demo S.A.`, total `66,55 €`) |
| :---: | :---: |
| ![Factura formal ficticia NorteHogar](docs/03_factura_demo_nortehogar.png) | ![Ticket térmico ficticio ElectroCasa](docs/04_ticket_demo_electrocasa.png) |
| [`docs/03_factura_demo_nortehogar.png`](docs/03_factura_demo_nortehogar.png) | [`docs/04_ticket_demo_electrocasa.png`](docs/04_ticket_demo_electrocasa.png) |

---

## Cómo funciona el flujo de trabajo

1. **Ingesta en Google Drive:** el usuario deja cualquier factura (PDF o imagen/foto de ticket) en la carpeta de entrada `Facturas sin registrar` (`ID_SIN_REGISTRAR`), sin necesidad de renombrarla previamente. Al arrancar, `prepararEstructuraCarpetas()` en [`src/Servicio_Drive.gs`](src/Servicio_Drive.gs) valida que `ID_SIN_REGISTRAR` e `ID_REGISTRADAS` tengan IDs reales configurados (rechazando los marcadores `TU_ID_*`).
2. **Idempotencia mediante huella MD5:** `buscarArchivoDuplicado()` en [`src/Servicio_Drive.gs`](src/Servicio_Drive.gs) recorre recursivamente `Facturas registradas` (y todas sus subcarpetas de categoría). Primero filtra por tamaño exacto en bytes y, si coincide, calcula la huella binaria MD5 (`Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes)`). Si el documento ya existe en el archivo, envía la copia repetida a la papelera de Drive antes de consumir cuota de la API.
3. **Extracción estructurada con Gemini:** `analizarFacturaConIA()` en [`src/Servicio_IA.gs`](src/Servicio_IA.gs) obtiene la clave de API bajo demanda mediante `obtenerGeminiApiKey()` y envía el documento con temperatura baja (`0.1`) solicitando una respuesta JSON estructurada con datos en bruto: fecha, tienda, categoría, nombre de archivo sugerido, indicador booleano de IVA incluido (`precios_con_iva`), total de la factura, gastos de envío y lista de artículos con precio unitario leído.
4. **Motor matemático, autocorrección de IVA y auditoría determinista:** `calcularPreciosFactura()` en [`src/Servicio_Calculo.gs`](src/Servicio_Calculo.gs) aplica el tipo `CONFIG.IVA_POR_DEFECTO` (`0.21`, es decir, +21 %) cuando corresponde y ejecuta una **autocorrección de IVA** comparando tanto la suma sin multiplicar como la suma con `+21 %` frente a `total_factura - gastos_envio`:
   - Si multiplicar por `1.21` cuadra dentro de `<= 0,15 €` y sin multiplicar se desvía `> 0,50 €`, fuerza la aplicación del IVA.
   - Si sin multiplicar ya cuadra dentro de `<= 0,15 €` y multiplicar se desvía `> 0,50 €`, evita duplicar el IVA aunque el campo booleano viniera invertido.
   - Después redondea cada precio unitario con redondeo contable (`Math.round((precio + Number.EPSILON) * 100) / 100`) y ejecuta la auditoría cruzada comparando `sumaFinalCalculada` (productos + envío) frente a `total_factura`: si el descuadre supera `0,15 €` (`descuadre > 0.15`), registra una advertencia en `datosFactura.aviso_validacion` y en los registros de ejecución (`console.warn`).
5. **Clasificación automática por categoría y registro en Sheets:** `organizarArchivoEnDrive()` en [`src/Servicio_Drive.gs`](src/Servicio_Drive.gs) renombra el documento con nomenclatura normalizada (por ejemplo, `ResumenCompra(Tienda).pdf`), busca o crea automáticamente la subcarpeta de su categoría (`Iluminación`, `Electrónica`, `Mobiliario`, `Otros`, etc.) dentro de `Facturas registradas` (`ID_REGISTRADAS`) mediante `obtenerOCrearSubcarpeta()` y mueve allí el archivo. A continuación, [`src/Servicio_Sheets.gs`](src/Servicio_Sheets.gs) inserta las filas con fórmulas dinámicas, enlace directo al comprobante en Drive y casillas de verificación de devolución.

---

## Arquitectura modular (`src/`) y estructura del repositorio

El código de Google Apps Script sigue el principio de responsabilidad única en cinco módulos `.gs` independientes acompañados del manifiesto [`src/appsscript.json`](src/appsscript.json) (13 archivos en total):

```text
├── src/
│   ├── Config_y_Principal.gs  # Orquestador, menú personalizado en Sheets, CONFIG y obtenerGeminiApiKey()
│   ├── Servicio_Drive.gs      # Validación de IDs, Hash MD5, subcarpetas por categoría y movimiento en Drive
│   ├── Servicio_IA.gs         # Llamadas multimodales a Gemini con salida JSON estructurada (temp. 0.1)
│   ├── Servicio_Calculo.gs    # Motor aritmético determinista, autocorrección de IVA y auditoría (descuadre > 0,15 €)
│   ├── Servicio_Sheets.gs     # Inserción limpia de filas, fórmulas dinámicas, casillas de verificación y revalidación por lotes
│   └── appsscript.json        # Manifiesto de permisos OAuth, entorno de ejecución V8 y zona horaria (Europe/Madrid)
├── docs/
│   ├── 01_diagrama_arquitectura.png
│   ├── 02_captura_google_sheets_demo.png
│   ├── 03_factura_demo_nortehogar.png
│   └── 04_ticket_demo_electrocasa.png
├── README.md                  # Documentación principal del proyecto
├── .gitignore                 # Exclusión de credenciales locales (.clasp.json, .clasprc.json, .env, etc.)
└── LICENSE                    # Licencia MIT
```

---

## Configuración de variables (`CONFIG` y Propiedades del Script)

Todas las opciones de ejecución se centralizan en el objeto `CONFIG` de [`src/Config_y_Principal.gs`](src/Config_y_Principal.gs), mientras que la clave de API `GEMINI_API_KEY` se guarda fuera del código fuente en las **Propiedades del script** de Apps Script.

| Variable | Ubicación | Tipo | Valor por defecto / Ejemplo | Obligatoria | Descripción / Cómo obtenerla |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `MAIN_FOLDER_ID` | `CONFIG` ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs)) | `string` | `'TU_ID_CARPETA_PRINCIPAL'` | Opcional (referencia) | ID de la carpeta raíz del proyecto en Google Drive. Se extrae de su URL en Drive. |
| `ID_SIN_REGISTRAR` | `CONFIG` ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs)) | `string` | `'TU_ID_CARPETA_SIN_REGISTRAR'` | **Sí** | ID de la carpeta de entrada (`Facturas sin registrar`) donde subes los PDFs o tickets pendientes. Validada en `prepararEstructuraCarpetas()`. |
| `ID_REGISTRADAS` | `CONFIG` ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs)) | `string` | `'TU_ID_CARPETA_REGISTRADAS'` | **Sí** | ID de la carpeta de destino (`Facturas registradas`) donde se archivan las facturas dentro de subcarpetas por categoría. Validada en `prepararEstructuraCarpetas()`. |
| `MAX_POR_LOTE` | `CONFIG` ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs)) | `number` | `10` | **Sí** | Límite configurable de facturas procesadas por ejecución (tanto en `ejecutarFlujoCompleto()` como en `revalidarHojaCompleta()`) para no exceder los 6 minutos de Apps Script. |
| `PAUSA_SEGUNDOS` | `CONFIG` ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs)) | `number` | `5` | **Sí** | Segundos de espera entre peticiones a Gemini para respetar el límite por minuto de la capa gratuita de Google AI Studio. |
| `IVA_POR_DEFECTO` | `CONFIG` ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs)) | `number` | `0.21` | **Sí** | Tipo impositivo aplicado por defecto (`0.21` = 21 %) cuando la factura muestra precios en base imponible sin IVA. |
| `MODELO_IA` | `CONFIG` ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs)) | `string` | `'gemini-2.5-flash'` | **Sí** | Modelo de Gemini empleado por `analizarFacturaConIA()`. Alternativas probadas en código: `'gemini-3.5-flash-lite'` y `'gemini-3.8-flash'`. |
| `GEMINI_API_KEY` | Propiedades del script (`PropertiesService`) | `string` (secreto) | Configurada en Apps Script (nunca en `CONFIG`) | **Sí** | Clave de Google AI Studio. Se lee bajo demanda mediante `obtenerGeminiApiKey()` (`PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY')`) para evitar que `onOpen()` falle en `AuthMode.NONE`. |

### Bloque `CONFIG` anonimizado ([`src/Config_y_Principal.gs`](src/Config_y_Principal.gs))

```javascript
// --- CONFIGURACIÓN GLOBAL ---
const CONFIG = {
  MAIN_FOLDER_ID: 'TU_ID_CARPETA_PRINCIPAL',
  ID_SIN_REGISTRAR: 'TU_ID_CARPETA_SIN_REGISTRAR',
  ID_REGISTRADAS: 'TU_ID_CARPETA_REGISTRADAS',
  MAX_POR_LOTE: 10,        // Máximo de facturas por ejecución (evita el límite de 6 min de Google)
  PAUSA_SEGUNDOS: 5,        // Pausa entre facturas (evita el límite por minuto de AI Studio)
  IVA_POR_DEFECTO: 0.21, // 21% de IVA fijo
  // Opciones probadas: 'gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'
  MODELO_IA: 'gemini-2.5-flash'
};
```

> [!IMPORTANT]
> `GEMINI_API_KEY` **no** debe añadirse dentro de `CONFIG` ni leerse en el ámbito global mediante `PropertiesService.getScriptProperties()`. El activador simple `onOpen()` se ejecuta en `AuthMode.NONE` y fallaría al cargar el script. Por eso [`src/Config_y_Principal.gs`](src/Config_y_Principal.gs) expone `obtenerGeminiApiKey()`, que la lee bajo demanda únicamente cuando [`src/Servicio_IA.gs`](src/Servicio_IA.gs) realiza una petición a la API.

### Cómo obtener el ID de una carpeta de Google Drive desde su URL

1. Abre [Google Drive](https://drive.google.com) en el navegador y entra dentro de la carpeta que quieras configurar (por ejemplo, `Facturas sin registrar` o `Facturas registradas`).
2. Copia la URL completa de la barra de direcciones. Tendrá un formato similar a:
   ```text
   https://drive.google.com/drive/folders/<ID_DE_TU_CARPETA>
   ```
   (o `.../drive/u/0/folders/<ID_DE_TU_CARPETA>?usp=sharing`).
3. El ID de la carpeta es la cadena alfanumérica situada justo después de `/folders/` (y antes de cualquier `?` si existen parámetros).
4. Sustituye `'TU_ID_CARPETA_PRINCIPAL'`, `'TU_ID_CARPETA_SIN_REGISTRAR'` y `'TU_ID_CARPETA_REGISTRADAS'` en [`src/Config_y_Principal.gs`](src/Config_y_Principal.gs) por los IDs reales de tus carpetas.

### Cómo configurar `GEMINI_API_KEY` en Propiedades del script (Apps Script)

1. Crea o copia tu clave de API en [Google AI Studio](https://aistudio.google.com/).
2. Abre tu hoja de cálculo en Google Sheets y entra en **Extensiones → Apps Script**.
3. En el menú lateral izquierdo del editor, haz clic en el icono de engranaje **Configuración del proyecto**.
4. Desplázate hasta la sección **Propiedades del script** y pulsa **Añadir propiedad del script**.
5. En el campo **Propiedad**, escribe exactamente `GEMINI_API_KEY`.
6. En el campo **Valor**, pega tu clave de Google AI Studio.
7. Pulsa **Guardar propiedades del script**. El método `obtenerGeminiApiKey()` la leerá automáticamente en tiempo de ejecución sin exponerla en el repositorio.

---

## Esquema de Google Sheets (13 columnas `A`–`M`)

| Columna | Campo | Tipo | Lógica / Fórmula dinámica |
| :--- | :--- | :--- | :--- |
| `A` | Nombre | Texto | Denominación del artículo extraída |
| `B` | Fecha de Compra | Fecha (`dd/mm/yyyy`) | Fecha de emisión de la factura o ticket |
| `C` | Garantía | Numérico | Años de garantía (por defecto `3`) |
| `D` | Vencimiento | Fórmula Fecha | Copiada de la fila anterior (`=DATE(YEAR(B2)+C2;MONTH(B2);DAY(B2))`) |
| `E` | Tienda | Texto | Comercio o proveedor emisor |
| `F` | Conservar Caja | Fórmula Fecha | Copiada de la fila anterior (plazo sugerido de conservación del embalaje, p. ej. `+1 mes` desde compra) |
| `G` | Vigente | Fórmula Estado | Copiada de la fila anterior (`=IF(L2=TRUE;"DEVUELTO";IF(TODAY()<=D2;"SI";"NO"))`) |
| `H` | Factura | Fórmula Enlace | `=HYPERLINK("URL_DRIVE";"ResumenCompra(Tienda).pdf")` |
| `I` | Unidades | Numérico | Cantidad de artículos idénticos en la línea |
| `J` | Precio Unitario | Moneda (`€`) | Importe unitario consolidado con IVA incluido (`#,##0.00 €`) |
| `K` | Precio Total | Fórmula Moneda (`€`) | `=IF(L2=TRUE; 0; I2*J2)` |
| `L` | Devuelto | Booleano (Casilla) | Casilla de verificación (`insertCheckboxes()`) controlada por el usuario |
| `M` | Notas adicionales | Texto | Observaciones manuales del usuario (preservadas al revalidar) |

---

## Decisiones clave de ingeniería

1. **Los modelos de IA leen y estructuran; el código calcula:** delegar cálculos de IVA o prorrateos al modelo introduce desviaciones por céntimos. Confinar a Gemini exclusivamente a extracción JSON (`temp = 0.1`) y ejecutar la aritmética, autocorrección de IVA y validación cruzada (`descuadre > 0.15`) en [`src/Servicio_Calculo.gs`](src/Servicio_Calculo.gs) garantiza integridad contable.
2. **Descuentos comerciales frente a métodos de pago mixtos:** el prompt del sistema en [`src/Servicio_IA.gs`](src/Servicio_IA.gs) diferencia explícitamente entre promociones de línea y fraccionamiento de pago (tarjetas regalo o vales de devolución), evitando que el modelo prorratee un saldo a favor como si rebajase el precio unitario de los productos.
3. **Idempotencia por huella binaria (Hash MD5):** no se confía en los nombres de fichero. El filtro por tamaño + hash MD5 en [`src/Servicio_Drive.gs`](src/Servicio_Drive.gs) recorre `Facturas registradas` y todas sus subcarpetas de categoría para descartar archivos duplicados antes de realizar llamadas a la API.
4. **Superación del límite de 6 minutos en Apps Script:** tanto la ingesta (`ejecutarFlujoCompleto()`) como la revalidación (`revalidarHojaCompleta()`) trabajan en lotes configurables (`MAX_POR_LOTE = 10` por defecto, con pausa `PAUSA_SEGUNDOS = 5` entre peticiones y reintento pausado de 15 s ante errores `429`/cuota). En la revalidación, el puntero `INDICE_REVALIDACION` se persiste en `PropertiesService.getScriptProperties()` para pausar y reanudar sin pérdida de estado, y la detección de la última fila real lee la columna `A` en memoria desde abajo (`getValues()`), evitando el fallo clásico de `getLastRow()` sobre miles de filas vacías con formato residual.
5. **Control del usuario sobre sus datos:** marcar la casilla `Devuelto` ajusta el gasto total de la fila a `0,00 €` y cambia la garantía a `DEVUELTO` mediante fórmula, conservando el precio histórico y sin sobrescribir notas manuales (`M`) en revalidaciones posteriores.
6. **Cambio sencillo de modelo de IA:** el objeto `CONFIG` permite alternar al instante entre variantes rápidas (`gemini-3.5-flash-lite`) y modelos de mayor capacidad (`gemini-2.5-flash` por defecto, o `gemini-3.8-flash`) sin modificar el resto del flujo.

---

## Instalación y despliegue

### Prerrequisitos
- Una cuenta de Google con acceso a **Google Drive** y **Google Sheets**.
- Una clave de API gratuita de **Google AI Studio** para la API de Gemini.

### Configuración paso a paso
1. **Prepara las carpetas en Google Drive:** crea la carpeta principal del proyecto y dos subcarpetas (`Facturas sin registrar` y `Facturas registradas`), y anota sus IDs (`MAIN_FOLDER_ID`, `ID_SIN_REGISTRAR` e `ID_REGISTRADAS`).
2. **Prepara la hoja de cálculo:** crea una hoja de cálculo de Google con configuración regional `es_ES` (necesaria para el separador `;` en las fórmulas) y las 13 columnas descritas en el esquema anterior, incluyendo en la primera fila de datos las fórmulas plantilla de `D`, `F` y `G`.
3. **Carga el código en Apps Script:** desde la hoja de cálculo ve a **Extensiones → Apps Script**, copia los 6 archivos de `src/` (o despliégalos con `clasp push`).
4. **Configura las variables y secretos de forma segura:**
   - Rellena `MAIN_FOLDER_ID`, `ID_SIN_REGISTRAR` e `ID_REGISTRADAS` en [`src/Config_y_Principal.gs`](src/Config_y_Principal.gs) (y ajusta `MAX_POR_LOTE`, `PAUSA_SEGUNDOS`, `IVA_POR_DEFECTO` o `MODELO_IA` si lo deseas).
   - Guarda tu clave `GEMINI_API_KEY` en **Configuración del proyecto → Propiedades del script** siguiendo la guía de [Configuración de variables (`CONFIG` y Propiedades del Script)](#configuración-de-variables-config-y-propiedades-del-script).
5. **Ejecuta desde el menú de Sheets:** recarga la hoja de cálculo y utiliza el menú personalizado **⚡ Facturas IA** creado por `onOpen()` para procesar la carpeta de entrada o revalidar la hoja por lotes.

---

## Privacidad y seguridad

- **Nunca subas secretos al repositorio:** mantén `.clasp.json`, `.clasprc.json`, claves de API e IDs reales de carpetas o documentos privados fuera del control de versiones mediante [`.gitignore`](.gitignore).
- **Validación preventiva en código:** [`src/Config_y_Principal.gs`](src/Config_y_Principal.gs) exige `GEMINI_API_KEY` en `PropertiesService` mediante `obtenerGeminiApiKey()`, y [`src/Servicio_Drive.gs`](src/Servicio_Drive.gs) bloquea la ejecución si `ID_SIN_REGISTRAR` o `ID_REGISTRADAS` conservan los marcadores `TU_ID_*`.
- **Datos de demostración:** todas las facturas, tickets y capturas incluidas en `docs/` contienen nombres, importes, identificadores fiscales y direcciones **100 % ficticios**.

---

## Licencia

Este proyecto se distribuye bajo la licencia **MIT**. Consulta el archivo [`LICENSE`](LICENSE) para más detalles.
