import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

const apiTarget = process.env.API_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '^/states$': apiTarget,
      '/state/': apiTarget,
    },
  },
  test: {
    environment: 'jsdom',
  },
});
