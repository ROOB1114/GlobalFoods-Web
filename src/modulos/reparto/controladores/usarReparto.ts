import { computed, ref, shallowRef } from 'vue'

import { obtenerIdUsuarioSesion, obtenerNombreUsuario } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import { ESTATUS, sePuedeIniciarReparto } from '@/modulos/ventas/controladores/estadosPedido'
import { normalizarTexto } from '@/modulos/ventas/controladores/formatosPedido'
import { leerObservaciones } from '@/modulos/ventas/controladores/observacionesPedido'
import { esSucursalRecoleccion, modalidadDePedido } from '@/modulos/ventas/controladores/puntoRecoleccion'
import { usarDirectorioPedidos } from '@/modulos/ventas/controladores/usarDirectorioPedidos'
import type { LineaPedido, Pedido } from '@/modulos/ventas/interfaces/pedido'
import { ErrorPedidos, obtenerPedidos } from '@/modulos/ventas/servicios/servicioPedidos'

export const MENSAJES_REPARTO = {
  cargando: 'Cargando pedidos…',
  errorCarga: 'No fue posible cargar los pedidos. Intente nuevamente.',
  sinPermiso: 'Su perfil no tiene permiso para consultar los pedidos. Pida al administrador que lo revise.',
  sinConexion: 'No es posible conectar con el servidor. Intente más tarde.',
  sinListos: 'No hay pedidos listos para reparto.',
  sinEnReparto: 'No tienes pedidos en reparto.',
  sinCoincidencias: (busqueda: string) => `Ningún pedido coincide con «${busqueda.trim()}».`,
}

/** Pedido como lo ve el repartidor (RF-REP-01): sin importes en la lista ni historial comercial. */
export interface PedidoReparto {
  /** Asesor de ventas del pedido, si ya tiene (se propone al cobrar). */
  idAsesor: number | null
  id: number
  cliente: string
  sucursal: string
  /** Teléfono de la sucursal; null si no tiene o no se pudo consultar. */
  telefono: string | null
  /** Dirección de entrega; null si no se conoce. */
  direccion: string | null
  /** Lo que capturó la asesora en Observaciones (sin la modalidad). */
  notas: string | null
  lineas: LineaPedido[]
  totalKg: number
  /** Solo se usa para cobrar al registrar la entrega; la lista no lo muestra. */
  total: number
  /** aaaa-mm-dd */
  registrado: string
  /** Quién lo pasó a En reparto, según la bitácora; null si no se sabe. */
  tomadoPor: string | null
}

const porAntiguedad = (a: Pedido, b: Pedido) => a.fechaRegistro.localeCompare(b.fechaRegistro) || a.id - b.id

/**
 * Buscador de Reparto. "#12" busca solo ese folio; cualquier otro texto se parte en palabras y cada
 * una debe aparecer en el folio, el cliente, la sucursal, la dirección, el teléfono, los productos
 * o las notas (sin importar mayúsculas ni acentos). Vacío deja pasar todos.
 */
export function coincideConBusqueda(pedido: PedidoReparto, busqueda: string): boolean {
  const texto = normalizarTexto(busqueda)
  if (!texto) return true
  const folio = /^#\s*(\d+)$/.exec(texto)
  if (folio) return pedido.id === Number(folio[1])
  const dondeBuscar = normalizarTexto(
    [
      `#${pedido.id}`,
      pedido.cliente,
      pedido.sucursal,
      pedido.direccion ?? '',
      pedido.telefono ?? '',
      pedido.notas ?? '',
      ...pedido.lineas.map((linea) => linea.talla),
    ].join(' '),
  )
  return texto.split(/\s+/).every((palabra) => dondeBuscar.includes(palabra))
}

/** Último evento que dejó el pedido En reparto (quién lo tomó); null si la bitácora no lo trae. */
function eventoDeToma(pedido: Pedido) {
  return (
    [...pedido.eventos]
      .sort((a, b) => b.fechaHora.localeCompare(a.fechaHora) || b.id - a.id)
      .find((actual) => actual.estadoResultante === ESTATUS.enReparto) ?? null
  )
}

