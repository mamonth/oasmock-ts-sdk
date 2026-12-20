import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

const RELATIVE_DECLARATION_SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*)(['"])(\.\.?\/[^'"]+)\2/g;

function addDeclarationExtensions(content: string): string {
  return content.replace(
    RELATIVE_DECLARATION_SPECIFIER,
    (match, prefix: string, quote: string, specifier: string) => {
      if (/\.[cm]?[jt]sx?$/.test(specifier) || specifier.endsWith('.json')) {
        return match;
      }
      return `${prefix}${quote}${specifier}.js${quote}`;
    }
  );
}

function toCommonJsDeclarations(content: string): string {
  return content.replace(
    RELATIVE_DECLARATION_SPECIFIER,
    (match, prefix: string, quote: string, specifier: string) => {
      if (!specifier.endsWith('.js')) {
        return match;
      }
      return `${prefix}${quote}${specifier.slice(0, -3)}.cjs${quote}`;
    }
  );
}

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'OASMockSDK',
      fileName: (format) => (format === 'es' ? 'oasmock-sdk.esm.js' : 'oasmock-sdk.cjs'),
      formats: ['es', 'cjs'],
    },
    rollupOptions: {
      external: [],
      output: {
        exports: 'named',
      },
    },
    sourcemap: true,
    target: 'es2022',
    minify: true,
  },
  plugins: [
    dts({
      insertTypesEntry: true,
      exclude: ['**/*.test.ts', '**/*.spec.ts', '**/generated/**'],
      beforeWriteFile(filePath, content) {
        if (!filePath.endsWith('.d.ts')) {
          return;
        }
        return { content: addDeclarationExtensions(content) };
      },
      async afterBuild(emittedFiles) {
        await Promise.all(
          [...emittedFiles]
            .filter(([filePath]) => filePath.endsWith('.d.ts'))
            .map(([filePath, content]) =>
              writeFile(
                filePath.replace(/\.d\.ts$/, '.d.cts'),
                toCommonJsDeclarations(content),
                'utf8'
              )
            )
        );
      },
    }),
  ],
});
