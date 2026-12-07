import { computed, watch } from 'vue'

import { obtenerRolUsuario } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import { usarFormularioPedido } from '@/modulos/ventas/controladores/usarFormularioPedido'
import { nuevaClaveIdempotencia, registrarPedido } from '@/modulos/ventas/servicios/servicioPedidos'

/**
 * Nuevo pedido: el formulario común (usarFormularioPedido) con el cliente que se elige en el
 * buscador, el aviso de descarte y el registro.
 * La fecha de entrega y el método de pago no se capturan: el pedido nace con método de pago
 * pendiente y ambos se llenan al registrar el pago, en el detalle del pedido o en el sistema
 * interno.
 * Si falla la consulta de sucursales, llama a `alFallarSucursales` para que la vista muestre el aviso.
 */
export function usarNuevoPedido(opciones: { alFallarSucursales: () => void }) {
  const formulario = usarFormularioPedido(opciones)
  const { cliente, renglones, modalidad, observaciones } = formulario

  // Al cambiar de cliente se cargan sus sucursales (o se limpian si se quitó el cliente, también
  // al reiniciar el formulario).
  watch(cliente, () => formulario.cargarSucursales())

  // El perfil Cliente ya trae su propio cliente fijo (también tras reiniciar), así que para él no
  // cuenta como dato capturado; si contara, salir después de registrar pediría descartar.
  const clienteFijo = obtenerRolUsuario() === 'cliente'

  const hayDatosCapturados = computed(
    () =>
      (!clienteFijo && cliente.value !== null) ||
      renglones.value.length > 0 ||
      modalidad.value !== null ||
      observaciones.value.trim() !== '',
  )

  /**
   * Envía el pedido y devuelve su folio. Devuelve null sin enviar nada si ya hay un envío en
   * curso, para que el mismo pedido no se registre dos veces. Si la API falla, lanza el error.
   */
  // RF-TEC-03: la misma clave se reusa en los reintentos de este pedido; cambia al registrarlo.
  let claveIdempotencia = nuevaClaveIdempotencia()

  async function registrar(): Promise<string | null> {
    const respuesta = await formulario.enviar((datos) => registrarPedido({ ...datos, claveIdempotencia }))
    if (respuesta) claveIdempotencia = nuevaClaveIdempotencia()
    return respuesta?.folio ?? null
  }

  return { ...formulario, hayDatosCapturados, registrar }
}
