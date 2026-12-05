<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BotonVue from '@/componentes/BotonVue.vue'
import CampoTextoVue from '@/componentes/CampoTextoVue.vue'
import imagenCamarones from '@/recursos/CamaronesInicioSesion.jpg'
import logotipo from '@/recursos/logo-transparente.png'
import {
  guardarToken,
  iniciarSesionUsuario,
} from '@/modulos/autenticacion/servicios/servicioAutenticacion'

const enrutador = useRouter()
const ruta = useRoute()
const usuario = ref('')
const contrasena = ref('')
const cargando = ref(false)

// ?sesion=expirada: expiró el token o se superaron 30 min de inactividad (RF-ACC-02).
const error = ref(ruta.query.sesion === 'expirada' ? 'Su sesión expiró. Inicie sesión nuevamente.' : '')
// ?sesion=cerrada: el usuario cerró sesión manualmente (CU-02 paso 5).
const aviso = ref(ruta.query.sesion === 'cerrada' ? 'Sesión cerrada correctamente.' : '')

// No hay restablecimiento por correo: el administrador cambia la contraseña desde Usuarios o
// Clientes cuando el usuario lo pide al área de sistemas.
const MENSAJE_OLVIDO_CONTRASENA =
  'Para restablecer su contraseña, comuníquese con el área de sistemas de Global Foods México.'

function alOlvidarContrasena() {
  error.value = ''
  aviso.value = MENSAJE_OLVIDO_CONTRASENA
}

const iniciarSesion = async () => {
  error.value = ''
  aviso.value = ''

  const usuarioLimpio = usuario.value.trim()
  const contrasenaLimpia = contrasena.value.trim()

  if (!usuarioLimpio || !contrasenaLimpia) {
    error.value = 'Capture su usuario y contraseña.'
    return
  }

  cargando.value = true

  try {
    const respuestaInicioSesion = await iniciarSesionUsuario(usuarioLimpio, contrasenaLimpia)
    guardarToken(respuestaInicioSesion.accessToken, respuestaInicioSesion.nombre, respuestaInicioSesion.tipoUsuario)
    enrutador.push('/panel')
  } catch (errorCapturado) {
    error.value = errorCapturado instanceof Error ? errorCapturado.message : 'No se pudo iniciar sesión.'
  } finally {
    cargando.value = false
  }
}
</script>

<template>
  <div class="inicio-sesion">
    <div class="inicio-sesion__foto">
      <img :src="imagenCamarones" alt="" class="inicio-sesion__imagen" />
    </div>
    <div class="inicio-sesion__panel">
      <div class="inicio-sesion__contenido">
        <img :src="logotipo" alt="Global Foods México" class="inicio-sesion__logotipo" />

        <p v-if="aviso" class="inicio-sesion__aviso" role="status">
          {{ aviso }}
        </p>

        <form class="inicio-sesion__formulario" @submit.prevent="iniciarSesion">
          <CampoTextoVue
            id="usuario"
            v-model="usuario"
            etiqueta="Usuario"
            marcador="Usuario"
            icono="usuario"
            autocomplete="username"
            :deshabilitado="cargando"
          />

          <CampoTextoVue
            id="contrasenia"
            v-model="contrasena"
            etiqueta="Contraseña"
            tipo="password"
            icono="candado"
            autocomplete="current-password"
            :deshabilitado="cargando"
          >
            <template #accion>
              <button
                type="button"
                class="inicio-sesion__enlace inicio-sesion__enlace--chico"
                @click="alOlvidarContrasena"
              >
                ¿Olvidó su contraseña?
              </button>
            </template>
          </CampoTextoVue>

          <p v-if="error" class="inicio-sesion__error" role="alert">
            {{ error }}
          </p>

          <BotonVue
            tipo="submit"
            variante="primario"
            class="inicio-sesion__boton"
            :cargando="cargando"
            :deshabilitado="cargando"
          >
            Ingresar
          </BotonVue>
        </form>
      </div>

      <footer class="inicio-sesion__pie">
        <button type="button" class="inicio-sesion__enlace inicio-sesion__enlace--pie">
          Términos y Condiciones
        </button>
        <span class="inicio-sesion__separador" aria-hidden="true">|</span>
        <button type="button" class="inicio-sesion__enlace inicio-sesion__enlace--pie">
          Política de Privacidad
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.inicio-sesion {
  display: grid;
  grid-template-columns: 1fr 1fr;
  min-height: 100vh;
  min-height: 100dvh;
}

.inicio-sesion__foto {
  position: relative;
  overflow: hidden;
  min-height: 0;
}

.inicio-sesion__imagen {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.inicio-sesion__panel {
  display: flex;
  flex-direction: column;
  padding: 32px 24px 24px;
  background: var(--gf-superficie);
}

.inicio-sesion__contenido {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  width: 100%;
  max-width: 340px;
  margin: 0 auto;
}

.inicio-sesion__logotipo {
  display: block;
  width: 210px;
  max-width: 100%;
  margin: 0 auto 40px;
}

.inicio-sesion__aviso {
  margin: 0 0 18px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--gf-entregado-punto, #16a34a) 45%, transparent);
  border-radius: 8px;
  background: var(--gf-entregado-bg, #f0fdf4);
  color: var(--gf-entregado-fg, #166534);
  font-size: 13px;
  font-weight: 500;
  text-align: center;
}

.inicio-sesion__formulario {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.inicio-sesion__error {
  margin: 0;
  font-size: 12px;
  color: var(--gf-cancelado-punto);
}

.inicio-sesion__boton {
  margin-top: 6px;
}

.inicio-sesion__registro {
  margin: 40px 0 0;
  font-size: 13px;
  text-align: center;
}

.inicio-sesion__registro-texto {
  color: var(--gf-secundario);
}

.inicio-sesion__pie {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding-top: 24px;
  font-size: 11px;
  color: var(--gf-texto-tenue);
}

.inicio-sesion__separador {
  color: var(--gf-borde);
}

.inicio-sesion__enlace {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: var(--gf-secundario);
  cursor: pointer;
}

.inicio-sesion__enlace:hover {
  text-decoration: underline;
}

.inicio-sesion__enlace:focus-visible {
  outline: 2px solid var(--gf-secundario);
  outline-offset: 2px;
  border-radius: 2px;
}

.inicio-sesion__enlace--chico {
  font-size: 12px;
}

.inicio-sesion__enlace--fuerte {
  margin-left: 4px;
  font-weight: 700;
  color: var(--gf-primario);
}

.inicio-sesion__enlace--pie {
  font-size: 11px;
  color: inherit;
}

@media (max-width: 860px) {
  .inicio-sesion {
    grid-template-columns: 1fr;
  }

  .inicio-sesion__foto {
    display: none;
  }
}
</style>