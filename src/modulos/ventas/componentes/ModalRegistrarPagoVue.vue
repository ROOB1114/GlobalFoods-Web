<script lang="ts">
export interface Props {
  mostrar: boolean
  /** "#12" */
  folio: string
  /** Total del pedido. */
  total: number
  /** Observaciones actuales del pedido (solo el texto libre, sin la modalidad). */
  notas?: string
  /** Mientras se envía, los botones se deshabilitan y el diálogo no se cierra. */
  enviando?: boolean
  /**
   * 'pago': el administrador registra el pago (detalle del pedido). 'entrega': el repartidor
   * registra la entrega con su cobro (CU-10 pasos 7–10); pide confirmar que se entregó.
   */
  modo?: 'pago' | 'entrega'
  /** El pedido ya está Entregado y todavía no tiene pago (cierre comercial de la asesora, CU-11). */
  yaEntregado?: boolean
  /** Asesor de ventas que ya tiene el pedido (se propone en la lista); null si no tiene. */
  idAsesor?: number | null
  /**
   * Resumen del pedido arriba del cobro (cliente, productos y total), como "Registrar entrega" de
   * la app móvil. Lo manda Reparto; sin él solo se muestra el total a cobrar.
   */
  resumen?: ResumenCobro | null
}

export interface ResumenCobro {
  cliente: string
  /** Nombre de la sucursal de entrega; null si no se conoce. */
  sucursal?: string | null
  productos: { nombre: string; cantidadKg: number }[]
  totalKg: number
}
</script>

<script setup lang="ts">
// Registra el pago de un pedido surtido o en reparto, como "Registrar entrega" de la app móvil:
// se escribe lo que se recibió en efectivo y lo que falte se pasa solo a tarjeta o transferencia;
// los dos montos deben sumar el total; si los dos llevan algo, es pago mixto. El pedido queda
// Entregado.
// Debajo va el comprobante de entrega (foto del recibo firmado; opcional). Al elegirla se convierte
// a JPEG de hasta 2 MB, que es lo que acepta la API (ver pagoEntrega.ts). También se pueden editar
// las observaciones (p. ej. para anotar una entrega parcial); estas solo se mandan si cambiaron.
// Debajo de los montos va la referencia (RN-12): obligatoria si se cobró algo con tarjeta o
// transferencia; opcional si todo fue en efectivo.
// Al abrir, el efectivo trae el total completo y el foco va a ese campo.
// Si llega `resumen` (Reparto), arriba se ve el cliente con sus productos y kg antes del total.

import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import BotonVue from '@/componentes/BotonVue.vue'
import IconoVue from '@/componentes/IconoVue.vue'
import ModalVue from '@/componentes/ModalVue.vue'
import { formatearKg, formatearMoneda } from '@/modulos/ventas/controladores/formatosPedido'
import {
  COMPROBANTE_DISPONIBLE,
  ETIQUETAS_TIPO_PAGO,
  ErrorComprobante,
  MAXIMO_COMPROBANTE_MB,
  MAXIMO_REFERENCIA,
  MENSAJE_COMPROBANTE_ILEGIBLE,
  MENSAJE_MIXTO_NO_DISPONIBLE,
  PAGO_MIXTO_DISPONIBLE,
  TIPO_PAGO,
  limpiarMonto,
  montoParaCampo,
  prepararComprobante,
  referenciaObligatoria,
  restanteParaTarjeta,
  revisarComprobante,
  revisarPago,
  textoTamanoArchivo,
  type PagoEntrega,
} from '@/modulos/ventas/controladores/pagoEntrega'
import { MAXIMO_OBSERVACIONES } from '@/modulos/ventas/controladores/usarFormularioPedido'
import { obtenerRolUsuario } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import { obtenerPersonalAsignable, type PersonalAsignable } from '@/modulos/ventas/servicios/servicioPedidos'

const props = withDefaults(defineProps<Props>(), {
  notas: '',
  enviando: false,
  modo: 'pago',
  yaEntregado: false,
  idAsesor: null,
  resumen: null,
})

const esEntrega = computed(() => props.modo === 'entrega')

