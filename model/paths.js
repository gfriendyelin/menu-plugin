import { categories } from './menuTree.js'

export const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase()
export const splitWords = (value = '') => value.split(/[\s,，、;；]+/).filter(Boolean)
export const entries = cfg => [...new Set([cfg.primary, ...splitWords(cfg.triggers), ...(cfg.legacy === false ? [] : ['#插件菜单', '#功能总览'])])].sort((a, b) => b.length - a.length)
export const commands = raw => raw.replace(/#genshin(帮助|菜单)/gi, '#原神$1').split(/\s+[/／]\s+/).map(x => x.trim())
export function categoryNames (category) {
  const base = categories.find(c => c.id === category.id)
  return [...new Set([category.title, category.key, base?.title, base?.key, ...splitWords(category.aliases)].filter(Boolean))]
}

const route = item => [item.category, item.name, ...(item.path ? item.path.split('/') : [])]
const below = (path, parent) => path.length > parent.length && parent.every((v, i) => normalize(v) === normalize(path[i]))

// 以旧树定位后代。父级和更深层同时编辑时优先采用最近的显式移动，不对字符串做全局替换。
export function cascadeEdits (before, after) {
  const prior = new Map(before.map(g => [g.uid, route(g)]))
  const changes = []
  for (const row of after) {
    const from = prior.get(row.uid)
    const to = route(row)
    if (!from || from.join('/') === to.join('/')) continue
    if (below(to, from)) throw new Error(`“${row.name}”不能移到自己的子目录中`)
    changes.push({ from, to })
  }
  changes.sort((a, b) => b.from.length - a.from.length)
  for (const row of after) {
    const path = route(row)
    const old = prior.get(row.uid)
    if (old && path.join('/') !== old.join('/')) continue
    const move = changes.find(m => below(path, m.from))
    if (!move) continue
    const [category, name, ...tail] = [...move.to, ...path.slice(move.from.length)]
    if (tail.join('/').length > 96) throw new Error(`移动后“${name}”的分组路径超过 96 字`)
    Object.assign(row, { category, name, path: tail.join('/') })
    if (category === '4') row.scope = 'master'
  }
  // 不允许删掉一个带有限制的上级却留下同路径下的隐式公开目录。
  const kept = new Set(after.map(r => r.uid))
  for (const priorRow of before) {
    if (kept.has(priorRow.uid) || (priorRow.enabled && priorRow.scope === 'all' && !priorRow.folder)) continue
    if (after.some(r => below(route(r), prior.get(priorRow.uid)))) throw new Error(`请先移动或删除“${priorRow.name}”的子页，再删除上级`)
  }
}

// 首次按 2.0 的未过滤排序发号。此后编号是独立地址，调整父级也不会让旧收藏指向其他功能。
// 显式项按 uid 跟踪；自动生成的目录按上级地址+名称定位。删除的地址也保留，避免误复用。
export function assignAddresses (groups, saved = []) {
  if (!Array.isArray(saved)) throw new Error('菜单地址簿格式错误')
  const book = new Map(), used = new Set(['3-1']), next = new Map()
  function register (key, id) {
    if (typeof key !== 'string' || typeof id !== 'string' || !/^[1-9]\d*(?:-[1-9]\d*)+$/.test(id) || used.has(id) || book.has(key)) throw new Error('子菜单编号重复或无效')
    const parent = id.slice(0, id.lastIndexOf('-'))
    const n = Number(id.slice(parent.length + 1))
    if (!Number.isSafeInteger(n)) throw new Error('子菜单编号超出范围')
    next.set(parent, Math.max(next.get(parent) || 1, n + 1))
    book.set(key, id)
    used.add(id)
  }
  for (const pair of saved) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error('菜单地址簿记录错误')
    register(...pair)
  }
  function walk (siblings, parent) {
    for (const node of [...siblings.values()].sort((a, b) => a.order - b.order)) {
      const implicit = `dir:${parent}/${normalize(node.title)}`
      const key = node.entry?.uid || implicit
      if (!book.has(key)) {
        if (node.entry && book.has(implicit)) {
          book.set(key, book.get(implicit))
          book.delete(implicit)
        } else register(key, `${parent}-${next.get(parent) ?? (parent === '3' ? 2 : 1)}`)
      }
      node.id = book.get(key)
      walk(node.children, node.id)
    }
  }
  for (const [id, group] of groups) walk(group, id)
  return [...book]
}

export function indexTree (root) {
  const index = new Map()
  function visit (node, path) {
    const current = [...path, node]
    index.set(node.id, current)
    for (const child of node.children) visit(child, current)
  }
  visit(root, [])
  return index
}

