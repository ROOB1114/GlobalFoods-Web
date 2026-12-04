<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import BotonVue from '@/componentes/BotonVue.vue'
import EncabezadoSeccionVue from '@/componentes/EncabezadoSeccionVue.vue'
import {
  ErrorPedidos,
  asignarPedido,
  obtenerPersonalAsignable,
  type PersonalAsignable,
} from '@/modulos/ventas/servicios/servicioPedidos'

// Asesor de ventas y repartidor del pedido. Quedan registrados al cerrar el pedido (Entregado): el
// asesor es obligatorio y es el que usa el corte de caja. Después solo el administrador puede
// corregirlos (editable = true).

const props = defineProps<{
  idPedido: number
  idAsesor: number | null
  nombreAsesor: string | null
  idRepartidor: number | null
  nombreRepartidor: string | null
  /** false: solo se muestra quién está asignado. */
  editable: boolean
}>()

const emit = defineEmits<{
  (e: 'guardado'): void
  (e: 'error', mensaje: string, motivo: string | null): void
}>()

const SIN_ASIGNAR = 'Sin asignar'

const asesores = ref<PersonalAsignable[]>([])
const repartidores = ref<PersonalAsignable[]>([])
const cargandoPersonal = ref(false)
const errorPersonal = ref(false)
const guardando = ref(false)

const asesor = ref<number | null>(props.idAsesor)
const repartidor = ref<number | null>(props.idRepartidor)

watch(
  () => [props.idAsesor, props.idRepartidor] as const,
  ([nuevoAsesor, nuevoRepartidor]) => {
    asesor.value = nuevoAsesor
    repartidor.value = nuevoRepartidor
  },
)

const hayCambios = computed(
  () => asesor.value !== null && (asesor.value !== props.idAsesor || repartidor.value !== props.idRepartidor),
)

/** Si el asignado ya no está activo, se conserva en la lista para no perderlo al guardar. */
function conAsignado(lista: PersonalAsignable[], id: number | null, nombre: string | null) {
  if (id === null || lista.some((p) => p.id === id)) return lista
  return [{ id, nombre: `${nombre ?? `Usuario #${id}`} (inactivo)` }, ...lista]
}
const opcionesAsesor = computed(() => conAsignado(asesores.value, props.idAsesor, props.nombreAsesor))
const opcionesRepartidor = computed(() =>
  conAsignado(repartidores.value, props.idRepartidor, props.nombreRepartidor),
)

async function cargarPersonal() {
  if (!props.editable) return
  cargandoPersonal.value = true
  errorPersonal.value = false
  try {
    const personal = await obtenerPersonalAsignable()
    asesores.value = personal.asesores
    repartidores.value = personal.repartidores
  } catch {
    errorPersonal.value = true
  } finally {
    cargandoPersonal.value = false
  }
}

onMounted(cargarPersonal)
watch(() => props.editable, cargarPersonal)

async function guardar() {
  if (!hayCambios.value || guardando.value) return
  guardando.value = true
  try {
    await asignarPedido(props.idPedido, { idAsesor: asesor.value, idRepartidor: repartidor.value })
    emit('guardado')
  } catch (error) {
    const errorPedidos = error instanceof ErrorPedidos ? error : null
    emit(
      'error',
      errorPedidos?.mensajeApi || 'No fue posible guardar la asignación. Intente nuevamente.',
      errorPedidos?.motivo ?? null,
    )
  } finally {
    guardando.value = false
  }
}
</script>

<template>
  <section class="tarjeta asignacion">
    <EncabezadoSeccionVue titulo="Asignación" icono="usuario" />

    <dl v-if="!editable" class="asignacion__datos">
      <div>
        <dt>Asesor de ventas</dt>
        <dd>{{ nombreAsesor ?? SIN_ASIGNAR }}</dd>
      </div>
      <div>
        <dt>Repartidor</dt>
        <dd>{{ nombreRepartidor ?? SIN_ASIGNAR }}</dd>
      </div>
    </dl>

    <form v-else class="asignacion__formulario" @submit.prevent="guardar">
      <p v-if="errorPersonal" class="asignacion__error" role="alert">
        No fue posible consultar el personal.
        <BotonVue variante="secundario" compacto @click="cargarPersonal">Reintentar</BotonVue>
      </p>

      <label class="asignacion__campo">
        <span class="asignacion__etiqueta">Asesor de ventas</span>
        <select v-model="asesor" class="asignacion__lista" :disabled="cargandoPersonal || guardando">
          <option :value="null" disabled>Seleccione el asesor de ventas</option>
          <option v-for="opcion in opcionesAsesor" :key="opcion.id" :value="opcion.id">{{ opcion.nombre }}</option>
        </select>
      </label>

      <label class="asignacion__campo">
        <span class="asignacion__etiqueta">Repartidor</span>
        <select v-model="repartidor" class="asignacion__lista" :disabled="cargandoPersonal || guardando">
          <option :value="null">{{ SIN_ASIGNAR }}</option>
          <option v-for="opcion in opcionesRepartidor" :key="opcion.id" :value="opcion.id">
            {{ opcion.nombre }}
          </option>
        </select>
      </label>

      <div class="asignacion__acciones">
        <BotonVue tipo="submit" variante="secundario" compacto :deshabilitado="!hayCambios" :cargando="guardando">
          {{ guardando ? 'Guardando…' : 'Guardar asignación' }}
        </BotonVue>
      </div>
    </form>
  </section>
</template>

<style scoped>
.tarjeta {
  padding: 20px;
  border: 1px solid var(--gf-borde);
  border-radius: var(--gf-radio);
  background: var(--gf-superficie);
}

.asignacion__datos,
.asignacion__formulario {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px 24px;
  margin: 0;
}

.asignacion__datos dt,
.asignacion__etiqueta {
  color: var(--gf-texto-tenue);
  font-size: 13px;
}

.asignacion__datos dd {
  margin: 2px 0 0;
  color: var(--gf-texto);
  font-size: 15px;
}

.asignacion__campo {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.asignacion__lista {
  width: 100%;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  background: var(--gf-campo-fondo);
  color: var(--gf-texto);
  font: inherit;
  font-size: 15px;
  cursor: pointer;
}

.asignacion__lista:focus {
  border-color: var(--gf-secundario);
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--gf-secundario) 22%, transparent);
}

.asignacion__acciones,
.asignacion__error {
  grid-column: 1 / -1;
}

.asignacion__error {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0;
  color: var(--gf-cancelado-punto);
  font-size: 14px;
}

@media (max-width: 640px) {
  .asignacion__datos,
  .asignacion__formulario {
    grid-template-columns: 1fr;
  }
}
</style>
