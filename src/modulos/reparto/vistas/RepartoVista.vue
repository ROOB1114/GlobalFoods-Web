<script setup lang="ts">
// Reparto (CU-10, RF-REP-01 y RF-REP-02), para el perfil repartidor. Pensada también para el
// navegador del teléfono. Como "Mis entregas" de la app móvil, arriba van dos pestañas con su
// número de pedidos (con el estilo de las pestañas de Reportes) y un buscador; la barra se
// queda fija al bajar por la lista.
// - Por tomar: pedidos Surtidos a domicilio. Se eligen uno o varios e "Iniciar reparto" los pasa a
//   En reparto (y se cambia a esa pestaña). Si otro repartidor ya tomó alguno, no se pasa ninguno
//   y se avisa (A2).
// - En reparto: los del repartidor de la sesión. "Entregar y cobrar" abre el cobro con el resumen
//   del pedido y lo deja Entregado (igual que "Registrar entrega" de la app móvil). "No se entregó"
//   pide el motivo y lo regresa a Surtido (A3); Reportes lo cuenta como entrega no realizada.
// - El buscador filtra las dos pestañas por folio, cliente, sucursal, dirección, teléfono o producto.
// La lista no muestra importes (RF-REP-01); el total solo aparece al cobrar. Se actualiza cada
// minuto, salvo mientras hay una ventana abierta o un cambio en camino.

import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import AvisoVue from '@/componentes/AvisoVue.vue'
import BotonVue from '@/componentes/BotonVue.vue'
import CampoTextoVue from '@/componentes/CampoTextoVue.vue'
import IconoVue from '@/componentes/IconoVue.vue'
import LayoutPanelVue from '@/componentes/LayoutPanelVue.vue'
import { obtenerMenuNavegacion, obtenerNombreUsuario } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import ModalEntregaNoRealizadaVue from '@/modulos/reparto/componentes/ModalEntregaNoRealizadaVue.vue'
import { MENSAJES_REPARTO, usarReparto, type PedidoReparto } from '@/modulos/reparto/controladores/usarReparto'
import ModalRegistrarPagoVue, { type ResumenCobro } from '@/modulos/ventas/componentes/ModalRegistrarPagoVue.vue'
import { formatearFecha, formatearKg, urlMapsDireccion } from '@/modulos/ventas/controladores/formatosPedido'
import type { PagoEntrega } from '@/modulos/ventas/controladores/pagoEntrega'
import { MENSAJE_SIN_PERMISO, perfilPuedeRepartir } from '@/modulos/ventas/controladores/permisosPedidos'
import { salirPorSesionVencida } from '@/modulos/ventas/controladores/sesionVencida'
import { usarActualizacionPeriodica } from '@/modulos/ventas/controladores/usarActualizacionPeriodica'
import {
  ErrorPedidos,
  iniciarReparto,
  mensajePedidosTomados,
  registrarEntregaNoRealizada,
  registrarPago,
} from '@/modulos/ventas/servicios/servicioPedidos'

const nombreUsuario = obtenerNombreUsuario() || 'Usuario'
const itemsNavegacion = obtenerMenuNavegacion()
const enrutador = useRouter()

const puedeRepartir = perfilPuedeRepartir()
const reparto = reactive(usarReparto({ alVencerSesion: () => salirPorSesionVencida(enrutador) }))

const MENSAJES = {
  sinConexion: 'El cambio no se guardó por falta de conexión. Intente nuevamente.',
  errorIniciar: 'No fue posible iniciar el reparto. Intente nuevamente.',
  errorEntrega: 'No fue posible registrar la entrega. Intente nuevamente.',
  errorNoEntrega: 'No fue posible registrar la entrega no realizada. Intente nuevamente.',
  iniciados: (folios: number[]) =>
    folios.length === 1
      ? `Pedido #${folios[0]} en reparto.`
      : `${folios.length} pedidos en reparto: ${folios.map((id) => `#${id}`).join(', ')}.`,
  fallidos: (folios: number[], tomados: number[]) => {
    const otros = folios.filter((id) => !tomados.includes(id))
    return [
      tomados.length > 0 ? mensajePedidosTomados(tomados) : '',
      otros.length > 0 ? `No se pudo iniciar el reparto de ${otros.map((id) => `#${id}`).join(', ')}. Intente nuevamente.` : '',
    ]
      .filter(Boolean)
      .join(' ')
  },
  entregado: (folio: string) => `Entrega registrada. El pedido ${folio} quedó Entregado.`,
  noEntregado: (folio: string) => `Entrega no realizada registrada. El pedido ${folio} regresó a Surtido.`,
}

