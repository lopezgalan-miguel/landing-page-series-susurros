import { fileURLToPath } from 'node:url';

// Raíz del repositorio, para leer el contenido y la configuración desde las pruebas.
export const root = fileURLToPath(new URL('../../../', import.meta.url));
