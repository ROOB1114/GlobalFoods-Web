import { formatearMoneda } from '@/modulos/ventas/controladores/formatosPedido'

// Pago al registrar la entrega, igual que en la app móvil: se escribe lo que se recibió en
// efectivo y lo que falte para el total pasa solo a tarjeta o transferencia. Los dos montos deben
// sumar exactamente el total; si los dos llevan algo, es pago mixto.
//
// Se guarda con POST /api/pagos-pedidos-app (ver registrarPago() en servicioPedidos). TipoPago:
// 1 efectivo, 2 tarjeta o transferencia, 3 mixto. 0 (pendiente) solo existe en la web mientras
// los montos no cuadran; nunca se manda. Si se cobró algo con tarjeta o transferencia, la
// referencia es obligatoria (RN-12) y va en ReferenciasPago.

export const TIPO_PAGO = {
  pendiente: 0,
  efectivo: 1,
  tarjeta: 2,
  mixto: 3,
} as const

export type TipoPago = (typeof TIPO_PAGO)[keyof typeof TIPO_PAGO]

export const ETIQUETAS_TIPO_PAGO: Record<TipoPago, string> = {
  [TIPO_PAGO.pendiente]: 'Pendiente',
  [TIPO_PAGO.efectivo]: 'Efectivo',
  [TIPO_PAGO.tarjeta]: 'Tarjeta o transferencia',
  [TIPO_PAGO.mixto]: 'Mixto',
}

/** Si es false, la ventana de cobro no deja registrar un pago mixto (efectivo y tarjeta juntos). */
export const PAGO_MIXTO_DISPONIBLE = true

export const MENSAJE_MIXTO_NO_DISPONIBLE =
  'El pago mixto no está disponible. Cobre todo en efectivo o todo con tarjeta o transferencia.'

/** Lo que se cobró al entregar. */
export interface PagoEntrega {
  efectivo: number
  tarjeta: number
  tipo: TipoPago
  /** Referencia de la tarjeta o transferencia (RN-12); '' si no se escribió. */
  referencia: string
}

/**
 * El pago listo para guardar, o los errores a mostrar. `error` es el de los montos y
 * `errorReferencia` el de la referencia; `pago` solo viene si los dos están vacíos.
 */
export interface RevisionPago {
  pago: PagoEntrega | null
  error: string
  errorReferencia: string
  /** Tipo de pago si los montos cuadran (aunque falte la referencia); si no, pendiente. */
  tipo: TipoPago
}

/** Máximo de caracteres de la referencia de pago. */
export const MAXIMO_REFERENCIA = 100

export const MENSAJE_REFERENCIA_OBLIGATORIA = 'Capture la referencia de la transferencia.'

/**
 * RN-12 / RF-VEN-01: la referencia es obligatoria si se cobró algo con tarjeta o transferencia
 * (pago con tarjeta o mixto); en los pagos solo en efectivo es opcional.
 */
export function referenciaObligatoria(tarjeta: number): boolean {
  return aCentavos(tarjeta) > 0
}

function aCentavos(valor: number): number {
  return Math.round(valor * 100)
}

/** Deja solo dígitos y un punto decimal con hasta dos decimales, para los campos de monto. */
export function limpiarMonto(texto: string): string {
  let resultado = ''
  let conPunto = false
  let decimales = 0
  for (const caracter of texto) {
    if (caracter >= '0' && caracter <= '9') {
      if (!conPunto) resultado += caracter
      else if (decimales < 2) {
        resultado += caracter
        decimales++
      }
    } else if (caracter === '.' && !conPunto) {
      conPunto = true
      resultado += resultado === '' ? '0.' : '.'
    }
  }
  return resultado
}

/** Monto escrito; vacío cuenta como 0. null si no es un número con hasta dos decimales. */
export function leerMonto(texto: string): number | null {
  const limpio = texto.trim()
  if (limpio === '') return 0
  if (!/^\d+(\.\d{0,2})?$/.test(limpio)) return null
  return Number(limpio)
}

/** Monto para un campo de captura: sin signo de pesos ni comas, con dos decimales. */
export function montoParaCampo(valor: number): string {
  return (Math.max(0, aCentavos(valor)) / 100).toFixed(2)
}

