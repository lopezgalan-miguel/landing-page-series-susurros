// URL del vídeo de un relato (frontend.md, «Vídeo del relato»). Funciones puras: reciben el
// identificador del Short (`short` de stories), nunca una URL.

// Página pública del Short en YouTube: el enlace de la fachada, el que funciona sin JavaScript.
export const shortUrl = (id: string): string => `https://www.youtube.com/shorts/${id}`

// Reproductor sin cookies de youtube-nocookie.com, que arranca solo: se carga al pulsar la fachada.
export const playerUrl = (id: string): string => {
  const url = new URL(`https://www.youtube-nocookie.com/embed/${id}`)
  url.searchParams.set('autoplay', '1')
  return url.href
}
