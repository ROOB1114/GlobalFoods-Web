import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

import viteConfig from './vite.config'

// Pruebas unitarias de la web (Vitest + Vue Test Utils + jsdom).
// Ninguna prueba llama a la API real: fetch se reemplaza en cada prueba por una API simulada
// (src/pruebas/utilidades/apiSimulada.ts), y VITE_API_URL apunta a un servidor ficticio.

/** Orden de la matriz de pruebas del documento: sesión, catálogo de Clientes y funcionalidades. */
const ORDEN_CASOS_DE_USO = ['cu01', 'cu02', 'cu03', 'cu16', 'cu17', 'cu18', 'cu05', 'cu10']

class OrdenDeLaMatriz extends BaseSequencer {
  override async sort(archivos: TestSpecification[]): Promise<TestSpecification[]> {
    const posicion = (archivo: TestSpecification) => {
      const indice = ORDEN_CASOS_DE_USO.findIndex((cu) => archivo.moduleId.includes(`/${cu}-`))
      return indice === -1 ? ORDEN_CASOS_DE_USO.length : indice
    }
    return [...archivos].sort((a, b) => posicion(a) - posicion(b))
  }
}

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      root: fileURLToPath(new URL('./', import.meta.url)),
      include: ['src/pruebas/**/*.spec.ts'],
      env: { VITE_API_URL: 'http://api.pruebas.local' },
      restoreMocks: true,
      unstubGlobals: true,
      // Un archivo a la vez, para que el reporte salga en el orden de la matriz de pruebas.
      fileParallelism: false,
      sequence: { sequencer: OrdenDeLaMatriz },
    },
  }),
)