/** Al escribir el efectivo, lo que falta para el total; vacío si el efectivo no es válido. */
export function restanteParaTarjeta(total: number, textoEfectivo: string): string {
  const efectivo = leerMonto(textoEfectivo)
  if (efectivo === null) return ''
  return montoParaCampo((aCentavos(total) - aCentavos(efectivo)) / 100)
}

export function tipoDePago(efectivo: number, tarjeta: number): TipoPago {
  if (efectivo > 0 && tarjeta > 0) return TIPO_PAGO.mixto
  if (efectivo > 0) return TIPO_PAGO.efectivo
  if (tarjeta > 0) return TIPO_PAGO.tarjeta
  return TIPO_PAGO.pendiente
}

/** Revisa los montos: que sean válidos y que juntos sumen exactamente el total. '' si cuadran. */
function errorDeMontos(total: number, efectivo: number | null, tarjeta: number | null): string {
  if (efectivo === null) return 'Escriba un monto válido en Efectivo.'
  if (tarjeta === null) return 'Escriba un monto válido en Tarjeta o transferencia.'

  const cobrado = aCentavos(efectivo) + aCentavos(tarjeta)
  const diferencia = aCentavos(total) - cobrado
  if (cobrado === 0) return 'Escriba cuánto se cobró en efectivo o con tarjeta o transferencia.'
  if (diferencia > 0) return `Faltan ${formatearMoneda(diferencia / 100)} por asignar a un método de pago.`
  if (diferencia < 0) return `Los montos suman ${formatearMoneda(-diferencia / 100)} más que el total.`
  return ''
}

/**
 * Revisa que los montos sean válidos y sumen exactamente el total del pedido, y que traiga la
 * referencia si se cobró algo con tarjeta o transferencia (RN-12).
 */
export function revisarPago(
  total: number,
  textoEfectivo: string,
  textoTarjeta: string,
  textoReferencia = '',
): RevisionPago {
  const efectivo = leerMonto(textoEfectivo)
  const tarjeta = leerMonto(textoTarjeta)
  const referencia = textoReferencia.trim()

  const error = errorDeMontos(total, efectivo, tarjeta)
  const errorReferencia =
    tarjeta !== null && referenciaObligatoria(tarjeta) && referencia === '' ? MENSAJE_REFERENCIA_OBLIGATORIA : ''
  const tipo = error || efectivo === null || tarjeta === null ? TIPO_PAGO.pendiente : tipoDePago(efectivo, tarjeta)

  if (error || errorReferencia || efectivo === null || tarjeta === null) {
    return { pago: null, error, errorReferencia, tipo }
  }
  return { pago: { efectivo, tarjeta, tipo, referencia }, error: '', errorReferencia: '', tipo }
}

// Comprobante de entrega: foto del recibo firmado por el cliente, como en la app móvil. Es
// opcional. Se sube con POST /api/archivos antes de registrar el pago. La API solo acepta JPEG de
// hasta 2 MiB, así que la web convierte la foto a JPEG y la reduce antes de subirla
// (prepararComprobante).

/** Si es false, la ventana de cobro no ofrece el comprobante y registrarPago() no lo sube. */
export const COMPROBANTE_DISPONIBLE = true

/** Tamaño máximo que acepta la API, en MiB (1 MiB = 1024 × 1024 bytes). */
export const MAXIMO_COMPROBANTE_MB = 2
const MAXIMO_COMPROBANTE_BYTES = MAXIMO_COMPROBANTE_MB * 1024 * 1024

/** Foto original más pesada que esto no se intenta convertir (el navegador podría quedarse sin memoria). */
const MAXIMO_ORIGINAL_MB = 25

/** Lado más largo con el que se empieza a convertir; suficiente para leer un recibo. */
const LADO_MAXIMO_INICIAL = 2048
/** Por debajo de este lado ya no se reduce más. */
const LADO_MINIMO = 480
const CALIDADES_JPEG = [0.85, 0.75, 0.65, 0.55]

export const MENSAJE_COMPROBANTE_ILEGIBLE =
  'No se pudo leer la imagen en este navegador. Tome la foto de nuevo o elija una en formato JPG o PNG.'

/** Revisa la foto elegida antes de convertirla; regresa el mensaje de error o '' si se puede usar. */
export function revisarComprobante(archivo: File): string {
  if (!archivo.type.startsWith('image/')) return 'El comprobante debe ser una imagen (JPG, PNG o similar).'
  if (archivo.size > MAXIMO_ORIGINAL_MB * 1024 * 1024) {
    return `La imagen pesa más de ${MAXIMO_ORIGINAL_MB} MB. Elija una más ligera.`
  }
  return ''
}

