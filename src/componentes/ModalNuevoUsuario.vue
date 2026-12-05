<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import logo from '@/recursos/logo-transparente.png'
import BotonVue from '@/componentes/BotonVue.vue'
import CampoTextoVue from '@/componentes/CampoTextoVue.vue'
import type { UsuarioAPI } from '@/modulos/administracion/servicios/servicioUsuarios'
import { normalizarRol } from '@/modulos/autenticacion/servicios/servicioAutenticacion'

// Tipos de usuario de la API. AsesorVentas es el asesor de ventas (las cuentas viejas llegan como
// "Empleado" o "Vendedor": es el mismo perfil). Repartidor opera el reparto (CU-10).
type TipoUsuario = 'Administrador' | 'AsesorVentas' | 'Repartidor' | 'Reporte'

/** El tipo como lo manda la API; 'Empleado' y 'Vendedor' son alias de 'AsesorVentas'. */
function tipoDeUsuario(texto: string): TipoUsuario | null {
  const porRol: Record<string, TipoUsuario> = {
    administrador: 'Administrador',
    asesorventas: 'AsesorVentas',
    repartidor: 'Repartidor',
    reportes: 'Reporte',
  }
  return porRol[normalizarRol(texto)] ?? null
}

interface Props {
  mostrar: boolean
  usuarioEditar?: UsuarioAPI | null
}

const props = defineProps<Props>()

const emit = defineEmits<{
  (e: 'cerrar'): void
  (e: 'guardar', datos: { tipoUsuario: string; nombre: string; usuario: string; contrasena: string }): void
}>()

const tipoSeleccionado = ref<TipoUsuario>('Administrador')
const nombre = ref('')
const usuario = ref('')
const contrasena = ref('')
const confirmacionDatos = ref(false) // Nueva variable para confirmación

// Escuchar cambios en la prop 'usuarioEditar' para precargar los datos o limpiar el formulario
watch(
  [() => props.usuarioEditar, () => props.mostrar],
  ([nuevoUsuario, estaVisible]) => {
    if (!estaVisible) return
    if (nuevoUsuario) {
      nombre.value = nuevoUsuario.Nombre || ''
      usuario.value = nuevoUsuario.Usuario || ''
      // La contraseña no se trae (la API solo guarda su hash): vacía conserva la actual.
      contrasena.value = ''

      tipoSeleccionado.value = tipoDeUsuario(nuevoUsuario.TipoUsuario || '') ?? 'Administrador'
      confirmacionDatos.value = false
    } else {
      nombre.value = ''
      usuario.value = ''
      contrasena.value = ''
      tipoSeleccionado.value = 'Administrador'
      confirmacionDatos.value = false
    }
  },
  { immediate: true }
)

// Escape cierra la ventana, igual que Cancelar.
function alPresionarTecla(evento: KeyboardEvent) {
  if (evento.key === 'Escape' && props.mostrar) emit('cerrar')
}
onMounted(() => document.addEventListener('keydown', alPresionarTecla))
onBeforeUnmount(() => document.removeEventListener('keydown', alPresionarTecla))