const mensajeAviso = ref('')
const varianteAviso = ref<'error' | 'exito'>('error')

async function avisar(texto: string, variante: 'error' | 'exito') {
  mensajeAviso.value = ''
  await nextTick()
  varianteAviso.value = variante
  mensajeAviso.value = texto
}

onMounted(() => {
  if (puedeRepartir) reparto.cargar()
})

// --- Pestañas (como "Mis entregas" de la app móvil) ---

type Pestana = 'porTomar' | 'enReparto'

const PESTANAS: { clave: Pestana; titulo: string }[] = [
  { clave: 'porTomar', titulo: 'Por tomar' },
  { clave: 'enReparto', titulo: 'En reparto' },
]

const pestana = ref<Pestana>('porTomar')
/** Hasta que el repartidor elige una, se abre En reparto si ya trae pedidos tomados. */
let pestanaElegida = false

watch(
  () => reparto.cargando,
  (cargando) => {
    if (cargando || pestanaElegida || reparto.errorCarga) return
    pestanaElegida = true
    if (reparto.enReparto.length > 0) pestana.value = 'enReparto'
  },
)

function elegirPestana(clave: Pestana) {
  pestanaElegida = true
  pestana.value = clave
}

/** Flechas izquierda/derecha (y Inicio/Fin) cambian de pestaña, como en un tablist. */
async function alTeclearPestana(evento: KeyboardEvent) {
  const indice = PESTANAS.findIndex(({ clave }) => clave === pestana.value)
  const destino =
    evento.key === 'ArrowRight' ? (indice + 1) % PESTANAS.length
    : evento.key === 'ArrowLeft' ? (indice - 1 + PESTANAS.length) % PESTANAS.length
    : evento.key === 'Home' ? 0
    : evento.key === 'End' ? PESTANAS.length - 1
    : -1
  const siguiente = PESTANAS[destino]
  if (!siguiente) return
  evento.preventDefault()
  elegirPestana(siguiente.clave)
  await nextTick()
  document.getElementById(idPestana(siguiente.clave))?.focus()
}

const idPestana = (clave: Pestana) => `reparto-pestana-${clave}`
const idPanel = (clave: Pestana) => `reparto-panel-${clave}`

/** Número de cada pestaña; con búsqueda, cuántos coinciden. */
const totales = computed<Record<Pestana, number>>(() => ({
  porTomar: reparto.listosVisibles.length,
  enReparto: reparto.enRepartoVisibles.length,
}))

const hayBusqueda = computed(() => reparto.busqueda.trim() !== '')

function limpiarBusqueda() {
  reparto.busqueda = ''
  document.getElementById(ID_BUSCADOR)?.focus()
}

const ID_BUSCADOR = 'reparto-buscar'

// --- Iniciar reparto (pasos 4–6) ---

const iniciando = ref(false)
const totalSeleccionados = computed(() => reparto.seleccionados.size)

async function alIniciarReparto() {
  const ids = [...reparto.seleccionados]
  if (ids.length === 0 || iniciando.value) return
  iniciando.value = true
  try {
    const resultado = await iniciarReparto(ids)
    reparto.limpiarSeleccion()
    if (resultado.fallidos.length > 0) {
      avisar(
        resultado.iniciados.length > 0
          ? `${MENSAJES.iniciados(resultado.iniciados)} ${MENSAJES.fallidos(resultado.fallidos, resultado.tomados)}`
          : MENSAJES.fallidos(resultado.fallidos, resultado.tomados),
        'error',
      )
    } else {
      avisar(MENSAJES.iniciados(resultado.iniciados), 'exito')
    }
    // Lo que acaba de tomar se ve en En reparto, listo para entregar y cobrar.
    if (resultado.iniciados.length > 0) elegirPestana('enReparto')
  } catch (error) {
    await alFallarCambio(error, MENSAJES.errorIniciar)
    // A2: el flujo regresa al paso 2 con la lista actualizada.
    if (error instanceof ErrorPedidos && error.motivo === 'datos_invalidos') reparto.limpiarSeleccion()
  } finally {
    iniciando.value = false
    await reparto.cargar({ silencioso: true })
  }
}