const emit = defineEmits<{
  (e: 'cerrar'): void
  /** `notas` es null si no se cambiaron; `comprobante`, si no se eligió foto. */
  /** `idAsesor`: asesor de ventas del pedido; null cuando cobra el propio asesor (la API lo toma del token). */
  (e: 'confirmar', pago: PagoEntrega, notas: string | null, comprobante: File | null, idAsesor: number | null): void
}>()

const aviso = computed(() =>
  props.yaEntregado
    ? 'Se registrará el pago; el pedido ya está Entregado.'
    : 'El pago se registrará con fecha de hoy y el pedido quedará como Entregado.',
)

const ID_EFECTIVO = 'pago-efectivo'
const ID_TARJETA = 'pago-tarjeta'
const ID_ESTADO = 'pago-estado'
const ID_REFERENCIA = 'pago-referencia'
const ID_REFERENCIA_ERROR = `${ID_REFERENCIA}-error`
const ID_NOTAS = 'pago-observaciones'
const ID_CONTADOR = `${ID_NOTAS}-contador`
const ID_COMPROBANTE = 'pago-comprobante'
const ID_COMPROBANTE_AYUDA = `${ID_COMPROBANTE}-ayuda`
const ID_COMPROBANTE_ERROR = `${ID_COMPROBANTE}-error`

const efectivo = ref('')
const tarjeta = ref('')
const referencia = ref('')
const notas = ref('')
/** Se muestra el error de los montos hasta que se intenta registrar. */
const intentoRegistrar = ref(false)

const entradaComprobante = ref<HTMLInputElement | null>(null)
const comprobante = ref<File | null>(null)
/** URL temporal para la vista previa; se libera al cambiar o quitar la foto y al cerrar. */
const vistaPrevia = ref('')
const errorComprobante = ref('')
/** Mientras se arrastra un archivo sobre la zona. */
const arrastrando = ref(false)
/** Mientras la foto se convierte a JPEG; no se puede registrar hasta que termine. */
const preparandoComprobante = ref(false)
/** Cuenta las fotos elegidas: si se elige o se quita otra mientras se convierte, la anterior se descarta. */
let turnoComprobante = 0

function liberarVistaPrevia() {
  if (vistaPrevia.value) URL.revokeObjectURL(vistaPrevia.value)
  vistaPrevia.value = ''
}

function quitarComprobante() {
  turnoComprobante++
  preparandoComprobante.value = false
  liberarVistaPrevia()
  comprobante.value = null
  errorComprobante.value = ''
  if (entradaComprobante.value) entradaComprobante.value.value = ''
}

async function usarArchivo(archivo: File | undefined) {
  if (!archivo) return
  const error = revisarComprobante(archivo)
  if (error) {
    errorComprobante.value = error
    return
  }
  const turno = ++turnoComprobante
  preparandoComprobante.value = true
  errorComprobante.value = ''
  try {
    const listo = await prepararComprobante(archivo)
    if (turno !== turnoComprobante) return
    liberarVistaPrevia()
    comprobante.value = listo
    vistaPrevia.value = URL.createObjectURL(listo)
  } catch (errorPreparar) {
    if (turno !== turnoComprobante) return
    errorComprobante.value =
      errorPreparar instanceof ErrorComprobante ? errorPreparar.message : MENSAJE_COMPROBANTE_ILEGIBLE
  } finally {
    if (turno === turnoComprobante) preparandoComprobante.value = false
  }
}

function alElegirArchivo(evento: Event) {
  const entrada = evento.target as HTMLInputElement
  usarArchivo(entrada.files?.[0])
  // Se limpia para que volver a elegir la misma foto también dispare el cambio.
  entrada.value = ''
}

function alSoltarArchivo(evento: DragEvent) {
  arrastrando.value = false
  if (props.enviando) return
  usarArchivo(evento.dataTransfer?.files?.[0])
}

function elegirComprobante() {
  entradaComprobante.value?.click()
}

onBeforeUnmount(liberarVistaPrevia)

