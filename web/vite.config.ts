import solid from '@solidjs/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [solid()],
  // 构建产物进 dist/，与 embed.go 的 //go:embed 路径对齐
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // 产物直接放 dist/ 根目录，不进 assets/ 子目录
    // server.go 把 /assets/{file} URL 映射到 dist/{file} 路径
    assetsDir: '',
    // 禁用 Vite 自动 hash 命名，让产物文件名固定为 index.js / index.css
    // 这样 embed.go 的 //go:embed 行永远不变，每次 build 后不需要手动同步
    rollupOptions: {
      output: {
        entryFileNames: 'index.js',
        chunkFileNames: 'index.js',
        assetFileNames: '[name].[ext]',
      },
    },
  },
  // 路径前缀：Vite 产物引用用 /assets/ 前缀，与 server.go 的 staticURLPrefix 对齐
  // 这样 index.html 里的 <script src="/assets/index-xxx.js"> 正好被 handleAsset 路由捕获
  base: '/assets/',
})
