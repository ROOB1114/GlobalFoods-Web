import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

// Utilidades comunes de las pruebas: sesión de prueba, enrutador en memoria y búsqueda de botones.

/** Token con la forma de un JWT (solo importa el payload con userId; la web no valida la firma). */
export function tokenDePrueba(idUsuario: number): string {
  const base64Url = (texto: string) => btoa(texto).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${base64Url('{"alg":"HS256","typ":"JWT"}')}.${base64Url(JSON.stringify({ userId: idUsuario }))}.firma-de-prueba`
}

/** Deja una sesión iniciada como lo hace guardarToken() después del login. */
export function iniciarSesionDePrueba(rol: string, idUsuario = 1, nombre = 'Usuario de Prueba'): void {
  localStorage.setItem('token', tokenDePrueba(idUsuario))
  localStorage.setItem('nombreUsuario', nombre)
  localStorage.setItem('rolUsuario', rol)
}

/** Enrutador en memoria con las rutas que usan las pantallas probadas (sin cargar sus vistas). */
export async function crearEnrutadorDePrueba(rutaInicial: string): Promise<Router> {
  const vacia = { render: () => null }
  const enrutador = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/inicio-sesion', name: 'inicio-sesion', component: vacia },
      { path: '/panel', name: 'panel', component: vacia },
      { path: '/clientes', name: 'clientes', component: vacia },
      { path: '/detalle-cliente-vista/:id', name: 'detalle-cliente', component: vacia },
    ],
  })
  enrutador.push(rutaInicial)
  await enrutador.isReady()
  return enrutador
}

/** Botón cuyo texto visible es exactamente `texto` (dentro de `contenedor`). */
export function botonConTexto(contenedor: Pick<VueWrapper, 'findAll'>, texto: string) {
  const boton = contenedor.findAll('button').find((elemento) => elemento.text().trim() === texto)
  if (!boton) throw new Error(`No se encontró el botón "${texto}".`)
  return boton
}

/** Espera a que terminen las promesas pendientes y Vue actualice la pantalla. */
export async function esperarPantalla(): Promise<void> {
  await flushPromises()
  await flushPromises()
}
