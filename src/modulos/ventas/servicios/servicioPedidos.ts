import { obtenerIdUsuarioSesion, obtenerRolUsuario, obtenerToken } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import {
  ESTATUS,
  estadoDePedido,
  sePuedeCancelar,
  sePuedeEditar,
  sePuedeIniciarReparto,
  sePuedeRegistrarPago,
  sePuedeRegistrarResultadoEntrega,
  sinPagoRegistrado,
} from '@/modulos/ventas/controladores/estadosPedido'
import { fechaHoyIso } from '@/modulos/ventas/controladores/formatosPedido'
import { METODO_PAGO } from '@/modulos/ventas/controladores/metodosPago'
import {
  armarObservaciones,
  conservarDatosApp,
  leerObservaciones,
  reemplazarNotas,
} from '@/modulos/ventas/controladores/observacionesPedido'
import {
  COMPROBANTE_DISPONIBLE,
  ErrorComprobante,
  MENSAJE_MIXTO_NO_DISPONIBLE,
  MENSAJE_REFERENCIA_OBLIGATORIA,
  PAGO_MIXTO_DISPONIBLE,
  TIPO_PAGO,
  comprobanteListo,
  prepararComprobante,
  referenciaObligatoria,
  type PagoEntrega,
} from '@/modulos/ventas/controladores/pagoEntrega'
import { esSucursalRecoleccion, modalidadDePedido } from '@/modulos/ventas/controladores/puntoRecoleccion'

import type {
  DatosRegistroPedido,
  EventoPedido,
  LineaPedido,
  ModalidadEntrega,
  Pedido,
  ProductoRegistroPedido,
  RespuestaRegistroPedido,
} from '@/modulos/ventas/interfaces/pedido'

const URL_API = import.meta.env.VITE_API_URL || 'http://localhost:3000'

/** Si la API no responde en este tiempo, se cancela la petición. */
const LIMITE_ESPERA_MS = 10_000
/** La foto del comprobante (hasta 2 MB) puede tardar más en subir desde el celular. */
const LIMITE_ESPERA_ARCHIVO_MS = 30_000

/** Cuerpo de POST /api/pedidos. */
interface PedidoAPI {
  IdCliente: number
  /** null en recolección: el pedido no va a una sucursal del cliente (la API no acepta 0). */
  IdSucursal: number | null
  /** Día en que se crea el pedido, como entero aaaammdd, p. ej. 20261027. */
  Fecha: number
  TotalKG: number
  Total: number
  Estatus: number
  /** Siempre 0 (pendiente) al crear; cambia al registrar el pago (ver controladores/metodosPago.ts). */
  MetodoPago: typeof METODO_PAGO.pendiente
  Observaciones: string
  /** 1 entrega a domicilio, 2 recolección en congeladora. */
  Modalidad: ModalidadAPI
  /** RF-TEC-03: misma clave en los reintentos del mismo pedido. */
  ClaveIdempotencia?: string
  lineas: LineaPedidoAPI[]
}

/** Columna Modalidad de la API. */
type ModalidadAPI = 1 | 2
const modalidadParaApi = (modalidad: ModalidadEntrega): ModalidadAPI => (modalidad === 'recoleccion' ? 2 : 1)

function modalidadDeApi(valor: unknown): ModalidadEntrega | null {
  if (Number(valor) === 1) return 'domicilio'
  if (Number(valor) === 2) return 'recoleccion'
  return null
}