watch(
  () => props.mostrar,
  (visible) => {
    if (!visible) {
      quitarComprobante()
      return
    }
    quitarComprobante()
    efectivo.value = montoParaCampo(props.total)
    tarjeta.value = montoParaCampo(0)
    referencia.value = ''
    notas.value = props.notas.slice(0, MAXIMO_OBSERVACIONES)
    intentoRegistrar.value = false
  },
)

// Al cerrar el pedido el asesor de ventas es obligatorio: si cobra el asesor queda él; si cobra el
// repartidor o el administrador, elige al asesor del pedido (se usa en el corte por asesor).
const ID_ASESOR = 'pago-asesor'
const pideAsesor = obtenerRolUsuario() !== 'asesorventas'
const asesores = ref<PersonalAsignable[]>([])
const asesor = ref<number | null>(null)
const errorAsesores = ref(false)
const mostrarErrorAsesor = computed(() => pideAsesor && asesor.value === null && intentoRegistrar.value)

async function cargarAsesores() {
  if (!pideAsesor) return
  errorAsesores.value = false
  try {
    asesores.value = (await obtenerPersonalAsignable()).asesores
  } catch {
    errorAsesores.value = true
  }
}

watch(
  () => props.mostrar,
  (visible) => {
    if (!visible) return
    asesor.value = props.idAsesor ?? null
    cargarAsesores()
  },
)

const revision = computed(() => revisarPago(props.total, efectivo.value, tarjeta.value, referencia.value))
const mixtoNoDisponible = computed(() => revision.value.tipo === TIPO_PAGO.mixto && !PAGO_MIXTO_DISPONIBLE)
const mostrarError = computed(() => !!revision.value.error && intentoRegistrar.value)
const mostrarErrorReferencia = computed(() => !!revision.value.errorReferencia && intentoRegistrar.value)
/** Con algo en tarjeta o transferencia la referencia es obligatoria; si no, opcional. */
const referenciaRequerida = computed(() => {
  const monto = Number(tarjeta.value.trim().replace(/.$/, ''))
  return Number.isFinite(monto) && referenciaObligatoria(monto)
})

function alEscribirEfectivo(evento: Event) {
  const texto = limpiarMonto((evento.target as HTMLInputElement).value)
  efectivo.value = texto
  // Lo que falta para el total se pasa solo a tarjeta o transferencia.
  tarjeta.value = restanteParaTarjeta(props.total, texto)
}

function alEscribirTarjeta(evento: Event) {
  tarjeta.value = limpiarMonto((evento.target as HTMLInputElement).value)
}

/** Al salir del campo, el monto queda con dos decimales (vacío se queda vacío: cuenta como 0). */
function alSalirMonto(campo: 'efectivo' | 'tarjeta') {
  const valor = campo === 'efectivo' ? efectivo : tarjeta
  const texto = valor.value.trim().replace(/\.$/, '')
  if (texto !== '') valor.value = montoParaCampo(Number(texto))
}

async function registrar() {
  intentoRegistrar.value = true
  const pago = revision.value.pago
  if (!pago) {
    await nextTick()
    document.getElementById(revision.value.error ? ID_EFECTIVO : ID_REFERENCIA)?.focus()
    return
  }
  if (pideAsesor && asesor.value === null) {
    await nextTick()
    document.getElementById(ID_ASESOR)?.focus()
    return
  }
  if (mixtoNoDisponible.value || preparandoComprobante.value) return
  const cambiadas = notas.value.trim() !== props.notas.trim()
  emit(
    'confirmar',
    pago,
    cambiadas ? notas.value.trim() : null,
    COMPROBANTE_DISPONIBLE ? comprobante.value : null,
    pideAsesor ? asesor.value : null,
  )
}
</script>

