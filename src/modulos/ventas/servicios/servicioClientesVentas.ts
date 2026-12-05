import { obtenerToken } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import type { Cliente, SucursalCliente } from '@/modulos/ventas/interfaces/cliente'

const URL_API = import.meta.env.VITE_API_URL || 'http://localhost:3000'

const ESTATUS_ACTIVO = 1

/** Cliente tal como llega de GET /api/clientes/activos. */
interface ClienteActivoAPI {
  Id: number
  Nombre: string
  /** Todavía no lo manda la API; se pidió al backend que lo agregue. */
  Telefono?: string | null
}

/** Sucursal tal como llega de GET /api/sucursales-clientes?idCliente={id}. */
interface SucursalClienteAPI {
  Id: number
  IdCliente: number
  NombreSucursal: string
  Direccion: string | null
  Telefono: string | null
  Estatus: number
}

/**
 * Pide una lista a la API con el token de la sesión. Lanza error si no hay sesión, si no hay
 * conexión, si la API responde con error o si la respuesta no es una lista.
 * `descripcion` completa los mensajes: "los clientes", "las sucursales".
 * `encabezados` se envían junto con el token.
 */
async function consultarLista<T>(
  ruta: string,
  descripcion: string,
  encabezados: Record<string, string> = {},
): Promise<T[]> {
  const token = obtenerToken()
  if (!token) {
    throw new Error('La sesión no está activa. Inicia sesión nuevamente.')
  }

  let respuestaHttp: Response
  try {
    respuestaHttp = await fetch(`${URL_API.replace(/\/$/, '')}${ruta}`, {
      headers: { ...encabezados, Authorization: `Bearer ${token}` },
    })
  } catch {
    throw new Error(`No se pudo conectar con el servidor para consultar ${descripcion}.`)
  }

  const datosRespuesta = (await respuestaHttp.json().catch(() => null)) as T[] | { error?: string } | null

  if (!respuestaHttp.ok) {
    const mensaje = datosRespuesta && !Array.isArray(datosRespuesta) ? datosRespuesta.error : undefined
    throw new Error(mensaje || `No se pudo consultar ${descripcion}.`)
  }

  if (!Array.isArray(datosRespuesta)) {
    throw new Error(`La respuesta de la API no trae ${descripcion} en una lista válida.`)
  }

  return datosRespuesta
}

/** Texto recortado; null si viene vacío o no viene. */
const textoOpcional = (texto: string | null | undefined) => texto?.trim() || null

function aCliente(cliente: ClienteActivoAPI): Cliente {
  return {
    id: cliente.Id,
    nombre: cliente.Nombre.trim(),
    telefono: textoOpcional(cliente.Telefono),
  }
}

function aSucursal(sucursal: SucursalClienteAPI): SucursalCliente {
  return {
    id: sucursal.Id,
    nombre: sucursal.NombreSucursal.trim(),
    direccion: textoOpcional(sucursal.Direccion),
    telefono: textoOpcional(sucursal.Telefono),
  }
}

// Clientes activos en memoria mientras está abierta la pantalla que los usa (Nuevo pedido,
// Pedidos o el detalle de un pedido): la primera consulta los pide a la API y las siguientes
// los toman de aquí. Se guarda la promesa para que dos consultas seguidas compartan la misma
// petición. Cada vista la descarta al cerrarse.
let clientesEnMemoria: Promise<Cliente[]> | null = null

function clientesActivosEnMemoria(): Promise<Cliente[]> {
  if (!clientesEnMemoria) {
    const consulta = consultarLista<ClienteActivoAPI>('/api/clientes/activos', 'los clientes').then((lista) =>
      lista.map(aCliente),
    )
    // Si falla, se olvida para que el siguiente intento vuelva a consultar la API.
    consulta.catch(() => {
      if (clientesEnMemoria === consulta) clientesEnMemoria = null
    })
    clientesEnMemoria = consulta
  }
  return clientesEnMemoria
}

/** Cliente tal como llega de GET /api/clientes (activos e inactivos); aquí solo se leen estos campos. */
interface ClienteListaAPI {
  Id: number
  Nombre: string
  Estatus: number
}

/** Nombre de un cliente y si sigue activo, para mostrar pedidos ya registrados. */
export interface NombreCliente {
  nombre: string
  activo: boolean
}

/**
 * Nombres de todos los clientes, activos e inactivos, por Id. Para mostrar pedidos ya
 * registrados: un pedido conserva su cliente aunque después se haya dado de baja.
 *
 *   GET /api/clientes
 *   Authorization: Bearer <token>   (clientes:read: administrador, asesor de ventas y reportes)
 *   200 → [{ Id, Usuario, Nombre, Telefono, Estatus, UsuarioTelegram }]
 */
