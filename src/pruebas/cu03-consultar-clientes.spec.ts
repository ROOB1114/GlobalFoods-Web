import { beforeEach, describe, expect, it } from 'vitest'

import { simularApi } from '@/pruebas/utilidades/apiSimulada'
import {
  buscarCliente,
  clienteDePrueba,
  montarClientes,
  nombresEnTabla,
} from '@/pruebas/utilidades/pantallaClientes'
import { iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-03 Consultar clientes (catálogo de Clientes)
// Clase/método: ClientesVista.ejecutarBusqueda() y clientesVisibles
//               → servicioClientes.obtenerClientesAPI() → GET /api/clientes

const CLIENTES = [
  clienteDePrueba({ Id: 1, Nombre: 'Mariscos La Bahía', Telefono: '6671234567' }),
  clienteDePrueba({ Id: 2, Nombre: 'Pescadería El Güero', Telefono: '6679876543' }),
  clienteDePrueba({ Id: 3, Nombre: 'Marisquería Doña Ana', Telefono: '6675550000' }),
]

describe('CU-03 Consultar clientes', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('asesorventas', 8, 'Ana López')
  })

  it('PU-03-P · Búsqueda por nombre: muestra solo los clientes que coinciden', async () => {
    const api = simularApi({ 'GET /api/clientes': { cuerpo: CLIENTES } })
    const pantalla = await montarClientes()

    expect(api.enviadas('GET', '/api/clientes')).toHaveLength(1)
    expect(nombresEnTabla(pantalla)).toHaveLength(3)

    await buscarCliente(pantalla, 'maris')

    expect(nombresEnTabla(pantalla)).toEqual(['Mariscos La Bahía', 'Marisquería Doña Ana'])
    expect(pantalla.find('.buscador__error').exists()).toBe(false)
  })

  it('PU-03-A · Sin coincidencias (A2): informa que no hay clientes y no falla la consulta', async () => {
    simularApi({ 'GET /api/clientes': { cuerpo: CLIENTES } })
    const pantalla = await montarClientes()

    await buscarCliente(pantalla, 'Ostionería')

    expect(nombresEnTabla(pantalla)).toEqual([])
    expect(pantalla.find('.panel__sin-resultados').text()).toBe(
      'No se encontraron clientes con ese criterio. Si es un cliente nuevo, solicite su alta al personal administrativo.',
    )
    expect(pantalla.find('.panel__estado-error').exists()).toBe(false)
  })
})
