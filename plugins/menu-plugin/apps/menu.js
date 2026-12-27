import plugin from '../../../lib/plugins/plugin.js'
import { menuTree } from '../model/menuTree.js'

export const menuReg = /^#(?:插件菜单|功能总览)(?:\s+([\s\S]+?))?\s*$/
const flatten = (list, out = []) => { for (const item of list) { out.push(item); if (item.children) flatten(item.children, out) } return out }
const allPages = flatten(menuTree)
const normalize = value => String(value || '').trim().toLocaleLowerCase('zh-CN')
const canView = (page, e) => !page.auth || Boolean(e?.isMaster)

export function resolveMenuPage (input, e = {}) {
  const text = String(input || '').trim().replace(/\s+/g, ' ')
  if (!text) return { id: '0', title: '功能总览', key: '首页', children: menuTree }
  const numericPath = text.replace(/\s+/g, '-')
  let page = allPages.find(item => item.id === numericPath)
  if (!page) {
    let children = menuTree
    for (const part of text.split(' ')) {
      const needle = normalize(part)
      const visible = children.filter(item => canView(item, e))
      const numeric = /^\d+$/.test(part) ? Number(part) - 1 : -1
      page = numeric >= 0 ? visible[numeric] : visible.find(item => [item.key, item.title, ...(item.aliases || [])].some(key => normalize(key) === needle))
      if (!page) return null
      children = page.children || []
    }
  }
  return page && canView(page, e) ? page : null
}

const commandFor = page => page.id === '0' ? '#插件菜单' : '#插件菜单 ' + page.id
const visibleChildren = (page, e) => (page.children || []).filter(item => canView(item, e))

export function buildMenuPage (input, e = {}) {
  const current = resolveMenuPage(input, e)
  if (!current) return null
  const chain = current.id === '0' ? [] : current.id.split('-').map((_, index, all) => all.slice(0, index + 1).join('-')).map(id => allPages.find(item => item.id === id)).filter(Boolean)
  const parent = chain.length > 1 ? chain.at(-2) : chain.length === 1 ? { id: '0', title: '功能总览' } : null
  return {
    ...current,
    home: current.id === '0',
    command: commandFor(current),
    parent: parent && { title: parent.title, command: commandFor(parent) },
    entry: '#插件菜单',
    children: visibleChildren(current, e),
    rows: current.rows || [],
    role: e.isMaster ? 'master' : 'user'
  }
}

export function menuText (page) {
  const lines = ['【' + page.title + '】', '发送 ' + page.command + ' 查看本页']
  if (page.caption) lines.push(page.caption)
  for (const child of page.children) lines.push((child.icon || '›') + ' ' + child.title + '　#插件菜单 ' + child.id + (child.caption ? '\n  ' + child.caption : ''))
  for (const row of page.rows) lines.push(row[0] + '\n  ' + row[1])
  lines.push(page.parent ? '返回上级　' + page.parent.command : '返回首页　#插件菜单')
  if (!page.home) lines.push('总览　#插件菜单')
  return lines.join('\n')
}

export class MenuPlugin extends plugin {
  constructor () {
    super({
      name: '多级插件菜单',
      dsc: '手机友好的分类帮助与插件导航',
      event: 'message',
      priority: 35,
      rule: [{ reg: menuReg, fnc: 'showMenu' }]
    })
  }

  async showMenu (e = this.e) {
    const match = menuReg.exec(String(e?.msg || ''))
    if (!match) return false
    const page = buildMenuPage(match[1] || '', e)
    if (!page) return e.reply('没有可查看的这个分类，请发送 #插件菜单 查看功能总览。')
    let image = null
    try {
      const render = this.renderImg ? this.renderImg.bind(this) : e.runtime?.render?.bind(e.runtime)
      if (render) image = await render('menu-plugin', 'menu/index', page, { retType: 'base64', scale: 1 })
    } catch (error) {
      global.logger?.warn?.('[多级插件菜单] 图片渲染失败，改用文字菜单：' + error.message)
    }
    if (image) {
      try { const sent = await e.reply(image); if (sent !== false) return sent } catch (error) {
        global.logger?.warn?.('[多级插件菜单] 图片发送失败，改用文字菜单：' + error.name)
      }
    }
    return e.reply(menuText(page))
  }
}
