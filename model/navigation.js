import { createHash } from 'node:crypto'
import { defaults, themes } from './menuTree.js'
import { activeState, generation, prepareConfig } from './config.js'
import { categoryNames, entries, findPath, normalize } from './paths.js'
import { paginate, search, visibleTree } from './display.js'

const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function compileRule (cfg) {
  if (!cfg.enabled) return /^(?!)/
  const names = cfg.categories.flatMap(categoryNames).flatMap(n => [n, n.replace(/\s/g, '')])
  if (cfg.searchEnabled) names.push(cfg.searchWord)
  const starts = [...new Set([...names, ...Object.keys(themes), '首页', '功能总览'])].map(literal)
  return new RegExp(`^(?:${entries(cfg).map(literal).join('|')})((?=$|[^\\S\\r\\n]|[0-9]|第\\s*\\d|${starts.join('|')})[^\\r\\n]{0,1024})$`, 'i')
}
export const menuReg = compileRule(defaults)
let rule, version = -1
// 宿主会复用插件实例。锅巴保存时更新规则，普通聊天不读取配置文件。
export function activeRule () {
  if (version !== generation) {
    try { rule = compileRule(activeState().config) } catch { rule = menuReg }
    version = generation
  }
  return rule
}

const levels = { all: 0, user: 0, admin: 1, master: 2 }
function viewer (e) {
  if (e.isMaster === true) return 'master'
  const m = e.member
  return e.isGroup && (m?.is_admin === true || m?.is_owner === true || ['admin', 'owner'].includes(m?.role) || ['admin', 'owner'].includes(e.sender?.role)) ? 'admin' : 'user'
}

function shortcuts ({ config: cfg, links }, tree, visible, entry) {
  const result = []
  const seen = new Set()
  for (const [i, item] of cfg.quick.entries()) {
    const ref = links.quick[i]
    if (!ref || !visible(item)) continue
    let cmd, off
    if (item.type === 'menu') {
      const dest = tree.index.get(ref.id)?.at(-1)
      if (!dest) continue
      const prefix = entries(cfg).find(p => normalize(item.target).startsWith(normalize(p)))
      const query = item.target.slice(prefix?.length || 0).trim()
      const exact = !/[\s/／]/.test(query) && findPath(tree.root, normalize(query), tree.index)?.at(-1).id === ref.id
      cmd = entry + (exact ? query : ref.id)
      off = dest.off
    } else {
      const help = tree.help.get(ref.uid)
      if (!help) continue
      cmd = help.parts[ref.slot]
      off = help.off
    }
    const key = ref.id || `help:${ref.uid}:${ref.slot}`
    if (cmd && !seen.has(key)) {
      result.push((off ? '〔未安装〕' : '') + (item.label ? `${item.label} · ${cmd}` : cmd))
      seen.add(key)
    }
  }
  return result
}

export function buildMenuPage (input = '', e = {}, config) {
  return resolveMenu(input, e, config).page ?? null
}