<template>
  <ModalVue
    :mostrar="mostrar"
    :titulo="esEntrega ? `Registrar entrega del pedido ${folio}` : `Registrar pago del pedido ${folio}`"
    :ancho-maximo="520"
    :cerrable="!enviando"
    @cerrar="emit('cerrar')"
  >
    <div class="pago">
      <section v-if="resumen" class="resumen" aria-label="Resumen del pedido">
        <p class="resumen__etiqueta">Cliente</p>
        <p class="resumen__cliente">{{ resumen.cliente }}</p>
        <p v-if="resumen.sucursal" class="resumen__sucursal">{{ resumen.sucursal }}</p>

        <ul class="resumen__productos" aria-label="Productos del pedido">
          <li v-for="(producto, indice) in resumen.productos" :key="indice" class="resumen__renglon">
            <span>{{ producto.nombre }}</span>
            <span class="resumen__kg">{{ formatearKg(producto.cantidadKg) }}</span>
          </li>
          <li v-if="resumen.productos.length === 0" class="resumen__renglon resumen__renglon--vacio">Sin productos</li>
        </ul>

        <p class="resumen__renglon resumen__renglon--total-kg">
          <span>Total en kg</span>
          <span class="resumen__kg">{{ formatearKg(resumen.totalKg) }}</span>
        </p>
        <p class="resumen__cobrar">
          <span>Total a cobrar</span>
          <strong>{{ formatearMoneda(total) }}</strong>
        </p>
      </section>

      <p v-else class="pago__total">
        <span>Total a cobrar</span>
        <strong>{{ formatearMoneda(total) }}</strong>
      </p>

      <div v-if="pideAsesor" class="referencia">
        <label class="notas__etiqueta" :for="ID_ASESOR">Asesor de ventas del pedido</label>
        <select
          :id="ID_ASESOR"
          v-model="asesor"
          class="referencia__entrada"
          :class="{ 'referencia__entrada--con-error': mostrarErrorAsesor }"
          :disabled="enviando"
          required
          :aria-invalid="mostrarErrorAsesor ? true : undefined"
        >
          <option :value="null" disabled>Seleccione el asesor de ventas</option>
          <option v-for="opcion in asesores" :key="opcion.id" :value="opcion.id">{{ opcion.nombre }}</option>
        </select>
        <p v-if="errorAsesores" class="referencia__error" role="alert">
          No fue posible consultar los asesores de ventas.
          <button type="button" class="pago__reintentar" @click="cargarAsesores">Reintentar</button>
        </p>
        <p v-else-if="mostrarErrorAsesor" class="referencia__error" role="alert">Seleccione el asesor de ventas del pedido.</p>
      </div>

      <fieldset class="pago__montos" :aria-describedby="ID_ESTADO">
        <legend class="pago__titulo">¿Cómo pagó el cliente?</legend>
        <p class="pago__ayuda">Escriba lo que recibió en efectivo; lo que falte se pasa solo a transferencia.</p>

        <div class="pago__campos">
          <div class="monto">
            <label class="monto__etiqueta" :for="ID_EFECTIVO">Efectivo</label>
            <div class="monto__caja" :class="{ 'monto__caja--con-error': mostrarError }">
              <span class="monto__signo" aria-hidden="true">$</span>
              <input
                :id="ID_EFECTIVO"
                class="monto__entrada"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                :value="efectivo"
                :disabled="enviando"
                :aria-invalid="mostrarError ? true : undefined"
                data-autofocus
                @input="alEscribirEfectivo"
                @blur="alSalirMonto('efectivo')"
              />
            </div>
          </div>

          <div class="monto">
            <label class="monto__etiqueta" :for="ID_TARJETA">Transferencia</label>
            <div class="monto__caja" :class="{ 'monto__caja--con-error': mostrarError }">
              <span class="monto__signo" aria-hidden="true">$</span>
              <input
                :id="ID_TARJETA"
                class="monto__entrada"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                :value="tarjeta"
                :disabled="enviando"
                :aria-invalid="mostrarError ? true : undefined"
                @input="alEscribirTarjeta"
                @blur="alSalirMonto('tarjeta')"
              />
            </div>
          </div>
        </div>

        <p
          :id="ID_ESTADO"
          class="pago__estado"
          :class="{
            'pago__estado--ok': !revision.error,
            'pago__estado--error': mostrarError,
          }"
          aria-live="polite"
        >
          <template v-if="!revision.error">
            <IconoVue nombre="check" :tamano="16" />
            Cuadra con el total · Pago: {{ ETIQUETAS_TIPO_PAGO[revision.tipo] }}
          </template>
          <template v-else>{{ revision.error }}</template>
        </p>

        <p v-if="mixtoNoDisponible" class="pago__pendiente" role="note">
          <IconoVue nombre="alerta" :tamano="18" />
          {{ MENSAJE_MIXTO_NO_DISPONIBLE }}
        </p>
      </fieldset>

      <div class="referencia">
        <label class="notas__etiqueta" :for="ID_REFERENCIA">
          Referencia
          <span class="notas__opcional">{{ referenciaRequerida ? '(obligatoria con transferencia)' : '(opcional)' }}</span>
        </label>
        <input
          :id="ID_REFERENCIA"
          v-model="referencia"
          class="referencia__entrada"
          :class="{ 'referencia__entrada--con-error': mostrarErrorReferencia }"
          type="text"
          autocomplete="off"
          :maxlength="MAXIMO_REFERENCIA"
          :disabled="enviando"
          :required="referenciaRequerida"
          :aria-invalid="mostrarErrorReferencia ? true : undefined"
          :aria-describedby="mostrarErrorReferencia ? ID_REFERENCIA_ERROR : undefined"
          placeholder="Folio o número de autorización"
        />
        <p v-if="mostrarErrorReferencia" :id="ID_REFERENCIA_ERROR" class="referencia__error" role="alert">
          {{ revision.errorReferencia }}
        </p>
      </div>

      <div v-if="COMPROBANTE_DISPONIBLE" class="comprobante">
        <p :id="ID_COMPROBANTE" class="comprobante__titulo">
          Comprobante de entrega <span class="notas__opcional">(opcional)</span>
        </p>
        <p :id="ID_COMPROBANTE_AYUDA" class="pago__ayuda">
          Foto del recibo firmado por el cliente. Se envía como JPG de hasta {{ MAXIMO_COMPROBANTE_MB }} MB; si pesa
          más, se reduce sola.
        </p>

        <input
          ref="entradaComprobante"
          class="visualmente-oculto"
          type="file"
          accept="image/*"
          tabindex="-1"
          aria-hidden="true"
          @change="alElegirArchivo"
        />

        <p v-if="preparandoComprobante" class="comprobante__zona" role="status">Preparando la foto…</p>

        <div
          v-else-if="!comprobante"
          class="comprobante__zona"
          :class="{ 'comprobante__zona--arrastrando': arrastrando, 'comprobante__zona--con-error': !!errorComprobante }"
          @dragover.prevent="arrastrando = true"
          @dragleave="arrastrando = false"
          @drop.prevent="alSoltarArchivo"
        >
          <IconoVue nombre="imagen" :tamano="22" />
          <span class="comprobante__texto">Arrastre la foto aquí o</span>
          <button
            type="button"
            class="comprobante__boton"
            :disabled="enviando"
            :aria-describedby="errorComprobante ? `${ID_COMPROBANTE_AYUDA} ${ID_COMPROBANTE_ERROR}` : ID_COMPROBANTE_AYUDA"
            @click="elegirComprobante"
          >
            Elegir imagen<span class="visualmente-oculto"> del comprobante</span>
          </button>
        </div>

        <div v-else class="comprobante__elegido">
          <img v-if="vistaPrevia" class="comprobante__miniatura" :src="vistaPrevia" alt="Vista previa del comprobante" />
          <div class="comprobante__datos">
            <p class="comprobante__nombre">{{ comprobante.name }}</p>
            <p class="comprobante__tamano">{{ textoTamanoArchivo(comprobante.size) }}</p>
          </div>
          <div class="comprobante__acciones">
            <button type="button" class="comprobante__boton" :disabled="enviando" @click="elegirComprobante">
              Cambiar<span class="visualmente-oculto"> comprobante</span>
            </button>
            <button
              type="button"
              class="comprobante__boton comprobante__boton--quitar"
              :disabled="enviando"
              @click="quitarComprobante"
            >
              Quitar<span class="visualmente-oculto"> comprobante</span>
            </button>
          </div>
        </div>

        <p v-if="errorComprobante" :id="ID_COMPROBANTE_ERROR" class="comprobante__error" role="alert">
          {{ errorComprobante }}
        </p>
      </div>

      <div class="notas">
        <label class="notas__etiqueta" :for="ID_NOTAS">
          Observaciones <span class="notas__opcional">(opcional)</span>
        </label>
        <textarea
          :id="ID_NOTAS"
          v-model="notas"
          class="notas__texto"
          rows="3"
          :maxlength="MAXIMO_OBSERVACIONES"
          :disabled="enviando"
          placeholder="Por ejemplo, si la entrega fue parcial (máximo 250 caracteres)"
          :aria-describedby="ID_CONTADOR"
        ></textarea>
        <p
          :id="ID_CONTADOR"
          class="notas__contador"
          :class="{ 'notas__contador--limite': notas.length >= MAXIMO_OBSERVACIONES }"
        >
          {{ notas.length }}/{{ MAXIMO_OBSERVACIONES }}
        </p>
      </div>

      <p class="pago__aviso" role="note">
        <IconoVue nombre="calendario" :tamano="18" />
        {{ aviso }}
      </p>

      <p v-if="esEntrega" class="pago__pregunta">¿Confirma que el pedido {{ folio }} fue entregado?</p>
    </div>

    <template #pie>
      <BotonVue variante="secundario" :deshabilitado="enviando" @click="emit('cerrar')">Cancelar</BotonVue>
      <BotonVue variante="exito" :deshabilitado="enviando || mixtoNoDisponible || preparandoComprobante" @click="registrar">
        {{ enviando ? 'Registrando…' : esEntrega ? 'Confirmar entrega' : 'Registrar pago' }}
      </BotonVue>
    </template>
  </ModalVue>
