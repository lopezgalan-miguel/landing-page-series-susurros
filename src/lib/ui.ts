import { uiSchema, type Ui } from './ui-schema';
import raw from '../content/ui.json';

export { uiSchema, type Ui };

// Textos de interfaz validados y tipados. Falla al importarse si el archivo no cumple el esquema.
export const ui: Ui = uiSchema.parse(raw);