/** Clave para que la API no registre dos veces el mismo pedido si el envío se repite. */
export function nuevaClaveIdempotencia(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

interface LineaPedidoAPI {
  /** Entero positivo; la API rechaza la línea sin él. */
  CodigoProducto: number
  Talla: string
  Cantidad: number
  Precio: number
  Subtotal: number
}

interface EventoConsultadoAPI {
  Id: number
  FechaHora: string
  UsuarioNombre: string
  Perfil: string
  Accion: string
  EstadoAnterior: number | null
  EstadoResultante: number | null
  ValorAnterior: string | null
  ValorNuevo: string | null
  Motivo: string | null
  Origen: string
}

/** Pedido tal como llega de GET /api/pedidos y GET /api/pedidos/:id. */
interface PedidoConsultadoAPI {
  Id: number
  IdCliente: number
  IdSucursal: number
  NombreSucursal?: string | null
  Fecha: number
  TotalKG: number
  Total: number
  Estatus: number
  MetodoPago?: number | null
  /** Referencia de la tarjeta o transferencia con que se pagó; null si no tiene. */
  ReferenciasPago?: string | null
  /** Foto del comprobante de entrega (PagoPedidosApp.IdComprobante); null si no se adjuntó. */
  IdComprobante?: number | null
  FechaEntrega?: number | null
  fechaEntrega?: number | null
  Observaciones: string | null
  Modalidad?: number | null
  NombreSucursalEntrega?: string | null
  DireccionEntrega?: string | null
  TelefonoEntrega?: string | null
  ReferenciasEntrega?: string | null
  IdRepartidor?: number | null
  NombreRepartidor?: string | null
  /** Nombre del cliente resuelto por la API (lo ve también el repartidor, sin clientes:read). */
  NombreCliente?: string | null
  IdAsesor?: number | null
  NombreAsesor?: string | null
  lineas?: LineaConsultadaAPI[]
  eventos?: EventoConsultadoAPI[]
}

/** Nombres con los que puede llegar la fecha de entrega; el primero es el confirmado. */
const CAMPOS_FECHA_ENTREGA = ['FechaEntrega', 'fechaEntrega'] as const
type CampoFechaEntrega = (typeof CAMPOS_FECHA_ENTREGA)[number]

interface LineaConsultadaAPI {
  Id: number
  CodigoProducto: number | null
  Talla: string
  Cantidad: number
  Precio: number
  Subtotal: number
}

/** Cuerpo de PUT /api/pedidos/:id: el pedido completo, no solo lo que cambia. */
interface PedidoActualizadoAPI extends Partial<Record<CampoFechaEntrega, number>> {
  IdCliente: number
  IdSucursal: number | null
  Fecha: number
  TotalKG: number
  Total: number
  Estatus: number
  /** Solo si el GET lo trae o si se está registrando el pago. */
  MetodoPago?: number
  Observaciones: string | null
  Modalidad?: ModalidadAPI
  /**
   * Estado que tenía el pedido al consultarlo. Si cambió antes de guardar, la API rechaza el cambio
   * (RF-PED-02: "El pedido cambió a [estado] mientras lo editaba").
   */
  EstatusEsperado: number
  /** A6: personal asignado; si no se manda, la API conserva el actual. */
  IdAsesor?: number | null
  IdRepartidor?: number | null
  lineas: Omit<LineaConsultadaAPI, 'Id'>[]
}

/** Lo que cambia en un PUT; lo demás se reenvía tal como llegó del GET. */
interface CambiosPedidoAPI
  extends Partial<
    Pick<
      PedidoActualizadoAPI,
      'IdSucursal' | 'TotalKG' | 'Total' | 'Estatus' | 'MetodoPago' | 'Observaciones' | 'Modalidad' | 'IdAsesor' | 'IdRepartidor' | 'lineas'
    >
  > {
  /** Nueva fecha de entrega (aaaammdd); va con el nombre con que la regresó el GET. */
  entrega?: number
  /** Motivo de la cancelación o de la entrega no realizada, con el campo en que va. */
  motivo?: { campo: CampoMotivoAPI; texto: string }
}

// Campos del PUT /api/pedidos/:id con un motivo. La API lo guarda en la bitácora del pedido
// (PedidosEventosAppVentas, columna Motivo); al leer los eventos llega siempre como evento.Motivo.

/** Cancelación (Estatus 5): obligatorio. */
const CAMPO_MOTIVO_CANCELACION = 'MotivoCancelacion'
/** Entrega no realizada (En reparto → Surtido, Estatus 2). */
const CAMPO_MOTIVO_ENTREGA_NO_REALIZADA = 'MotivoEvento'

type CampoMotivoAPI = typeof CAMPO_MOTIVO_CANCELACION | typeof CAMPO_MOTIVO_ENTREGA_NO_REALIZADA

/** Cuerpo de POST /api/pagos-pedidos-app. El usuario lo toma la API del token. */
interface PagoPedidoAPI {
  IdPedido: number
  /** 1 efectivo, 2 tarjeta o transferencia, 3 mixto. */
  TipoPago: 1 | 2 | 3
  MontoEfectivo: number
  MontoTarjeta: number
  /** aaaammdd */
  FechaPago: number
  /** Solo si se subió una foto. */
  IdComprobante?: number
  /** Referencia de la tarjeta o transferencia (RN-12); solo si se escribió. */
  ReferenciasPago?: string
  /** Asesor de ventas del pedido; obligatorio cuando no cobra el propio asesor. */
  IdAsesor?: number
}

export type MotivoErrorPedidos =
  | 'sesion'
  | 'sin_permiso'
  | 'conexion'
  | 'no_encontrado'
  | 'datos_invalidos'
  /** No se pudo preparar o subir la foto del comprobante; el pago no se registró. */
  | 'comprobante'
  /** El pedido ya tenía pago (409 de POST /api/pagos-pedidos-app): ya cuenta con cierre comercial. */
  | 'pago_registrado'
  | 'api'

export class ErrorPedidos extends Error {
  readonly motivo: MotivoErrorPedidos
  /** Texto de `{ error }` que mandó la API; vacío si no mandó ninguno. */
  readonly mensajeApi: string
  /** Código HTTP con que respondió la API; null si no hubo respuesta o el error es de la web. */
  readonly estadoHttp: number | null

  constructor(motivo: MotivoErrorPedidos, mensaje: string, mensajeApi = '', estadoHttp: number | null = null) {
    super(mensaje)
    this.name = 'ErrorPedidos'
    this.motivo = motivo
    this.mensajeApi = mensajeApi
    this.estadoHttp = estadoHttp
  }
}

/** El texto de `{ error }` de la API, si viene. */
function mensajeDeError(datos: unknown): string {
  return datos && typeof datos === 'object' && 'error' in datos && typeof datos.error === 'string' ? datos.error : ''
}

/**
 * Petición a la API. El cuerpo va como JSON, salvo un FormData, que va como multipart/form-data
 * (el navegador pone el Content-Type con su boundary).
 */
async function solicitar(
  ruta: string,
  accion: string,
  envio?: { metodo: 'POST' | 'PUT'; cuerpo: unknown },
  limiteEsperaMs = LIMITE_ESPERA_MS,
): Promise<unknown> {
  const token = obtenerToken()
  if (!token) {
    throw new ErrorPedidos('sesion', 'La sesión no está activa. Inicia sesión nuevamente.')
  }

  const esFormulario = envio?.cuerpo instanceof FormData
  const encabezados: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (envio && !esFormulario) encabezados['Content-Type'] = 'application/json'

  const controlador = new AbortController()
  const temporizador = setTimeout(() => controlador.abort(), limiteEsperaMs)

  let respuestaHttp: Response
  try {
    respuestaHttp = await fetch(`${URL_API.replace(/\/$/, '')}${ruta}`, {
      method: envio?.metodo ?? 'GET',
      headers: encabezados,
      body: envio ? (esFormulario ? (envio.cuerpo as FormData) : JSON.stringify(envio.cuerpo)) : undefined,
      signal: controlador.signal,
    })
  } catch {
    throw new ErrorPedidos('conexion', `No se pudo conectar con el servidor para ${accion}.`)
  } finally {
    clearTimeout(temporizador)
  }

  const datosRespuesta: unknown = await respuestaHttp.json().catch(() => null)
  const mensajeApi = mensajeDeError(datosRespuesta)

  if (respuestaHttp.status === 401) {
    throw new ErrorPedidos('sesion', mensajeApi || 'La sesión expiró.', mensajeApi)
  }

  if (respuestaHttp.status === 403) {
    throw new ErrorPedidos(
      'sin_permiso',
      mensajeApi || 'No tiene permiso para consultar este pedido.',
      mensajeApi,
    )
  }

  if (respuestaHttp.status === 404) {
    throw new ErrorPedidos('no_encontrado', mensajeApi || 'No se encontró el pedido.', mensajeApi)
  }

  if (respuestaHttp.status === 400 || respuestaHttp.status === 409) {
    throw new ErrorPedidos('datos_invalidos', mensajeApi || `No se pudo ${accion}.`, mensajeApi, respuestaHttp.status)
  }

  if (!respuestaHttp.ok) {
    throw new ErrorPedidos('api', mensajeApi || `No se pudo ${accion}.`, mensajeApi)
  }

  return datosRespuesta
}

function fechaHoyEntero(): number {
  return Number(fechaHoyIso().replace(/-/g, ''))
}

function aLineaPedidoAPI(producto: ProductoRegistroPedido): LineaPedidoAPI {
  return {
    CodigoProducto: producto.codigoProducto,
    Talla: producto.talla,
    Cantidad: producto.cantidadKg,
    Precio: producto.precioKg,
    Subtotal: producto.importe,
  }
}

function idSucursalParaApi(idSucursal: number): number | null {
  return esSucursalRecoleccion(idSucursal) ? null : idSucursal
}

function aPedidoAPI(datos: DatosRegistroPedido): PedidoAPI {
  return {
    IdCliente: datos.clienteId,
    IdSucursal: idSucursalParaApi(datos.idSucursal),
    Fecha: fechaHoyEntero(),
    TotalKG: datos.totalKg,
    Total: datos.total,
    Estatus: ESTATUS.creado,
    MetodoPago: METODO_PAGO.pendiente,
    Observaciones: armarObservaciones(datos),
    Modalidad: modalidadParaApi(datos.modalidad),
    ...(datos.claveIdempotencia ? { ClaveIdempotencia: datos.claveIdempotencia } : {}),
    lineas: datos.productos.map(aLineaPedidoAPI),
  }
}

function aNumero(valor: unknown): number {
  const numero = Number(valor)
  return Number.isFinite(numero) ? numero : 0
}

function fechaIsoDeEntero(fecha: unknown): string {
  const texto = String(fecha)
  return /^\d{8}$/.test(texto) ? `${texto.slice(0, 4)}-${texto.slice(4, 6)}-${texto.slice(6, 8)}` : ''
}

function fechaEntregaDe(pedido: PedidoConsultadoAPI): string | null {
  for (const campo of CAMPOS_FECHA_ENTREGA) {
    const fecha = fechaIsoDeEntero(pedido[campo])
    if (fecha) return fecha
  }
  return null
}

function camposFechaEntrega(pedido: PedidoConsultadoAPI): Partial<Record<CampoFechaEntrega, number>> {
  const campos: Partial<Record<CampoFechaEntrega, number>> = {}
  for (const campo of CAMPOS_FECHA_ENTREGA) {
    const valor = pedido[campo]
    if (valor !== undefined && valor !== null) campos[campo] = valor
  }
  return campos
}

function nombreCampoFechaEntrega(pedido: PedidoConsultadoAPI): CampoFechaEntrega {
  return CAMPOS_FECHA_ENTREGA.find((campo) => campo in pedido) ?? 'FechaEntrega'
}

function cuerpoActualizacion(actual: PedidoConsultadoAPI, cambios: CambiosPedidoAPI): PedidoActualizadoAPI {
  const { entrega, motivo, ...campos } = cambios
  return {
    ...(motivo === undefined ? {} : { [motivo.campo]: motivo.texto }),
    IdCliente: actual.IdCliente,
    IdSucursal: idSucursalParaApi(aNumero(actual.IdSucursal)),
    Fecha: actual.Fecha,
    TotalKG: actual.TotalKG,
    Total: actual.Total,
    Estatus: actual.Estatus,
    ...(actual.MetodoPago === undefined || actual.MetodoPago === null ? {} : { MetodoPago: actual.MetodoPago }),
    ...(entrega === undefined ? camposFechaEntrega(actual) : { [nombreCampoFechaEntrega(actual)]: entrega }),
    Observaciones: actual.Observaciones,
    ...(modalidadDeApi(actual.Modalidad) ? { Modalidad: modalidadParaApi(modalidadDeApi(actual.Modalidad)!) } : {}),
    EstatusEsperado: aNumero(actual.Estatus),
    lineas: (actual.lineas ?? []).map((linea) => ({
      CodigoProducto: linea.CodigoProducto,
      Talla: linea.Talla,
      Cantidad: linea.Cantidad,
      Precio: linea.Precio,
      Subtotal: linea.Subtotal,
    })),
    ...campos,
  }
}

function aLinea(linea: LineaConsultadaAPI): LineaPedido {
  return {
    id: aNumero(linea.Id),
    codigoProducto: linea.CodigoProducto ?? null,
    talla: String(linea.Talla ?? '').trim(),
    cantidadKg: aNumero(linea.Cantidad),
    precioKg: aNumero(linea.Precio),
    subtotal: aNumero(linea.Subtotal),
  }
}

interface EventoConsultadoAPI {
  Id: number
  FechaHora: string
  IdUsuario?: number | null
  UsuarioNombre: string
  Perfil: string
  Accion: string
  EstadoAnterior: number | null
  EstadoResultante: number | null
  ValorAnterior: string | null
  ValorNuevo: string | null
  Motivo: string | null
  Origen: string
}

function aPedido(pedido: PedidoConsultadoAPI): Pedido {
  return {
    id: aNumero(pedido.Id),
    idCliente: aNumero(pedido.IdCliente),
    nombreCliente: textoONulo(pedido.NombreCliente),
    idSucursal: aNumero(pedido.IdSucursal),
    nombreSucursal: pedido.NombreSucursal ? String(pedido.NombreSucursal).trim() : null,
    fechaRegistro: fechaIsoDeEntero(pedido.Fecha),
    fechaEntrega: fechaEntregaDe(pedido),
    totalKg: aNumero(pedido.TotalKG),
    total: aNumero(pedido.Total),
    estatus: aNumero(pedido.Estatus),
    metodoPago: pedido.MetodoPago === undefined || pedido.MetodoPago === null ? null : aNumero(pedido.MetodoPago),
    referenciasPago: String(pedido.ReferenciasPago ?? '').trim() || null,
    idComprobante: idComprobanteDe(pedido.IdComprobante),
    observaciones: pedido.Observaciones ?? '',
    lineas: (pedido.lineas ?? []).map(aLinea),
    eventos: (pedido.eventos ?? []).map(aEvento),
    modalidad: modalidadDeApi(pedido.Modalidad),
    entrega:
      pedido.DireccionEntrega || pedido.NombreSucursalEntrega
        ? {
            nombreSucursal: textoONulo(pedido.NombreSucursalEntrega),
            direccion: textoONulo(pedido.DireccionEntrega),
            telefono: textoONulo(pedido.TelefonoEntrega),
            referencias: textoONulo(pedido.ReferenciasEntrega),
          }
        : null,
    idRepartidor: pedido.IdRepartidor == null ? null : aNumero(pedido.IdRepartidor),
    nombreRepartidor: textoONulo(pedido.NombreRepartidor),
    idAsesor: pedido.IdAsesor == null ? null : aNumero(pedido.IdAsesor),
    nombreAsesor: textoONulo(pedido.NombreAsesor),
  }
}

/** IdComprobante válido (entero positivo) o null. */
function idComprobanteDe(valor: unknown): number | null {
  const id = Number(valor)
  return valor !== null && valor !== undefined && Number.isSafeInteger(id) && id > 0 ? id : null
}

function textoONulo(valor: unknown): string | null {
  const texto = String(valor ?? '').trim()
  return texto || null
}

function aEvento(evento: EventoConsultadoAPI): EventoPedido {
  return {
    id: aNumero(evento.Id),
    fechaHora: String(evento.FechaHora ?? ''),
    idUsuario: evento.IdUsuario == null ? null : aNumero(evento.IdUsuario),
    usuario: String(evento.UsuarioNombre ?? 'Sistema'),
    perfil: String(evento.Perfil ?? ''),
    accion: String(evento.Accion ?? ''),
    estadoAnterior: evento.EstadoAnterior == null ? null : aNumero(evento.EstadoAnterior),
    estadoResultante: evento.EstadoResultante == null ? null : aNumero(evento.EstadoResultante),
    valorAnterior: evento.ValorAnterior ?? null,
    valorNuevo: evento.ValorNuevo ?? null,
    motivo: evento.Motivo ?? null,
    origen: String(evento.Origen ?? 'web'),
  }
}

const rutaPedido = (id: number) => `/api/pedidos/${encodeURIComponent(id)}`

async function consultarPedido(id: number): Promise<PedidoConsultadoAPI> {
  const datos = await solicitar(rutaPedido(id), 'consultar el pedido')
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw new ErrorPedidos('api', 'La respuesta de la API no trae un pedido válido.')
  }
  return datos as PedidoConsultadoAPI
}

