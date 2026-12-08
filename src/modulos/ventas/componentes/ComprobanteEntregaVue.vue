<script lang="ts">
export interface Props {
  /** Pedido Entregado del que se muestra el comprobante. */
  idPedido: number
  folio: string
}

export const MENSAJES_COMPROBANTE = {
  sinFoto: 'No se adjuntó foto del comprobante al registrar la entrega.',
  cargando: 'Cargando foto…',
  error: 'No fue posible cargar la foto del comprobante.',
}
</script>

<script setup lang="ts">
// Comprobante de entrega en el detalle de un pedido Entregado: la foto del recibo firmado que
// se adjuntó al registrar la entrega (web o app móvil). La foto se pide con el token
// (GET /api/pedidos/:id/comprobante), se muestra en miniatura y se puede ampliar.
// Si la API responde 404, el pedido no tiene foto asociada a su pago.

import { onBeforeUnmount, ref, watch } from 'vue'

import BotonVue from '@/componentes/BotonVue.vue'
import EncabezadoSeccionVue from '@/componentes/EncabezadoSeccionVue.vue'
import IconoVue from '@/componentes/IconoVue.vue'
import ModalVue from '@/componentes/ModalVue.vue'
import { ErrorPedidos, obtenerComprobante } from '@/modulos/ventas/servicios/servicioPedidos'

const props = defineProps<Props>()
const emit = defineEmits<{ sesionVencida: [] }>()

/** Dirección blob: de la foto descargada. */
const foto = ref<string | null>(null)
const sinFoto = ref(false)
const cargando = ref(false)
const error = ref('')
const ampliada = ref(false)
/** Evita que una respuesta vieja pise la del pedido actual. */
let consultaActual = 0

function liberar() {
  if (foto.value) URL.revokeObjectURL(foto.value)
  foto.value = null
}

async function cargar() {
  const consulta = ++consultaActual
  liberar()
  error.value = ''
  sinFoto.value = false
  cargando.value = true
  try {
    const resultado = await obtenerComprobante(props.idPedido)
    if (consulta !== consultaActual) {
      if (resultado) URL.revokeObjectURL(resultado)
      return
    }
    foto.value = resultado
    sinFoto.value = resultado === null
  } catch (causa) {
    if (consulta !== consultaActual) return
    if (causa instanceof ErrorPedidos && causa.motivo === 'sesion') {
      emit('sesionVencida')
      return
    }
    error.value =
      causa instanceof ErrorPedidos && causa.motivo === 'sin_permiso' ? causa.message : MENSAJES_COMPROBANTE.error
  } finally {
    if (consulta === consultaActual) cargando.value = false
  }
}

function alFallarImagen() {
  liberar()
  error.value = MENSAJES_COMPROBANTE.error
}

// Solo se vuelve a pedir si cambia el pedido (la actualización periódica del detalle no la recarga).
watch(() => props.idPedido, cargar, { immediate: true })

onBeforeUnmount(() => {
  consultaActual++
  liberar()
})
</script>

<template>
  <section class="tarjeta comprobante">
    <EncabezadoSeccionVue titulo="Comprobante de entrega" icono="imagen" />

    <p v-if="cargando" class="comprobante__mensaje" role="status">{{ MENSAJES_COMPROBANTE.cargando }}</p>

    <p v-else-if="sinFoto" class="comprobante__mensaje">{{ MENSAJES_COMPROBANTE.sinFoto }}</p>

    <div v-else-if="error" class="comprobante__error">
      <p role="alert">
        <IconoVue nombre="alerta" :tamano="16" />
        {{ error }}
      </p>
      <BotonVue variante="secundario" compacto @click="cargar">Reintentar</BotonVue>
    </div>

    <button
      v-else-if="foto"
      type="button"
      class="comprobante__miniatura"
      :aria-label="`Ampliar la foto del comprobante del pedido ${folio}`"
      @click="ampliada = true"
    >
      <img :src="foto" :alt="`Foto del comprobante de entrega del pedido ${folio}`" @error="alFallarImagen" />
      <span class="comprobante__ampliar" aria-hidden="true">
        <IconoVue nombre="lupa" :tamano="14" />
        Ampliar
      </span>
    </button>

    <ModalVue
      :mostrar="ampliada && foto !== null"
      :titulo="`Comprobante de entrega · Pedido ${folio}`"
      :ancho-maximo="900"
      boton-cerrar
      @cerrar="ampliada = false"
    >
      <img v-if="foto" class="comprobante__grande" :src="foto" :alt="`Foto del comprobante de entrega del pedido ${folio}`" />
    </ModalVue>
  </section>
</template>

<style scoped>
.comprobante__mensaje {
  margin: 0;
  color: var(--gf-texto-tenue);
  font-size: 14px;
}

.comprobante__error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.comprobante__error p {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--gf-cancelado-fg);
  font-size: 14px;
}

.comprobante__miniatura {
  position: relative;
  display: block;
  width: 100%;
  max-width: 280px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--gf-borde);
  border-radius: var(--gf-radio);
  background: var(--gf-fondo);
  cursor: zoom-in;
}

.comprobante__miniatura:focus-visible {
  outline: 2px solid var(--gf-secundario);
  outline-offset: 2px;
}

.comprobante__miniatura img {
  display: block;
  width: 100%;
  max-height: 320px;
  object-fit: contain;
}

.comprobante__ampliar {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgb(0 0 0 / 60%);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
}

.comprobante__grande {
  display: block;
  max-width: 100%;
  max-height: 75vh;
  margin: 0 auto;
  object-fit: contain;
}
</style>
