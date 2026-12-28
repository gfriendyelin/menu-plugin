import { access, categories, defaults, icons, originalHelp, themes } from './menuTree.js'
import { imageSettings } from './imageSettings.js'
import { normalize, splitWords, entries, categoryNames, assignAddresses, cascadeEdits, bindLinks } from './paths.js'

function aliases (value, label) {
  const words = splitWords(field(value, label + '别名', 120, true))
  return [...new Set(words.map(w => pageName(w, label + '别名')))].join(' ')
}

// 旧版锅巴保存的是整份菜单。只升级旧的默认入口，不改定制的指令或说明。
function helpCommand (value) {
  return /^#原神插件帮助\s*\/\s*#genshin菜单$/i.test(value) ? originalHelp : value
}

function field (value, label, max, optional = false) {
  if (optional && value == null) return ''
  if (typeof value !== 'string' || (!optional && !value.trim())) throw new Error(label + '不能为空')
  if (/[\x00-\x1f]|\[CQ:/i.test(value.trim()) || value.trim().length > max) {
    throw new Error(label + '请填写一行，最多 ' + max + ' 个字符')
  }
  return value.trim()
}

export function integer (value, label, min, max) {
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
      rows.push({ cmd: start ? '' : command, original: command, continued: start > 0,
        kind: command ? 'cmd' : /^提示[：:]/.test(description) ? 'tip' : 'text', desc: chars.slice(start, end).join('') })
      start = end
    }
  }
  return rows
}

function choice (value, keys, label) {
  if (!keys.includes(value)) throw new Error(label + '选项无效')
  return value
}

function presentation (item, label, locked = false) {
  // 1.x 的 masterOnly 只向更严格的权限迁移；不让旧表单把主人条目改为公开。
  const legacy = flag(item.masterOnly, false, label + '的仅主人可见')
  const scope = choice(item.scope ?? 'all', Object.keys(access), label + '的可见范围')
  return {
    order: integer(item.order ?? 100, label + '的排序', 0, 9999),
    enabled: flag(item.enabled, true, label + '的启用状态'),
    scope: locked || legacy ? 'master' : scope
  }
}

function categoryList (values, before, nextId) {
  if (!Array.isArray(values) || values.length > 40) throw new Error('一级分类最多 40 个')
  const names = new Map()
  const ids = new Set()
  let next = Math.max(nextId, 5, ...before.map(c => Number(c.id || 0) + 1))
  const list = values.map((item, i) => {
    const label = `第 ${i + 1} 个分类`
    const title = pageName(item?.title, label + '名称')
    let id = String(item.id ?? '').trim()
    if (!id) {
      // 锅巴部分版本提交后会暂时保留没有编号的卡片。
      id = before.find(c => c.title === title)?.id || String(next++)
    } else if (!/^[1-9]\d{0,3}$/.test(id) || !before.some(c => c.id === id)) {
      throw new Error(label + '编号无效，请刷新后再试，新增时留空')
    }
    if (ids.has(id) || Number(id) > 9999) throw new Error(label + '编号重复或超限')
    ids.add(id)
    const key = field(item.key, label + '简称', 16, true)
    const category = {
      id, title, key: key && pageName(key, label + '简称'), aliases: aliases(item.aliases, label), caption: field(item.caption, label + '简介', 42, true),
      icon: choice(item.icon ?? 'star', Object.keys(icons), label + '图标'), ...presentation(item, label, id === '4')
    }
    for (const value of categoryNames(category)) {
      const name = normalize(value).replaceAll(' ', '')
      if (/^(?:可莉|希格雯|\d)|^(?:首页|功能总览)$|第\d+页$/.test(name)) throw new Error(`分类“${value}”与主题、首页或编号冲突`)
      if (names.has(name) && names.get(name) !== id) throw new Error(`分类名称或简称“${value}”重复`)
      names.set(name, id)
    }
    names.set(id, id)
    return category
  })
  return { list: list.sort((a, b) => a.order - b.order || Number(a.id) - Number(b.id)), names, next }
}

