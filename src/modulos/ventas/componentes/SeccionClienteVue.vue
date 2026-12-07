<script setup lang="ts">
// Paso 1 del pedido: buscar y elegir un cliente registrado.
// El buscador sigue el patrón combobox con lista: al hacer clic se despliegan todos los clientes
// y al escribir la lista se va reduciendo. Flechas para recorrer, Enter para elegir (o elige solo
// si queda uno) y Escape para cerrar la lista.
// Con un cliente elegido, el slot pinta debajo de su tarjeta lo que depende de él (la sucursal).
// Con `fijo` (Editar pedido) solo se muestra el cliente: no se puede cambiar.

import { computed, nextTick, reactive, watch } from 'vue'

import BotonVue from '@/componentes/BotonVue.vue'
import CampoTextoVue from '@/componentes/CampoTextoVue.vue'
import EncabezadoSeccionVue from '@/componentes/EncabezadoSeccionVue.vue'
import IconoVue from '@/componentes/IconoVue.vue'
import { obtenerIdUsuarioSesion, obtenerNombreUsuario, obtenerRolUsuario, } from '@/modulos/autenticacion/servicios/servicioAutenticacion'
import { inicialesCliente } from '@/modulos/ventas/controladores/formatosPedido'
import { usarBuscadorClientes } from '@/modulos/ventas/controladores/usarBuscadorClientes'
import { IDS_CAMPOS } from '@/modulos/ventas/controladores/usarFormularioPedido'
import type { Cliente } from '@/modulos/ventas/interfaces/cliente'

interface Props {
  error?: string
  /** Cliente de un pedido ya registrado: se muestra sin el botón "Cambiar". */
  fijo?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  error: '',
  fijo: false,
})

const esCliente = obtenerRolUsuario() === 'cliente'
const esFijo = computed(() => props.fijo || esCliente)

const emit = defineEmits<{
  (e: 'errorBusqueda'): void
}>()

const cliente = defineModel<Cliente | null>({ required: true })
if (esCliente && !cliente.value) {
  const idSesion = obtenerIdUsuarioSesion()
  if (idSesion) {
    cliente.value = {
      id: idSesion,
      nombre: obtenerNombreUsuario() || `Cliente #${idSesion}`,
      telefono: '',
    }
  }
}

const buscador = reactive(usarBuscadorClientes({ alFallar: () => emit('errorBusqueda') }))

const ID_LISTA = 'pedido-cliente-resultados'
const ID_CAMBIAR = 'pedido-cliente-cambiar'
const ID_SELECCIONADO = 'pedido-cliente-seleccionado'
const idOpcion = (indice: number) => `pedido-cliente-opcion-${indice}`

// La opción activa siempre queda a la vista dentro de la lista.
watch(
  () => buscador.indiceActivo,
  (indice) => {
    if (indice >= 0) nextTick(() => document.getElementById(idOpcion(indice))?.scrollIntoView({ block: 'nearest' }))
  },
)

async function seleccionar(elegido: Cliente) {
  cliente.value = elegido
  buscador.limpiar()
  await nextTick()
  document.getElementById(ID_CAMBIAR)?.focus()
}

async function cambiar() {
  cliente.value = null
  await nextTick()
  document.getElementById(IDS_CAMPOS.cliente)?.focus()
}

function alPresionarTecla(evento: KeyboardEvent) {
  switch (evento.key) {
    case 'ArrowDown':
      evento.preventDefault()
      buscador.moverActivo(1)
      break
    case 'ArrowUp':
      evento.preventDefault()
      buscador.moverActivo(-1)
      break
    case 'Enter': {
      const elegido = buscador.opcionParaEnter
      if (elegido) {
        evento.preventDefault()
        seleccionar(elegido)
      }
      break
    }
    case 'Escape':
      if (buscador.listaAbierta) {
        evento.preventDefault()
        buscador.cerrarLista()
      }
      break
  }
}
</script>

