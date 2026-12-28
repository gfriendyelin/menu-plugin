import plugin from '../../../lib/plugins/plugin.js'
import { activeRule, resolveMenu, menuText } from '../model/navigation.js'
import { activeState } from '../model/config.js'
import { createMenuImages, imageMessage, sentOK } from '../model/menuImages.js'

const images = createMenuImages('menu-plugin', 'menu/index')

export class MenuPlugin extends plugin {
  constructor () {
    super({
      name: '多级插件菜单',
      dsc: '手机友好的分类帮助与插件导航',
      event: 'message',
      priority: 35,
      rule: [{ get reg () { return activeRule() }, fnc: 'showMenu' }]
    })
  }

  init () {
    images.preload(() => activeState().config, () => {
      const page = key => resolveMenu(key, {}).page
      const home = page('')
      if (!home) return []
      return [home, ...home.children.slice(0, 4).map(item => page(item.id)), page('希格雯'), page('可莉')]
    })
  }

  async showMenu (e = this.e) {
    const match = activeRule().exec(String(e?.msg || ''))
    if (!match) return false
    let result
    try {
      result = resolveMenu(match[1], e)
    } catch (error) {
      globalThis.logger?.error?.('[多级插件菜单] 配置读取失败，' + error.message)
      return e.reply('菜单配置暂时不可用，请联系机器人主人检查配置。')
    }
    const { page, error } = result
    if (!page) return error ? e.reply(error) : false

    let image
    try {
      const render = e.runtime?.render?.bind(e.runtime) || this.renderImg?.bind(this)
      image = await images.get(page, activeState().config, render)
    } catch (error) {
      globalThis.logger?.warn?.('[多级插件菜单] 图片渲染失败，改用文字菜单，' + error.message)
    }
    if (page.buttons.length && typeof segment !== 'undefined' && typeof segment.button === 'function') {
      try {
        const rows = []
        for (let i = 0; i < page.buttons.length; i += page.buttonColumns) rows.push(page.buttons.slice(i, i + page.buttonColumns))
        const buttons = segment.button(...rows)
        if (buttons) {
          const sent = await e.reply([image ? imageMessage(image) : menuText(page), buttons])
          if (sentOK(sent)) return sent
        }
      } catch (error) {
        globalThis.logger?.warn?.('[多级插件菜单] 导航按钮不可用，' + error.name)
      }
    }
    if (image) {
      try {
        const sent = await e.reply(imageMessage(image))
        // 云崽捕获上游发送异常时，可能只记日志并返回空值。
        if (sentOK(sent)) return sent
      } catch (error) {
        globalThis.logger?.warn?.('[多级插件菜单] 图片发送失败，改用文字菜单，' + error.name)
      }
    }
    return e.reply(menuText(page))
  }
}
