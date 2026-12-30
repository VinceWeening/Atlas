import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [{
    name: 'atlas-compressie',
    writeBundle({ dir }, bestanden) {
      if (!dir) return;
      for (const bestand of Object.values(bestanden)) {
        if (!/\.(js|css)$/.test(bestand.fileName)) continue;
        const pad = join(dir, bestand.fileName);
        const bron = bestand.type === 'chunk' ? bestand.code : bestand.source;
        writeFileSync(pad + '.gz', gzipSync(bron));
        writeFileSync(pad + '.br', brotliCompressSync(bron, {
          params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
        }));
      }
    },
  }],
  server: { proxy: { '/api': 'http://localhost:8790' } },
});
