import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'

import InicioSesionVista from '@/modulos/autenticacion/vistas/InicioSesionVista.vue'
import { haySesion, obtenerRolUsuario } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import { simularApi } from '@/pruebas/utilidades/apiSimulada'
import { crearEnrutadorDePrueba, esperarPantalla, tokenDePrueba } from '@/pruebas/utilidades/sesionPrueba'

// CU-01 Iniciar sesión
// Clase/método: InicioSesionVista.iniciarSesion() → servicioAutenticacion.iniciarSesionUsuario()
//               y guardarToken() → POST /api/auth/login

async function montarInicioSesion() {
  const enrutador = await crearEnrutadorDePrueba('/inicio-sesion')
  const pantalla = mount(InicioSesionVista, { global: { plugins: [enrutador] } })
  return { pantalla, enrutador }
}

describe('CU-01 Iniciar sesión', () => {
  beforeEach(() => localStorage.clear())

  it('PU-01-P · Login válido: inicia la sesión, guarda token y rol y abre el panel', async () => {
    const token = tokenDePrueba(8)
    const api = simularApi({
      'POST /api/auth/login': {
        estado: 200,
        cuerpo: { tokenType: 'Bearer', accessToken: token, expiresIn: 86400, nombre: 'Ana López', tipoUsuario: 'AsesorVentas' },
      },
    })
    const { pantalla, enrutador } = await montarInicioSesion()

    await pantalla.find('#usuario').setValue('asesora01')
    await pantalla.find('#contrasenia').setValue('Clave2026')
    await pantalla.find('form').trigger('submit')
    await esperarPantalla()

    const [peticion] = api.enviadas('POST', '/api/auth/login')
    expect(peticion?.cuerpo).toEqual({ usuario: 'asesora01', contrasena: 'Clave2026' })
    expect(localStorage.getItem('token')).toBe(token)
    expect(localStorage.getItem('nombreUsuario')).toBe('Ana López')
    expect(haySesion()).toBe(true)
    expect(obtenerRolUsuario()).toBe('asesorventas')
    expect(enrutador.currentRoute.value.path).toBe('/panel')
    expect(pantalla.find('[role="alert"]').exists()).toBe(false)
  })

  it('PU-01-A · Credenciales incorrectas (A2): muestra el error y no inicia sesión', async () => {
    simularApi({
      'POST /api/auth/login': { estado: 401, cuerpo: { error: 'Usuario o contraseña incorrectos.' } },
    })
    const { pantalla, enrutador } = await montarInicioSesion()

    await pantalla.find('#usuario').setValue('asesora01')
    await pantalla.find('#contrasenia').setValue('ClaveEquivocada')
    await pantalla.find('form').trigger('submit')
    await esperarPantalla()

    expect(pantalla.find('[role="alert"]').text()).toBe('Usuario o contraseña incorrectos.')
    expect(haySesion()).toBe(false)
    expect(localStorage.getItem('rolUsuario')).toBeNull()
    expect(enrutador.currentRoute.value.path).toBe('/inicio-sesion')
  })
})
