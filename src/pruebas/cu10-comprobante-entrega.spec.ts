import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ComprobanteEntregaVue, { MENSAJES_COMPROBANTE } from '@/modulos/ventas/componentes/ComprobanteEntregaVue.vue'
import { obtenerPedidoPorId } from '@/modulos/ventas/servicios/servicioPedidos'
import { simularApi } from '@/pruebas/utilidades/apiSimulada'
import { iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-10 Registrar reparto y entrega: comprobante en el detalle del pedido Entregado
// Clase/método: servicioPedidos.obtenerPedidoPorId() → lee IdComprobante de GET /api/pedidos/:id
//               servicioPedidos.obtenerComprobante() → GET /api/archivos/:id con el token
//               ComprobanteEntregaVue → muestra la foto del recibo

const URL_FOTO = 'blob:comprobante-17'

/** fetch que responde la foto (JPEG) en GET /api/archivos/17. */
function simularFoto(estado = 200) {
  const fetchSimulado = vi.fn(async () =>
    estado === 200
      ? new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      : new Response(JSON.stringify({ error: 'Error interno' }), {
          status: estado,
          headers: { 'Content-Type': 'application/json' },
        }),
  )
  vi.stubGlobal('fetch', fetchSimulado)
  return fetchSimulado
}

describe('CU-10 Comprobante de entrega en el detalle del pedido', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('asesorventas', 8, 'Victoria')
    URL.createObjectURL = vi.fn(() => URL_FOTO)
    URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PU-10-C1 · El pedido Entregado trae el IdComprobante del pago', async () => {
    simularApi({
      'GET /api/pedidos/101': {
        cuerpo: { Id: 101, IdCliente: 12, IdSucursal: 5, Fecha: 20261203, Estatus: 4, IdComprobante: 17, lineas: [] },
      },
    })

    const pedido = await obtenerPedidoPorId(101)

    expect(pedido.idComprobante).toBe(17)
  })

  it('PU-10-C2 · Muestra la foto descargada con el token', async () => {
    const fetchSimulado = simularFoto()

    const vista = mount(ComprobanteEntregaVue, { props: { idComprobante: 17, folio: '#101' } })
    await flushPromises()

    const [direccion, opciones] = fetchSimulado.mock.calls[0] as unknown as [string, RequestInit]
    expect(direccion).toMatch(/\/api\/archivos\/17$/)
    expect((opciones.headers as Record<string, string>).Authorization).toMatch(/^Bearer /)
    expect(vista.find('img').attributes('src')).toBe(URL_FOTO)
  })

  it('PU-10-C3 · Sin foto adjunta, avisa y no consulta la API', async () => {
    const fetchSimulado = simularFoto()

    const vista = mount(ComprobanteEntregaVue, { props: { idComprobante: null, folio: '#101' } })
    await flushPromises()

    expect(fetchSimulado).not.toHaveBeenCalled()
    expect(vista.text()).toContain(MENSAJES_COMPROBANTE.sinFoto)
  })

  it('PU-10-C4 · Si la foto no se puede descargar, avisa y permite reintentar', async () => {
    simularFoto(500)

    const vista = mount(ComprobanteEntregaVue, { props: { idComprobante: 17, folio: '#101' } })
    await flushPromises()

    expect(vista.text()).toContain(MENSAJES_COMPROBANTE.error)
    expect(vista.find('img').exists()).toBe(false)

    simularFoto()
    await vista.get('button').trigger('click')
    await flushPromises()

    expect(vista.find('img').attributes('src')).toBe(URL_FOTO)
  })
})