<template>
  <section>
    <EncabezadoSeccionVue :paso="1" titulo="Cliente" icono="clientes" />

    <div v-if="!cliente && !esCliente" class="buscador">
      <CampoTextoVue
        :id="IDS_CAMPOS.cliente"
        v-model="buscador.criterio"
        etiqueta="Buscar cliente"
        marcador="Escribe el nombre o elige de la lista"
        icono="lupa"
        obligatorio
        compacto
        :error="error"
        :ayuda="buscador.mensajeAyuda"
        autocomplete="off"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="buscador.listaAbierta"
        :aria-controls="ID_LISTA"
        :aria-activedescendant="buscador.indiceActivo >= 0 ? idOpcion(buscador.indiceActivo) : undefined"
        @keydown="alPresionarTecla"
        @input="buscador.alEscribir()"
        @click="buscador.abrirLista()"
        @focus="buscador.abrirLista()"
        @blur="buscador.cerrarLista()"
      />

      <ul
        v-show="buscador.listaAbierta"
        :id="ID_LISTA"
        class="buscador__lista"
        role="listbox"
        aria-label="Clientes encontrados"
      >
        <!-- mousedown.prevent: el campo no pierde el foco antes del clic. -->
        <li
          v-for="(resultado, indice) in buscador.resultados"
          :id="idOpcion(indice)"
          :key="resultado.id"
          class="buscador__opcion"
          :class="{ 'buscador__opcion--activa': indice === buscador.indiceActivo }"
          role="option"
          :aria-selected="indice === buscador.indiceActivo"
          @mousedown.prevent
          @mousemove="buscador.indiceActivo = indice"
          @click="seleccionar(resultado)"
        >
          <span class="buscador__nombre">{{ resultado.nombre }}</span>
          <span v-if="resultado.telefono" class="buscador__detalle">{{ resultado.telefono }}</span>
        </li>
      </ul>
    </div>

    <div v-else-if="cliente" class="tarjeta-cliente">
      <span class="tarjeta-cliente__iniciales" aria-hidden="true">{{ inicialesCliente(cliente.nombre) }}</span>

      <div :id="ID_SELECCIONADO" class="tarjeta-cliente__datos">
        <p class="tarjeta-cliente__nombre">
          {{ cliente.nombre }}
          <IconoVue nombre="check" :tamano="16" class="tarjeta-cliente__check" />
          <span class="visualmente-oculto">(cliente seleccionado)</span>
        </p>
        <p v-if="cliente.telefono" class="tarjeta-cliente__detalle">{{ cliente.telefono }}</p>
      </div>

      <div v-if="!esFijo" class="tarjeta-cliente__accion">
        <BotonVue
          :id="ID_CAMBIAR"
          variante="secundario"
          compacto
          aria-label="Cambiar cliente"
          :aria-describedby="ID_SELECCIONADO"
          @click="cambiar"
        >
          Cambiar
        </BotonVue>
      </div>
    </div>

    <slot v-if="cliente" />

    <p v-if="fijo" class="seccion-cliente__nota">El cliente de un pedido registrado no se puede cambiar.</p>
    <p v-else-if="!esCliente" class="seccion-cliente__nota">
      ¿Cliente nuevo? Solicite su alta al personal administrativo; aquí solo se consultan clientes registrados.
    </p>
  </section>
</template>

<style scoped>
.buscador {
  position: relative;
}

.buscador__lista {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  left: 0;
  z-index: 5;
  max-height: 280px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-superficie);
  box-shadow: 0 8px 24px color-mix(in srgb, var(--gf-primario) 14%, transparent);
  list-style: none;
}

.buscador__opcion {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 6px;
  cursor: pointer;
}

.buscador__opcion--activa {
  background: color-mix(in srgb, var(--gf-claro) 22%, var(--gf-superficie));
}

.buscador__nombre {
  color: var(--gf-texto);
  font-size: 14px;
  font-weight: 600;
}

.buscador__detalle {
  color: var(--gf-texto-tenue);
  font-size: 12px;
}

.tarjeta-cliente {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--gf-claro);
  border-radius: 10px;
  background: color-mix(in srgb, var(--gf-claro) 10%, var(--gf-superficie));
}

.tarjeta-cliente__iniciales {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--gf-claro) 30%, var(--gf-superficie));
  color: var(--gf-primario);
  font-size: 14px;
  font-weight: 700;
}

.tarjeta-cliente__datos {
  flex: 1;
  min-width: 0;
}

.tarjeta-cliente__datos :where(p) {
  margin: 0;
}

.tarjeta-cliente__nombre {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--gf-texto);
  font-size: 15px;
  font-weight: 700;
}

.tarjeta-cliente__check {
  color: var(--gf-entregado-punto);
}

.tarjeta-cliente__detalle {
  margin-top: 2px;
  color: var(--gf-texto-tenue);
  font-size: 13px;
}

.tarjeta-cliente__accion {
  flex: none;
}

.seccion-cliente__nota {
  margin: 12px 0 0;
  color: var(--gf-texto-tenue);
  font-size: 12px;
}

@media (max-width: 560px) {
  .tarjeta-cliente {
    flex-wrap: wrap;
  }

  .tarjeta-cliente__accion {
    width: 100%;
  }
}
</style>
