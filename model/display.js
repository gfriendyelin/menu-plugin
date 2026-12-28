import { statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { categoryNames, commands, indexTree, normalize } from './paths.js'

const plugins = fileURLToPath(new URL('../../', import.meta.url))
const icons = new Map([['群聊', 'user'], ['回复', 'gift'], ['云崽', 'star'], ['系统', 'gear'], ['群管', 'user'], ['自动', 'calendar'], ['LLBot', 'compass']])
const byOrder = (a, b) => a.order - b.order

// 不列举目录，不加载第三方代码。只查询用户显式绑定的单层目录；无法判定时不误报未安装。
function availability (mode) {
  const cache = new Map()
  return item => {
    const folder = item?.folder
    if (!folder || mode === 'off') return false
    if (!cache.has(folder)) {
      try { cache.set(folder, !statSync(join(plugins, folder), { throwIfNoEntry: false })?.isDirectory()) } catch { cache.set(folder, false) }
    }
    return cache.get(folder)
  }
}

export function visibleTree ({ config: cfg, groups }, visible) {
  const missing = availability(cfg.statusMode)
  const hide = cfg.statusMode === 'hide'
  const root = { id: '0', title: cfg.title, caption: cfg.intro.replaceAll('{主指令}', cfg.primary), children: [], rows: [] }
  const help = new Map()
  function pages (siblings, inherited = false) {
    const result = []
    for (const { entry, id, title, rows, children: sub, aliases } of [...siblings.values()].sort(byOrder)) {
      if (entry && !visible(entry)) continue
      const off = inherited || missing(entry)
      if (off && hide) continue
      const children = pages(sub, off)
      if (!children.length && !rows.length) continue
      const count = rows.filter(r => !r.continued).length
      const caption = entry?.caption || [children.length && `${children.length} 个子菜单`, count && `${count} 条说明`].filter(Boolean).join(' · ')
      result.push({ id, title, caption, aliases, off, key: entry?.key, customIcon: entry?.icon,
        icon: entry?.icon || icons.get(entry?.key) || 'star', children,
        rows: off ? rows.map(r => ({ ...r, off })) : rows })
    }
    return result
  }
  const grouped = new Map()
  const visibleCategories = cfg.categories.filter(visible)
  const allowed = new Set(visibleCategories.map(c => c.id))
  for (const item of cfg.help.filter(visible).sort(byOrder)) {
    if (!allowed.has(item.category)) continue
    const off = missing(item)
    if (hide && off) continue
    const parts = commands(item.command)
    help.set(item.uid, { parts, off })
    if (!grouped.has(item.category)) grouped.set(item.category, [])
    grouped.get(item.category).push({ cmd: parts.join(' / '), desc: item.name, kind: 'cmd', off })
  }
  for (const category of visibleCategories) {
    const { id } = category
    const rows = grouped.get(id) || []
    const tools = id === '3'
    const children = pages(groups.get(id))
    if (tools && rows.length) children.unshift({
      id: '3-1', key: '插件', title: '插件帮助', icon: 'compass',
      caption: rows.length + ' 个插件帮助入口', rows, children: [], help: true
    })
    const direct = tools ? [] : rows
    if (children.length || direct.length) {
      const names = [...children.map(item => item.title), ...direct.map(r => r.desc)]
      // 双栏卡片只摘取前两个可见名称；主人手填的简介始终完整保留。
      const caption = category.caption || (id === '4' ? '仅机器人主人可见' : names.slice(0, 2).join(' · ') + (names.length > 2 ? '等' : ''))
      root.children.push({ ...category, aliases: categoryNames(category), caption, children, rows: direct, help: true })
    }
  }
  if (!root.children.length) root.caption = '暂无可查看的菜单，请联系机器人主人。'
  return { root, help, index: indexTree(root) }
}

// 首页与详情分别计数。详情按文字量再限高；关闭常规分页后仍限制单张图片上限。
export function paginate (page, cfg) {
  const home = page.id === '0'
  const max = cfg.paginate ? (home ? cfg.homeSize : cfg.pageSize) : 24
  const budget = cfg.paginate ? Math.max(max, cfg.density === 'comfort' ? 7 : 8) : 24
  const pages = []
  let part, weight
  const add = (type, item, cost) => {
    if (!part || part.children.length + part.rows.length >= max || weight + cost > budget) {
      part = { children: [], rows: [] }
      pages.push(part)
      weight = 0
    }
    part[type].push(item)
    weight += cost
  }
  for (const child of page.children) add('children', child, 1)
  for (const row of page.rows) {
    const len = Math.max(row.cmd.length, row.desc.length)
    const cost = row.kind === 'result' ? 2 : len > 72 ? 2 : len > 46 ? 1.5 : 1
    add('rows', row, cost)
  }
  return pages.length ? pages : [{ children: [], rows: [] }]
}

export function search (query, index, cfg, command) {
  const rows = []
  const compact = value => normalize(value || '').replaceAll(' ', '')
  const term = compact(query)
  const matches = field => compact(field).includes(term)
  for (const [id, path] of index) {
    if (id === '0') continue
    const node = path.at(-1)
    const location = path.slice(1).map(p => p.title).join(' › ')
    const result = (cmd, desc, number, off) => rows.push({ cmd, desc, path: location, command: command(id, number), kind: 'result', off: !!off })
    const start = rows.length
    for (const [i, page] of paginate(node, cfg).entries()) {
      for (const row of page.rows) {
        if (!matches(row.cmd) && !matches(row.desc)) continue
        result(row.cmd || row.original || node.title, row.desc, i + 1, row.off)
      }
    }
    if (start === rows.length && [node.title, node.key, node.caption, ...(node.aliases || [])].some(matches)) {
      result(node.title, node.caption, 1, node.off)
    }
  }
  return { id: 'search', title: '搜索结果', caption: `“${query}” · ${rows.length ? `${rows.length} 项匹配` : '没有找到相关内容，试试更短的关键词'}`, children: [], rows }
}
