import { computed, ref, shallowRef } from 'vue'

import { estadoDePedido, type EstadoPantalla } from '@/modulos/ventas/controladores/estadosPedido'
import { MODALIDADES } from '@/modulos/ventas/controladores/formatosPedido'
import { textoMetodoPago } from '@/modulos/ventas/controladores/metodosPago'
import { leerObservaciones } from '@/modulos/ventas/controladores/observacionesPedido'
import { esSucursalRecoleccion, modalidadDePedido } from '@/modulos/ventas/controladores/puntoRecoleccion'
import { usarDirectorioPedidos } from '@/modulos/ventas/controladores/usarDirectorioPedidos'
import type { EventoPedido, LineaPedido, ModalidadEntrega, Pedido } from '@/modulos/ventas/interfaces/pedido'
import { ErrorPedidos, obtenerPedidoPorId } from '@/modulos/ventas/servicios/servicioPedidos'

export const MENSAJES_DETALLE = {
  cargando: 'Cargando pedido…',
  sinPermiso: 'No tiene permiso para consultar este pedido.',
  errorCarga: 'No fue posible consultar el historial. Intente nuevamente.',
}

export function mensajeNoEncontrado(id: number): string {
  return `No existe un pedido con el folio #${id}.`
}

/** Pedido listo para pintar el detalle. Lo que no exista va en null. */
export interface DetallePedido {
  id: number
  estado: EstadoPantalla
  /** aaaa-mm-dd */
  registrado: string
  cliente: string
  /** Usuario de Telegram del cliente; null si no tiene; undefined con el rol cliente (no se muestra). */
  usuarioTelegram: string | null | undefined
  /** Nombre de la sucursal; "Recolección en congeladora" si es IdSucursal 0. */
  sucursal: string
  /** null en recolección: ahí la vista muestra el punto de recolección. */
  direccionEntrega: string | null
  /** Referencias de la dirección copiadas al pedido; null si no tiene. */
  referenciasEntrega: string | null
  telefonoSucursal: string | null
  /** Personal asignado (A6). */
  idAsesor: number | null
  nombreAsesor: string | null
  idRepartidor: number | null
  nombreRepartidor: string | null
  /** IdSucursal 0 es recolección; si no, la que diga Observaciones. */
  modalidad: ModalidadEntrega | null
  /** aaaa-mm-dd, de la API; null mientras no se registra el pago (en la web o en el sistema interno). */
  fechaEntrega: string | null
  /** Lo que capturó la asesora (lo que queda después de leer el formato de Observaciones). */
  notas: string | null
  /** "Pendiente", "Efectivo" o "Crédito o transferencia"; null si la API no lo trae. */
  metodoPago: string | null
  /** MetodoPago tal como llega (0 pendiente); null si la API no lo trae. Decide el cierre de un Entregado. */
  idMetodoPago: number | null
  /** Referencia de la tarjeta o transferencia; null si no tiene. */
  referenciasPago: string | null
  /** Foto del comprobante de entrega; null si no se adjuntó. Solo se muestra en un pedido Entregado. */
  idComprobante: number | null
  lineas: LineaPedido[]
  eventos: EventoPedido[]
  totalKg: number
  total: number
}

export function usarDetallePedido(id: number, opciones: { alVencerSesion: () => void }) {
  const encontrado = shallowRef<Pedido | null>(null)
  const cargando = ref(true)
  const noEncontrado = ref(false)
  const sinPermiso = ref(false)
  const errorCarga = ref(false)
  const directorio = usarDirectorioPedidos()

  async function cargar(opcionesCarga: { silencioso?: boolean } = {}) {
    const silencioso = opcionesCarga.silencioso === true
    if (silencioso && cargando.value) return
    if (!silencioso) {
      cargando.value = true
      noEncontrado.value = false
      sinPermiso.value = false
      errorCarga.value = false
    }
    try {
      const [pedido] = await Promise.all([obtenerPedidoPorId(id), directorio.cargarClientes()])
      await Promise.all([
        esSucursalRecoleccion(pedido.idSucursal) ? undefined : directorio.cargarSucursales([pedido.idCliente]),
        directorio.cargarTelegram(pedido.idCliente),
      ])
      encontrado.value = pedido
    } catch (error) {
      const motivo = error instanceof ErrorPedidos ? error.motivo : null
      if (motivo === 'sesion') {
        opciones.alVencerSesion()
        return
      }
      if (silencioso) return
      if (motivo === 'no_encontrado') noEncontrado.value = true
      else if (motivo === 'sin_permiso') sinPermiso.value = true
      else errorCarga.value = true
    } finally {
      if (!silencioso) cargando.value = false
    }
  }

  const pedido = computed<DetallePedido | null>(() => {
    const actual = encontrado.value
    if (!actual) return null

    const entrega = leerObservaciones(actual.observaciones)
    const sinSucursal = esSucursalRecoleccion(actual.idSucursal)
    const sucursal = sinSucursal ? null : directorio.buscarSucursal(actual.idCliente, actual.idSucursal)
    const modalidad = modalidadDePedido(actual.idSucursal, entrega.modalidad, actual.modalidad)
    // RN-19: primero los datos copiados al pedido; los pedidos viejos usan la sucursal actual.
    const copia = actual.entrega
    const direccionEntrega =
      modalidad === 'recoleccion' ? null : (copia?.direccion ?? entrega.direccion ?? sucursal?.direccion ?? null)

    return {
      id: actual.id,
      estado: estadoDePedido(actual.estatus),
      registrado: actual.fechaRegistro,
      cliente: directorio.nombreCliente(actual.idCliente, actual.nombreCliente),
      usuarioTelegram: directorio.usuarioTelegram(actual.idCliente),
      sucursal: sinSucursal
        ? MODALIDADES.recoleccion.titulo
        : (copia?.nombreSucursal ?? sucursal?.nombre ?? `Sucursal #${actual.idSucursal}`),
      direccionEntrega,
      referenciasEntrega: modalidad === 'recoleccion' ? null : (copia?.referencias ?? null),
      telefonoSucursal: copia?.telefono ?? sucursal?.telefono ?? null,
      idAsesor: actual.idAsesor,
      nombreAsesor: actual.nombreAsesor,
      idRepartidor: actual.idRepartidor,
      nombreRepartidor: actual.nombreRepartidor,
      modalidad,
      fechaEntrega: actual.fechaEntrega,
      notas: entrega.notas,
      metodoPago: textoMetodoPago(actual.metodoPago),
      idMetodoPago: actual.metodoPago,
      referenciasPago: actual.referenciasPago,
      idComprobante: actual.idComprobante,
      lineas: actual.lineas,
      eventos: [...actual.eventos].sort((a, b) => a.fechaHora.localeCompare(b.fechaHora) || a.id - b.id),
      totalKg: actual.totalKg,
      total: actual.total,
    }
  })

  return { cargando, noEncontrado, sinPermiso, errorCarga, pedido, cargar }
}