const fs=require('node:fs')
fs.mkdirSync('dist',{recursive:true})
const site=process.env.GHOSTCOMMIT_ORIGIN||'https://ghostcommit.vercel.app'
require('esbuild').buildSync({entryPoints:['hosted/main.tsx'],outdir:'dist',format:'esm',platform:'browser',target:'es2022',bundle:true,minify:true,splitting:true,define:{AUTH_SITE:JSON.stringify(site)},external:['./inter.woff2'],logLevel:'info'})
fs.copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','dist/inter.woff2')
fs.copyFileSync('hosted/index.html','dist/index.html')
fs.copyFileSync('web/ghost.svg','dist/ghost.svg')
