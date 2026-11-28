import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { resolveDataRoot } from '../studio-paths.mjs'
export function projectContext(root) {
  let projectDir = path.resolve(root)
  for (;;) {
    const file = path.join(projectDir, 'project.json')
    if (existsSync(file)) return { projectDir, project: JSON.parse(readFileSync(file, 'utf8')), dataRoot: resolveDataRoot({ cwd: root }).dataRoot }
    const parent = path.dirname(projectDir)
    if (parent === projectDir) return { projectDir: null, project: {}, dataRoot: resolveDataRoot({ cwd: root }).dataRoot }
    projectDir = parent
  }
}
export function styleConfigs(root, name) {
  const { project, dataRoot } = projectContext(root)
  return (Array.isArray(project.styleRefs) ? project.styleRefs : []).filter(id => typeof id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)).flatMap(id => {
    const file = path.join(dataRoot, 'library', 'styles', id, name)
    const bundled = new URL('../../library/styles/' + id + '/' + name, import.meta.url)
    const selected = existsSync(file) ? file : bundled
    return existsSync(selected) ? [{ id, file: String(selected), config: JSON.parse(readFileSync(selected, 'utf8')) }] : []
  })
}
