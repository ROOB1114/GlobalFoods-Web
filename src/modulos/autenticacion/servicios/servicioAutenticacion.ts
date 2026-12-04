import type { ItemNavegacion } from '@/componentes/BarraLateralVue.vue'

const URL_API = import.meta.env.VITE_API_URL || 'http://localhost:3000'

export interface RespuestaInicioSesion {
  tokenType: string
  accessToken: string
  expiresIn: number
  nombre: string
  tipoUsuario: string // <-- Agregado para recibir el rol
}

export async function iniciarSesionUsuario(
  usuario: string,
  contrasena: string,
): Promise<RespuestaInicioSesion> {
  let respuestaHttp: Response

  try {
    respuestaHttp = await fetch(`${URL_API.replace(/\/$/, '')}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ usuario, contrasena }),
    })
  } catch {
    throw new Error('No se pudo conectar con el servidor. Verifica que la API esté activa.')
  }

  const datosRespuesta = await respuestaHttp.json().catch(() => ({})) as Partial<RespuestaInicioSesion> & {
    error?: string
  }

  if (!respuestaHttp.ok) {
    throw new Error(datosRespuesta.error || 'No se pudo iniciar sesión.')
  }

  if (typeof datosRespuesta.accessToken !== 'string' || !datosRespuesta.accessToken) {
    throw new Error('La respuesta de la API no contiene un token válido.')
  }

  if (typeof datosRespuesta.nombre !== 'string' || !datosRespuesta.nombre) {
    throw new Error('La respuesta de la API no contiene el nombre del usuario.')
  }

  // Validamos que el backend nos envíe el rol
  if (typeof datosRespuesta.tipoUsuario !== 'string' || !datosRespuesta.tipoUsuario) {
    throw new Error('La respuesta de la API no contiene el tipo de usuario (rol).')
  }

  return datosRespuesta as RespuestaInicioSesion
}

// Actualizamos la función para recibir y guardar el rol
export function guardarToken(tokenAcceso: string, nombreUsuario: string, tipoUsuario: string): void {
  localStorage.setItem('token', tokenAcceso)
  localStorage.setItem('nombreUsuario', nombreUsuario)
  localStorage.setItem('rolUsuario', tipoUsuario)
}

export function obtenerToken(): string | null {
  return localStorage.getItem('token')
}

export function obtenerNombreUsuario(): string | null {
  return localStorage.getItem('nombreUsuario')
}

// <-- NUEVAS FUNCIONES PARA LOS ROLES Y EL MENÚ -->

/**
 * Nombres con los que se dieron de alta las cuentas del asesor de ventas. "Empleado" y "Vendedor"
 * se crearon por error; son el mismo perfil que "AsesorVentas" (Tabla 2 del documento).
 */
const ALIAS_ASESOR_VENTAS = ['asesorventas', 'asesor_ventas', 'asesordeventas', 'empleado', 'vendedor', 'ventas']

/**
 * Normaliza un tipo de usuario como lo manda la API: sin mayúsculas, acentos ni espacios, y con los
 * alias del asesor de ventas unificados en 'asesorventas'. Un texto vacío regresa '' (un rol
 * desconocido no recibe ningún permiso; nunca se asume administrador).
 */
export function normalizarRol(tipoUsuario: string | null | undefined): string {
  const rol = (tipoUsuario ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
  if (ALIAS_ASESOR_VENTAS.includes(rol)) return 'asesorventas'
  if (rol === 'reporte') return 'reportes'
  return rol
}

/** Nombre del perfil para mostrar en pantalla. */
export function etiquetaRol(tipoUsuario: string | null | undefined): string {
  const etiquetas: Record<string, string> = {
    administrador: 'Administrador',
    asesorventas: 'Asesor Ventas',
    repartidor: 'Repartidor',
    reportes: 'Reportes',
    almacen: 'Almacén',
    cliente: 'Cliente',
  }
  const rol = normalizarRol(tipoUsuario)
  return etiquetas[rol] ?? (tipoUsuario || 'Sin perfil')
}

/** Rol de la sesión ya normalizado (ver normalizarRol). */
export function obtenerRolUsuario(): string {
  return normalizarRol(localStorage.getItem('rolUsuario'))
}

/** Roles que la web conoce (ya normalizados por obtenerRolUsuario()). */
const ROLES_CONOCIDOS = ['administrador', 'asesorventas', 'repartidor', 'cliente', 'reportes']

/** false si la API mandó un tipo de usuario que la web no reconoce: ese solo ve Inicio. */
export function esRolReconocido(): boolean {
  return ROLES_CONOCIDOS.includes(obtenerRolUsuario())
}

export function esRolReportes(): boolean {
  return obtenerRolUsuario() === 'reportes'
}

/** Solo el administrador da de alta y edita cuentas del personal (pantalla Usuarios). */
export function esRolAdministrador(): boolean {
  return obtenerRolUsuario() === 'administrador'
}

/** Repartidor (CU-10): solo ve la pantalla de Reparto. */
export function esRolRepartidor(): boolean {
  return obtenerRolUsuario() === 'repartidor'
}

export function obtenerIdUsuarioSesion(): number | null {
  const token = obtenerToken()
  if (!token) return null
  try {
    const partePayload = token.split('.')[1]
    if (!partePayload) return null
    const base64 = partePayload.replace(/-/g, '+').replace(/_/g, '/')
    const relleno = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    const payload = JSON.parse(atob(relleno)) as { userId?: number; sub?: string }
    const id = Number(payload.userId ?? payload.sub)
    return Number.isSafeInteger(id) && id > 0 ? id : null
  } catch {
    return null
  }
}

export function obtenerMenuNavegacion(): ItemNavegacion[] {
  const rol = obtenerRolUsuario()

  const menuCompleto: ItemNavegacion[] = [
    { etiqueta: 'Inicio', icono: 'inicio', ruta: '/panel' },
    { etiqueta: 'Pedidos', icono: 'pedidos', ruta: '/pedidos' },
    { etiqueta: 'Clientes', icono: 'clientes', ruta: '/clientes' },
    { etiqueta: 'Reportes', icono: 'reportes', ruta: '/reportes' },
    { etiqueta: 'Usuarios', icono: 'usuario', ruta: '/usuarios' }
  ]

  if (rol === 'repartidor') {
    return [{ etiqueta: 'Reparto', icono: 'camion', ruta: '/reparto' }]
  }

  if (rol === 'administrador') {
    // TODO (perfiles): el administrador conserva Reparto mientras se prueba; según la Tabla 2 es del
    // perfil repartidor (ver permisosPedidos.ts).
    const [inicio, pedidos, ...resto] = menuCompleto
    return [inicio!, pedidos!, { etiqueta: 'Reparto', icono: 'camion', ruta: '/reparto' }, ...resto]
  }

  if (rol === 'cliente') {
    return menuCompleto.filter(item => ['Inicio', 'Pedidos'].includes(item.etiqueta))
  }

  if (rol === 'asesorventas') {
    return menuCompleto.filter(item => ['Inicio', 'Pedidos', 'Clientes', 'Reportes'].includes(item.etiqueta))
  }

  if (rol === 'reportes') {
    return menuCompleto.filter(item => ['Reportes'].includes(item.etiqueta))
  }

  // Rol que la web no reconoce: solo Inicio, nada del administrador.
  return menuCompleto.filter(item => item.etiqueta === 'Inicio')
}

export function cerrarSesion(): void {
  localStorage.removeItem('token')
  localStorage.removeItem('nombreUsuario')
  localStorage.removeItem('rolUsuario') // Limpiamos el rol al salir
}

export function haySesion(): boolean {
  return !!obtenerToken()
}
