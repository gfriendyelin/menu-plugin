import plugin from '../../../lib/plugins/plugin.js'
import { buildMenuPage, menuReg, menuText } from '../model/navigation.js'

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
    let page
    try {
      page = buildMenuPage(match[1], e)
    } catch (error) {
      globalThis.logger?.error?.('[多级插件菜单] 配置读取失败，' + error.message)
      return e.reply('菜单配置暂时不可用，请联系机器人主人检查配置。')
    }
    if (!page) return e.reply('没有可查看的分类或页码，请发送 #插件菜单 查看功能总览。')

    let image
    try {
      const render = this.renderImg?.bind(this) || e.runtime?.render?.bind(e.runtime)
      if (render) image = await render('menu-plugin', 'menu/index', page, { retType: 'base64', scale: 1 })
    } catch (error) {
      globalThis.logger?.warn?.('[多级插件菜单] 图片渲染失败，改用文字菜单，' + error.message)
    }
    if (image) {
      try {
        const sent = await e.reply(image)
        // 云崽捕获上游发送异常时，可能只记日志并返回空值。
        if (sent !== false && sent != null) return sent
      } catch (error) {
        globalThis.logger?.warn?.('[多级插件菜单] 图片发送失败，改用文字菜单，' + error.name)
      }
    }
    return e.reply(menuText(page))
  }
}
