import { vi } from 'vitest'

// API simulada para las pruebas unitarias: reemplaza fetch y responde según la ruta, sin
// conectarse al servidor real. Guarda cada petición para revisar qué envió la web.

export interface PeticionRegistrada {
  metodo: string
  /** Ruta con su consulta, p. ej. "/api/pedidos?idCliente=7". */
  ruta: string
  cuerpo: unknown
  encabezados: Record<string, string>
}

export interface RespuestaSimulada {
  estado?: number
  cuerpo?: unknown
}

type DefinicionRuta = RespuestaSimulada | ((peticion: PeticionRegistrada) => RespuestaSimulada)

/**
 * `rutas` se indexa como "MÉTODO /ruta" (p. ej. "GET /api/clientes"). Primero se busca la ruta
 * con su consulta ("GET /api/pedidos?idCliente=7") y luego sin ella.
 * Una ruta que no esté definida responde 404, para que la prueba falle si la web llama a algo
 * que no se esperaba.
 */
export function simularApi(rutas: Record<string, DefinicionRuta>) {
  const peticiones: PeticionRegistrada[] = []

  const fetchSimulado = vi.fn(async (direccion: string | URL, opciones: RequestInit = {}) => {
    const url = new URL(String(direccion))
    const metodo = (opciones.method ?? 'GET').toUpperCase()
    const cuerpo = typeof opciones.body === 'string' ? JSON.parse(opciones.body) : undefined
    const peticion: PeticionRegistrada = {
      metodo,
      ruta: url.pathname + url.search,
      cuerpo,
      encabezados: { ...((opciones.headers ?? {}) as Record<string, string>) },
    }
    peticiones.push(peticion)

    const definicion = rutas[`${metodo} ${url.pathname}${url.search}`] ?? rutas[`${metodo} ${url.pathname}`]
    if (!definicion) {
      return new Response(JSON.stringify({ error: `Ruta no simulada: ${metodo} ${peticion.ruta}` }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const { estado = 200, cuerpo: respuesta = {} } =
      typeof definicion === 'function' ? definicion(peticion) : definicion
    return new Response(JSON.stringify(respuesta), {
      status: estado,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  vi.stubGlobal('fetch', fetchSimulado)

  /** Peticiones con ese método (y, si se indica, cuya ruta empiece con `prefijo`). */
  function enviadas(metodo: string, prefijo = ''): PeticionRegistrada[] {
    return peticiones.filter((peticion) => peticion.metodo === metodo && peticion.ruta.startsWith(prefijo))
  }

  return { peticiones, enviadas, fetchSimulado }
}