</template>

<style scoped>
.pago {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.pago :where(p) {
  margin: 0;
}

.pago__total {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--gf-fondo);
  color: var(--gf-texto);
  font-size: 14px;
  font-weight: 600;
}

.pago__total strong {
  color: var(--gf-primario);
  font-size: 22px;
}

.resumen {
  display: flex;
  flex-direction: column;
  padding: 14px 16px;
  border: 1px solid var(--gf-borde);
  border-radius: 10px;
  background: var(--gf-fondo);
  color: var(--gf-texto);
}

.resumen__etiqueta {
  color: var(--gf-texto-tenue);
  font-size: 12px;
}

.resumen__cliente {
  font-size: 17px;
  font-weight: 700;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.resumen__sucursal {
  color: var(--gf-texto-tenue);
  font-size: 13px;
}

.resumen__productos {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 12px 0 0;
  padding: 10px 0 0;
  border-top: 1px solid var(--gf-borde);
  list-style: none;
}

.resumen__renglon {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 14px;
}

.resumen__renglon--vacio {
  color: var(--gf-texto-tenue);
}

.resumen__renglon--total-kg {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--gf-borde);
  color: var(--gf-texto-tenue);
  font-size: 13px;
}

.resumen__kg {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.resumen__cobrar {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
  font-size: 14px;
  font-weight: 600;
}

.resumen__cobrar strong {
  color: var(--gf-primario);
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}

.pago__montos {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.pago__titulo {
  margin-bottom: 2px;
  padding: 0;
  color: var(--gf-texto);
  font-size: 15px;
  font-weight: 700;
}

.pago__ayuda {
  color: var(--gf-texto-tenue);
  font-size: 13px;
}

.pago__campos {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.monto {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.monto__etiqueta {
  color: var(--gf-texto);
  font-size: 14px;
  font-weight: 500;
}

.monto__caja {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-campo-fondo);
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.monto__caja:focus-within {
  border-color: var(--gf-secundario);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--gf-secundario) 22%, transparent);
}

.monto__caja--con-error {
  border-color: var(--gf-cancelado-punto);
}

.monto__caja:has(.monto__entrada:disabled) {
  opacity: 0.6;
}

.monto__signo {
  color: var(--gf-texto-tenue);
  font-size: 16px;
  font-weight: 600;
}

.monto__entrada {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--gf-texto);
  font: inherit;
  font-size: 17px;
  font-variant-numeric: tabular-nums;
  outline: none;
}

.pago__estado {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 20px;
  color: var(--gf-texto-tenue);
  font-size: 13px;
}

.pago__estado--ok {
  color: var(--gf-entregado-fg);
  font-weight: 600;
}

.pago__estado--error {
  color: var(--gf-cancelado-punto);
}

.pago__pendiente {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--gf-preparacion-bg);
  color: var(--gf-preparacion-fg);
  font-size: 13px;
  font-weight: 600;
}