function entry (item, i, guide, names, identity) {
  const label = (guide ? '功能清单' : '帮助入口') + '第 ' + (i + 1) + ' 项'
  const value = normalize(String(item?.category ?? '')).replaceAll(' ', '').replace(/^0+(?=\d)/, '')
  const category = names.get(value)
  if (!category) throw new Error(`${label}“${item?.name || ''}”找不到所属分类，删除分类前请先移动或移除条目`)
  const folder = field(item.folder, label + '插件目录', 80, true)
  if (folder && !/^[\p{L}\p{N}_@-][\p{L}\p{N}_@. -]*$/u.test(folder)) throw new Error(label + '只填插件目录名，不要填写路径')
  const common = {
    category, folder, uid: identity(item, guide, label),
    name: field(item.name, label + '的名称', 16),
    ...presentation(item, label, category === '4')
  }
  if (!guide) return { ...common, command: helpCommand(field(item.command, label + '的帮助指令', 72)) }
  pageName(common.name, label + '的插件名')
  const path = field(item.path, label + '的分组路径', 96, true)
  const key = field(item.key, label + '的简称', 16, true)
  if (item.commands != null && typeof item.commands !== 'string') throw new Error(label + '的详细说明须为文字')
  return {
    ...common,
    path: path ? path.split(/[/／]/).map(part => pageName(part, label + '的分组名')).join('/') : '',
    key: key && pageName(key, label + '的简称'), aliases: aliases(item.aliases, label),
    icon: choice(item.icon || '', ['', ...Object.keys(icons)], label + '图标'),
    caption: field(item.caption, label + '的简介', 42, true),
    commands: (item.commands || '').trim()
  }
}

// 先按名称合并相同路径，再检查同级简称。父节点可以晚于子节点填写。
function assemble (guides, list) {
  const roots = new Map(list.map(c => [c.id, new Map()]))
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
      node.aliases = [...new Set([title, entry?.key, ...splitWords(entry?.aliases)].filter(Boolean))]
      for (const name of new Set(node.aliases.map(normalize))) {
        if (names.has(name)) throw new Error('“' + title + '”的名称或简称与同级菜单重复')
        names.add(name)
      }
      check(children)
    }
  }
  for (const [id, siblings] of roots) check(siblings, id === '3' ? new Set(['插件', '插件帮助']) : undefined)
  return roots
}

// 长入口不能遮住另一个入口生成的导航指令，如 #菜单3 与 #菜单 + 3。
function checkEntries (cfg, names) {
  const words = entries(cfg).map(normalize)
  const roots = [...names.keys(), ...Object.keys(themes), '首页', '功能总览']
  if (cfg.searchEnabled) {
    const word = normalize(cfg.searchWord)
    if (roots.some(n => n.startsWith(word) || word.startsWith(n))) throw new Error('搜索词与分类或主题冲突，请更换搜索词')
    roots.push(word)
  }
  for (const word of words) {
    for (const base of words) {
      if (word === base || !word.startsWith(base)) continue
      const tail = word.slice(base.length)
      if (/^\d|^第\d+页/.test(tail) || roots.some(n => tail.startsWith(n))) {
        throw new Error(`触发词“${word}”与“${base}”的菜单路径冲突，请换一个入口`)
      }
    }
  }
}

function settings (data) {
  const cfg = imageSettings(data)
  for (const [key, value] of Object.entries(defaults)) {
    if (typeof value === 'boolean' && !Object.hasOwn(cfg, key)) cfg[key] = flag(data[key], value, key)
  }
  for (const [key, label, max] of [
    ['primary', '主指令', 17], ['triggers', '额外触发词', 120], ['title', '首页标题', 12],
    ['brand', '页眉标识', 12], ['subtitle', '副标题', 12], ['intro', '首页提示', 60], ['footer', '页脚署名', 36],
    ['section', '分类标题', 16], ['example', '示例目标', 128], ['searchWord', '搜索词', 6]
  ]) cfg[key] = field(data[key] ?? defaults[key], label, max, !['primary', 'title'].includes(key))
  const extra = splitWords(cfg.triggers)
  if (extra.length > 6) throw new Error('额外触发词最多 6 个')
  const used = new Set()
  for (const word of [cfg.primary, ...extra]) {
    if (!/^#[\p{L}\p{N}_-]{1,16}$/u.test(word) || /^#(?:帮助|喵喵帮助|(?:原神(?:插件)?|genshin)(?:菜单|帮助))/i.test(word)) {
      throw new Error('指令请用 # 加 1～16 个中英文、数字、短横线或下划线，避开已有帮助入口')
    }
    if (used.has(normalize(word))) throw new Error('菜单触发词不能重复')
    used.add(normalize(word))
  }
  cfg.triggers = extra.join(' ')
  if (!/^[\p{Script=Han}a-zA-Z]{2,6}$/u.test(cfg.searchWord)) throw new Error('搜索词请填写 2～6 个汉字或英文字母')
  cfg.menuTheme = choice(data.menuTheme ?? defaults.menuTheme, Object.values(themes), '菜单背景')
  cfg.scope = choice(data.scope ?? 'all', Object.keys(access), '菜单可见范围')
  cfg.density = choice(data.density ?? 'normal', ['normal', 'compact', 'comfort'], '图片密度')
  cfg.statusMode = choice(data.statusMode ?? 'off', ['off', 'mark', 'hide'], '插件检测')
  cfg.columns = integer(data.columns ?? 2, '分类列数', 1, 2)
  cfg.quickColumns = integer(data.quickColumns ?? 2, '快捷入口列数', 1, 2)
  cfg.pageSize = integer(data.pageSize ?? defaults.pageSize, '每页条数', 4, 8)
  cfg.homeSize = integer(data.homeSize ?? cfg.pageSize, '首页每页分类', 4, 12)
  cfg.buttonColumns = integer(data.buttonColumns ?? defaults.buttonColumns, '每行按钮', 1, 4)
  const quick = data.quick ?? defaults.quick
  if (!Array.isArray(quick) || quick.length > 12) throw new Error('快捷入口最多 12 项')
  cfg.quick = quick.map((q, i) => {
    const label = `快捷入口第 ${i + 1} 项`
    return {
      type: choice(q.type ?? 'menu', ['menu', 'help'], label + '类型'),
      target: field(q.target, label + '目标', 128), label: field(q.label, label + '标题', 16, true),
      ...presentation(q, label)
    }
  }).sort((a, b) => a.order - b.order)
  const related = data.related ?? []
  if (!Array.isArray(related) || related.length > 60) throw new Error('相关菜单最多 60 项')
  cfg.related = related.map((r, i) => {
    const label = `相关菜单第 ${i + 1} 项`
    return { source: field(r.source, label + '来源', 128), target: field(r.target, label + '目标', 128),
      label: field(r.label, label + '标题', 16, true), ...presentation(r, label) }
  }).sort((a, b) => a.order - b.order)
  return cfg
}