function rechazo(mensaje: string): ErrorPedidos {
  return new ErrorPedidos('datos_invalidos', mensaje, mensaje)
}

export async function registrarPedido(datos: DatosRegistroPedido): Promise<RespuestaRegistroPedido> {
  const creado = (await solicitar('/api/pedidos', 'registrar el pedido', {
    metodo: 'POST',
    cuerpo: aPedidoAPI(datos),
  })) as { Id?: number } | null

  if (creado?.Id === undefined || creado.Id === null) {
    throw new ErrorPedidos('api', 'La respuesta de la API no trae el Id del pedido.')
  }

  return { folio: `#${creado.Id}` }
}

/** Modalidad de un pedido tal como llegó de la API (columna Modalidad; si no la trae, IdSucursal y Observaciones). */
function modalidadDeConsultado(pedido: PedidoConsultadoAPI) {
  return modalidadDePedido(
    aNumero(pedido.IdSucursal),
    leerObservaciones(pedido.Observaciones ?? null).modalidad,
    modalidadDeApi(pedido.Modalidad),
  )
}

/**
 * Cancela un pedido Creado o Surtido (CU-07): lo vuelve a mandar tal como está, con Estatus 5 y el
 * motivo en MotivoCancelacion (obligatorio; va a la bitácora del pedido). Primero lo consulta, para
 * reenviar sus datos actuales sin tocarlos y para no cancelar uno que ya cambió de estado.
 *
 *   GET /api/pedidos/:id                → el pedido actual
 *   PUT /api/pedidos/:id                → el mismo pedido con Estatus 5 y MotivoCancelacion
 *
 * Si ya no se puede cancelar, lanza ErrorPedidos "datos_invalidos" con el mensaje para la vista.
 */