.referencia {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.referencia__entrada {
  width: 100%;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-campo-fondo);
  color: var(--gf-texto);
  font: inherit;
  font-size: 15px;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.referencia__entrada::placeholder {
  color: var(--gf-texto-tenue);
  opacity: 0.8;
}

.referencia__entrada:focus {
  border-color: var(--gf-secundario);
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--gf-secundario) 22%, transparent);
}

.referencia__entrada:disabled {
  opacity: 0.6;
}

.referencia__entrada--con-error {
  border-color: var(--gf-cancelado-punto);
}

.referencia__error {
  color: var(--gf-cancelado-punto);
  font-size: 13px;
}

.comprobante {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.comprobante__titulo {
  color: var(--gf-texto);
  font-size: 14px;
  font-weight: 500;
}

.comprobante__zona {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px;
  border: 1px dashed var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-fondo);
  color: var(--gf-texto-tenue);
  font-size: 13px;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.comprobante__zona--arrastrando {
  border-color: var(--gf-secundario);
  background: color-mix(in srgb, var(--gf-claro) 12%, var(--gf-superficie));
}

.comprobante__zona--con-error {
  border-color: var(--gf-cancelado-punto);
}

.comprobante__boton {
  padding: 6px 12px;
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-superficie);
  color: var(--gf-secundario);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.comprobante__boton:hover:not(:disabled) {
  border-color: var(--gf-secundario);
}

.comprobante__boton:focus-visible {
  outline: 2px solid var(--gf-secundario);
  outline-offset: 2px;
}

.comprobante__boton:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.comprobante__boton--quitar {
  color: var(--gf-cancelado-punto);
}

.comprobante__elegido {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-fondo);
}

