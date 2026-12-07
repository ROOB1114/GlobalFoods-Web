import { beforeEach, describe, expect, it } from 'vitest'

import { idCampoCantidad } from '@/modulos/ventas/controladores/usarFormularioPedido'
import { usarNuevoPedido } from '@/modulos/ventas/controladores/usarNuevoPedido'
import type { ProductoVenta } from '@/modulos/ventas/interfaces/pedido'
import { simularApi } from '@/pruebas/utilidades/apiSimulada'
import { esperarPantalla, iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-05 Registrar pedido de menudeo (funcionalidad 1)
// Clase/método: usarNuevoPedido.registrar() → usarFormularioPedido.validar() / enviar()
//               → servicioPedidos.registrarPedido() → POST /api/pedidos

/** Producto del inventario (CU-04): talla 26/30 a $250 por kg, 40 kg disponibles. */
const CAMARON_26_30: ProductoVenta = {
  productoId: '101',
  codigoProducto: 101,
  talla: '26/30',
  nombre: '26/30',
  presentacion: 'Camarón · Venta por kg',
  precioKg: 250,
  disponibleKg: 40,
}

const SUCURSALES_CLIENTE_12 = [
  { Id: 5, IdCliente: 12, NombreSucursal: 'Matriz', Direccion: 'Av. Obregón 123, Culiacán', Telefono: '6671234567', Estatus: 1 },
]

/** Captura del pedido como la hace la asesora: cliente, producto, cantidad y modalidad. */
async function capturarPedido(cantidad: string) {
  const pedido = usarNuevoPedido({ alFallarSucursales: () => {} })
  pedido.cliente.value = { id: 12, nombre: 'Mariscos La Bahía', telefono: null }
  await esperarPantalla() // carga las sucursales del cliente; con una sola, queda elegida
  pedido.agregarProducto(CAMARON_26_30)
  pedido.cambiarCantidad('101', cantidad)
  pedido.modalidad.value = 'domicilio'
  return pedido
}

describe('CU-05 Registrar pedido de menudeo', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('asesorventas', 8, 'Ana López')
  })

  it('PU-05-P · Pedido válido: se registra en estado Pendiente y regresa su folio', async () => {
    const api = simularApi({
      'GET /api/sucursales-clientes': { cuerpo: SUCURSALES_CLIENTE_12 },
      'POST /api/pedidos': { estado: 201, cuerpo: { Id: 57 } },
    })
    const pedido = await capturarPedido('3')

    expect(pedido.sucursal.value?.nombre).toBe('Matriz')
    expect(pedido.validar()).toBeNull()

    const folio = await pedido.registrar()

    expect(folio).toBe('#57')
    const [registro] = api.enviadas('POST', '/api/pedidos')
    expect(registro?.encabezados.Authorization).toMatch(/^Bearer /)
    expect(registro?.cuerpo).toMatchObject({
      IdCliente: 12,
      IdSucursal: 5,
      Estatus: 1, // Pendiente
      MetodoPago: 0, // pendiente: se registra al entregar
      Modalidad: 1, // entrega a domicilio
      TotalKG: 3,
      Total: 750,
      lineas: [{ CodigoProducto: 101, Talla: '26/30', Cantidad: 3, Precio: 250, Subtotal: 750 }],
    })
    expect(typeof (registro?.cuerpo as { ClaveIdempotencia?: unknown }).ClaveIdempotencia).toBe('string')
  })

  it('PU-05-A · Cantidad no válida (A2): cantidad 0 se marca en su renglón y no se registra el pedido', async () => {
    const api = simularApi({
      'GET /api/sucursales-clientes': { cuerpo: SUCURSALES_CLIENTE_12 },
      'POST /api/pedidos': { estado: 201, cuerpo: { Id: 57 } },
    })
    const pedido = await capturarPedido('0')

    expect(pedido.validar()).toBe(idCampoCantidad('101'))
    expect(pedido.erroresCantidad.value['101']).toBe('La cantidad debe ser mayor que cero.')
    await expect(pedido.registrar()).rejects.toThrow('El pedido tiene datos incompletos.')
    expect(api.enviadas('POST')).toHaveLength(0)
  })
})
