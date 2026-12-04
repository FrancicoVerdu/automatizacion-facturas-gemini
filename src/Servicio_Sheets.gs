/**
 * 1. Añade las filas de productos a la hoja de cálculo (13 columnas),
 * inserta la casilla de verificación de devolución y copia las fórmulas.
 */
function registrarProductosEnSheet(archivo, datos) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const fechaCompraStr = datos.fecha_compra || "";
  const garantiaAnios = 3;
  const formulaEnlace = `=HYPERLINK("${archivo.getUrl()}"; "${archivo.getName()}")`;

  if (datos.productos && datos.productos.length > 0) {
    datos.productos.forEach(prod => {
      const ultimaFilaAnterior = sheet.getLastRow();
      const nuevaFila = ultimaFilaAnterior + 1;

      let precioUnitario = "";
      if (prod.precio_unitario !== undefined && prod.precio_unitario !== null && prod.precio_unitario !== "") {
        precioUnitario = parseFloat(String(prod.precio_unitario).replace(',', '.'));
      }

      sheet.appendRow([
        prod.nombre,           // Col A (1): Nombre
        fechaCompraStr,        // Col B (2): Fecha de Compra
        garantiaAnios,         // Col C (3): Garantia
        "",                    // Col D (4): Vencimiento (fórmula)
        datos.tienda,          // Col E (5): Tienda
        "",                    // Col F (6): Conservar Caja (fórmula)
        "",                    // Col G (7): Vigente (fórmula)
        formulaEnlace,         // Col H (8): Factura (enlace)
        prod.unidades || 1,    // Col I (9): Unidades
        precioUnitario,        // Col J (10): Precio Unitario
        "",                    // Col K (11): Precio Total (fórmula =IF(L=TRUE; 0; I*J))
        false,                 // Col L (12): Devuelto (Casilla desmarcada por defecto)
        ""                     // Col M (13): Notas adicionales
      ]);

      // Convertir la celda de la Columna L (12) en una casilla de verificación visual
      sheet.getRange(nuevaFila, 12).insertCheckboxes();

      // Fórmula de Precio Total en Col K (11) que anula el importe si Col L es TRUE
      sheet.getRange(nuevaFila, 11).setFormula(`=IF(L${nuevaFila}=TRUE; 0; I${nuevaFila}*J${nuevaFila})`);

      // Copiar fórmulas de fecha y vigencia de la fila anterior: D(4), F(6) y G(7)
      if (ultimaFilaAnterior >= 2) {
        sheet.getRange(ultimaFilaAnterior, 4).copyTo(sheet.getRange(nuevaFila, 4), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
        sheet.getRange(ultimaFilaAnterior, 6).copyTo(sheet.getRange(nuevaFila, 6), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
        sheet.getRange(ultimaFilaAnterior, 7).copyTo(sheet.getRange(nuevaFila, 7), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
      }
    });
  }
}

/**
 * 2. FUNCIÓN DEL BOTÓN (OPTIMIZADA): Revalida únicamente las filas con datos reales,
 * evitando recorrer filas vacías o con formato sobrante.
 */
function revalidarHojaCompleta() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  sheet.getRange("A1").activate();

  console.log("🔄 Iniciando revalidación optimizada...");

  // ⚡ BÚSQUEDA OPTIMIZADA DE LA ÚLTIMA FILA REAL (Lee la Columna A de abajo a arriba)
  const columnaNombres = sheet.getRange("A:A").getValues();
  let ultimaFilaReal = 1;
  for (let r = columnaNombres.length - 1; r >= 0; r--) {
    if (columnaNombres[r][0] !== "" && columnaNombres[r][0] !== null) {
      ultimaFilaReal = r + 1;
      break;
    }
  }

  console.log(`📄 Última fila con datos reales detectada: ${ultimaFilaReal} (Se ignoran las filas vacías inferiores).`);

  if (ultimaFilaReal < 2) {
    console.warn("⚠️ No hay filas de datos para revalidar.");
    return;
  }

  // 1. Asegurar casillas de devolución y fórmulas solo hasta la última fila real
  sheet.getRange(2, 12, ultimaFilaReal - 1, 1).insertCheckboxes();
  for (let fila = 2; fila <= ultimaFilaReal; fila++) {
    sheet.getRange(fila, 11).setFormula(`=IF(L${fila}=TRUE; 0; I${fila}*J${fila})`);
  }

  if (ultimaFilaReal > 2) {
    const numFilasDestino = ultimaFilaReal - 2;
    sheet.getRange(2, 4).copyTo(sheet.getRange(3, 4, numFilasDestino, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    sheet.getRange(2, 6).copyTo(sheet.getRange(3, 6, numFilasDestino, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    sheet.getRange(2, 7).copyTo(sheet.getRange(3, 7, numFilasDestino, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
  }

  // 2. Leemos únicamente el rango estricto de datos reales (ahorra muchísima memoria)
  const formulasFactura = sheet.getRange(2, 8, ultimaFilaReal - 1, 1).getFormulas();
  const datosTabla = sheet.getRange(2, 1, ultimaFilaReal - 1, 13).getValues();

  // 3. Recolectar archivos de Drive
  const carpetas = prepararEstructuraCarpetas();
  const listaArchivos = [];

  function recolectarArchivos(carpeta) {
    const files = carpeta.getFiles();
    while (files.hasNext()) {
      listaArchivos.push(files.next());
    }
    const subfolders = carpeta.getFolders();
    while (subfolders.hasNext()) {
      recolectarArchivos(subfolders.next());
    }
  }
  recolectarArchivos(carpetas.registradas);
  listaArchivos.sort((a, b) => a.getName().localeCompare(b.getName()));

  if (listaArchivos.length === 0) {
    console.warn("⚠️ No se encontraron archivos en 'Facturas registradas'.");
    return;
  }

  const props = PropertiesService.getScriptProperties();
  let indiceInicio = parseInt(props.getProperty('INDICE_REVALIDACION') || '0', 10);
  
  if (isNaN(indiceInicio) || indiceInicio >= listaArchivos.length) {
    indiceInicio = 0;
  }

  console.log(`📂 Total archivos en Drive: ${listaArchivos.length}. Retomando desde el archivo #${indiceInicio + 1}...`);

  let procesadosEnEsteLote = 0;
  let i = indiceInicio;

  for (; i < listaArchivos.length; i++) {
    if (procesadosEnEsteLote >= CONFIG.MAX_POR_LOTE) {
      props.setProperty('INDICE_REVALIDACION', i.toString());
      const restantes = listaArchivos.length - i;
      console.log(`⏸️ Lote completado. Guardada posición en archivo #${i + 1}. Quedan ${restantes} por procesar.`);
      try {
        SpreadsheetApp.getActiveSpreadsheet().toast(
          `Lote completado (${i} de ${listaArchivos.length}). Vuelve a pulsar para continuar.`,
          "⏸️ Pausa de seguridad por lotes",
          8
        );
      } catch (e) {}
      return;
    }

    const archivo = listaArchivos[i];
    const idArchivo = archivo.getId();
    const nombreArchivo = archivo.getName();

    const filasDeEstaFactura = [];
    for (let f = 0; f < formulasFactura.length; f++) {
      const formulaH = formulasFactura[f][0] || "";
      const textoH = String(datosTabla[f][7] || "");
      
      if (formulaH.includes(idArchivo) || formulaH.includes(nombreArchivo) || textoH === nombreArchivo) {
        filasDeEstaFactura.push(f + 2);
      }
    }

    if (filasDeEstaFactura.length === 0) {
      console.log(`➕ "${nombreArchivo}" no estaba en la hoja. Analizando con IA...`);
      try {
        const datosIA = calcularPreciosFactura(analizarFacturaConIA(archivo));
        registrarProductosEnSheet(archivo, datosIA);
        procesadosEnEsteLote++;
        Utilities.sleep(CONFIG.PAUSA_SEGUNDOS * 1000);
      } catch (e) {
        console.error(`❌ Error al analizar ${nombreArchivo}: ${e.message}`);
      }
      continue;
    }

    console.log(`🤖 [${i + 1}/${listaArchivos.length}] Revalidando "${nombreArchivo}"...`);
    try {
      const datosIA = calcularPreciosFactura(analizarFacturaConIA(archivo));
      const productosIA = datosIA.productos || [];
      const usadosIA = new Array(productosIA.length).fill(false);

      filasDeEstaFactura.forEach((numFila, idx) => {
        const nombreEnExcel = String(datosTabla[numFila - 2][0] || "").toLowerCase();
        
        let mejorIndice = -1;
        let maxCoincidencias = 0;

        productosIA.forEach((p, pIdx) => {
          if (!usadosIA[pIdx] && p.nombre) {
            const palabrasIA = String(p.nombre).toLowerCase().split(/\s+/);
            let coincidencias = 0;
            palabrasIA.forEach(palabra => {
              if (palabra.length > 2 && nombreEnExcel.includes(palabra)) coincidencias++;
            });
            if (coincidencias > maxCoincidencias) {
              maxCoincidencias = coincidencias;
              mejorIndice = pIdx;
            }
          }
        });

        if (mejorIndice === -1) {
          mejorIndice = usadosIA.findIndex(u => !u);
          if (mejorIndice === -1) mejorIndice = idx < productosIA.length ? idx : 0;
        }
        if (mejorIndice !== -1) usadosIA[mejorIndice] = true;

        const prodMatch = productosIA[mejorIndice];
        if (prodMatch && prodMatch.precio_unitario !== undefined) {
          const precioNum = parseFloat(String(prodMatch.precio_unitario).replace(',', '.'));
          if (!isNaN(precioNum)) {
            sheet.getRange(numFila, 10).setValue(precioNum);
          }
        }
        sheet.getRange(numFila, 11).setFormula(`=IF(L${numFila}=TRUE; 0; I${numFila}*J${numFila})`);
      });

      procesadosEnEsteLote++;
      Utilities.sleep(CONFIG.PAUSA_SEGUNDOS * 1000);

    } catch (error) {
      console.error(`❌ Error al volver a analizar "${nombreArchivo}": ${error.message}`);
    }
  }

  if (i >= listaArchivos.length) {
    props.deleteProperty('INDICE_REVALIDACION');
    console.log("🎉 ¡Revalidación completa de todas las facturas finalizada con éxito!");
    try {
      SpreadsheetApp.getActiveSpreadsheet().toast(
        "Se han revalidado y actualizado todas las facturas registradas.",
        "✅ Revalidación total completada",
        6
      );
    } catch (e) {}
  }

  // Aplicar formato de moneda (€) solo hasta la última fila real
  if (ultimaFilaReal >= 2) {
    sheet.getRange(2, 10, ultimaFilaReal - 1, 2).setNumberFormat("#,##0.00 €");
  }
}