import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

import ModalConfirmacion from '@/componentes/ModalConfirmacion.vue'
import ClientesVista from '@/modulos/administracion/vistas/ClientesVista.vue'
import type { ClienteAPI } from '@/modulos/administracion/servicios/servicioClientes'
import { botonConTexto, crearEnrutadorDePrueba, esperarPantalla } from '@/pruebas/utilidades/sesionPrueba'

// Montaje de la pantalla Clientes (CU-03, CU-16, CU-17 y CU-18) para las pruebas.
// El layout (barra lateral y encabezado) se sustituye por un contenedor que solo pinta el contenido.

const LayoutSoloContenido = defineComponent({
  setup(_, { slots }) {
    return () => h('div', slots.default?.())
  },
})

export function clienteDePrueba(datos: Partial<ClienteAPI> & Pick<ClienteAPI, 'Id' | 'Nombre'>): ClienteAPI {
  return {
    Usuario: `cliente${datos.Id}`,
    Telefono: '6670000000',
    Estatus: 1,
    UsuarioTelegram: null,
    ...datos,
  }
}

export async function montarClientes() {
  const enrutador = await crearEnrutadorDePrueba('/clientes')
  const pantalla = mount(ClientesVista, {
    global: {
      plugins: [enrutador],
      stubs: { teleport: true, LayoutPanelVue: LayoutSoloContenido },
    },
  })
  await esperarPantalla()
  return pantalla
}

type PantallaClientes = Awaited<ReturnType<typeof montarClientes>>

/** Nombres de los clientes que muestra la tabla, en orden. */
export function nombresEnTabla(pantalla: PantallaClientes): string[] {
  return pantalla.findAll('td.panel__texto-nombre').map((celda) => celda.text())
}

/** Escribe el criterio en el buscador y presiona Buscar (CU-03 pasos 3 y 4). */
export async function buscarCliente(pantalla: PantallaClientes, criterio: string) {
  await pantalla.find('#buscar-cliente').setValue(criterio)
  await pantalla.find('form.buscador').trigger('submit')
  await esperarPantalla()
}

/** Llena el formulario del cliente (modal de alta o edición); solo los campos indicados. */
export async function llenarFormularioCliente(
  pantalla: PantallaClientes,
  campos: Partial<Record<'nombre' | 'celular' | 'usuario' | 'contrasena', string>>,
) {
  for (const [campo, valor] of Object.entries(campos)) {
    await pantalla.find(`#cliente-${campo}`).setValue(valor)
  }
}

/** Ventana de confirmación abierta, o null. */
export function confirmacionAbierta(pantalla: PantallaClientes): VueWrapper | null {
  return pantalla.findAllComponents(ModalConfirmacion).find((modal) => modal.props('mostrar')) ?? null
}

/** Botón de la ventana de confirmación que está abierta. */
export function botonDeConfirmacion(pantalla: PantallaClientes, texto: string) {
  const abierta = confirmacionAbierta(pantalla)
  if (!abierta) throw new Error('No hay una ventana de confirmación abierta.')
  return botonConTexto(abierta, texto)
}

/** Texto del aviso emergente (éxito o error) que se muestra después de una operación. */
export function textoAviso(pantalla: PantallaClientes): string {
  return pantalla.find('.aviso__texto').exists() ? pantalla.find('.aviso__texto').text() : ''
}