.comprobante__miniatura {
  width: 56px;
  height: 56px;
  border-radius: 6px;
  object-fit: cover;
  background: var(--gf-superficie);
}

.comprobante__datos {
  flex: 1 1 140px;
  min-width: 0;
}

.comprobante__nombre {
  overflow: hidden;
  color: var(--gf-texto);
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.comprobante__tamano {
  color: var(--gf-texto-tenue);
  font-size: 12px;
}

.comprobante__acciones {
  display: flex;
  gap: 8px;
}

.comprobante__error {
  color: var(--gf-cancelado-punto);
  font-size: 13px;
}

.notas {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.notas__etiqueta {
  color: var(--gf-texto);
  font-size: 14px;
  font-weight: 500;
}

.notas__opcional {
  color: var(--gf-texto-tenue);
  font-weight: 400;
}

.notas__texto {
  width: 100%;
  min-height: 76px;
  padding: 10px 12px;
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-campo-fondo);
  color: var(--gf-texto);
  font: inherit;
  font-size: 14px;
  resize: vertical;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.notas__texto::placeholder {
  color: var(--gf-texto-tenue);
  opacity: 0.8;
}

.notas__texto:focus {
  border-color: var(--gf-secundario);
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--gf-secundario) 22%, transparent);
}

.notas__contador {
  color: var(--gf-texto-tenue);
  font-size: 12px;
  text-align: right;
}

.notas__contador--limite {
  color: var(--gf-preparacion-fg);
  font-weight: 700;
}

.pago__pregunta {
  margin: 0;
  color: var(--gf-texto);
  font-size: 14px;
  font-weight: 600;
}

.pago__aviso {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--gf-entregado-bg);
  color: var(--gf-entregado-fg);
  font-size: 13px;
  font-weight: 600;
}

@media (max-width: 420px) {
  .pago__campos {
    grid-template-columns: minmax(0, 1fr);
  }
}

.pago__reintentar {
  margin-left: 6px;
  border: 0;
  background: none;
  color: var(--gf-secundario);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
