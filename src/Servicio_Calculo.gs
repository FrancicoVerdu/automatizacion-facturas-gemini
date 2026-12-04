/**
 * MÓDULO DE CÁLCULO Y VALIDACIÓN CONTABLE
 * Calcula el IVA (21%), comprueba si cuadra con el total de la factura
 * y autocorrige si detecta que faltaba o sobraba el IVA.
 */
function calcularPreciosFactura(datosFactura) {
  const factorIva = 1 + (CONFIG.IVA_POR_DEFECTO || 0.21); // 1.21
  const totalFactura = parseFloat(String(datosFactura.total_factura ?? 0).replace(',', '.')) || 0;
  const gastosEnvio = parseFloat(String(datosFactura.gastos_envio ?? 0).replace(',', '.')) || 0;
  
  // El total que deben sumar los productos es el Total Factura menos el Envío
  const objetivoProductos = totalFactura > 0 ? (totalFactura - gastosEnvio) : 0;

  if (!datosFactura.productos || datosFactura.productos.length === 0) {
    return datosFactura;
  }

  let sumaSinMultiplicar = 0;
  let sumaMultiplicandoIva = 0;

  // 1. Calculamos cuánto sumarían los productos de ambas formas
  datosFactura.productos.forEach(prod => {
    const unidades = parseFloat(prod.unidades) || 1;
    const precioLeido = parseFloat(String(prod.precio_leido ?? prod.precio_unitario ?? 0).replace(',', '.')) || 0;
    
    sumaSinMultiplicar += (precioLeido * unidades);
    sumaMultiplicandoIva += (precioLeido * factorIva * unidades);
  });

  // 2. Decidimos si hay que aplicar el 21% de IVA
  let aplicarIva = (datosFactura.precios_con_iva === false);

  // AUTOCORRECCIÓN: Si tenemos el total de la factura, vemos qué suma encaja realmente
  if (objetivoProductos > 0) {
    const difSinMultiplicar = Math.abs(sumaSinMultiplicar - objetivoProductos);
    const difMultiplicando = Math.abs(sumaMultiplicandoIva - objetivoProductos);

    // Si multiplicando por 1.21 clava el total (margen <= 0.15€) y sin multiplicar no:
    if (difMultiplicando <= 0.15 && difSinMultiplicar > 0.50) {
      aplicarIva = true;
      console.log("💡 Autocorrección: El total de la factura confirma que los precios leídos eran SIN IVA. Aplicando +21%.");
    } 
    // Si sin multiplicar ya clava el total (margen <= 0.15€):
    else if (difSinMultiplicar <= 0.15 && difMultiplicando > 0.50) {
      aplicarIva = false;
      console.log("💡 Autocorrección: El total de la factura confirma que los precios leídos YA incluían IVA.");
    }
  }

  // 3. Aplicamos el precio definitivo a cada producto y sumamos el total calculado
  let sumaFinalCalculada = 0;

  datosFactura.productos.forEach(prod => {
    const unidades = parseFloat(prod.unidades) || 1;
    let precio = parseFloat(String(prod.precio_leido ?? prod.precio_unitario ?? 0).replace(',', '.'));

    if (isNaN(precio)) {
      prod.precio_unitario = "";
      return;
    }

    if (aplicarIva) {
      precio = precio * factorIva;
    }

    prod.precio_unitario = Math.round((precio + Number.EPSILON) * 100) / 100;
    sumaFinalCalculada += (prod.precio_unitario * unidades);
  });

  // 4. Validación final: ¿Cuadra nuestra suma + envío con el Total de la Factura?
  sumaFinalCalculada = Math.round((sumaFinalCalculada + gastosEnvio + Number.EPSILON) * 100) / 100;
  const descuadre = Math.abs(sumaFinalCalculada - totalFactura);

  // Guardamos el estado de la validación para mostrarlo en los logs o en Notas
  if (totalFactura > 0 && descuadre > 0.15) {
    datosFactura.aviso_validacion = `⚠️ Revisar: Suma productos (${sumaFinalCalculada}€) != Total factura (${totalFactura}€)`;
    console.warn(datosFactura.aviso_validacion);
  } else {
    datosFactura.aviso_validacion = "";
    console.log(`✅ Validación exacta: Suma (${sumaFinalCalculada}€) = Total Factura (${totalFactura}€)`);
  }

  return datosFactura;
}