// --- Registrar entrega (pasos 7–10) y entrega no realizada (A3) ---

const pedidoEnVentana = ref<PedidoReparto | null>(null)
const mostrarEntrega = ref(false)
const mostrarNoEntrega = ref(false)
const enviando = ref(false)

const folioEnVentana = computed(() => (pedidoEnVentana.value ? `#${pedidoEnVentana.value.id}` : ''))

/** Lo que se ve arriba del cobro: cliente, sucursal y productos con sus kg. */
const resumenEnVentana = computed<ResumenCobro | null>(() => {
  const pedido = pedidoEnVentana.value
  if (!pedido) return null
  return {
    cliente: pedido.cliente,
    sucursal: pedido.sucursal,
    productos: pedido.lineas.map((linea) => ({ nombre: nombreProducto(linea), cantidadKg: linea.cantidadKg })),
    totalKg: pedido.totalKg,
  }
})

function abrirEntrega(pedido: PedidoReparto) {
  pedidoEnVentana.value = pedido
  mostrarEntrega.value = true
}

function abrirNoEntrega(pedido: PedidoReparto) {
  pedidoEnVentana.value = pedido
  mostrarNoEntrega.value = true
}

function cerrarVentanas() {
  mostrarEntrega.value = false
  mostrarNoEntrega.value = false
}

/**
 * Errores comunes. Con 400/409 (o si la consulta previa ya no lo permite, p. ej. otro repartidor
 * lo tomó) se cierra la ventana, se muestra el mensaje y se recarga. Sin conexión, la ventana se
 * queda abierta para reintentar (RF-REP-02).
 */
async function alFallarCambio(error: unknown, mensajeError: string) {
  const errorPedidos = error instanceof ErrorPedidos ? error : null
  if (errorPedidos?.motivo === 'sesion') {
    salirPorSesionVencida(enrutador)
    return
  }
  if (errorPedidos?.motivo === 'conexion') {
    avisar(MENSAJES.sinConexion, 'error')
    return
  }
  // Falló la foto del comprobante: el pago no se registró; la ventana sigue abierta para reintentar.
  if (errorPedidos?.motivo === 'comprobante') {
    avisar(errorPedidos.message, 'error')
    return
  }
  if (errorPedidos?.motivo === 'sin_permiso') {
    cerrarVentanas()
    avisar(errorPedidos.mensajeApi || MENSAJE_SIN_PERMISO, 'error')
    return
  }
  // 'pago_registrado': 409 al registrar el pago (el pedido ya tenía pago); se trata igual.
  if (errorPedidos?.motivo === 'datos_invalidos' || errorPedidos?.motivo === 'pago_registrado') {
    cerrarVentanas()
    avisar(errorPedidos.mensajeApi || mensajeError, 'error')
    await reparto.cargar({ silencioso: true })
    return
  }
  avisar(mensajeError, 'error')
}

async function alConfirmarEntrega(
  pago: PagoEntrega,
  notas: string | null,
  comprobante: File | null,
  idAsesor: number | null,
) {
  const pedido = pedidoEnVentana.value
  if (!pedido) return
  enviando.value = true
  try {
    await registrarPago(pedido.id, pago, notas, comprobante, idAsesor)
    mostrarEntrega.value = false
    avisar(MENSAJES.entregado(`#${pedido.id}`), 'exito')
    await reparto.cargar({ silencioso: true })
  } catch (error) {
    await alFallarCambio(error, MENSAJES.errorEntrega)
  } finally {
    enviando.value = false
  }
}

