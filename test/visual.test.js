import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults } from '../model/menuTree.js'
import { buildMenuPage, compileRule, menuText } from '../model/navigation.js'

test('分级菜单名称连写，保留按钮的稳定编号和实际指令的参数空格', () => {
  for (const theme of ['', '希格雯', '可莉']) {
    const view = q => buildMenuPage(theme + q)
    const prefix = '#插件菜单' + theme
    assert.equal(view('').example.route, prefix + '工具')
    const page = view('工具')
    assert.equal(page.imgType, 'png')
    assert.deepEqual(page.children.map(c => c.route), ['插件', '群聊', '回复', '云崽'].map(s => prefix + '工具' + s))
    for (const item of page.children) {
      const parsed = compileRule(defaults).exec(item.route)
      assert.equal(buildMenuPage(parsed[1]).id, item.id)
      assert(page.buttons.some(b => b.callback === item.command))
      assert(menuText(page).includes(item.route))
    }
    assert.match(menuText(view('工具群聊')), /#hhsh yyds/)
    assert.equal(view('搜索复 读').command, prefix + '搜索复读')
  }
})

test('自定义多级连写先验证去向，重名时退回编号，不改变快捷入口目标', () => {
  const cfg = structuredClone(defaults)
  cfg.primary = '#导航'
  const row = (name, path) => ({ category: '3', name, path, commands: '#示例 | 说明' })
  cfg.guides.push(row('钓鱼', '图鉴/稀 有鱼'), row('钓鱼图鉴', ''))
  cfg.quick = [{ type: 'menu', target: '工具/钓鱼/图鉴' }, { type: 'menu', target: '工具 群聊' }]
  const view = q => buildMenuPage(q, {}, cfg)
  const book = view('工具钓鱼').children[0]
  assert.equal(book.route, book.command)
  assert.notEqual(view('工具钓鱼图鉴').id, book.id)
  assert.deepEqual(view('').quick, [book.command, '#导航工具群聊'])
  const fish = view('工具/钓鱼/图鉴').children[0]
  assert.equal(fish.route, '#导航工具钓鱼图鉴稀有鱼')
  assert.equal(view(fish.route.slice(cfg.primary.length)).id, fish.id)
})

test('首页和子目录都用编号卡片，外部帮助不伪造编号，详情保留指令表', () => {
  const view = q => buildMenuPage(q)
  assert.equal(view('').directory.sample.command, '#插件菜单3')
  const group = view('工具').directory
  assert.equal(group.route, '#插件菜单工具')
  assert.deepEqual(group.links.map(item => item.number), ['3-1', '3-2', '3-3', '3-4'])
  assert.equal(group.links[1].summary, '#插件菜单工具群聊')
  const external = view('原神')
  assert.equal(external.directory.links[0].summary, '#原神帮助 / #原神菜单')
  assert(external.directory.links.every(item => !item.number && item.native))
  assert(!external.buttons.some(b => b.callback === '#原神帮助'))
  for (const input of ['工具群聊', '搜索复读', '搜索无此结果']) assert.equal(view(input).directory, null)
})

test('同时有功能说明和子页时，先显示指令表，再显示子菜单', () => {
  const cfg = structuredClone(defaults)
  cfg.guides.push({ name: '群聊小工具', category: '3', path: '进阶', commands: '#例子 | 示例' })
  const page = buildMenuPage('工具群聊', {}, cfg)
  assert.equal(page.directory, null)
  assert(page.rows.length > 0)
  assert.equal(page.children[0].route, '#插件菜单工具群聊进阶')
  assert(menuText(page).indexOf('#谁艾特我') < menuText(page).indexOf(page.children[0].route))
  const opts = { ...cfg, showExample: false, showIds: false, showPath: false }
  const sub = buildMenuPage('工具', {}, opts)
  assert(!sub.directory.sample)
  assert.equal(sub.displayId, '')
  assert.equal(sub.crumb, '')
})

test('目录顶栏连写指令回到当前页，和实际子页同名时改用固定编号', () => {
  const cfg = { ...structuredClone(defaults), pageSize: 4 }
  const view = q => buildMenuPage(q, {}, cfg)
  const page = view('可莉原神第2页')
  assert.equal(page.directory.route, '#插件菜单可莉原神第2页')
  assert.equal(view(compileRule(cfg).exec(page.directory.route)[1]).saveId, page.saveId)
  for (const path of ['图鉴第2页', '图鉴/甲', '图鉴/乙', '图鉴/丙', '图鉴/丁', '图鉴/戊']) {
    cfg.guides.push({ category: '3', name: '钓鱼', path, commands: '#鱼 | 查看' })
  }
  const book = view('工具钓鱼图鉴')
  const second = view(book.id + '第2页')
  assert.equal(second.directory.route, book.next)
  assert.notEqual(view('工具钓鱼图鉴第2页').id, book.id)
  assert.equal(second.directory.links[0].summary, '#插件菜单工具钓鱼图鉴戊')
})

test('关闭编号后首页示例在图片与文字回退中都使用名称', () => {
  const page = buildMenuPage('希格雯', {}, { ...defaults, showIds: false })
  assert.equal(page.directory.sample.command, '#插件菜单希格雯工具')
  assert.match(menuText(page), /发送 #插件菜单希格雯工具 查看/)
  assert.doesNotMatch(menuText(page), /#插件菜单希格雯\d/)
})
