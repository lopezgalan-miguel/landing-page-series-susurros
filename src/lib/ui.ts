import { uiSchema, type Ui } from './ui-schema';
import raw from '../content/ui.json';

export { uiSchema, type Ui };

// Textos de interfaz validados y tipados. Falla al importarse si el archivo no cumple el esquema.
export const ui: Ui = uiSchema.parse(raw);

// Etiqueta de la portada en la navegación («Inicio»): primera miga de las páginas interiores.
const homeItem = ui.nav.items.find((item) => item.href === '/');
if (!homeItem) throw new Error('Falta el enlace a la portada en nav.items de ui.json.');
export const homeLabel: string = homeItem.label;
