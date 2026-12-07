import { beforeEach, describe, expect, it } from 'vitest'

import { TIPO_PAGO } from '@/modulos/ventas/controladores/pagoEntrega'
import { ErrorPedidos, iniciarReparto, registrarPago } from '@/modulos/ventas/servicios/servicioPedidos'
import { simularApi, type PeticionRegistrada } from '@/pruebas/utilidades/apiSimulada'
import { iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-10 Registrar reparto y entrega (funcionalidad 2)
// Clase/método: servicioPedidos.iniciarReparto() → GET y PUT /api/pedidos/:id (Surtido → En reparto)
//               servicioPedidos.registrarPago() → POST /api/pagos-pedidos-app (En reparto → Entregado)

const ID_REPARTIDOR = 30

/** Pedido 101 como lo regresa GET /api/pedidos/:id. Estatus: 2 Surtido, 3 En reparto, 4 Entregado. */
function pedido101(estatus: number, idRepartidor: number | null = null) {
  return {
    Id: 101,
    IdCliente: 12,
    IdSucursal: 5,
    Fecha: 20261203,
    TotalKG: 3,
    Total: 750,
    Estatus: estatus,
    MetodoPago: 0,
    Observaciones: 'Entrega a domicilio',
    Modalidad: 1,
    IdRepartidor: idRepartidor,
    lineas: [{ Id: 1, CodigoProducto: 101, Talla: '26/30', Cantidad: 3, Precio: 250, Subtotal: 750 }],
  }
}

describe('CU-10 Registrar reparto y entrega', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('repartidor', ID_REPARTIDOR, 'Luis Olivarria')
  })

  it('PU-10-P · Tomar pedido Surtido y entregarlo: pasa a En reparto y se registra la entrega con su cobro', async () => {
    let estatus = 2
    const api = simularApi({
      'GET /api/pedidos/101': () => ({ cuerpo: pedido101(estatus) }),
      'PUT /api/pedidos/101': ({ cuerpo }: PeticionRegistrada) => {
        estatus = (cuerpo as { Estatus: number }).Estatus
        return { cuerpo: pedido101(estatus, ID_REPARTIDOR) }
      },
      'POST /api/pagos-pedidos-app': () => {
        estatus = 4
        return { estado: 201, cuerpo: { IdPedido: 101 } }
      },
    })

    // Pasos 4–6: el repartidor toma el pedido e inicia el reparto.
    const resultado = await iniciarReparto([101])

    expect(resultado).toEqual({ iniciados: [101], fallidos: [], tomados: [] }) 
    const [inicio] = api.enviadas('PUT', '/api/pedidos/101')
    expect(inicio?.cuerpo).toMatchObject({ Estatus: 3, EstatusEsperado: 2 })

    // Pasos 7–10: confirma la entrega con el cobro en efectivo; el pedido queda Entregado.
    await registrarPago(101, { efectivo: 750, tarjeta: 0, tipo: TIPO_PAGO.efectivo, referencia: '' }, null, null, 8)

    const [entrega] = api.enviadas('POST', '/api/pagos-pedidos-app')
    expect(entrega?.cuerpo).toMatchObject({
      IdPedido: 101,
      TipoPago: 1,
      MontoEfectivo: 750,
      MontoTarjeta: 0,
      IdAsesor: 8,
    })
    expect(estatus).toBe(4)
  })

  it('PU-10-A · Pedido tomado por otro repartidor (A2): avisa y no duplica la asignación', async () => {
    const api = simularApi({
      'GET /api/pedidos/101': { cuerpo: pedido101(3, 31) },
    })

    const intento = iniciarReparto([101])

    await expect(intento).rejects.toBeInstanceOf(ErrorPedidos)
    await expect(intento).rejects.toThrow('El pedido #101 ya fue tomado por otro repartidor.')
    expect(api.enviadas('PUT')).toHaveLength(0)
  })
})
