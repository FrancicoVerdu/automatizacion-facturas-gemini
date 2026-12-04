/**
 * Obtiene directamente las dos carpetas principales usando sus IDs.
 */
function prepararEstructuraCarpetas() {
  const idSinRegistrar = String(CONFIG.ID_SIN_REGISTRAR ?? '').trim();
  const idRegistradas = String(CONFIG.ID_REGISTRADAS ?? '').trim();

  if (!idSinRegistrar || idSinRegistrar.startsWith('TU_ID_')) {
    throw new Error(
      'Configuración incompleta: sustituye CONFIG.ID_SIN_REGISTRAR en Config_y_Principal.gs por el ID real de tu carpeta de Google Drive.'
    );
  }
  if (!idRegistradas || idRegistradas.startsWith('TU_ID_')) {
    throw new Error(
      'Configuración incompleta: sustituye CONFIG.ID_REGISTRADAS en Config_y_Principal.gs por el ID real de tu carpeta de Google Drive.'
    );
  }

  const sinRegistrar = DriveApp.getFolderById(idSinRegistrar);
  const registradas = DriveApp.getFolderById(idRegistradas);
  
  return { sinRegistrar, registradas };
}
/**
 * Renombra el archivo y lo mueve a la subcarpeta de su categoría dentro de "Facturas registradas".
 */
function organizarArchivoEnDrive(archivo, datosFactura, carpetaRegistradas) {
  // 1. Renombrar el archivo (ej. "ResumenCompra(Tienda).pdf")
  if (datosFactura.nombre_final) {
    archivo.setName(datosFactura.nombre_final);
  }
  
  // 2. Buscar o crear la subcarpeta de la categoría (ej. "Iluminación", "Electrónica"...)
  const nombreCategoria = datosFactura.categoria || "Otros";
  const carpetaCategoria = obtenerOCrearSubcarpeta(carpetaRegistradas, nombreCategoria);
  
  // 3. Mover el archivo de "Facturas sin registrar" a su nueva carpeta categorizada
  archivo.moveTo(carpetaCategoria);
  
  return archivo;
}

/**
 * Función auxiliar atómica: busca una carpeta por nombre y si no existe la crea.
 */
function obtenerOCrearSubcarpeta(carpetaPadre, nombreSubcarpeta) {
  const iterador = carpetaPadre.getFoldersByName(nombreSubcarpeta);
  if (iterador.hasNext()) {
    return iterador.next();
  } else {
    console.log(`📁 Creando nueva carpeta: ${nombreSubcarpeta}`);
    return carpetaPadre.createFolder(nombreSubcarpeta);
  }
}

/**
 * Calcula la huella digital única (Hash MD5) del contenido de un archivo.
 * Da igual cómo se llame el archivo; si por dentro es el mismo, dará el mismo código.
 */
function obtenerHuellaArchivo(archivo) {
  const bytes = archivo.getBlob().getBytes();
  const hashBytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes);
  return hashBytes.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

/**
 * Busca recursivamente en "Facturas registradas" (y sus subcarpetas) 
 * si ya existe un archivo con exactamente el mismo tamaño y la misma huella MD5.
 */
function buscarArchivoDuplicado(archivoNuevo, carpetaRegistradas) {
  const tamanoNuevo = archivoNuevo.getSize();
  let huellaNueva = null; // Solo la calculamos si encontramos uno del mismo tamaño exacto (para ir ultra rápido)

  function revisarCarpeta(carpeta) {
    const archivos = carpeta.getFiles();
    while (archivos.hasNext()) {
      const archExistente = archivos.next();
      // Primer filtro rápido: ¿pesan exactamente los mismos bytes?
      if (archExistente.getSize() === tamanoNuevo) {
        if (!huellaNueva) huellaNueva = obtenerHuellaArchivo(archivoNuevo);
        const huellaExistente = obtenerHuellaArchivo(archExistente);
        
        // Segundo filtro definitivo: ¿tienen la misma huella dactilar?
        if (huellaNueva === huellaExistente) {
          return archExistente; // ¡Encontrado! Es un duplicado exacto
        }
      }
    }
    
    // Buscar también dentro de las subcarpetas (Electrónica, Iluminación, etc.)
    const subcarpetas = carpeta.getFolders();
    while (subcarpetas.hasNext()) {
      const encontrado = revisarCarpeta(subcarpetas.next());
      if (encontrado) return encontrado;
    }
    return null;
  }

  return revisarCarpeta(carpetaRegistradas);
}