export async function cancelarPedido(id: number, motivo: string): Promise<void> {
  const actual = await consultarPedido(id)

  const estatus = aNumero(actual.Estatus)
  if (!sePuedeCancelar(estatus)) {
    throw rechazo(`El pedido no puede cancelarse porque se encuentra ${estadoDePedido(estatus).etiqueta}.`)
  }

  await solicitar(rutaPedido(id), 'cancelar el pedido', {
    metodo: 'PUT',
    cuerpo: cuerpoActualizacion(actual, {
      Estatus: ESTATUS.cancelado,
      motivo: { campo: CAMPO_MOTIVO_CANCELACION, texto: motivo },
    }),
  })
}

/** Resultado de iniciar el reparto de varios pedidos. */
export interface ResultadoInicioReparto {
  /** Folios que quedaron En reparto. */
  iniciados: number[]
  /** Folios que no se pudieron pasar (p. ej. la API los rechazó a medio camino). */
  fallidos: number[]
  /** De los fallidos, los que otro repartidor tomó entre la consulta y el cambio (409 de la API). */
  tomados: number[]
}

/** Mensaje de A2 cuando otro repartidor ya tomó uno o varios pedidos. */
export function mensajePedidosTomados(folios: number[]): string {
  const lista = folios.map((id) => `#${id}`)
  return lista.length === 1
    ? `El pedido ${lista[0]} ya fue tomado por otro repartidor.`
    : `Los pedidos ${lista.join(', ')} ya fueron tomados por otro repartidor.`
}