export async function obtenerNombresClientes(): Promise<Map<number, NombreCliente>> {
  const clientes = await consultarLista<ClienteListaAPI>('/api/clientes', 'los clientes')
  return new Map(
    clientes.map((cliente) => [cliente.Id, { nombre: cliente.Nombre.trim(), activo: cliente.Estatus === ESTATUS_ACTIVO }]),
  )
}

/** Descarta los clientes en memoria; la siguiente consulta los vuelve a pedir a la API. */
export function descartarClientesEnMemoria() {
  clientesEnMemoria = null
}

/**
 * Todos los clientes activos (de la memoria, si ya se pidieron). El buscador de Nuevo pedido
 * los muestra completos y los filtra en el navegador (ver usarBuscadorClientes).
 *
 *   GET /api/clientes/activos
 *   Authorization: Bearer <token>
 *   200 → [{ Id, Nombre }] (todos los activos)
 *   4xx/5xx → { error: string }
 */
export async function obtenerClientesActivos(): Promise<Cliente[]> {
  return (await clientesActivosEnMemoria()).map((cliente) => ({ ...cliente }))
}

/**
 * Sucursales de un cliente, tal como llegan de la API.
 *
 *   GET /api/sucursales-clientes?idCliente={id}
 *   Authorization: Bearer <token>
 *   X-Id-Cliente: {id}   (obligatorio; sin él la API responde 400)
 *   200 → [{ Id, IdCliente, NombreSucursal, Direccion, Telefono, Estatus }]
 *
 * Si la consulta falla lanza error (no devuelve una lista vacía), para no confundir un fallo
 * con un cliente sin sucursales.
 */
async function consultarSucursales(idCliente: number): Promise<SucursalClienteAPI[]> {
  const sucursales = await consultarLista<SucursalClienteAPI>(
    `/api/sucursales-clientes?idCliente=${encodeURIComponent(idCliente)}`,
    'las sucursales',
    { 'X-Id-Cliente': String(idCliente) },
  )
  // Se revisa también el cliente por si la API llegara a ignorar el filtro.
  return sucursales.filter((sucursal) => sucursal.IdCliente === idCliente)
}

const porNombre = (a: SucursalCliente, b: SucursalCliente) => a.nombre.localeCompare(b.nombre, 'es')

/** Sucursales activas (Estatus 1) de un cliente, ordenadas por nombre: entre ellas se elige al capturar. */
export async function obtenerSucursalesActivas(idCliente: number): Promise<SucursalCliente[]> {
  const sucursales = await consultarSucursales(idCliente)
  return sucursales
    .filter((sucursal) => sucursal.Estatus === ESTATUS_ACTIVO)
    .map(aSucursal)
    .sort(porNombre)
}

/**
 * Todas las sucursales de un cliente, activas e inactivas, ordenadas por nombre. Para mostrar
 * pedidos ya registrados, cuya sucursal pudo desactivarse después.
 */
export async function obtenerSucursalesCliente(idCliente: number): Promise<SucursalCliente[]> {
  const sucursales = await consultarSucursales(idCliente)
  return sucursales.map(aSucursal).sort(porNombre)
}

/** Cliente tal como llega de GET /api/clientes/:id; aquí solo se lee el usuario de Telegram. */
interface ClientePorIdAPI {
  UsuarioTelegram?: string | null
}

/**
 * Usuario de Telegram de un cliente, para el detalle de un pedido; null si no tiene.
 *
 *   GET /api/clientes/:id
 *   Authorization: Bearer <token>
 *   200 → { Id, Nombre, Telefono, UsuarioTelegram, ... }
 *
 * GET /api/clientes/activos solo trae Id y Nombre, así que se consulta el cliente por Id (igual
 * que el detalle de cliente). Esa respuesta puede traer también la contraseña: aquí solo se toma
 * UsuarioTelegram y lo demás se descarta. Si la API lo agrega a /activos, conviene leerlo de ahí.
 */
export async function obtenerUsuarioTelegramCliente(idCliente: number): Promise<string | null> {
  const token = obtenerToken()
  if (!token) {
    throw new Error('La sesión no está activa. Inicia sesión nuevamente.')
  }

  let respuestaHttp: Response
  try {
    respuestaHttp = await fetch(`${URL_API.replace(/\/$/, '')}/api/clientes/${encodeURIComponent(idCliente)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    throw new Error('No se pudo conectar con el servidor para consultar el cliente.')
  }

  if (!respuestaHttp.ok) {
    throw new Error('No se pudo consultar el cliente.')
  }

  const cliente = (await respuestaHttp.json().catch(() => null)) as ClientePorIdAPI | null
  return textoOpcional(cliente?.UsuarioTelegram)
}
