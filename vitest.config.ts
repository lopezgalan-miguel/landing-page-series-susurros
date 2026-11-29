/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// Pruebas unitarias en tests/unit/, con la configuración de Vite de Astro.
export default getViteConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    passWithNoTests: true,
  },
});