/**
 * Inicia el reparto de uno o varios pedidos (CU-10 pasos 4–6): Surtido → En reparto (Estatus 3).
 * Primero consulta todos; si alguno ya no está Surtido a domicilio (otro repartidor lo tomó o
 * cambió de estado), no manda ninguno y lanza ErrorPedidos "datos_invalidos" con los folios (A2).
 * Si todos siguen Surtidos, los manda uno por uno. Quién lo tomó queda en la bitácora del pedido.
 *
 *   GET /api/pedidos/:id   (cada uno)  → el pedido actual
 *   PUT /api/pedidos/:id   (cada uno)  → el mismo pedido con Estatus 3
 */
export async function iniciarReparto(ids: number[]): Promise<ResultadoInicioReparto> {
  // La API le responde 404 al repartidor por un pedido que ya es de otro repartidor (solo le deja
  // ver los disponibles y los suyos): eso también es "ya fue tomado" (PU-10-A).
  const consultas = await Promise.all(
    ids.map(async (id) => {
      try {
        return { id, pedido: await consultarPedido(id) }
      } catch (error) {
        if (error instanceof ErrorPedidos && error.motivo === 'no_encontrado') return { id, pedido: null }
        throw error
      }
    }),
  )

  const idSesion = obtenerIdUsuarioSesion()
  const tomados = consultas.filter(
    ({ pedido }) =>
      pedido === null ||
      !sePuedeIniciarReparto(aNumero(pedido.Estatus), modalidadDeConsultado(pedido)) ||
      // A6: asignado a otro repartidor.
      (pedido.IdRepartidor != null && aNumero(pedido.IdRepartidor) !== idSesion),
  )
  if (tomados.length > 0) {
    throw rechazo(mensajePedidosTomados(tomados.map(({ id }) => id)))
  }
  const actuales = consultas.map(({ pedido }) => pedido as PedidoConsultadoAPI)

  const resultado: ResultadoInicioReparto = { iniciados: [], fallidos: [], tomados: [] }
  for (const actual of actuales) {
    const id = aNumero(actual.Id)
    try {
      await solicitar(rutaPedido(id), 'iniciar el reparto', {
        metodo: 'PUT',
        cuerpo: cuerpoActualizacion(actual, { Estatus: ESTATUS.enReparto }),
      })
      resultado.iniciados.push(id)
    } catch (error) {
      // Sin sesión o sin conexión no tiene caso seguir con los demás.
      if (error instanceof ErrorPedidos && (error.motivo === 'sesion' || error.motivo === 'conexion')) {
        if (resultado.iniciados.length === 0) throw error
        resultado.fallidos.push(...actuales.slice(actuales.indexOf(actual)).map((pedido) => aNumero(pedido.Id)))
        return resultado
      }
      resultado.fallidos.push(id)
      // 409/404: otro repartidor lo tomó entre la consulta y el cambio.
      if (error instanceof ErrorPedidos && (error.estadoHttp === 409 || error.motivo === 'no_encontrado')) {
        resultado.tomados.push(id)
      }
    }
  }
  return resultado
}

