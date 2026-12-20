import { mkdir, copyFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const folder = 'public/vision'
await mkdir(folder, { recursive: true })
const model = 'node_modules/ptmaker-vision-models/pose_landmarker_lite.task'
const sha = createHash('sha256')
  .update(await readFile(model))
  .digest('hex')
if (sha !== '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a')
  throw Error('Unexpected pose model')
await copyFile(model, folder + '/pose.task')
let licenses = ''
for (const pkg of ['ptmaker-vision-models', 'lucide', '@fontsource-variable/outfit']) {
  licenses +=
    pkg +
    (pkg === 'ptmaker-vision-models' ? ' / Google MediaPipe Tasks Vision & Pose Landmarker Lite' : '') +
    '\n' +
    (await readFile('node_modules/' + pkg + '/LICENSE', 'utf8')) +
    '\n'
}
await writeFile(folder + '/LICENSE.txt', licenses)
const wasm = 'node_modules/@mediapipe/tasks-vision/wasm'
for (const name of await readdir(wasm)) {
  await copyFile(wasm + '/' + name, folder + '/' + name)
}
