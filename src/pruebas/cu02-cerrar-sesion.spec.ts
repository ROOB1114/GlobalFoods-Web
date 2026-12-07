import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import EncabezadoPanelVue from '@/componentes/EncabezadoPanelVue.vue'
import { haySesion } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import {
  botonConTexto,
  crearEnrutadorDePrueba,
  esperarPantalla,
  iniciarSesionDePrueba,
} from '@/pruebas/utilidades/sesionPrueba'

// CU-02 Cerrar sesión
// Clase/método: EncabezadoPanelVue.solicitarCerrarSesion(), confirmarCerrarSesion() y
//               cancelarCerrarSesion() → servicioAutenticacion.cerrarSesion()

let pantalla: ReturnType<typeof mount> | null = null

async function montarEncabezado() {
  const enrutador = await crearEnrutadorDePrueba('/panel')
  pantalla = mount(EncabezadoPanelVue, {
    props: { titulo: 'Sistema de Venta a Menudeo', usuario: 'Ana López' },
    global: { plugins: [enrutador], stubs: { teleport: true } },
  })
  return { pantalla, enrutador }
}

describe('CU-02 Cerrar sesión', () => {
  beforeEach(() => {
    localStorage.clear()
    iniciarSesionDePrueba('asesorventas', 8, 'Ana López')
  })

  // El encabezado revisa la inactividad con un temporizador; se desmonta para detenerlo.
  afterEach(() => {
    pantalla?.unmount()
    pantalla = null
  })

  it('PU-02-P · Cerrar sesión confirmada: elimina la sesión y regresa al inicio de sesión', async () => {
    const { pantalla, enrutador } = await montarEncabezado()

    await pantalla.find('button[aria-label="Cerrar sesión"]').trigger('click')
    expect(pantalla.text()).toContain('¿Desea cerrar sesión?')

    await botonConTexto(pantalla, 'Cerrar sesión').trigger('click')
    await esperarPantalla()

    expect(haySesion()).toBe(false)
    expect(localStorage.getItem('token')).toBeNull()
    expect(localStorage.getItem('nombreUsuario')).toBeNull()
    expect(localStorage.getItem('rolUsuario')).toBeNull()
    expect(enrutador.currentRoute.value.path).toBe('/inicio-sesion')
    expect(enrutador.currentRoute.value.query.sesion).toBe('cerrada')
  })

  it('PU-02-A · Cierre no confirmado (A1): cancelar conserva la sesión activa', async () => {
    const { pantalla, enrutador } = await montarEncabezado()

    await pantalla.find('button[aria-label="Cerrar sesión"]').trigger('click')
    expect(pantalla.text()).toContain('¿Desea cerrar sesión?')

    await botonConTexto(pantalla, 'Cancelar').trigger('click')
    await esperarPantalla()

    expect(pantalla.text()).not.toContain('¿Desea cerrar sesión?')
    expect(haySesion()).toBe(true)
    expect(localStorage.getItem('rolUsuario')).toBe('asesorventas')
    expect(enrutador.currentRoute.value.path).toBe('/panel')
  })
})
