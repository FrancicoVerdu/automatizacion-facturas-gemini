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

/**
 * Obtiene la clave de API de Gemini bajo demanda desde las Propiedades del script.
 * Se lee únicamente cuando se necesita (nunca en el nivel superior de CONFIG) porque onOpen() se ejecuta en AuthMode.NONE.
 */
function obtenerGeminiApiKey() {
  const apiKey = String(PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') ?? '').trim();
  if (!apiKey) {
    throw new Error(
      'Falta configurar GEMINI_API_KEY. Ve en Apps Script a "Configuración del proyecto -> Propiedades del script" y añade la propiedad GEMINI_API_KEY con tu clave de Google AI Studio.'
    );
  }
  return apiKey;
}

/**
 * FUNCIÓN PRINCIPAL (ORQUESTADOR CON CONTROL DE LÍMITES)
 */
function ejecutarFlujoCompleto() {
  const carpetas = prepararEstructuraCarpetas();
  const archivosPendientes = carpetas.sinRegistrar.getFiles();
  let procesadosConExito = 0;

  while (archivosPendientes.hasNext()) {
    // Si ya hemos alcanzado el tamaño del lote, paramos hasta la siguiente ejecución del reloj
    if (procesadosConExito >= CONFIG.MAX_POR_LOTE) {
      console.log(`🛑 Lote de ${CONFIG.MAX_POR_LOTE} facturas completado. El resto se procesará en la siguiente ejecución automática.`);
      break;
    }

    const archivo = archivosPendientes.next();
    console.log(`⏳ [1/4] Iniciando proceso para: ${archivo.getName()}`);

    try {
      // --- NUEVO: ESCUDO ANTI-DUPLICADOS ---
      const duplicado = buscarArchivoDuplicado(archivo, carpetas.registradas);
      if (duplicado) {
        console.warn(`⚠️ Archivo duplicado detectado. Ya estaba registrado como "${duplicado.getName()}". Se envía la copia a la papelera de Drive para no duplicar en la hoja de cálculo.`);
        archivo.setTrashed(true); // Manda el archivo repetido a la papelera de Drive
        continue; // Salta al siguiente archivo sin llamar a la IA ni tocar el Excel
      }
      // PASO A: Analizar con IA (solo lectura)
      const datosBrutos = analizarFacturaConIA(archivo);
      
      // PASO A.2: Módulo de cálculo (aplica el 21% si "con_iva" es false)
      const datosFactura = calcularPreciosFactura(datosBrutos);
      console.log(`✅ [2/4] Factura analizada y calculada. Categoría: ${datosFactura.categoria}`);

      // PASO B: Renombrar y mover en Drive
      const archivoOrganizado = organizarArchivoEnDrive(archivo, datosFactura, carpetas.registradas);
      console.log(`📂 [3/4] Movido a "${datosFactura.categoria}" como "${archivoOrganizado.getName()}"`);

      // PASO C: Registrar en Google Sheets
      registrarProductosEnSheet(archivoOrganizado, datosFactura);
      console.log(`🎉 [4/4] Productos registrados con éxito.`);

      procesadosConExito++;

      // Pausa inteligente si aún quedan más archivos por procesar
      if (archivosPendientes.hasNext() && procesadosConExito < CONFIG.MAX_POR_LOTE) {
        console.log(`⏱️ Esperando ${CONFIG.PAUSA_SEGUNDOS} segundos para respetar el límite gratuito de la IA...`);
        Utilities.sleep(CONFIG.PAUSA_SEGUNDOS * 1000);
      }

    } catch (error) {
      console.error(`❌ Error en ${archivo.getName()}: ${error.message}`);
      // Si el error es por límite de cuota (429), esperamos 15 segundos extra antes de seguir
      if (error.message.includes("Quota") || error.message.includes("429") || error.message.includes("Resource has been exhausted")) {
        console.log("⚠️ Límite de peticiones detectado. Pausando 15 segundos...");
        Utilities.sleep(15000);
      }
    }
  }

  if (procesadosConExito === 0) {
    console.log("✨ No se han procesado facturas nuevas en esta ejecución.");
  }
}

/**
 * Crea un menú personalizado en la hoja de cálculo al abrirla.
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('⚡ Facturas IA')
    .addItem('🔄 Procesar facturas pendientes ahora', 'ejecutarFlujoCompleto')
    .addSeparator()
    .addItem('✅ Revalidar toda la hoja (Fórmulas y Precios)', 'revalidarHojaCompleta')
    .addToUi();
}