import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(() => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
        watch: {
          // server/ 是 Node 端代码，页面不加载它：不忽略的话一改 server/ 就整页刷新，正在跑的海报生成会中断（点数照扣）
          ignored: ['**/.data/**', '**/debug.log', '**/*.log', '**/dist/**', '**/server/**']
        }
      },
      plugins: [react(), tailwindcss()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