export function findPath (root, query, index = indexTree(root)) {
  if (['', '0', '首页', '功能总览'].includes(query)) return [root]
  if (/^\d+(?: *(?:[-/／]| ) *\d+)*$/.test(query)) return index.get(query.split(/[- /／]+/).map(Number).join('-'))
  const failed = new Set()
  function visit (node, rest) {
    if (!rest) return [node]
    const state = node.id + ':' + rest.length
    if (failed.has(state)) return null
    const number = /^(\d+)(?=$|[- /／])/.exec(rest)
    const candidates = []
    for (const child of node.children) {
      if (number && child.id === (node === root ? '' : node.id + '-') + Number(number[1])) candidates.push({ child, part: number[1], numeric: true })
      const names = (child.aliases || [child.title, child.key]).filter(Boolean).map(normalize)
      for (const part of new Set([...names, ...names.map(n => n.replaceAll(' ', ''))])) {
        if (rest.startsWith(part)) candidates.push({ child, part, compact: !names.includes(part) })
      }
    }
    candidates.sort((a, b) => b.part.length - a.part.length || Number(!!a.compact) - Number(!!b.compact))
    for (const { child, part, numeric } of candidates) {
      let tail = rest.slice(part.length)
      if (tail) {
        tail = tail.replace(numeric ? /^ *(?:[-/／] *)?/ : /^ *(?:[/／] *)?/, '')
        if (!tail) continue
      }
      const result = visit(child, tail)
      if (result) return [node, ...result]
    }
    failed.add(state)
    return null
  }
  return visit(root, query)
}

// 保存时在全量目录中绑定；渲染时再从当前身份可见的索引中按编号取值，不能按同名回退。
function catalog ({ config, groups }) {
  const children = group => [...group.values()].map(n => ({ id: n.id, title: n.title, aliases: n.aliases, children: children(n.children) }))
  const root = { id: '0', children: config.categories.map(c => {
    const items = children(groups.get(c.id))
    if (c.id === '3') items.unshift({ id: '3-1', title: '插件帮助', key: '插件', children: [] })
    return { id: c.id, aliases: categoryNames(c), children: items }
  }) }
  const index = indexTree(root)
  const locate = target => {
    let query = normalize(target)
    const prefix = entries(config).find(p => query.startsWith(normalize(p)))
    if (prefix) query = query.slice(prefix.length).trim()
    const id = findPath(root, query, index)?.at(-1).id
    return id === '0' ? undefined : id
  }
  return { index, locate }
}

function helpRef (list, target) {
  const query = normalize(target)
  const named = list.find(h => h.enabled && normalize(h.name) === query) || list.find(h => normalize(h.name) === query)
  if (named) return { uid: named.uid, slot: 0 }
  for (const h of list) {
    const slot = commands(h.command).findIndex(cmd => normalize(cmd) === query)
    if (slot >= 0) return { uid: h.uid, slot }
  }
}

export function bindLinks (state, old) {
  const cfg = state.config
  const { locate, index } = catalog(state)
  const prev = old?.config
  const previous = old && catalog(old)
  const links = { quick: [], related: [], example: '' }
  state.links = links
  function bind (item, key, known, label) {
    const target = item[key]
    const id = known && previous?.locate(target)
    if (id && !index.has(id)) {
      state.warnings.push(`${label}的页面已移除，已取消关联`)
      return null
    }
    if (id && locate(target) !== id) item[key] = id
    const found = id || locate(target)
    if (!found && old && !known) throw new Error(`${label}找不到“${target}”，请检查名称或编号`)
    return found
  }
  if (cfg.example) {
    links.example = bind(cfg, 'example', prev?.example === cfg.example, '首页示例')
    if (!links.example) cfg.example = ''
  }
  const unique = new Set()
  cfg.quick = cfg.quick.filter(q => {
    const known = prev?.quick.some(p => q.type === p.type && q.target === p.target)
    let ref
    if (q.type === 'menu') {
      const id = bind(q, 'target', known, '快捷入口')
      if (id === null) return false
      ref = { id }
    } else {
      const prior = known && helpRef(prev.help, q.target)
      if (prior) {
        const item = cfg.help.find(h => h.uid === prior.uid)
        if (!item) { state.warnings.push(`已移除失效的帮助入口“${q.target}”`); return false }
        const current = helpRef(cfg.help, q.target)
        if (current?.uid !== prior.uid) q.target = item.name
      }
      ref = helpRef(cfg.help, q.target)
      if (!ref && old && !known) throw new Error(`快捷入口找不到插件帮助“${q.target}”`)
    }
    const key = ref?.uid ? `help:${ref.uid}:${ref.slot}` : ref?.id
    if (key && unique.has(key) && old) state.warnings.push(`快捷入口“${q.target}”与已有目标重复`)
    if (key) unique.add(key)
    links.quick.push(ref)
    return true
  })
  const pairs = new Set()
  cfg.related = cfg.related.filter(r => {
    const source = bind(r, 'source', prev?.related.some(p => p.source === r.source), '相关菜单来源')
    const target = bind(r, 'target', prev?.related.some(p => p.target === r.target), '相关菜单目标')
    if (source === null || target === null) return false
    const key = source + '>' + target
    if (!source || !target || source === target || pairs.has(key)) throw new Error('相关菜单不能重复、跳转自身或指向不存在的页面')
    pairs.add(key)
    links.related.push({ source, target })
    return true
  })
}
