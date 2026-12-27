import { categories } from './menuTree.js'
import { loadConfig, normalize, prepareConfig } from './config.js'

export const menuReg = /^#(?:插件菜单|功能总览)(?:[^\S\r\n]([^\r\n]*))?$/
const byOrder = (a, b) => a.order - b.order
const command = (id, page = 1) => '#插件菜单' + (id === '0' ? '' : ' ' + id) + (page > 1 ? ' 第' + page + '页' : '')

function buildTree ({ config, groups }, master) {
  const visible = item => item.enabled && (!item.masterOnly || master)
  const root = { id: '0', title: '功能总览', caption: '发送卡片上的指令，查看对应分类', children: [], rows: [] }

  // 编号在过滤之前确定。父级不可见时跳过整棵子树，空目录自动收起。
  function pages (siblings, parent, start = 1) {
    const result = []
    for (const [index, node] of [...siblings.values()].sort(byOrder).entries()) {
      const { entry, title, rows } = node
      if (entry && !visible(entry)) continue
      const id = parent + '-' + (index + start)
      const children = pages(node.children, id)
      if (!children.length && !rows.length) continue
      const caption = entry?.caption || (children.length ? children.length + ' 个子菜单' : rows.length + ' 条说明')
      result.push({ id, title, caption, key: entry?.key || title, icon: '✦', children, rows })
    }
    return result
  }

  for (const category of categories) {
    if (category.auth && !master) continue
    const { id } = category
    const rows = config.help.filter(item => item.category === id && visible(item))
      .sort(byOrder).map(item => [item.command, item.name])
    const tools = id === '3'
    const children = pages(groups.get(id), id, tools ? 2 : 1)
    if (tools && rows.length) {
      children.unshift({
        id: '3-1', key: '插件', title: '插件帮助', icon: '✦',
        caption: rows.length + ' 个插件帮助入口', rows, children: []
      })
    }
    const direct = tools ? [] : rows
    if (children.length || direct.length) {
      const names = [...children.map(item => item.title), ...direct.map(([, name]) => name)]
      const caption = category.auth ? '仅机器人主人可见' : names.slice(0, 3).join(' · ') + (names.length > 3 ? ' 等' : '')
      root.children.push({ ...category, caption, children, rows: direct })
    }
  }
  if (!root.children.length) root.caption = '暂无可查看的菜单，请联系机器人主人。'
  return root
}

function findPath (root, query) {
  const path = [root]
  if (['', '0', '首页', '功能总览'].includes(query)) return path
  // 同时支持 3-2、工具 群聊、工具/群聊以及含空格的插件名。
  const tokens = query.replace(/\s*[/／]\s*/g, ' ').split(' ')
    .flatMap(token => /^\d+(?:-\d+)+$/.test(token) ? token.split('-') : [token])
  while (tokens.length) {
    let match
    let length = 0
    for (const child of path.at(-1).children) {
      for (const value of [child.id.split('-').at(-1), child.key, child.title]) {
        const words = normalize(value).split(' ')
        if (words.length > length && words.every((word, i) => word === tokens[i])) {
          match = child
          length = words.length
        }
      }
    }
    if (!match) return null
    path.push(match)
    tokens.splice(0, length)
  }
  return path
}

export function buildMenuPage (input = '', e = {}, config = loadConfig()) {
  const master = e.isMaster === true
  const query = normalize(String(input))
  const suffix = /(?:^| )第\s*(\d+)\s*页$/.exec(query)
  const number = suffix ? Number(suffix[1]) : 1
  const prepared = prepareConfig(config)
  const root = buildTree(prepared, master)
  const path = findPath(root, suffix ? query.slice(0, suffix.index) : query)
  if (!path) return null
  const current = path.at(-1)
  const parent = path.at(-2)
  const { children, rows, id, title, caption } = current
  const size = prepared.config.pageSize
  const total = Math.max(1, Math.ceil((children.length + rows.length) / size))
  if (number < 1 || number > total) return null
  const start = (number - 1) * size
  const offset = start - children.length
  const parentNumber = parent ? Math.floor(parent.children.indexOf(current) / size) + 1 : 1
  const role = master ? 'master' : 'user'
  return {
    id, title, caption, role, number, total, count: children.length + rows.length,
    saveId: 'menu-' + role + '-' + id + '-' + number,
    command: command(id, number),
    parent: parent && { title: parent.title, command: command(parent.id, parentNumber) },
    prev: number > 1 ? command(id, number - 1) : '',
    next: number < total ? command(id, number + 1) : '',
    children: children.slice(start, start + size).map(({ id, icon, title, caption }) => ({ id, icon, title, caption })),
    rows: rows.slice(Math.max(0, offset), Math.max(0, offset + size))
  }
}

export function menuText (page) {
  const lines = ['【' + page.title + '】' + (page.total > 1 ? ' ' + page.number + '/' + page.total : ''), page.caption]
  for (const child of page.children) lines.push(child.title + '　' + command(child.id) + '\n  ' + child.caption)
  for (const [cmd, description] of page.rows) lines.push(cmd ? cmd + '\n  ' + description : description)
  if (page.prev) lines.push('上一页　' + page.prev)
  if (page.next) lines.push('下一页　' + page.next)
  if (page.parent && page.parent.command !== '#插件菜单') lines.push('返回上级　' + page.parent.command)
  if (page.parent) lines.push('返回首页　#插件菜单')
  return lines.join('\n')
}