export function resolveMenu (input, e, config) {
  const role = viewer(e)
  const visible = item => item.enabled && levels[item.scope] <= levels[role]
  const prepared = config === undefined ? activeState() : prepareConfig(config)
  const cfg = prepared.config
  if (!visible(cfg)) return {}
  const raw = normalize(String(input))
  const temporary = Object.keys(themes).find(name => raw.startsWith(name)) || ''
  const query = raw.slice(temporary.length).trim()
  const entry = cfg.primary + temporary
  const theme = themes[temporary] || cfg.menuTheme
  const miss = () => /^\s/.test(input) || /^\d|第\s*\d+\s*页$/.test(query)
    ? { error: `没有可查看的分类或页码，请发送 ${entry} 查看${cfg.title}。` }
    : {}
  const tree = visibleTree(prepared, visible)
  const { root, index } = tree
  const suffix = /第\s*(\d+)\s*页$/.exec(query)
  const bare = suffix ? query.slice(0, suffix.index).trim() : query
  const searching = cfg.searchEnabled && query.startsWith(normalize(cfg.searchWord))
  const keyword = searching ? bare.slice(cfg.searchWord.length).trim() : ''
  const command = (target, n = 1) => entry + (target === '0' ? '' : target === 'search' ? cfg.searchWord + keyword : target) + (n > 1 ? `第${n}页` : '')
  let path, number = 1
  if (searching) {
    if (!keyword || Array.from(keyword).length > 24 || /[\x00-\x1f\[\]]/.test(keyword)) return { error: `请发送 ${entry}${cfg.searchWord}关键词（1～24 字）。` }
    path = [root, search(keyword, index, cfg, command)]
    if (suffix) number = Number(suffix[1])
  } else {
    // 旧版允许“图鉴第2页”作标题；精确名称优先，数字地址的翻页不受影响。
    if (!suffix || !/^\d+(?:-\d+)*$/.test(bare)) path = findPath(root, query, index)
    if (!path && suffix) {
      path = findPath(root, bare, index)
      number = Number(suffix[1])
    }
  }
  if (!path) return miss()
  const current = path.at(-1)
  const parent = path.at(-2)
  const { id, title, caption } = current
  const home = current === root
  const parts = paginate(current, cfg)
  const total = parts.length
  if (number < 1 || number > total) return miss()
  const slice = parts[number - 1]
  const link = c => ({ id: c.id, icon: c.icon, title: c.title, caption: c.caption, number: c.id.padStart(2, '0'), command: command(c.id), off: !!c.off })
  const children = slice.children.map(link)
  const parentNumber = parent && !searching ? paginate(parent, cfg).findIndex(p => p.children.includes(current)) + 1 : 1
  const parentLink = parent && { title: parent.title, command: command(parent.id, parentNumber) }
  const prev = number > 1 ? command(id, number - 1) : ''
  const next = number < total ? command(id, number + 1) : ''
  const showHome = !home && cfg.showHome
  const showParent = !!parentLink && cfg.showParent && (!showHome || parentLink.command !== entry)
  const related = []
  if (!home && !searching && cfg.showRelated) {
    for (const [i, item] of cfg.related.entries()) {
      const edge = prepared.links.related[i]
      if (edge.source !== id || !visible(item)) continue
      const dest = index.get(edge.target)?.at(-1)
      if (!dest || current.children.includes(dest)) continue
      related.push({ title: (dest.off ? '〔未安装〕' : '') + (item.label || dest.title), command: command(dest.id) })
    }
  }
  const buttons = children.map(c => ({ text: c.title, callback: c.command }))
  for (const r of related) buttons.push({ text: r.title, callback: r.command })
  if (searching) {
    for (const row of slice.rows) {
      if (!buttons.some(b => b.callback === row.command)) buttons.push({ text: row.path.split(' › ').at(-1), callback: row.command })
    }
  }
  if (prev) buttons.push({ text: '上一页', callback: prev })
  if (next) buttons.push({ text: '下一页', callback: next })
  if (showParent) buttons.push({ text: '上一级', callback: parentLink.command })
  if (showHome) buttons.push({ text: '返回首页', callback: entry })
  const quick = home && cfg.showQuick ? shortcuts(prepared, tree, visible, entry) : []
  const sample = index.get(prepared.links.example)?.at(-1)
  const example = home && cfg.showExample ? (sample ? link(sample) : children.find(c => c.id === '3') || children[0] || null) : null
  const { density, columns, quickColumns, showIds, section, showPage, showRole } = cfg
  const page = {
    id, title, caption: (current.off ? '〔未安装〕' : '') + caption, role, number, total,
    count: current.children.length + current.rows.filter(r => !r.continued).length, home, theme,
    brand: cfg.brand, subtitle: cfg.subtitle, footer: cfg.footer, buttonColumns: cfg.buttonColumns,
    entry, quick, related, buttons: cfg.showButtons ? buttons : [], example, showParent, showHome,
    section: searching ? '匹配内容' : current.help ? '帮助入口' : '常用指令',
    layout: { density, columns, quickColumns, showIds, section, showPage, showRole },
    crumb: cfg.showPath ? path.slice(0, -1).map(p => p.title).join(' › ') : '',
    pageLabel: showPage && total > 1 ? `第${number}/${total}页` : '',
    searchHint: home && cfg.searchEnabled && cfg.showSearchHint ? `${entry}${cfg.searchWord}关键词` : '',
    command: command(id, number), parent: parentLink, prev, next, children,
    rows: slice.rows.map(row => [row.cmd, row.desc]),
    rowMeta: slice.rows.map((r, i) => ({ off: !!r.off, kind: r.kind, original: r.original || '', continued: i === 0 && !!r.continued,
      path: r.path || '', command: r.command || '' }))
  }
  // 文件名不包含搜索原文。不同视图、热更新及目录状态均不会复用同一张旧图。
  page.saveId = `menu-${role}-${id}-${number}-${theme}-` + createHash('sha256').update(JSON.stringify(page)).digest('hex').slice(0, 16)
  return { page }
}

export function menuText (page) {
  const lines = [`【${page.title}】${page.pageLabel}`]
  if (page.home && (page.brand || page.subtitle)) lines.push([page.brand, page.subtitle].filter(Boolean).join(' · '))
  if (page.crumb) lines.push(page.crumb)
  if (page.caption) lines.push(page.caption)
  if (page.example) lines.push(`发送 ${page.example.command} 查看「${page.example.title}」`)
  if (page.searchHint) lines.push(`搜索：${page.searchHint}`)
  for (const child of page.children) lines.push((child.off ? '〔未安装〕' : '') + child.title + '　' + child.command + '\n  ' + child.caption)
  for (const [i, [cmd, description]] of page.rows.entries()) {
    const meta = page.rowMeta[i]
    const title = meta.continued ? (meta.original || '说明') + '（续）' : cmd
    if (meta.path) lines.push('◆ ' + meta.path)
    lines.push((meta.off ? '〔未安装〕' : '') + (title ? title + '\n  ' : '') + description)
    if (meta.command) lines.push('查看　' + meta.command)
  }
  if (page.quick.length) lines.push('快捷入口　' + page.quick.join('　'))
  for (const r of page.related) lines.push(`相关菜单　${r.title} · ${r.command}`)
  if (page.prev) lines.push('上一页　' + page.prev)
  if (page.next) lines.push('下一页　' + page.next)
  if (page.showParent) lines.push('返回上级　' + page.parent.command)
  if (page.showHome) lines.push('返回首页　' + page.entry)
  if (page.footer) lines.push(page.footer)
  return lines.join('\n').replace(/\[CQ:/gi, '［CQ:')
}