/**
 * Registra una entrega no realizada (CU-10 A3): En reparto → Surtido, con el motivo. El pedido no
 * se cancela ni tiene un estado propio: regresa a Surtido para otro intento de reparto o para que
 * se cancele. El motivo queda en la bitácora y Reportes lo cuenta como entrega no realizada.
 *
 *   GET /api/pedidos/:id                → el pedido actual
 *   PUT /api/pedidos/:id                → el mismo pedido con Estatus 2 y MotivoEvento
 */
export async function registrarEntregaNoRealizada(id: number, motivo: string): Promise<void> {
  const actual = await consultarPedido(id)

  const estatus = aNumero(actual.Estatus)
  if (!sePuedeRegistrarResultadoEntrega(estatus)) {
    throw rechazo(`No se registró porque el pedido se encuentra ${estadoDePedido(estatus).etiqueta}.`)
  }

  await solicitar(rutaPedido(id), 'registrar la entrega no realizada', {
    metodo: 'PUT',
    cuerpo: cuerpoActualizacion(actual, {
      Estatus: ESTATUS.surtido,
      motivo: { campo: CAMPO_MOTIVO_ENTREGA_NO_REALIZADA, texto: motivo },
    }),
  })
}

/** Foto del comprobante lista para un <img>. */
export interface FotoComprobante {
  /** Dirección para el atributo src. */
  src: string
  /**
   * true si `src` es un blob: creado por la web; quien la usa debe liberarla con
   * URL.revokeObjectURL() al dejar de mostrarla.
   */
  esLocal: boolean
}

/**
 * Descarga la foto del comprobante de entrega de un pedido Entregado.
 *
 *   GET /api/archivos/:idComprobante   con el token (por eso no basta un <img src> directo)
 *
 * Si la API responde la imagen, se regresa como blob:. Si responde JSON con la dirección pública
 * de la foto ({ Url } o { url }), se usa esa dirección tal cual.
 */
