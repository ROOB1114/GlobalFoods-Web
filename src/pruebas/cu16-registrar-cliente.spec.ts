import { beforeEach, describe, expect, it } from 'vitest'

import { simularApi } from '@/pruebas/utilidades/apiSimulada'
import {
  botonDeConfirmacion,
  clienteDePrueba,
  confirmacionAbierta,
  llenarFormularioCliente,
  montarClientes,
  nombresEnTabla,
  textoAviso,
} from '@/pruebas/utilidades/pantallaClientes'
import { botonConTexto, esperarPantalla, iniciarSesionDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-16 Registrar cliente (catálogo de Clientes: alta)
// Clase/método: ModalNuevoCliente.validar() / handleGuardar() → ClientesVista.confirmarGuardadoCliente()
//               → servicioClientes.crearClienteAPI() → POST /api/clientes

describe('CU-16 Registrar cliente', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('administrador', 1, 'Roberto Valenzuela')
  })

  it('PU-16-P · Alta válida: registra al cliente activo y lo muestra en la lista', async () => {
    let clientes = [clienteDePrueba({ Id: 1, Nombre: 'Mariscos La Bahía' })]
    const api = simularApi({
      'GET /api/clientes': () => ({ cuerpo: clientes }),
      'POST /api/clientes': ({ cuerpo }) => {
        const datos = cuerpo as { usuario: string; nombre: string; telefono: string }
        const nuevo = clienteDePrueba({ Id: 2, Nombre: datos.nombre, Usuario: datos.usuario, Telefono: datos.telefono })
        clientes = [...clientes, nuevo]
        return { estado: 201, cuerpo: nuevo }
      },
    })
    const pantalla = await montarClientes()

    await botonConTexto(pantalla, 'Nuevo Cliente').trigger('click')
    await llenarFormularioCliente(pantalla, {
      nombre: 'Pescados del Pacífico',
      celular: '6671112233',
      usuario: 'pacifico01',
      contrasena: 'Clave2026',
    })
    await pantalla.find('form.modal__form').trigger('submit')

    expect(confirmacionAbierta(pantalla)?.text()).toContain('¿Confirma el registro del cliente Pescados del Pacífico?')
    await botonDeConfirmacion(pantalla, 'Registrar').trigger('click')
    await esperarPantalla()

    const [alta] = api.enviadas('POST', '/api/clientes')
    expect(alta?.cuerpo).toEqual({
      usuario: 'pacifico01',
      contrasena: 'Clave2026',
      nombre: 'Pescados del Pacífico',
      telefono: '6671112233',
      usuarioTelegram: null,
      estatus: 1,
    })
    expect(textoAviso(pantalla)).toBe('Cliente Pescados del Pacífico registrado correctamente.')
    expect(nombresEnTabla(pantalla)).toContain('Pescados del Pacífico')
  })

  it('PU-16-A · Datos incompletos (A1): nombre vacío se rechaza sin enviar el alta', async () => {
    const api = simularApi({ 'GET /api/clientes': { cuerpo: [] } })
    const pantalla = await montarClientes()

    await botonConTexto(pantalla, 'Nuevo Cliente').trigger('click')
    await llenarFormularioCliente(pantalla, {
      nombre: '',
      celular: '6671112233',
      usuario: 'pacifico01',
      contrasena: 'Clave2026',
    })
    await pantalla.find('form.modal__form').trigger('submit')
    await esperarPantalla()

    const errores = pantalla.findAll('.modal__error').map((error) => error.text())
    expect(errores).toEqual(['Este dato es obligatorio.'])
    expect(confirmacionAbierta(pantalla)).toBeNull()
    expect(api.enviadas('POST')).toHaveLength(0)
  })
})