async function alConfirmarNoEntrega(motivo: string) {
  const pedido = pedidoEnVentana.value
  if (!pedido) return
  enviando.value = true
  try {
    await registrarEntregaNoRealizada(pedido.id, motivo)
    mostrarNoEntrega.value = false
    avisar(MENSAJES.noEntregado(`#${pedido.id}`), 'exito')
    await reparto.cargar({ silencioso: true })
  } catch (error) {
    await alFallarCambio(error, MENSAJES.errorNoEntrega)
  } finally {
    enviando.value = false
  }
}

usarActualizacionPeriodica(() => {
  const ocupado = iniciando.value || enviando.value || mostrarEntrega.value || mostrarNoEntrega.value
  if (puedeRepartir && !ocupado) reparto.cargar({ silencioso: true })
})

function nombreProducto(linea: PedidoReparto['lineas'][number]): string {
  return linea.talla || `Producto ${linea.codigoProducto ?? ''}`.trim()
}

function textoProducto(linea: PedidoReparto['lineas'][number]): string {
  return `${nombreProducto(linea)} ${formatearKg(linea.cantidadKg)}`
}
</script>

<template>
  <LayoutPanelVue
    titulo="Sistema de Venta a Menudeo"
    :usuario="nombreUsuario"
    :items-navegacion="itemsNavegacion"
    item-activo="Reparto"
  >
    <div class="reparto">
      <div>
        <h1 class="reparto__titulo">Reparto</h1>
        <p class="reparto__subtitulo">Toma los pedidos surtidos a domicilio y registra cómo salió cada entrega.</p>
        <p v-if="reparto.horaActualizacion" class="reparto__actualizado">
          Actualizado a las {{ reparto.horaActualizacion }} · se actualiza cada minuto
        </p>
      </div>

      <p v-if="!puedeRepartir" class="reparto__error" role="alert">{{ MENSAJE_SIN_PERMISO }}</p>

      <p v-else-if="reparto.cargando" class="reparto__mensaje" role="status">{{ MENSAJES_REPARTO.cargando }}</p>

      <div v-else-if="reparto.errorCarga" class="reparto__mensaje">
        <p class="reparto__error" role="alert">{{ reparto.mensajeError || MENSAJES_REPARTO.errorCarga }}</p>
        <div class="reparto__reintentar">
          <BotonVue variante="secundario" compacto @click="reparto.cargar()">Reintentar</BotonVue>
        </div>
      </div>

      <template v-else>
        <!-- Barra fija: pestañas con su número de pedidos y buscador -->
        <div class="barra">
          <div class="pestanas" role="tablist" aria-label="Pedidos de reparto">
            <button
              v-for="opcion in PESTANAS"
              :id="idPestana(opcion.clave)"
              :key="opcion.clave"
              type="button"
              role="tab"
              class="pestanas__boton"
              :class="{ 'pestanas__boton--activa': pestana === opcion.clave }"
              :aria-selected="pestana === opcion.clave"
              :aria-controls="idPanel(opcion.clave)"
              :tabindex="pestana === opcion.clave ? 0 : -1"
              @click="elegirPestana(opcion.clave)"
              @keydown="alTeclearPestana"
            >
              {{ opcion.titulo }}
              <span v-if="totales[opcion.clave] > 0" class="pestanas__insignia">{{ totales[opcion.clave] }}</span>
            </button>
          </div>

          <div class="barra__fila">
            <div class="barra__buscador">
              <CampoTextoVue
                :id="ID_BUSCADOR"
                v-model="reparto.busqueda"
                etiqueta="Buscar pedido"
                marcador="Folio, cliente, dirección o producto"
                icono="lupa"
                tipo="search"
                compacto
                autocomplete="off"
                enterkeyhint="search"
              />
            </div>

            <div v-if="pestana === 'porTomar' && reparto.listos.length > 0" class="barra__accion">
              <BotonVue
                variante="exito"
                compacto
                :deshabilitado="totalSeleccionados === 0"
                :cargando="iniciando"
                @click="alIniciarReparto"
              >
                <IconoVue nombre="camion" :tamano="16" />
                Iniciar reparto{{ totalSeleccionados > 0 ? ` (${totalSeleccionados})` : '' }}
              </BotonVue>
            </div>
          </div>

          <p v-if="pestana === 'porTomar' && reparto.seleccionadosOcultos > 0" class="barra__nota" role="status">
            {{
              reparto.seleccionadosOcultos === 1
                ? 'Incluye 1 pedido elegido que no coincide con la búsqueda.'
                : `Incluye ${reparto.seleccionadosOcultos} pedidos elegidos que no coinciden con la búsqueda.`
            }}
          </p>
        </div>

        <!-- Pasos 2–6: por tomar (Surtidos a domicilio) -->
        <section
          v-if="pestana === 'porTomar'"
          :id="idPanel('porTomar')"
          class="panel"
          role="tabpanel"
          :aria-labelledby="idPestana('porTomar')"
        >
          <p v-if="reparto.listos.length === 0" class="reparto__vacio">{{ MENSAJES_REPARTO.sinListos }}</p>

          <div v-else-if="reparto.listosVisibles.length === 0" class="reparto__vacio">
            <p>{{ MENSAJES_REPARTO.sinCoincidencias(reparto.busqueda) }}</p>
            <button type="button" class="reparto__limpiar" @click="limpiarBusqueda">Limpiar búsqueda</button>
          </div>

          <ul v-else class="pedidos" aria-label="Pedidos por tomar">
            <li v-for="pedido in reparto.listosVisibles" :key="pedido.id">
              <label class="pedido pedido--elegible" :class="{ 'pedido--elegido': reparto.seleccionados.has(pedido.id) }">
                <input
                  class="pedido__casilla"
                  type="checkbox"
                  :checked="reparto.seleccionados.has(pedido.id)"
                  :disabled="iniciando"
                  :aria-label="`Elegir el pedido #${pedido.id} de ${pedido.cliente}`"
                  @change="reparto.alternarSeleccion(pedido.id)"
                />
                <div class="pedido__cuerpo">
                  <div class="pedido__cabecera">
                    <strong class="pedido__folio">#{{ pedido.id }}</strong>
                    <span class="pedido__fecha">Registrado {{ formatearFecha(pedido.registrado) }}</span>
                  </div>
                  <p class="pedido__cliente">{{ pedido.cliente }}</p>
                  <p class="pedido__dato">{{ pedido.sucursal }}</p>
                  <p class="pedido__dato pedido__dato--icono">
                    <IconoVue nombre="ubicacion" :tamano="16" />
                    <span>
                      {{ pedido.direccion ?? 'Sin dirección registrada' }}
                      <a
                        v-if="pedido.direccion"
                        class="pedido__enlace"
                        :href="urlMapsDireccion(pedido.direccion)"
                        target="_blank"
                        rel="noopener"
                        @click.stop
                      >Ver en Maps</a>
                    </span>
                  </p>
                  <p v-if="pedido.telefono" class="pedido__dato pedido__dato--icono">
                    <IconoVue nombre="telefono" :tamano="16" />
                    <a class="pedido__enlace pedido__enlace--sin-margen" :href="`tel:${pedido.telefono}`" @click.stop>{{
                      pedido.telefono
                    }}</a>
                  </p>
                  <p class="pedido__dato pedido__dato--icono pedido__productos">
                    <IconoVue nombre="caja" :tamano="16" />
                    <span>
                      {{ pedido.lineas.map(textoProducto).join(' · ') || 'Sin productos' }}
                      <span class="pedido__kg">({{ formatearKg(pedido.totalKg) }})</span>
                    </span>
                  </p>
                  <p v-if="pedido.notas" class="pedido__notas">{{ pedido.notas }}</p>
                </div>
              </label>
            </li>
          </ul>
        </section>

        <!-- Pasos 7–10 y A3: en reparto -->
        <section
          v-else
          :id="idPanel('enReparto')"
          class="panel"
          role="tabpanel"
          :aria-labelledby="idPestana('enReparto')"
        >
          <div v-if="reparto.enReparto.length === 0" class="reparto__vacio">
            <p>{{ MENSAJES_REPARTO.sinEnReparto }}</p>
            <button
              v-if="reparto.listos.length > 0"
              type="button"
              class="reparto__limpiar"
              @click="elegirPestana('porTomar')"
            >
              Ver pedidos por tomar
            </button>
          </div>

          <div v-else-if="reparto.enRepartoVisibles.length === 0" class="reparto__vacio">
            <p>{{ MENSAJES_REPARTO.sinCoincidencias(reparto.busqueda) }}</p>
            <button type="button" class="reparto__limpiar" @click="limpiarBusqueda">Limpiar búsqueda</button>
          </div>

          <ul v-else class="pedidos" aria-label="Pedidos en reparto">
            <li v-for="pedido in reparto.enRepartoVisibles" :key="pedido.id" class="pedido">
              <div class="pedido__cuerpo">
                <div class="pedido__cabecera">
                  <strong class="pedido__folio">#{{ pedido.id }}</strong>
                  <span class="pedido__fecha">Registrado {{ formatearFecha(pedido.registrado) }}</span>
                </div>
                <p class="pedido__cliente">{{ pedido.cliente }}</p>
                <p class="pedido__dato">{{ pedido.sucursal }}</p>
                <p class="pedido__dato pedido__dato--icono">
                  <IconoVue nombre="ubicacion" :tamano="16" />
                  <span>
                    {{ pedido.direccion ?? 'Sin dirección registrada' }}
                    <a
                      v-if="pedido.direccion"
                      class="pedido__enlace"
                      :href="urlMapsDireccion(pedido.direccion)"
                      target="_blank"
                      rel="noopener"
                    >Ver en Maps</a>
                  </span>
                </p>
                <p v-if="pedido.telefono" class="pedido__dato pedido__dato--icono">
                  <IconoVue nombre="telefono" :tamano="16" />
                  <a class="pedido__enlace pedido__enlace--sin-margen" :href="`tel:${pedido.telefono}`">{{
                    pedido.telefono
                  }}</a>
                </p>
                <p class="pedido__dato pedido__dato--icono pedido__productos">
                  <IconoVue nombre="caja" :tamano="16" />
                  <span>
                    {{ pedido.lineas.map(textoProducto).join(' · ') || 'Sin productos' }}
                    <span class="pedido__kg">({{ formatearKg(pedido.totalKg) }})</span>
                  </span>
                </p>
                <p v-if="pedido.notas" class="pedido__notas">{{ pedido.notas }}</p>

                <div class="pedido__acciones">
                  <BotonVue variante="exito" compacto @click="abrirEntrega(pedido)">
                    <IconoVue nombre="check" :tamano="16" />
                    Entregar y cobrar
                  </BotonVue>
                  <BotonVue variante="secundario" compacto @click="abrirNoEntrega(pedido)">
                    <IconoVue nombre="alerta" :tamano="16" />
                    No se entregó
                  </BotonVue>
                </div>
              </div>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </LayoutPanelVue>

  <ModalRegistrarPagoVue
    :mostrar="mostrarEntrega"
    modo="entrega"
    :folio="folioEnVentana"
    :total="pedidoEnVentana?.total ?? 0"
    :notas="pedidoEnVentana?.notas ?? ''"
    :enviando="enviando"
    :id-asesor="pedidoEnVentana?.idAsesor ?? null"
    :resumen="resumenEnVentana"
    @cerrar="mostrarEntrega = false"
    @confirmar="alConfirmarEntrega"
  />

  <ModalEntregaNoRealizadaVue
    :mostrar="mostrarNoEntrega"
    :folio="folioEnVentana"
    :enviando="enviando"
    @cerrar="mostrarNoEntrega = false"
    @confirmar="alConfirmarNoEntrega"
  />

  <AvisoVue v-model="mensajeAviso" :variante="varianteAviso" />
