import { beforeEach, describe, expect, it } from 'vitest'

import { simularApi } from '@/pruebas/utilidades/apiSimulada'
import {
  botonDeConfirmacion,
  clienteDePrueba,
  confirmacionAbierta,
  llenarFormularioCliente,
  montarClientes,
  textoAviso,
} from '@/pruebas/utilidades/pantallaClientes'
import { esperarPantalla, iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-17 Modificar cliente (catálogo de Clientes: modificación)
// Clase/método: ClientesVista.abrirModalEditar() → ModalNuevoCliente.validar() / handleGuardar()
//               → ClientesVista.confirmarGuardadoCliente() → servicioClientes.actualizarClienteAPI()
//               → PUT /api/clientes/:id

const CLIENTE = clienteDePrueba({
  Id: 7,
  Nombre: 'Mariscos La Bahía',
  Usuario: 'labahia01',
  Telefono: '6671234567',
})

describe('CU-17 Modificar cliente', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('administrador', 1, 'Roberto Valenzuela')
  })

  it('PU-17-P · Cambio de teléfono sin cambiar contraseña: guarda con PUT y conserva la contraseña', async () => {
    let cliente = CLIENTE
    const api = simularApi({
      'GET /api/clientes': () => ({ cuerpo: [cliente] }),
      'PUT /api/clientes/7': ({ cuerpo }) => {
        cliente = { ...cliente, Telefono: (cuerpo as { telefono: string }).telefono }
        return { cuerpo: cliente }
      },
    })
    const pantalla = await montarClientes()

    await pantalla.find('button[aria-label="Editar cliente"]').trigger('click')
    expect((pantalla.find('#cliente-nombre').element as HTMLInputElement).value).toBe('Mariscos La Bahía')

    await llenarFormularioCliente(pantalla, { celular: '6679998877' })
    await pantalla.find('form.modal__form').trigger('submit')

    expect(confirmacionAbierta(pantalla)?.text()).toContain('¿Confirma los cambios del cliente Mariscos La Bahía?')
    await botonDeConfirmacion(pantalla, 'Guardar cambios').trigger('click')
    await esperarPantalla()

    const [edicion] = api.enviadas('PUT', '/api/clientes/7')
    expect(edicion?.cuerpo).toEqual({
      usuario: 'labahia01',
      contrasena: null,
      nombre: 'Mariscos La Bahía',
      telefono: '6679998877',
      usuarioTelegram: null,
      estatus: 1,
    })
    expect(textoAviso(pantalla)).toBe('Cliente actualizado correctamente.')
    expect(pantalla.text()).toContain('6679998877')
  })

  it('PU-17-A · Información no válida (A1): teléfono de 5 dígitos se rechaza sin enviar cambios', async () => {
    const api = simularApi({ 'GET /api/clientes': { cuerpo: [CLIENTE] } })
    const pantalla = await montarClientes()

    await pantalla.find('button[aria-label="Editar cliente"]').trigger('click')
    await llenarFormularioCliente(pantalla, { celular: '66712' })
    await pantalla.find('form.modal__form').trigger('submit')
    await esperarPantalla()

    const errores = pantalla.findAll('.modal__error').map((error) => error.text())
    expect(errores).toEqual(['Capture un teléfono de 10 dígitos.'])
    expect(confirmacionAbierta(pantalla)).toBeNull()
    expect(api.enviadas('PUT')).toHaveLength(0)
  })
})
