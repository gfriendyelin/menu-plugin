import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { categories, defaults } from './menuTree.js'

const menuFile = fileURLToPath(new URL('../config/menu.json', import.meta.url))
export const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase()

function field (value, label, max, optional = false) {
  if (optional && value == null) return ''
  if (typeof value !== 'string' || (!optional && !value.trim())) throw new Error(label + '不能为空')
  if (/[\r\n]/.test(value.trim()) || value.trim().length > max) {
    throw new Error(label + '请填写一行，最多 ' + max + ' 个字符')
  }
  return value.trim()
}

function integer (value, label, min, max) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(label + '应为 ' + min + ' 到 ' + max + ' 之间的整数')
  }
  return value
}

function flag (value, fallback, label) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new Error(label + '必须是开关值')
  return value
}

function pageName (value, label) {
  const name = field(value, label, 16)
  if (/[/／]|^\d+(?:-\d+)*$|(?:^|\s)第\s*\d+\s*页$/.test(name)) {
    throw new Error(label + '不能包含斜杠，也不能与编号或页码冲突')
  }
  return name
}

function readLines (text, label) {
  const rows = []
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const at = line.search(/[|｜]/)
    const location = label + '第 ' + (index + 1) + ' 行'
    const command = at < 0 ? '' : field(line.slice(0, at), location + '的指令', 72)
    const description = line.slice(at + 1).trim()
    if (!description) throw new Error(location + '的说明不能为空')
    // 长段落按句子优先换卡，连续文字按字符切分，保证手机截图可读。
    const chars = Array.from(description)
    for (let start = 0; start < chars.length;) {
      let end = Math.min(start + 90, chars.length)
      if (end < chars.length) {
        for (let i = end; i > start + 45; i--) {
          if (/[。！？；.!?]/.test(chars[i - 1])) { end = i; break }
        }
      }
      rows.push([start === 0 ? command : '', chars.slice(start, end).join('')])
      start = end
    }
  }
  return rows
}

function entry (item, i, guide) {
  const label = (guide ? '功能清单' : '帮助入口') + '第 ' + (i + 1) + ' 项'
  const category = String(item?.category ?? '')
  if (!categories.some(c => c.id === category)) throw new Error(label + '请选择所属分类')
  const common = {
    category,
    name: field(item.name, label + '的名称', 16),
    order: integer(item.order ?? 100, label + '的排序', 0, 9999),
    enabled: flag(item.enabled, true, label + '的启用状态'),
    masterOnly: category === '4' || flag(item.masterOnly, false, label + '的可见范围')
  }
  if (!guide) return { ...common, command: field(item.command, label + '的帮助指令', 72) }
  pageName(common.name, label + '的插件名')
  const path = field(item.path, label + '的分组路径', 96, true)
  const key = field(item.key, label + '的简称', 16, true)
  if (item.commands != null && typeof item.commands !== 'string') throw new Error(label + '的详细说明须为文字')
  return {
    ...common,
    path: path ? path.split(/[/／]/).map(part => pageName(part, label + '的分组名')).join('/') : '',
    key: key && pageName(key, label + '的简称'),
    caption: field(item.caption, label + '的简介', 42, true),
    commands: (item.commands || '').trim()
  }
}

// 先按名称合并相同路径，再检查同级简称。父节点可以晚于子节点填写。
function assemble (guides) {
  const roots = new Map(categories.map(c => [c.id, new Map()]))
  for (const [i, guide] of guides.entries()) {
    const label = '功能清单第 ' + (i + 1) + ' 项'
    let siblings = roots.get(guide.category)
    let node
    const parts = guide.path ? [guide.name, ...guide.path.split('/')] : [guide.name]
    for (const title of parts) {
      const key = normalize(title)
      if (!siblings.has(key)) siblings.set(key, { title, children: new Map(), order: guide.order, rows: [] })
      node = siblings.get(key)
      node.order = Math.min(node.order, guide.order)
      siblings = node.children
    }
    if (node.entry) throw new Error(label + '的路径重复，请编辑已有页面或填写其他分组路径')
    node.entry = guide
    node.rows = readLines(guide.commands, label)
  }

  function check (siblings, names = new Set()) {
    for (const node of siblings.values()) {
      const { entry, title, rows, children } = node
      if (entry) node.order = entry.order
      if (!rows.length && !children.size) throw new Error('请为“' + title + '”填写详细说明或添加子分组')
      for (const name of new Set([normalize(title), normalize(entry?.key || title)])) {
        if (names.has(name)) throw new Error('“' + title + '”的名称或简称与同级菜单重复')
        names.add(name)
      }
      check(children)
    }
  }
  for (const [id, siblings] of roots) check(siblings, id === '3' ? new Set(['插件', '插件帮助']) : undefined)
  return roots
}

export function prepareConfig (data) {
  if (!data || !Array.isArray(data.help) || !Array.isArray(data.guides)) {
    throw new Error('菜单配置需要帮助入口和功能清单两个列表')
  }
  const config = {
    pageSize: integer(data.pageSize, '每页条数', 4, 8),
    help: data.help.map((item, i) => entry(item, i, false)),
    guides: data.guides.map((item, i) => entry(item, i, true))
  }
  const helpNames = new Set()
  for (const item of config.help) {
    if (!item.enabled) continue
    const name = normalize(item.name)
    if (helpNames.has(name)) {
      throw new Error('“' + item.name + '”的帮助入口重复，多个指令可用 / 分隔')
    }
    helpNames.add(name)
  }
  for (const guide of config.guides) {
    if (guide.enabled && helpNames.has(normalize(guide.name))) {
      throw new Error('“' + guide.name + '”已有帮助入口，请只启用一种展示方式')
    }
  }
  return { config, groups: assemble(config.guides) }
}

// 首次保存才创建文件。每次查看都读取设置，锅巴和手动编辑都能立即生效。
export function loadConfig (file = menuFile) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return structuredClone(defaults)
    throw error
  }
  return JSON.parse(text.replace(/^\uFEFF/, ''))
}

export function saveConfig (changes, file = menuFile) {
  if (!changes || !['pageSize', 'help', 'guides'].some(key => Object.hasOwn(changes, key))) {
    throw new Error('未收到菜单配置')
  }
  const { config } = prepareConfig({ ...loadConfig(file), ...changes })
  mkdirSync(dirname(file), { recursive: true })
  const temp = file + '.' + process.pid + '.tmp'
  try {
    writeFileSync(temp, JSON.stringify(config, null, 2) + '\n', 'utf8')
    renameSync(temp, file)
  } catch (error) {
    try { unlinkSync(temp) } catch {}
    throw error
  }
}
