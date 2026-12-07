import { beforeEach, describe, expect, it } from 'vitest'

import { simularApi } from '@/pruebas/utilidades/apiSimulada'
import {
  botonDeConfirmacion,
  clienteDePrueba,
  confirmacionAbierta,
  montarClientes,
  textoAviso,
} from '@/pruebas/utilidades/pantallaClientes'
import { esperarPantalla, iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-18 Eliminar cliente (catálogo de Clientes: baja lógica)
// Clase/método: ClientesVista.solicitarCambioEstatus() y confirmarCambioEstatus()
//               → servicioPedidos.obtenerPedidos(idCliente) → GET /api/pedidos?idCliente=:id
//               → servicioClientes.eliminarClienteAPI() → DELETE /api/clientes/:id

const CLIENTE = clienteDePrueba({ Id: 7, Nombre: 'Mariscos La Bahía' })

/** Pedido mínimo como lo regresa GET /api/pedidos. Estatus: 1 Pendiente, 2 Surtido, 3 En reparto, 4 Entregado. */
const pedidoDelCliente = (id: number, estatus: number) => ({ Id: id, IdCliente: 7, IdSucursal: 5, Fecha: 20261201, TotalKG: 2, Total: 500, Estatus: estatus })

describe('CU-18 Eliminar cliente', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('administrador', 1, 'Roberto Valenzuela')
  })

  it('PU-18-P · Baja lógica sin pedidos en proceso: el cliente queda Inactivo y se puede reactivar', async () => {
    let cliente = CLIENTE
    const api = simularApi({
      'GET /api/clientes': () => ({ cuerpo: [cliente] }),
      'GET /api/pedidos': { cuerpo: [pedidoDelCliente(40, 4), pedidoDelCliente(41, 4)] },
      'DELETE /api/clientes/7': () => {
        cliente = { ...cliente, Estatus: 0 }
        return { cuerpo: cliente }
      },
    })
    const pantalla = await montarClientes()

    await pantalla.find('button[aria-label="Desactivar cliente"]').trigger('click')
    await esperarPantalla()

    expect(api.enviadas('GET', '/api/pedidos')[0]?.ruta).toBe('/api/pedidos?idCliente=7')
    expect(confirmacionAbierta(pantalla)?.text()).toContain('¿Confirma la baja del cliente Mariscos La Bahía?')

    await botonDeConfirmacion(pantalla, 'Dar de baja').trigger('click')
    await esperarPantalla()

    expect(api.enviadas('DELETE', '/api/clientes/7')).toHaveLength(1)
    expect(textoAviso(pantalla)).toBe('Cliente dado de baja correctamente.')
    expect(pantalla.find('button[aria-label="Reactivar cliente"]').exists()).toBe(true)
    expect(pantalla.text()).toContain('Inactivo')
  })

  it('PU-18-A · Cliente con pedidos en proceso (A1): impide la baja y deja al cliente Activo', async () => {
    const api = simularApi({
      'GET /api/clientes': { cuerpo: [CLIENTE] },
      'GET /api/pedidos': { cuerpo: [pedidoDelCliente(40, 4), pedidoDelCliente(42, 2)] },
    })
    const pantalla = await montarClientes()

    await pantalla.find('button[aria-label="Desactivar cliente"]').trigger('click')
    await esperarPantalla()

    expect(textoAviso(pantalla)).toBe(
      'El cliente tiene pedidos en proceso. Puede darse de baja cuando se entreguen o se cancelen.',
    )
    expect(confirmacionAbierta(pantalla)).toBeNull()
    expect(api.enviadas('DELETE')).toHaveLength(0)
    expect(pantalla.find('button[aria-label="Desactivar cliente"]').exists()).toBe(true)
  })
})
