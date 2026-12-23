// Package web 把主壳前端编进 kore 单二进制，供 httpapi 静态托管。
//
// 只 embed dist/ 下当次构建的主壳产物：插件前端资产永不进二进制（FRONTEND §4.2）。
// 路径不带 .. 且相对本文件目录，符合 //go:embed 的约束。
//
// SolidJS + Vite 构建链路（ADR-0080）：pnpm -C web run build（make web-build）产出
// dist/index.html（入口模板）+ dist/index.js（入口 bundle）+ dist/index.css（入口样式）
// + dist/indexN.js（按视图懒加载的 chunk；vite.config.ts 关闭 hash 命名，故为固定序号名）。
// 视图用 dynamic import 懒加载，chunk 数量随视图数增长，所以这里 embed 整个 dist 目录，
// 而不是逐个列文件名——新增 chunk 不需要改本文件（ADR-0080 §4.4 的最后一步）。
//
// 静态托管路由（internal/core/httpapi/server.go）：
//
//	GET /           → handleIndex → read dist/index.html（缓存 no-store）
//	GET /assets/*   → handleAsset → trimPrefix "/assets/" → read "dist/" + name（缓存 immutable）
//
// handleAsset 只接受单段文件名（不含 / 与 ..）且后缀在白名单内，所以 embed 整个目录
// 不会把子目录遍历面暴露给 HTTP。
// Vite 的 base: '/assets/' 确保 index.html 里的 <script src="/assets/index.js"> 与
// <link href="/assets/index.css"> 正好被 handleAsset 路由捕获，无需改 server.go。
//
// 与旧原生 JS 架构的差异：旧 71 个散文件（app.js / shell.js / *.css / *.js）逐文件精确
// 路由懒加载；SolidJS 架构由 Vite 统一产出入口两件 + 懒加载 chunk，构建链路更简单。
package web

import "embed"

// Dist 是主壳静态资源文件系统，包含 Vite 构建产物：入口 dist/index.html、
// dist/index.js、dist/index.css，以及懒加载视图 chunk dist/indexN.js。
//
// httpapi 用 embed.FS.ReadFile 按精确路径读取；HTTP 层只暴露单段、白名单后缀的文件名，
// 不暴露目录遍历面。Vite 关闭了 hash 命名（rollupOptions.output），文件名稳定。
//
//go:embed all:dist
var Dist embed.FS