/** Usuario del último evento que dejó el pedido En reparto; null si la bitácora no lo trae. */
function quienLoTomo(pedido: Pedido): string | null {
  return eventoDeToma(pedido)?.usuario?.trim() || null
}

/**
 * ¿El pedido En reparto es del repartidor de la sesión? (RF-REP-01, A6)
 * 1. Con repartidor asignado, solo de ese repartidor.
 * 2. Si no, el que lo tomó según la bitácora: por Id si viene, si no por nombre.
 * 3. Si no se sabe quién lo tomó, no se muestra (antes se le mostraba a todos los repartidores).
 */
export function esDelRepartidor(pedido: Pedido, idSesion: number | null, nombreSesion: string): boolean {
  if (pedido.idRepartidor != null) return idSesion != null && pedido.idRepartidor === idSesion
  const evento = eventoDeToma(pedido)
  if (!evento) return false
  if (evento.idUsuario != null && idSesion != null) return evento.idUsuario === idSesion
  const nombre = normalizarTexto(evento.usuario ?? '')
  const sesion = normalizarTexto(nombreSesion)
  return nombre !== '' && sesion !== '' && nombre === sesion
}

/**
 * Pantalla de Reparto (CU-10): pedidos Surtidos a domicilio que nadie ha tomado (paso 2) y los
 * pedidos En reparto del repartidor de la sesión. Quién tomó cada pedido se sabe por la bitácora
 * (el usuario del evento que lo pasó a En reparto, por Id o por nombre); si no se sabe, no se
 * muestra en "En reparto".
 * Con 401 llama a `alVencerSesion`.
 */
