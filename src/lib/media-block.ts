// Variantes de MediaBlock (frontend.md, «Variantes de MediaBlock»; ADR-005). La lista es la fuente
// del tipo: una variante que no está aquí es un error de tipos. Son cinco, el tope (ADR-005): una
// sexta exige un ADR nuevo.
export const mediaBlockVariants = ['hero', 'book', 'premise', 'story', 'closing'] as const

export type MediaBlockVariant = (typeof mediaBlockVariants)[number]

// Niveles de titular que admite MediaBlock: h2 por defecto, h3 cuando va bajo otro h2 y h1 solo
// en hero, el lema de la portada, y en story, el título de la página de relato (frontend.md,
// «Titulares sin saltos»).
export type MediaBlockHeadingLevel = 'h1' | 'h2' | 'h3'

// Anchos de referencia de las imágenes (px). Se usan los que quedan claramente por debajo del
// original y se añade el original, así que ningún ancho lo supera y una imagen de 600 px (las de
// Lamentos) también sale en varios anchos.
const widthSteps = [360, 540, 720, 960, 1280] as const

export const imageWidthsFor = (originalWidth: number): number[] => [
  ...widthSteps.filter((step) => step <= originalWidth * 0.9),
  originalWidth,
]
