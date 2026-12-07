// URL del vídeo de un relato (frontend.md, «Vídeo del relato»). Funciones puras: reciben el
// identificador del Short (`short` de stories), nunca una URL.

// Página pública del Short en YouTube: el enlace de la fachada, el que funciona sin JavaScript.
export const shortUrl = (id: string): string => `https://www.youtube.com/shorts/${id}`

// Reproductor sin cookies de youtube-nocookie.com, sin parámetros: el `embedUrl` del JSON-LD.
export const embedUrl = (id: string): string => `https://www.youtube-nocookie.com/embed/${id}`

// El mismo reproductor, que arranca solo: la fachada lo carga al pulsarla.
export const playerUrl = (id: string): string => `${embedUrl(id)}?autoplay=1`