export function usarReparto(opciones: { alVencerSesion: () => void }) {
  const pedidos = shallowRef<Pedido[]>([])
  const cargando = ref(true)
  const errorCarga = ref(false)
  /** Por qué no se cargaron los pedidos (permiso, conexión o lo que diga la API). */
  const mensajeError = ref('')
  const horaActualizacion = ref('')
  const seleccionados = ref(new Set<number>())
  /** Texto del buscador; filtra las dos pestañas a la vez. */
  const busqueda = ref('')
  const directorio = usarDirectorioPedidos()
  const nombreSesion = normalizarTexto(obtenerNombreUsuario() ?? '')
  const idSesion = obtenerIdUsuarioSesion()

  function modalidad(pedido: Pedido) {
    return modalidadDePedido(pedido.idSucursal, leerObservaciones(pedido.observaciones).modalidad, pedido.modalidad)
  }

  function aPedidoReparto(pedido: Pedido): PedidoReparto {
    const entrega = leerObservaciones(pedido.observaciones)
    const sucursal = esSucursalRecoleccion(pedido.idSucursal)
      ? null
      : directorio.buscarSucursal(pedido.idCliente, pedido.idSucursal)
    // RN-19: datos de entrega copiados al pedido; los pedidos viejos usan la sucursal actual.
    const copia = pedido.entrega
    return {
      id: pedido.id,
      cliente: directorio.nombreCliente(pedido.idCliente, pedido.nombreCliente),
      sucursal: copia?.nombreSucursal ?? sucursal?.nombre ?? `Sucursal #${pedido.idSucursal}`,
      telefono: copia?.telefono ?? sucursal?.telefono ?? null,
      direccion: copia?.direccion ?? entrega.direccion ?? sucursal?.direccion ?? null,
      notas: entrega.notas,
      lineas: pedido.lineas,
      totalKg: pedido.totalKg,
      total: pedido.total,
      registrado: pedido.fechaRegistro,
      tomadoPor: pedido.nombreRepartidor ?? quienLoTomo(pedido),
      idAsesor: pedido.idAsesor,
    }
  }

  /** Pasos 2–3: Surtidos a domicilio, del más antiguo al más reciente. */
  const listos = computed(() =>
    pedidos.value
      .filter((pedido) => sePuedeIniciarReparto(pedido.estatus, modalidad(pedido)))
      .sort(porAntiguedad)
      .map(aPedidoReparto),
  )

  /** En reparto del repartidor de la sesión (RF-REP-01: los que tiene asignados). */
  const enReparto = computed(() =>
    pedidos.value
      .filter((pedido) => pedido.estatus === ESTATUS.enReparto && esDelRepartidor(pedido, idSesion, nombreSesion))
      .sort(porAntiguedad)
      .map(aPedidoReparto),
  )

  /** Lo que se ve en cada pestaña según el buscador. */
  const listosVisibles = computed(() => listos.value.filter((pedido) => coincideConBusqueda(pedido, busqueda.value)))
  const enRepartoVisibles = computed(() =>
    enReparto.value.filter((pedido) => coincideConBusqueda(pedido, busqueda.value)),
  )

  /** Pedidos elegidos que el buscador está ocultando (también se toman al iniciar el reparto). */
  const seleccionadosOcultos = computed(() => {
    const visibles = new Set(listosVisibles.value.map((pedido) => pedido.id))
    return [...seleccionados.value].filter((id) => !visibles.has(id)).length
  })

  /**
   * Carga los pedidos con su bitácora. Con `silencioso` (la actualización de cada minuto o después
   * de un cambio) se sigue viendo la lista mientras llega la respuesta y, si falla, se queda como
   * estaba.
   */
  async function cargar(opcionesCarga: { silencioso?: boolean } = {}) {
    const silencioso = opcionesCarga.silencioso === true
    if (silencioso && cargando.value) return
    if (!silencioso) {
      cargando.value = true
      errorCarga.value = false
    }
    try {
      const [todos] = await Promise.all([obtenerPedidos({ incluirEventos: true }), directorio.cargarClientes()])
      const delReparto = todos.filter(
        (pedido) => pedido.estatus === ESTATUS.enReparto || sePuedeIniciarReparto(pedido.estatus, modalidad(pedido)),
      )
      await directorio.cargarSucursales(delReparto.map((pedido) => pedido.idCliente))
      pedidos.value = delReparto
      errorCarga.value = false
      horaActualizacion.value = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })

      // Si un pedido seleccionado ya no está listo (otro lo tomó), se quita de la selección.
      const disponibles = new Set(listos.value.map((pedido) => pedido.id))
      seleccionados.value = new Set([...seleccionados.value].filter((id) => disponibles.has(id)))
    } catch (error) {
      if (error instanceof ErrorPedidos && error.motivo === 'sesion') {
        opciones.alVencerSesion()
        return
      }
      if (!silencioso) {
        errorCarga.value = true
        mensajeError.value = mensajeDeCarga(error)
      }
    } finally {
      if (!silencioso) cargando.value = false
    }
  }

  function mensajeDeCarga(error: unknown): string {
    if (!(error instanceof ErrorPedidos)) return MENSAJES_REPARTO.errorCarga
    if (error.motivo === 'sin_permiso') return MENSAJES_REPARTO.sinPermiso
    if (error.motivo === 'conexion') return MENSAJES_REPARTO.sinConexion
    // Lo que respondió la API ayuda a saber qué falló (p. ej. un 500 o un 400).
    return error.mensajeApi ? `${MENSAJES_REPARTO.errorCarga} (${error.mensajeApi})` : MENSAJES_REPARTO.errorCarga
  }

  function alternarSeleccion(id: number) {
    const nuevos = new Set(seleccionados.value)
    if (nuevos.has(id)) nuevos.delete(id)
    else nuevos.add(id)
    seleccionados.value = nuevos
  }

  function limpiarSeleccion() {
    seleccionados.value = new Set()
  }

  return {
    cargando,
    errorCarga,
    mensajeError,
    horaActualizacion,
    listos,
    enReparto,
    busqueda,
    listosVisibles,
    enRepartoVisibles,
    seleccionados,
    seleccionadosOcultos,
    cargar,
    alternarSeleccion,
    limpiarSeleccion,
  }
}