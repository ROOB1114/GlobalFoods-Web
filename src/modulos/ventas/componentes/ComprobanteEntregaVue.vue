<script lang="ts">
export interface Props {
  /** IdComprobante del pago; null si no se adjuntó foto. */
  idComprobante: number | null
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
// (GET /api/archivos/:id), se muestra en miniatura y se puede ampliar.

import { onBeforeUnmount, ref, watch } from 'vue'

import BotonVue from '@/componentes/BotonVue.vue'
import EncabezadoSeccionVue from '@/componentes/EncabezadoSeccionVue.vue'
import IconoVue from '@/componentes/IconoVue.vue'
import ModalVue from '@/componentes/ModalVue.vue'
import { ErrorPedidos, obtenerComprobante, type FotoComprobante } from '@/modulos/ventas/servicios/servicioPedidos'

const props = defineProps<Props>()
const emit = defineEmits<{ sesionVencida: [] }>()

const foto = ref<FotoComprobante | null>(null)
const cargando = ref(false)
const error = ref('')
const ampliada = ref(false)
/** Evita que una respuesta vieja pise la del comprobante actual. */
let consultaActual = 0

function liberar() {
  if (foto.value?.esLocal) URL.revokeObjectURL(foto.value.src)
  foto.value = null
}

async function cargar() {
  const id = props.idComprobante
  const consulta = ++consultaActual
  liberar()
  error.value = ''
  if (id === null) {
    cargando.value = false
    return
  }
  cargando.value = true
  try {
    const resultado = await obtenerComprobante(id)
    if (consulta !== consultaActual) {
      if (resultado.esLocal) URL.revokeObjectURL(resultado.src)
      return
    }
    foto.value = resultado
  } catch (causa) {
    if (consulta !== consultaActual) return
    if (causa instanceof ErrorPedidos && causa.motivo === 'sesion') {
      emit('sesionVencida')
      return
    }
    error.value =
      causa instanceof ErrorPedidos && (causa.motivo === 'sin_permiso' || causa.motivo === 'no_encontrado')
        ? causa.message
        : MENSAJES_COMPROBANTE.error
  } finally {
    if (consulta === consultaActual) cargando.value = false
  }
}

function alFallarImagen() {
  liberar()
  error.value = MENSAJES_COMPROBANTE.error
}

// Solo se vuelve a pedir si cambia el comprobante (la actualización periódica del detalle no la recarga).
watch(() => props.idComprobante, cargar, { immediate: true })

onBeforeUnmount(() => {
  consultaActual++
  liberar()
})
</script>

<template>
  <section class="tarjeta comprobante">
    <EncabezadoSeccionVue titulo="Comprobante de entrega" icono="imagen" />

    <p v-if="idComprobante === null" class="comprobante__mensaje">{{ MENSAJES_COMPROBANTE.sinFoto }}</p>

    <p v-else-if="cargando" class="comprobante__mensaje" role="status">{{ MENSAJES_COMPROBANTE.cargando }}</p>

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
      <img :src="foto.src" :alt="`Foto del comprobante de entrega del pedido ${folio}`" @error="alFallarImagen" />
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
      <img v-if="foto" class="comprobante__grande" :src="foto.src" :alt="`Foto del comprobante de entrega del pedido ${folio}`" />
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
