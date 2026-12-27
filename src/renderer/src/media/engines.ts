const local = (file: string) => new URL('./media/' + file, document.baseURI).href

export async function loadPdf(bytes: Uint8Array) {
  const pdf = await import('pdfjs-dist')
  pdf.GlobalWorkerOptions.workerSrc = local('pdf.worker.min.mjs')
  return pdf.getDocument({
    data: new Uint8Array(bytes),
    cMapUrl: local('cmaps/'), cMapPacked: true,
    standardFontDataUrl: local('standard_fonts/'), wasmUrl: local('wasm/'),
    useWorkerFetch: true
  }).promise
}

export async function recognizeImage(bytes: Uint8Array, mime: string, progress: (percent: number) => void) {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker(['chi_sim', 'eng'], undefined, {
    workerPath: local('worker.min.js'), workerBlobURL: false,
    corePath: local('tesseract-core-simd-lstm.wasm.js'), langPath: local(''),
    cacheMethod: 'none',
    logger: ({ status, progress: amount }) => {
      if (status === 'recognizing text') progress(Math.round(amount * 100))
    },
    errorHandler: () => { /* worker errors also reject the pending job */ }
  })
  try {
    // Convert GIF/WebP and transparent images to opaque pixels before OCR.
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }))
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 6000 / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    const result = await worker.recognize(canvas)
    return result.data.text.trim().replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, '')
  } finally {
    await worker.terminate()
  }
}