</template>

<style scoped>
.reparto {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 1100px;
}

.reparto :where(p, ul) {
  margin: 0;
}

.reparto__titulo {
  margin: 0;
  color: var(--gf-texto);
  font-size: 24px;
  font-weight: 700;
}

.reparto__subtitulo {
  margin-top: 6px;
  color: var(--gf-texto-tenue);
  font-size: 14px;
}

.reparto__actualizado {
  margin-top: 4px;
  color: var(--gf-texto-tenue);
  font-size: 12px;
}

.reparto__mensaje {
  padding: 32px 16px;
  color: var(--gf-texto-tenue);
  text-align: center;
}

.reparto__error {
  color: var(--gf-cancelado-fg);
}

.reparto__reintentar {
  display: inline-flex;
  margin-top: 12px;
}

.reparto__vacio {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 16px;
  border: 1px dashed var(--gf-borde);
  border-radius: 10px;
  color: var(--gf-texto-tenue);
  font-size: 14px;
  text-align: center;
}

.reparto__limpiar {
  padding: 0;
  border: 0;
  background: none;
  color: var(--gf-secundario);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}

/* Barra fija arriba: pestañas, buscador e Iniciar reparto. Así no hay que bajar hasta el final para
   ver los pedidos tomados. */
.barra {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0 -4px;
  padding: 8px 4px 12px;
  border-bottom: 1px solid var(--gf-borde);
  background: var(--gf-superficie);
}