export function prepareConfig (data, before = data?.categories ?? categories, nextId = 5, old = null) {
  if (!data || !Array.isArray(data.help) || !Array.isArray(data.guides)) {
    throw new Error('菜单配置需要帮助入口和功能清单两个列表')
  }
  const { list, names, next } = categoryList(data.categories ?? categories, before, nextId)
  const used = new Set()
  const reserved = new Set([...data.guides, ...data.help].map(r => r?.uid))
  let nextUid = integer(data.nextUid ?? old?.nextUid ?? 1, '条目流水号', 1, Number.MAX_SAFE_INTEGER - 1)
  function identity (item, guide, label) {
    const builtins = guide ? defaults.guides : defaults.help
    let uid = String(item.uid || '')
    if (!uid) {
      // 旧配置先按原名认领内置项，未匹配的定制项另编流水号，绝不按表单位置猜测。
      const same = r => r.name === item.name && (!guide || r.path === (item.path || ''))
      const existing = old?.config[guide ? 'guides' : 'help'].find(r => same(r) && r.category === String(item.category))
      const candidate = existing || builtins.find(same)
      if (candidate && !reserved.has(candidate.uid) && !used.has(candidate.uid)) uid = candidate.uid
      else do { uid = 'u' + nextUid++ } while (reserved.has(uid) || used.has(uid))
    }
    if (used.has(uid) || (!/^u[1-9]\d{0,11}$/.test(uid) && !builtins.some(r => r.uid === uid))) throw new Error(label + '标识无效或重复，请刷新后重试')
    used.add(uid)
    if (uid.startsWith('u')) nextUid = Math.max(nextUid, Number(uid.slice(1)) + 1)
    return uid
  }
  const config = {
    ...settings(data), categories: list,
    help: data.help.map((item, i) => entry(item, i, false, names, identity)),
    guides: data.guides.map((item, i) => entry(item, i, true, names, identity))
  }
  if (old) cascadeEdits(old.config.guides, config.guides)
  if (data.searchEnabled == null) {
    const words = entries(config).map(normalize)
    const existing = [...names.keys()].some(n => n.startsWith('搜索') || '搜索'.startsWith(n))
    if (existing || words.some(base => words.some(word => word.startsWith(base + '搜索')))) config.searchEnabled = false
  }
  // 2.0 的默认快捷是字面命令。即使升级前已改了帮助命令，也应重新绑定原神插件本身。
  if (data.version !== 3 && !old) {
    const gs = config.help.find(h => h.uid === 'h1')
    for (const q of config.quick) {
      if (gs && q.type === 'help' && q.target === '#原神帮助' && !q.label && !config.help.some(h => h !== gs && h.command.includes('#原神帮助'))) q.target = gs.name
    }
  }
  checkEntries(config, names)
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
  const groups = assemble(config.guides, list)
  const addresses = assignAddresses(groups, old?.addresses ?? data.addresses)
  const state = { config, groups, nextId: next, nextUid, addresses, warnings: [] }
  bindLinks(state, old)
  return state
}