/** Error al preparar la foto; su mensaje ya es para mostrarse en la ventana. */
export class ErrorComprobante extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorComprobante'
  }
}

interface ImagenLeida {
  fuente: CanvasImageSource
  ancho: number
  alto: number
  liberar: () => void
}

/** Lee la foto con createImageBitmap (respeta la orientación de la cámara) o, si no, con <img>. */
async function leerImagen(archivo: File): Promise<ImagenLeida> {
  if (typeof createImageBitmap === 'function') {
    try {
      const mapa = await createImageBitmap(archivo)
      return { fuente: mapa, ancho: mapa.width, alto: mapa.height, liberar: () => mapa.close() }
    } catch {
      // Se intenta con <img>.
    }
  }

  const url = URL.createObjectURL(archivo)
  try {
    const imagen = new Image()
    imagen.src = url
    await imagen.decode()
    return { fuente: imagen, ancho: imagen.naturalWidth, alto: imagen.naturalHeight, liberar: () => {} }
  } catch {
    throw new ErrorComprobante(MENSAJE_COMPROBANTE_ILEGIBLE)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function aJpeg(lienzo: HTMLCanvasElement, calidad: number): Promise<Blob | null> {
  return new Promise((resolver) => lienzo.toBlob(resolver, 'image/jpeg', calidad))
}

/** "recibo.png" → "recibo.jpg". */
function nombreJpeg(nombre: string): string {
  const base = nombre.replace(/\.[^./\\]+$/, '').trim() || 'comprobante'
  return `${base}.jpg`
}

/**
 * Convierte la foto a JPEG y la reduce (primero la calidad, luego el tamaño) hasta que pese
 * MAXIMO_COMPROBANTE_MB o menos. Lanza ErrorComprobante si el navegador no puede leerla o no logra
 * dejarla en ese peso.
 */
export async function prepararComprobante(archivo: File): Promise<File> {
  const imagen = await leerImagen(archivo)
  try {
    if (!imagen.ancho || !imagen.alto) throw new ErrorComprobante(MENSAJE_COMPROBANTE_ILEGIBLE)

    const lienzo = document.createElement('canvas')
    const contexto = lienzo.getContext('2d')
    if (!contexto) throw new ErrorComprobante(MENSAJE_COMPROBANTE_ILEGIBLE)

    let escala = Math.min(1, LADO_MAXIMO_INICIAL / Math.max(imagen.ancho, imagen.alto))
    for (;;) {
      lienzo.width = Math.max(1, Math.round(imagen.ancho * escala))
      lienzo.height = Math.max(1, Math.round(imagen.alto * escala))
      // Fondo blanco: el JPEG no tiene transparencia (un PNG transparente quedaría negro).
      contexto.fillStyle = '#ffffff'
      contexto.fillRect(0, 0, lienzo.width, lienzo.height)
      contexto.drawImage(imagen.fuente, 0, 0, lienzo.width, lienzo.height)

      for (const calidad of CALIDADES_JPEG) {
        const jpeg = await aJpeg(lienzo, calidad)
        if (!jpeg) throw new ErrorComprobante(MENSAJE_COMPROBANTE_ILEGIBLE)
        if (jpeg.size <= MAXIMO_COMPROBANTE_BYTES) {
          return new File([jpeg], nombreJpeg(archivo.name), { type: 'image/jpeg', lastModified: Date.now() })
        }
      }

      if (Math.max(lienzo.width, lienzo.height) <= LADO_MINIMO) {
        throw new ErrorComprobante(
          `No se pudo reducir la imagen a ${MAXIMO_COMPROBANTE_MB} MB. Elija otra foto.`,
        )
      }
      escala *= 0.75
    }
  } finally {
    imagen.liberar()
  }
}

/** true si la foto ya está lista para subir (JPEG de MAXIMO_COMPROBANTE_MB o menos). */
export function comprobanteListo(archivo: File): boolean {
  return archivo.type === 'image/jpeg' && archivo.size <= MAXIMO_COMPROBANTE_BYTES
}

/** 1536000 → "1.5 MB"; 20480 → "20 KB". */
export function textoTamanoArchivo(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}
