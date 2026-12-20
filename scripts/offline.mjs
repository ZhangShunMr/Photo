import { readFile, writeFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, sep } from 'node:path'

const files = []
const sw = await readFile('src/service-worker.js', 'utf8')
const hash = createHash('sha256').update(sw)
async function collect(dir = '') {
  for (const item of await readdir(join('dist', dir), { withFileTypes: true })) {
    const path = join(dir, item.name)
    if (item.isDirectory()) {
      await collect(path)
      continue
    }
    if (path === 'sw.js') continue
    hash.update(path).update(await readFile(join('dist', path)))
    files.push(path.split(sep).join('/'))
  }
}
await collect()
await writeFile(
  'dist/sw.js',
  sw
    .replace('self.__FILES__', JSON.stringify(files))
    .replace('__REVISION__', hash.digest('hex').slice(0, 16)),
)
