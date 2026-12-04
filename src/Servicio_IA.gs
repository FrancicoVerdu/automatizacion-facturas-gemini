/**
 * MÓDULO DE IA (SOLO LECTURA)
 * Extrae los datos del documento y determina si los precios mostrados llevan IVA o no.
 */
function analizarFacturaConIA(archivo) {
  const mimeType = archivo.getMimeType();
  const base64Data = Utilities.base64Encode(archivo.getBlob().getBytes());
  
  const nombreOriginal = archivo.getName();
  const extension = nombreOriginal.includes('.') ? '.' + nombreOriginal.split('.').pop() : '.pdf';

const prompt = `
    Analiza esta factura o ticket de compra para el hogar/piso.
    Extrae los productos físicos comprados (ignora gastos de envío en la lista de productos).

    REGLAS DE LECTURA DE PRECIOS:
    1. DESCUENTOS VS MÉTODOS DE PAGO: Si un artículo tiene un descuento comercial o promoción, pon en "precio_leido" el precio de 1 unidad con el descuento restado. PERO NUNCA restes importes de "Tarjeta devolución", "Tarjeta regalo", "Vale" o pagos mixtos (ej. cuando se paga una parte con tarjeta devolución y el resto con VISA). Esos son métodos de pago, no descuentos; el producto sigue costando su precio íntegro.
    2. IVA EN LÍNEA: Determina si el precio unitario que aparece en la lista de productos ya incluye el IVA ("con_iva": true, típico en tickets como IKEA donde al final dice "Impuestos Incluidos") o si es Base Imponible sin IVA ("con_iva": false). NO calcules tú el IVA, pon el número tal cual aparece en la línea del artículo.
    3. TOTAL FACTURA: En "total_factura" pon el "Total" de la compra de artículos (antes de dividir el pago entre tarjetas regalo/devolución y tarjeta bancaria), NO el importe parcial del recibo bancario VISA.

    Devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta:
    {
      "fecha_compra": "D/MM/AAAA",
      "tienda": "Nombre de la tienda o web (ej. MediaMarkt, lamparas.es, amazon.es, IKEA)",
      "categoria": "Categoría corta (ej. Iluminación, Electrónica, Seguridad, Electrodomésticos, Baño, Mobiliario, Hogar, Ferretería)",
      "nombre_archivo_sugerido": "ResumenCortoCompra(Tienda)",
      "precios_con_iva": false,
      "total_factura": 125.50,
      "gastos_envio": 0,
      "productos": [
        {
          "nombre": "Nombre descriptivo del artículo",
          "unidades": 1,
          "precio_leido": 15.99,
          "con_iva": false
        }
      ]
    }
  `;

  const payload = {
    "contents": [{
      "parts": [
        {"text": prompt},
        {"inlineData": {"mimeType": mimeType, "data": base64Data}}
      ]
    }],
    "generationConfig": {
      "temperature": 0.1
    }
  };

// Cambiamos el modelo antiguo por la versión avanzada de la familia Flash-Lite de la generación 3.5
// Cambiamos el modelo a la versión avanzada de la familia Flash de la generación 3.8
  const modeloActual = CONFIG.MODELO_IA || 'gemini-2.5-flash';
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + modeloActual + ":generateContent?key=" + obtenerGeminiApiKey();
  
  console.log(`🤖 Usando modelo de IA: ${modeloActual}`);
  const options = {
    "method": "post",
    "contentType": "application/json",
    "payload": JSON.stringify(payload),
    "muteHttpExceptions": true
  };

  const response = UrlFetchApp.fetch(url, options);
  const jsonResponse = JSON.parse(response.getContentText());

  if (jsonResponse.error) {
    throw new Error("API Gemini: " + jsonResponse.error.message);
  }

  let textoExtraido = jsonResponse.candidates[0].content.parts[0].text;
  textoExtraido = textoExtraido.replace(/```json/g, '').replace(/```/g, '').trim();
  
  const datos = JSON.parse(textoExtraido);
  datos.nombre_final = datos.nombre_archivo_sugerido.trim() + extension;

  return datos;
}