/* Pestañas con el mismo estilo que las de Reportes (subrayado y número en insignia). */
.pestanas {
  display: flex;
  gap: 8px;
  border-bottom: 1px solid var(--gf-borde);
}

.pestanas__boton {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border: 0;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  background: transparent;
  color: var(--gf-texto-tenue);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    color 0.15s ease,
    border-color 0.15s ease;
}

.pestanas__boton:hover {
  color: var(--gf-texto);
}

.pestanas__boton:focus-visible {
  outline: 2px solid var(--gf-secundario);
  outline-offset: -2px;
}

.pestanas__boton--activa {
  border-bottom-color: var(--gf-primario);
  color: var(--gf-primario);
}

.pestanas__insignia {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--gf-primario);
  color: var(--gf-superficie);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.barra__fila {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.barra__buscador {
  flex: 1 1 260px;
  min-width: 0;
}

/* La etiqueta "Buscar pedido" queda para lectores de pantalla; la lupa y el placeholder ya lo dicen,
   y así la barra fija ocupa menos alto en el teléfono. */
.barra__buscador :deep(.campo__cabecera) {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.barra__accion {
  display: grid;
}

.barra__nota {
  color: var(--gf-texto-tenue);
  font-size: 12px;
}

.panel {
  min-width: 0;
}

.pedidos {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0;
  list-style: none;
}

.pedido {
  display: flex;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--gf-borde);
  border-radius: 12px;
  background: var(--gf-superficie);
}

.pedido--elegible {
  cursor: pointer;
}

.pedido--elegido {
  border-color: var(--gf-secundario);
  background: color-mix(in srgb, var(--gf-secundario) 6%, var(--gf-superficie));
}

.pedido__casilla {
  flex: none;
  width: 20px;
  height: 20px;
  margin: 2px 0 0;
  accent-color: var(--gf-secundario);
}

.pedido__cuerpo {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.pedido__cabecera {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
}

.pedido__folio {
  color: var(--gf-primario);
  font-size: 15px;
}

.pedido__fecha {
  color: var(--gf-texto-tenue);
  font-size: 13px;
}

.pedido__cliente {
  color: var(--gf-texto);
  font-size: 16px;
  font-weight: 700;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.pedido__dato {
  color: var(--gf-texto);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.pedido__dato--icono {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.pedido__dato--icono > :deep(svg) {
  flex: none;
  margin-top: 1px;
  color: var(--gf-texto-tenue);
}

.pedido__enlace {
  margin-left: 6px;
  color: var(--gf-secundario);
  font-weight: 600;
  white-space: nowrap;
}

.pedido__enlace--sin-margen {
  margin-left: 0;
}

.pedido__productos {
  font-size: 13px;
}

.pedido__kg {
  color: var(--gf-texto-tenue);
}

.pedido__notas {
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--gf-fondo);
  color: var(--gf-texto);
  font-size: 13px;
}

.pedido__acciones {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, max-content));
  gap: 8px;
  margin-top: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--gf-borde);
}

@media (max-width: 600px) {
  .barra__accion {
    width: 100%;
  }

  .pedido__acciones {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 420px) {
  .pedido__acciones {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