const handleGuardar = () => {
  emit('guardar', {
    tipoUsuario: tipoSeleccionado.value,
    nombre: nombre.value,
    usuario: usuario.value,
    contrasena: contrasena.value,
  })
  emit('cerrar')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="mostrar" class="overlay" @click.self="emit('cerrar')">
      <div class="modal">
        <!-- Logo -->
        <div class="modal__logo-wrap">
          <img :src="logo" alt="Global Foods México" class="modal__logo" />
        </div>

        <!-- Tarjeta del formulario -->
        <div class="modal__caja">
          <!-- Pestañas de Tipo de Usuario -->
          <div class="modal__tabs">
            <button
              type="button"
              class="modal__tab"
              :class="{ 'modal__tab--activo': tipoSeleccionado === 'Administrador' }"
              @click="tipoSeleccionado = 'Administrador'"
            >
              Admin
            </button>
            <button
              type="button"
              class="modal__tab"
              :class="{ 'modal__tab--activo': tipoSeleccionado === 'AsesorVentas' }"
              @click="tipoSeleccionado = 'AsesorVentas'"
            >
              Asesor de ventas
            </button>
            <button
              type="button"
              class="modal__tab"
              :class="{ 'modal__tab--activo': tipoSeleccionado === 'Repartidor' }"
              @click="tipoSeleccionado = 'Repartidor'"
            >
              Repartidor
            </button>
            <button
              type="button"
              class="modal__tab"
              :class="{ 'modal__tab--activo': tipoSeleccionado === 'Reporte' }"
              @click="tipoSeleccionado = 'Reporte'"
            >
              Reporte
            </button>
          </div>

          <form @submit.prevent="handleGuardar" class="modal__form">
            <CampoTextoVue
              id="usuario-nombre"
              v-model="nombre"
              etiqueta="Nombre"
              marcador="Nombre completo"
            />

            <CampoTextoVue
              id="usuario-email"
              v-model="usuario"
              etiqueta="Usuario"
              tipo="text"
              marcador="Usuario"
            />

            <CampoTextoVue
              id="usuario-contrasena"
              v-model="contrasena"
              :etiqueta="usuarioEditar ? 'Nueva contraseña (opcional)' : 'Contraseña'"
              tipo="password"
              icono="candado"
              :marcador="usuarioEditar ? 'Dejar vacía para conservar la actual' : '********'"
            />

            <!-- Nuevo Checkbox de confirmación -->
            <label class="modal__confirmacion">
              <input type="checkbox" v-model="confirmacionDatos" class="modal__confirmacion-input" />
              <span class="modal__confirmacion-texto">Confirmo que los datos ingresados son correctos</span>
            </label>

            <div class="modal__boton-wrap">
              <BotonVue tipo="button" variante="secundario" @click="emit('cerrar')">Cancelar</BotonVue>
              <BotonVue
                tipo="submit"
                variante="primario"
                :deshabilitado="!confirmacionDatos || (!usuarioEditar && !contrasena)"
              >
                {{ usuarioEditar ? 'Guardar Cambios' : 'Registrar' }}
              </BotonVue>
            </div>
          </form>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(2px);
  padding: 16px;
}

.modal {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-width: 440px;
  padding: 32px 24px;
  border-radius: 16px;
  background: var(--gf-superficie);
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
}

.modal__logo-wrap {
  display: flex;
  justify-content: center;
  margin-bottom: 24px;
}

.modal__logo {
  height: 48px;
  object-fit: contain;
}

.modal__caja {
  width: 100%;
  padding: 24px;
  border: 1px solid var(--gf-borde);
  border-radius: 12px;
  background: var(--gf-superficie);
}

.modal__tabs {
  display: flex;
  justify-content: center;
  gap: 16px;
  border-bottom: 1px solid var(--gf-borde);
  margin-bottom: 20px;
  padding-bottom: 8px;
}

.modal__tab {
  position: relative;
  padding: 4px 8px;
  border: 0;
  background: none;
  font-size: 14px;
  font-weight: 500;
  color: var(--gf-texto-tenue);
  cursor: pointer;
  transition: color 0.15s ease;
}

.modal__tab:hover {
  color: var(--gf-texto);
}

.modal__tab--activo {
  color: var(--gf-primario);
  font-weight: 700;
}

.modal__tab--activo::after {
  content: '';
  position: absolute;
  bottom: -9px;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--gf-primario);
  border-radius: 2px;
}

.modal__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* Estilos del nuevo checkbox de confirmación */
.modal__confirmacion {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 4px;
  padding: 12px 14px;
  background-color: var(--gf-fondo);
  border: 1px solid var(--gf-borde);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.modal__confirmacion:hover {
  border-color: var(--gf-primario);
  background-color: color-mix(in srgb, var(--gf-fondo) 80%, var(--gf-primario));
}

.modal__confirmacion-input {
  width: 18px;
  height: 18px;
  accent-color: var(--gf-primario);
  cursor: pointer;
}

.modal__confirmacion-texto {
  font-size: 13.5px;
  color: var(--gf-texto);
  font-weight: 500;
  user-select: none;
}

.modal__boton-wrap {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 8px;
}
</style>