export async function obtenerComprobante(idComprobante: number): Promise<FotoComprobante> {
  const token = obtenerToken()
  if (!token) throw new ErrorPedidos('sesion', 'La sesión no está activa. Inicia sesión nuevamente.')

  const controlador = new AbortController()
  const temporizador = setTimeout(() => controlador.abort(), LIMITE_ESPERA_ARCHIVO_MS)
  let respuesta: Response
  try {
    respuesta = await fetch(`${URL_API.replace(/\/$/, '')}/api/archivos/${idComprobante}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controlador.signal,
    })
  } catch {
    throw new ErrorPedidos('conexion', 'No se pudo conectar con el servidor para consultar el comprobante.')
  } finally {
    clearTimeout(temporizador)
  }

  const tipo = (respuesta.headers.get('Content-Type') ?? '').toLowerCase()
  const esJson = tipo.includes('application/json')

  if (!respuesta.ok) {
    const mensajeApi = esJson ? mensajeDeError(await respuesta.json().catch(() => null)) : ''
    if (respuesta.status === 401) throw new ErrorPedidos('sesion', mensajeApi || 'La sesión expiró.', mensajeApi)
    if (respuesta.status === 403) {
      throw new ErrorPedidos('sin_permiso', mensajeApi || 'No tiene permiso para ver el comprobante.', mensajeApi)
    }
    if (respuesta.status === 404) {
      throw new ErrorPedidos('no_encontrado', mensajeApi || 'No se encontró la foto del comprobante.', mensajeApi)
    }
    throw new ErrorPedidos('api', mensajeApi || 'No se pudo consultar el comprobante.', mensajeApi, respuesta.status)
  }

  if (esJson) {
    const datos: unknown = await respuesta.json().catch(() => null)
    const registro = datos && typeof datos === 'object' ? (datos as Record<string, unknown>) : {}
    const direccion = [registro.Url, registro.url, registro.URL].find((valor) => typeof valor === 'string' && valor.trim())
    if (typeof direccion === 'string') return { src: direccion.trim(), esLocal: false }
    throw new ErrorPedidos('api', 'La API no regresó la foto del comprobante.')
  }

  const foto = await respuesta.blob()
  if (foto.size === 0) throw new ErrorPedidos('api', 'La foto del comprobante está vacía.')
  return { src: URL.createObjectURL(foto), esLocal: true }
}

/**
 * Sube la foto del comprobante y regresa su IdComprobante. Si no se pudo subir, lanza
 * ErrorPedidos "comprobante" (o "sesion" / "sin_permiso") para que no se registre el pago.
 *
 *   POST /api/archivos   multipart/form-data, campo "archivo" (JPEG de hasta 2 MiB)
 */
async function subirComprobante(comprobante: File): Promise<number> {
  const NO_SE_REGISTRO = 'El pago no se registró; intente de nuevo o quite la foto.'

  let foto: File
  try {
    foto = comprobanteListo(comprobante) ? comprobante : await prepararComprobante(comprobante)
  } catch (error) {
    const mensaje = error instanceof ErrorComprobante ? error.message : 'No se pudo preparar la foto del comprobante.'
    throw new ErrorPedidos('comprobante', `${mensaje} ${NO_SE_REGISTRO}`)
  }

  const formulario = new FormData()
  formulario.append('archivo', foto, foto.name)

  let datos: unknown
  try {
    datos = await solicitar(
      '/api/archivos',
      'subir el comprobante',
      { metodo: 'POST', cuerpo: formulario },
      LIMITE_ESPERA_ARCHIVO_MS,
    )
  } catch (error) {
    if (error instanceof ErrorPedidos && (error.motivo === 'sesion' || error.motivo === 'sin_permiso')) throw error
    const causa =
      error instanceof ErrorPedidos && error.motivo === 'conexion'
        ? 'No se pudo subir el comprobante por falta de conexión.'
        : `No se pudo subir el comprobante${error instanceof ErrorPedidos && error.mensajeApi ? `: ${error.mensajeApi}` : '.'}`
    throw new ErrorPedidos('comprobante', `${causa} ${NO_SE_REGISTRO}`)
  }

  const idComprobante =
    datos && typeof datos === 'object' && 'IdComprobante' in datos ? Number(datos.IdComprobante) : Number.NaN
  if (!Number.isSafeInteger(idComprobante) || idComprobante <= 0) {
    throw new ErrorPedidos('comprobante', `La API no regresó el comprobante subido. ${NO_SE_REGISTRO}`)
  }
  return idComprobante
}

/**
 * Registra el pago de un pedido (CU-11) o la entrega con su cobro (CU-10). El pedido queda
 * Entregado.
 *
 *   GET  /api/pedidos/:id          → el pedido actual (se valida que se pueda cobrar)
 *   PUT  /api/pedidos/:id          → solo si cambiaron las observaciones; mismo Estatus
 *   POST /api/archivos             → solo si hay comprobante; regresa IdComprobante
 *   POST /api/pagos-pedidos-app    → registra el pago y deja el pedido Entregado
 *
 * También cierra un pedido ya Entregado que no tiene pago, si lo registra la asesora (CU-11; ver
 * esCierreDeEntregado()).
 *
 * Si la API rechaza el PUT de las observaciones o falla la subida de la foto, el pago no se
 * registra. Los errores salen como ErrorPedidos: "comprobante" si falló la foto y
 * "pago_registrado" si el pedido ya tenía pago (409 al registrarlo).
 */
export async function registrarPago(
  id: number,
  pago: PagoEntrega,
  notas: string | null = null,
  comprobante: File | null = null,
  idAsesor: number | null = null,
): Promise<void> {
  if (pago.tipo === TIPO_PAGO.pendiente) throw rechazo('Escriba cuánto se cobró antes de registrar el pago.')
  if (pago.tipo === TIPO_PAGO.mixto && !PAGO_MIXTO_DISPONIBLE) throw rechazo(MENSAJE_MIXTO_NO_DISPONIBLE)
  const referencia = pago.referencia.trim()
  if (referenciaObligatoria(pago.tarjeta) && referencia === '') throw rechazo(MENSAJE_REFERENCIA_OBLIGATORIA)

  const actual = await consultarPedido(id)
  const folio = `#${aNumero(actual.Id) || id}`
  const yaCerrado = () => {
    const mensaje = `El pedido ${folio} ya cuenta con cierre comercial.`
    return new ErrorPedidos('pago_registrado', mensaje, mensaje, 409)
  }

  const estatus = aNumero(actual.Estatus)
  const metodoPago = actual.MetodoPago === undefined || actual.MetodoPago === null ? null : aNumero(actual.MetodoPago)
  const cierre = { rol: obtenerRolUsuario(), metodoPago }
  if (!sePuedeRegistrarPago(estatus, modalidadDeConsultado(actual), cierre)) {
    if (estatus === ESTATUS.completado && !sinPagoRegistrado(metodoPago)) throw yaCerrado()
    throw rechazo(
      estatus === ESTATUS.surtido
        ? 'El pago no se registró porque el pedido es a domicilio y todavía no sale a reparto.'
        : `El pago no se registró porque el pedido se encuentra ${estadoDePedido(estatus).etiqueta}.`,
    )
  }

  // Los montos deben sumar el total que el pedido tiene ahora (pudo cambiar con la ventana abierta).
  const centavos = (valor: number) => Math.round(valor * 100)
  if (centavos(pago.efectivo) + centavos(pago.tarjeta) !== centavos(aNumero(actual.Total))) {
    throw rechazo('El total del pedido cambió; revise los montos y registre el pago de nuevo.')
  }

  if (notas !== null) {
    await solicitar(rutaPedido(id), 'guardar las observaciones', {
      metodo: 'PUT',
      cuerpo: cuerpoActualizacion(actual, {
        Observaciones: reemplazarNotas(actual.Observaciones ?? null, notas),
      }),
    })
  }

  const idComprobante = comprobante && COMPROBANTE_DISPONIBLE ? await subirComprobante(comprobante) : null

  const cuerpo: PagoPedidoAPI = {
    IdPedido: aNumero(actual.Id) || id,
    TipoPago: pago.tipo,
    MontoEfectivo: pago.tipo === TIPO_PAGO.tarjeta ? 0 : pago.efectivo,
    MontoTarjeta: pago.tipo === TIPO_PAGO.efectivo ? 0 : pago.tarjeta,
    FechaPago: fechaHoyEntero(),
    ...(idComprobante === null ? {} : { IdComprobante: idComprobante }),
    ...(referencia === '' ? {} : { ReferenciasPago: referencia }),
    ...(idAsesor === null ? {} : { IdAsesor: idAsesor }),
  }

  try {
    await solicitar('/api/pagos-pedidos-app', 'registrar el pago', { metodo: 'POST', cuerpo })
  } catch (error) {
    // 409: el pedido ya tenía pago (p. ej. se registró en otra sesión o en el sistema interno).
    if (error instanceof ErrorPedidos && error.estadoHttp === 409) throw yaCerrado()
    throw error
  }
}

export async function actualizarPedido(id: number, datos: DatosRegistroPedido): Promise<void> {
  const actual = await consultarPedido(id)

  const estatus = aNumero(actual.Estatus)
  if (!sePuedeEditar(estatus)) {
    throw rechazo(
      `El pedido cambió a ${estadoDePedido(estatus).etiqueta} mientras lo editaba; los cambios no se guardaron.`,
    )
  }

  await solicitar(rutaPedido(id), 'guardar los cambios del pedido', {
    metodo: 'PUT',
    cuerpo: cuerpoActualizacion(actual, {
      IdSucursal: idSucursalParaApi(datos.idSucursal),
      Modalidad: modalidadParaApi(datos.modalidad),
      TotalKG: datos.totalKg,
      Total: datos.total,
      Observaciones: conservarDatosApp(actual.Observaciones ?? null, armarObservaciones(datos)),
      lineas: datos.productos.map(aLineaPedidoAPI),
    }),
  })
}

export async function obtenerPedidos(
  opciones?: number | { idCliente?: number; incluirEventos?: boolean },
): Promise<Pedido[]> {
  const esCliente = obtenerRolUsuario() === 'cliente'
  const idCliente = typeof opciones === 'number' ? opciones : opciones?.idCliente
  const incluirEventos = typeof opciones === 'object' && opciones?.incluirEventos === true

  let ruta = '/api/pedidos'
  if (esCliente) {
    ruta = '/api/pedidos/mios'
  } else {
    const parametros = new URLSearchParams()
    if (idCliente !== undefined) parametros.set('idCliente', String(idCliente))
    if (incluirEventos) parametros.set('incluirEventos', 'true')
    const consulta = parametros.toString()
    if (consulta) ruta = `/api/pedidos?${consulta}`
  }

  const datos = await solicitar(ruta, 'consultar los pedidos')
  if (!Array.isArray(datos)) {
    throw new ErrorPedidos('api', 'La respuesta de la API no trae una lista de pedidos válida.')
  }
  return (datos as PedidoConsultadoAPI[]).map(aPedido)
}

export async function obtenerPedidoPorId(id: number): Promise<Pedido> {
  return aPedido(await consultarPedido(id))
}

/** Personal que se puede asignar a un pedido (A6). */
export interface PersonalAsignable {
  id: number
  nombre: string
}

/**
 * Asesores de ventas y repartidores activos.
 *
 *   GET /api/usuarios/asignables   → { asesores, repartidores }
 */
export async function obtenerPersonalAsignable(): Promise<{
  asesores: PersonalAsignable[]
  repartidores: PersonalAsignable[]
}> {
  const datos = (await solicitar('/api/usuarios/asignables', 'consultar el personal')) as {
    asesores?: { Id: number; Nombre: string | null }[]
    repartidores?: { Id: number; Nombre: string | null }[]
  } | null
  const convertir = (lista?: { Id: number; Nombre: string | null }[]) =>
    (lista ?? []).map((u) => ({ id: aNumero(u.Id), nombre: textoONulo(u.Nombre) ?? `Usuario #${u.Id}` }))
  return { asesores: convertir(datos?.asesores), repartidores: convertir(datos?.repartidores) }
}

/**
 * Asigna el asesor de ventas y/o el repartidor de un pedido (A6). Se puede asignar uno, ambos o
 * ninguno (null quita la asignación). Solo mientras el pedido está Pendiente o Surtido.
 *
 *   GET /api/pedidos/:id   → el pedido actual
 *   PUT /api/pedidos/:id   → el mismo pedido con IdAsesor e IdRepartidor
 */
export async function asignarPedido(
  id: number,
  asignacion: { idAsesor: number | null; idRepartidor: number | null },
): Promise<void> {
  const actual = await consultarPedido(id)
  await solicitar(rutaPedido(id), 'guardar la asignación', {
    metodo: 'PUT',
    cuerpo: cuerpoActualizacion(actual, { IdAsesor: asignacion.idAsesor, IdRepartidor: asignacion.idRepartidor }),
  })
}
