// Bundle an offline copy for modern Windows browsers without a local web server.
import { build } from 'vite'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const { output } = await build({
  base: './',
  build: {
    write: false,
    assetsInlineLimit: 100000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const asset = async (name, type) =>
  'data:' + type + ';base64,' + (await readFile('public/' + name)).toString('base64')
const js = output.find((o) => o.type === 'chunk').code
const css = output.find((o) => o.fileName.endsWith('.css')).source
const html = output.find((o) => o.fileName === 'index.html').source
const files = {
  photo: await asset('coast.jpg', 'image/jpeg'),
  loader: await asset('vision/vision_wasm_internal.js', 'text/javascript'),
  wasm: await asset('vision/vision_wasm_internal.wasm', 'application/wasm'),
  pose: await asset('vision/pose.task', 'application/octet-stream'),
}
const notices = await readFile('public/vision/LICENSE.txt', 'utf8')
const prelude = `<script>
const embedded = ${JSON.stringify(files)};
const blobURL = data => {
  const [type,bytes] = data.slice(5).split(';base64,');
  const raw = atob(bytes), array = new Uint8Array(raw.length);
  for(let i=0;i<array.length;i++) array[i]=raw.charCodeAt(i);
  return URL.createObjectURL(new Blob([array],{type}));
};
window.dailyAssets = {photo:blobURL(embedded.photo)};
window.dailyVision = ()=>({vision:{wasmLoaderPath:blobURL(embedded.loader),wasmBinaryPath:blobURL(embedded.wasm)},model:blobURL(embedded.pose)});
</script>`
const page = html
  .replace(/<link rel="(apple-touch-icon|manifest|preload|stylesheet)".*?>/g, '')
  .replace(/<script type="module".*?<\/script>/, '')
  .replaceAll('./icon.svg', await asset('icon.svg', 'image/svg+xml'))
  .replace('src="./coast.jpg"', '')
  .replace('</head>', () => '<style>' + css + '</style>' + prelude + '</head>')
  .replace(
    '</body>',
    () => `<script>document.getElementById("photo").src=window.dailyAssets.photo</script>
  <script type="module">${js.replaceAll('</script', '<\\/script')}</script>
  <template id="licenses">${notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</template></body>`,
  )
await mkdir('portable', { recursive: true })
await writeFile(resolve('portable/Daily-Camera.html'), page)
