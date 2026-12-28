import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { randomUUID } from 'node:crypto'
import { categories, defaults } from './menuTree.js'
import { prepareConfig, integer } from './prepare.js'
export { prepareConfig } from './prepare.js'
export { categoryNames, entries, normalize } from './paths.js'

const menuFile = fileURLToPath(new URL('../config/menu.json', import.meta.url))
const backup = (file, n) => file + '.before-reset' + (n === 1 ? '' : '.' + n)

function decode (text) {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (data.version != null && ![1, 2, 3].includes(data.version)) throw new Error('无法识别的菜单配置版本')
  const revision = integer(data.revision ?? 0, '配置版本', 0, Number.MAX_SAFE_INTEGER - 1)
  const next = integer(data.nextId ?? 5, '分类流水号', 5, 10000)
  return { ...prepareConfig(data, data.categories ?? categories, next), revision, text }
}

// 表单、恢复与写入一律严格读取，不用热缓存去覆盖已损坏的文件。
export function readState (file = menuFile) {
  let text
  try { text = readFileSync(file, 'utf8') } catch (err) {
    if (err.code === 'ENOENT') return { ...prepareConfig(defaults), revision: 0 }
    throw err
  }
  return decode(text)
}

export const loadConfig = (file = menuFile) => readState(file).config
export function formData (file = menuFile) {
  const { config, revision } = readState(file)
  return { ...config, revision: String(revision), reset: 'none' }
}

let active, stamp, lastError
export let generation = 0
function signature () {
  const s = statSync(menuFile, { throwIfNoEntry: false, bigint: true })
  return s ? `${s.ino}:${s.ctimeNs}:${s.size}` : 'default'
}
export function activeState () {
  const mark = signature()
  if (active && mark === stamp) return active
  try {
    const state = readState()
    if (active && active.text !== state.text) generation++
    active = state
    stamp = mark
    lastError = null
  } catch (err) {
    if (!active?.text) throw err
    if (lastError !== mark) globalThis.logger?.warn?.('[多级插件菜单] 配置异常，继续使用上次有效菜单。请修复配置后再保存。')
    lastError = stamp = mark
  }
  return active
}

function atomicWrite (file, text) {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    writeFileSync(temp, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    renameSync(temp, file)
  } catch (error) {
    if (error.code !== 'EEXIST') { try { unlinkSync(temp) } catch {} }
    throw error
  }
}

const homeFields = ['menuTheme', 'title', 'subtitle', 'brand', 'intro', 'footer', 'section', 'example', 'showExample',
  'columns', 'quickColumns', 'density', 'showIds', 'showRole', 'showQuick', 'quick', 'showSearchHint']

function replaceOne (list, row, key) {
  const i = list.findIndex(r => r[key] === row[key])
  if (i < 0) list.push(row)
  else list[i] = row
}

// 单分类恢复只动本类。已被移到其他分类的内置项保留原位置；单项恢复才将它移回。
function restore (config, id, warnings) {
  if (id === 'all') return structuredClone(defaults)
  const result = structuredClone(config)
  if (id === 'home') {
    for (const field of homeFields) result[field] = structuredClone(defaults[field])
    return result
  }
  const line = /^line:(g\d+):([1-9]\d*)$/.exec(id)
  if (line) {
    const template = defaults.guides.find(g => g.uid === line[1])?.commands.split('\n')
    const index = Number(line[2]) - 1
    const guide = result.guides.find(g => g.uid === line[1])
    if (!template?.[index] || !guide) throw new Error('该页或指令不存在，请先恢复内置功能页')
    const key = s => s.split(/[|｜]/, 1)[0].trim()
    const lines = guide.commands ? guide.commands.split(/\r?\n/) : []
    const matches = lines.map((s, i) => key(s) === key(template[index]) ? i : -1).filter(i => i >= 0)
    if (matches.length > 1) throw new Error('该指令有多条同名说明，请先在清单中区分')
    if (matches.length) lines[matches[0]] = template[index]
    else {
      const later = new Set(template.slice(index + 1).map(key))
      const start = lines.findIndex(s => later.has(key(s)))
      lines.splice(start < 0 ? lines.length : start, 0, template[index])
    }
    guide.commands = lines.join('\n')
    return result
  }
  const one = /^(guide|help):([gh]\d+)$/.exec(id)
  if (one) {
    const key = one[1] === 'guide' ? 'guides' : 'help'
    const row = defaults[key].find(r => r.uid === one[2])
    if (!row) throw new Error('请选择有效的内置条目')
    if (!config.categories.some(c => c.id === row.category)) throw new Error('请先恢复内置条目所属的分类')
    replaceOne(result[key], row, 'uid')
    return result
  }
  const base = categories.find(c => c.id === id)
  if (!base) throw new Error('请选择需要恢复的内置分类')
  replaceOne(result.categories, base, 'id')
  for (const key of ['help', 'guides']) {
    const rows = defaults[key].filter(r => r.category === id)
    result[key] = result[key].filter(r => r.category !== id || rows.some(d => d.uid === r.uid))
    for (const row of rows) {
      const moved = result[key].some(r => r.category !== id && (r.uid === row.uid || (key === 'help' && r.name === row.name)))
      if (moved) warnings.push(`保留“${row.name}”在其他分类中的位置`)
      else replaceOne(result[key], row, 'uid')
    }
  }
  return result
}

function rotate (file, previous) {
  for (const n of [2, 1]) {
    let text
    try { text = readFileSync(backup(file, n), 'utf8') } catch (err) {
      if (err.code === 'ENOENT') continue
      throw err
    }
    atomicWrite(backup(file, n + 1), text)
  }
  atomicWrite(backup(file, 1), previous)
}

export function saveConfig (changes, file = menuFile) {
  if (!changes || ![...Object.keys(defaults), 'reset'].some(k => Object.hasOwn(changes, k))) throw new Error('未收到菜单配置')
  const old = readState(file)
  if (changes.revision != null && String(changes.revision) !== String(old.revision)) throw new Error('配置已更新，请刷新锅巴后再编辑')
  const reset = changes.reset && changes.reset !== 'none' ? String(changes.reset) : ''
  const undo = /^backup:([123])$/.exec(reset)
  let state
  const messages = []
  if (undo) {
    try { state = decode(readFileSync(backup(file, Number(undo[1])), 'utf8')) } catch { throw new Error('所选备份不存在或已损坏，未修改菜单') }
  } else {
    const data = reset ? restore(old.config, reset, messages) : { ...old.config, ...changes }
    state = reset === 'all' ? prepareConfig(data) : prepareConfig(data, reset ? data.categories : old.config.categories, old.nextId, old)
  }
  const { config, nextId, nextUid, addresses, warnings } = state
  messages.push(...warnings)
  // 值未变不升版本，也不挤掉可撤销的快照；不要把原文件的 JSON 排版视为改变。
  if (isDeepStrictEqual(config, old.config) && isDeepStrictEqual(addresses, old.addresses)) return { changed: false, warnings: messages }
  const text = JSON.stringify({ ...config, version: 3, revision: old.revision + 1, nextId, nextUid, addresses }, null, 2) + '\n'
  const verified = decode(text)
  if (!isDeepStrictEqual(config, verified.config) || !isDeepStrictEqual(addresses, verified.addresses)) throw new Error('菜单未能完整回读，未覆盖配置')
  mkdirSync(dirname(file), { recursive: true })
  if (reset && old.text) rotate(file, old.text)
  atomicWrite(file, text)
  if (file === menuFile) {
    active = verified
    stamp = signature()
    generation++
  }
  return { changed: true, warnings: messages }
}
