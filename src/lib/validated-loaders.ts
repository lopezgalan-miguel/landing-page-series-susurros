import type { Loader, LoaderContext } from 'astro/loaders';
import {
  assertValidContent,
  missingAttribution,
  type BookInput,
  type StoryInput,
} from './content-validation';

// Engancha las validaciones entre entradas (content-validation.ts) a la carga de las colecciones,
// para que `astro build` falle aunque ninguna página use books ni stories (content-model.md,
// «Validaciones»). reference() de Astro 7 no basta: si el libro no existe, solo registra un error
// y la compilación sigue (content-layer.js, #validateReferences).
//
// Astro ejecuta los loaders de todas las colecciones en paralelo. Cada loader envuelto carga su
// colección con el loader original y guarda su almacén; el último de los dos en terminar valida
// el conjunto. Se lee el almacén entero, no solo lo que el loader acaba de analizar: glob no
// vuelve a validar las entradas que no han cambiado desde la compilación anterior (caché de
// contenido), pero las deja en el almacén.

type Store = LoaderContext['store'];

export const withContentValidation = (loaders: {
  books: Loader;
  stories: Loader;
}): { books: Loader; stories: Loader } => {
  const stores: { books?: Store; stories?: Store } = {};

  const validateIfLoaded = (logger: LoaderContext['logger']) => {
    const { books, stories } = stores;
    if (!books || !stories) return;
    // Los datos ya han pasado los esquemas de books y stories: tienen los campos que se validan.
    const bookEntries = books.values() as unknown as BookInput[];
    assertValidContent(bookEntries, stories.values() as unknown as StoryInput[]);
    // Faltan etiquetas de Attribution: se avisa, no se falla.
    for (const issue of missingAttribution(bookEntries)) logger.warn(issue.message);
  };

  const wrap = (collection: 'books' | 'stories', loader: Loader): Loader => ({
    ...loader,
    load: async (context) => {
      // Mientras se carga, el almacén anterior no cuenta: no se valida con datos a medias.
      stores[collection] = undefined;
      await loader.load(context);
      stores[collection] = context.store;
      validateIfLoaded(context.logger);
    },
  });

  return { books: wrap('books', loaders.books), stories: wrap('stories', loaders.stories) };
};
