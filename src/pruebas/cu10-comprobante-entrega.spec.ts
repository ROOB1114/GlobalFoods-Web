import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ComprobanteEntregaVue, { MENSAJES_COMPROBANTE } from '@/modulos/ventas/componentes/ComprobanteEntregaVue.vue'
import { iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-10 Registrar reparto y entrega: comprobante en el detalle del pedido Entregado
// Clase/método: servicioPedidos.obtenerComprobante() → GET /api/pedidos/:id/comprobante con el token
//               ComprobanteEntregaVue → muestra la foto del recibo

const URL_FOTO = 'blob:comprobante-1018'

/** fetch que responde GET /api/pedidos/1018/comprobante: la foto (JPEG) o un error JSON. */
function simularComprobante(estado = 200) {
  const fetchSimulado = vi.fn(async () =>
    estado === 200
      ? new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        })
      : new Response(JSON.stringify({ error: 'Error' }), {
          status: estado,
          headers: { 'Content-Type': 'application/json' },
        }),
  )
  vi.stubGlobal('fetch', fetchSimulado)
  return fetchSimulado
}

function montar() {
  return mount(ComprobanteEntregaVue, { props: { idPedido: 1018, folio: '#1018' } })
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

  it('PU-10-C1 · Muestra la foto del pedido descargada con el token', async () => {
    const fetchSimulado = simularComprobante()

    const vista = montar()
    await flushPromises()

    const [direccion, opciones] = fetchSimulado.mock.calls[0] as unknown as [string, RequestInit]
    expect(direccion).toMatch(/\/api\/pedidos\/1018\/comprobante$/)
    expect((opciones.headers as Record<string, string>).Authorization).toMatch(/^Bearer /)
    expect(vista.find('img').attributes('src')).toBe(URL_FOTO)
  })

  it('PU-10-C2 · Si el pedido no tiene comprobante (404), avisa que no se adjuntó foto', async () => {
    simularComprobante(404)

    const vista = montar()
    await flushPromises()

    expect(vista.text()).toContain(MENSAJES_COMPROBANTE.sinFoto)
    expect(vista.find('img').exists()).toBe(false)
  })

  it('PU-10-C3 · Si la foto no se puede descargar, avisa y permite reintentar', async () => {
    simularComprobante(500)

    const vista = montar()
    await flushPromises()

    expect(vista.text()).toContain(MENSAJES_COMPROBANTE.error)
    expect(vista.find('img').exists()).toBe(false)

    simularComprobante()
    await vista.get('button').trigger('click')
    await flushPromises()

    expect(vista.find('img').attributes('src')).toBe(URL_FOTO)
  })

  it('PU-10-C4 · Al salir de la pantalla libera la foto', async () => {
    simularComprobante()

    const vista = montar()
    await flushPromises()
    vista.unmount()

    expect(URL.revokeObjectURL).toHaveBeenCalledWith(URL_FOTO)
  })
})
