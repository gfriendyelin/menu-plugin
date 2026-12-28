import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildMenuPage, menuReg, menuText } from '../model/navigation.js'
import { defaults } from '../model/menuTree.js'
import { prepareConfig } from '../model/config.js'

const master = { isMaster: true }
const page = (input, e = {}, data = defaults) => buildMenuPage(input, e, data)
const makeGuide = (path, overrides = {}) => ({
  category: '3', name: '钓鱼游戏', path, commands: '#钓鱼 | 钓一条鱼', ...overrides
})

test('只响应两个菜单指令，保留原有名称和数字路径', () => {
  for (const text of ['#插件菜单', '#功能总览 工具 回复', '#插件菜单 3-2', '#插件菜单工具回复', '#功能总览3-2', '#插件菜单可莉管理']) assert(menuReg.test(text))
  assert.equal(page(menuReg.exec('#插件菜单   工具  插件  ')[1]).id, '3-1')
  assert(!menuReg.test('#插件菜单 游戏\n#帮助'))
  for (const text of ['#帮助', '#喵喵帮助', '#原神插件帮助', '#插件菜单设置', 'p帮助']) assert(!menuReg.test(text))
  assert.deepEqual(page('').children.map(item => item.id), ['1', '2', '3'])
  assert.deepEqual(page('', master).children.map(item => item.id), ['1', '2', '3', '4'])
  for (const [name, id] of Object.entries({
    原神: '1', 游戏: '2', 工具: '3', '工具 插件': '3-1', '工具 群聊': '3-2',
    '工具 回复': '3-3', '工具 云崽': '3-4', 管理: '4', '管理 系统': '4-1',
    '管理 群管': '4-2', '管理 自动': '4-3', '管理 LLBot': '4-4'
  })) {
    assert.equal(page(name, master).id, id)
    assert.deepEqual(page(name.replaceAll(' ', ''), master), page(id, master))
    assert.deepEqual(page(name, master), page(id, master))
    assert.deepEqual(page(id.replaceAll('-', ' '), master), page(id, master))
    assert.equal(page(id, master).total, 1)
    if (id.startsWith('4')) {
      assert.equal(page(name), null)
      assert.equal(page(id), null)
    }
  }
  assert.notEqual(page('').saveId, page('', master).saveId)
  assert.notEqual(page('3-1').saveId, page('3-2').saveId)
  assert.equal(page('工具 未知'), null)
  assert.equal(page('3-1 第0页'), null)
  assert.equal(page('31'), null)
  assert.equal(page('3-'), null)
  assert.equal(page('管理系统'), null)
  assert.equal(page('03-02').id, '3-2')
})

test('有自带帮助的插件只列入口，原神和星布谷地各自独立', () => {
  const gs = page('原神')
  const games = page('游戏')
  assert.deepEqual(gs.rows[0], ['#原神帮助 / #原神菜单', '原神插件'])
  assert.deepEqual(games.rows.at(-1), ['#星布谷地帮助 / p帮助', '星布谷地'])
  assert.deepEqual(gs.children, [])
  assert.deepEqual(games.children, [])
  assert.doesNotMatch(JSON.stringify(defaults), /，sk帮助|#喵喵|#绑定设备|#签到|#扫码登录/)
  assert(defaults.help.every(item => !item.commands && !item.caption && !item.path))
  assert(defaults.guides.every(item => !defaults.help.some(help => item.name === help.name)))
  assert.equal(page('管理', master).rows[0][0], '#锅巴帮助')
  assert.match(menuText(page('工具 云崽')), /#状态/)
  assert.match(menuText(page('工具 回复')), /#查看词条早安/)
  const custom = structuredClone(defaults)
  custom.help[0].command = '#GENSHIN帮助 / #自定义 参数'
  assert.equal(page('原神', {}, custom).rows[0][0], '#原神帮助 / #自定义 参数')
  assert.equal(custom.help[0].command, '#GENSHIN帮助 / #自定义 参数')
})

test('分组可先于上级创建，按本级排序，支持别名和多种路径', () => {
  const config = structuredClone(defaults)
  config.guides.push(
    makeGuide('图鉴/稀有鱼', { commands: '夜间开放\n#图鉴 ｜ 查看图鉴 | 支持翻页' }),
    makeGuide('图鉴/普通鱼', { order: 5 }),
    makeGuide('', { order: 80, key: '钓鱼', commands: '从图鉴开始' }),
    makeGuide('玩法', { order: 1 })
  )
  const show = input => page(input, {}, config)
  assert.deepEqual(show('工具 钓鱼').children.map(item => item.title), ['玩法', '图鉴'])
  const leaf = show('工具 钓鱼 图鉴 稀有鱼')
  assert.deepEqual(leaf.rows, [['', '夜间开放'], ['#图鉴', '查看图鉴 | 支持翻页']])
  assert.deepEqual(leaf, show('3-5-2-2'))
  assert.deepEqual(leaf, show('工具/钓鱼游戏/图鉴/稀有鱼'))
  assert.deepEqual(leaf, show('工具钓鱼游戏图鉴稀有鱼'))
  assert.deepEqual(leaf, show('工具钓鱼图鉴稀有鱼'))
  assert.equal(leaf.parent.command, '#插件菜单3-5-2')
  assert.match(menuText(leaf), /夜间开放/)
})

test('连写优先完整匹配，歧义可用分隔符，前缀匹配失败时回退；兼容带空格的名称', () => {
  const data = structuredClone(defaults)
  data.guides.push(makeGuide('', { name: '钓鱼图' }), makeGuide('图鉴/稀有鱼', { name: '钓鱼' }),
    makeGuide('图', { name: '钓鱼' }), makeGuide('', { name: 'R 工具' }))
  const show = input => page(input, {}, data)
  assert.equal(show('工具钓鱼图').title, '钓鱼图')
  assert.equal(show('工具钓鱼/图').title, '图')
  assert.equal(show('工具钓鱼图鉴稀有鱼').title, '稀有鱼')
  assert.deepEqual(show('工具r工具'), show('工具 R 工具'))
  data.guides.push(makeGuide('', { name: 'R工具' }))
  assert.equal(show('工具r工具').title, 'R工具')
  assert.equal(show('工具 R 工具').title, 'R 工具')
  assert.equal(show('工具钓鱼图鉴稀有鱼多余'), null)
})

test('上级停用或限主人时所有后代都不可见，空分类自动隐藏', () => {
  const data = structuredClone(defaults)
  data.guides.push(makeGuide('图鉴/稀有鱼'), makeGuide('图鉴', { commands: '', masterOnly: true }))
  data.help.push({ category: '2', name: '仅管理', command: '#隐藏帮助', masterOnly: true })
  assert.doesNotMatch(menuText(page('游戏', {}, data)), /仅管理|隐藏帮助/)
  for (const path of ['工具 钓鱼游戏', '3-5', '3-5-1-1', '工具 钓鱼游戏 图鉴 稀有鱼']) {
    assert.equal(page(path, {}, data), null)
    assert(page(path, master, data))
  }
  data.guides.at(-1).enabled = false
  assert.equal(page('3-5-1-1', master, data), null)
  data.help = data.help.filter(h => h.category === '4').map(h => ({ ...h, masterOnly: false }))
  data.guides = []
  assert.equal(page('', {}, data).children.length, 0)
  assert.equal(page('4', {}, data), null)
  assert.equal(page('4', master, data).rows.length, 1)
})

test('混合页面按配置分页，返回上级定位到原页，不重复条目', () => {
  const data = structuredClone(defaults)
  data.pageSize = 4
  data.guides.push(makeGuide('', { commands: Array(9).fill('普通说明').join('\n') }))
  data.guides.push(makeGuide('', { category: '1' }))
  const show = input => page(input, {}, data)
  assert.equal(show('3').next, '#插件菜单3第2页')
  assert.equal(show('3-5').parent.command, '#插件菜单3第2页')
  assert.equal(show('3-5 第2页').prev, '#插件菜单3-5')
  assert.equal(show('3-5 第2页').next, '#插件菜单3-5第3页')
  assert.deepEqual(show('3-5第2页'), show('工具钓鱼游戏第2页'))
  assert.equal(show('3-5 第3页').rows.length, 1)
  assert.equal(show('3-5 第4页'), null)
  assert.equal(show('原神').children.length, 1)
  assert.equal(show('原神').rows.length, 3)
  assert.deepEqual([...show('1').rows, ...show('1 第2页').rows], page('1').rows)
})

test('主题预览贯穿所有导航、按钮和文字菜单；快捷入口只跟随当前可见内容', () => {
  const data = { ...structuredClone(defaults), pageSize: 4, menuTheme: 'klee' }
  data.guides.push(makeGuide('', { commands: Array(9).fill('普通说明').join('\n') }))
  const show = input => page(input, {}, data)
  assert.equal(show('').theme, 'klee')
  assert.notEqual(show('').saveId, show('可莉').saveId)
  assert.equal(show('希格雯工具钓鱼游戏第2页').parent.command, '#插件菜单希格雯3第2页')
  for (const name of ['', '工具', '3第2页', '3-5第2页', '工具群聊']) {
    const p = show('希格雯' + name)
    assert.equal(p.theme, 'sigewinne')
    assert.doesNotMatch(menuText(p), /genshin|#插件菜单\s|#插件菜单希格雯\s+\d/i)
    for (const { callback } of p.buttons) {
      assert.match(callback, /^#插件菜单希格雯\S*$/)
      assert.equal(show(menuReg.exec(callback)[1]).theme, 'sigewinne')
    }
  }
  assert.deepEqual(show('').quick, ['#原神帮助', '#插件菜单工具'])
  data.help[0].masterOnly = true
  assert.deepEqual(show('').quick, ['#插件菜单工具'])
  assert.doesNotMatch(menuText(show('')), /#原神帮助|机器人管理/)
  assert.match(menuText(show('工具群聊第2页')), /#hhsh yyds/)
})

test('长段落自动拆分并分页，拼接后仍保留完整内容', () => {
  const description = '稀有鱼需要在夜晚出钓。'.repeat(53)
  const data = { pageSize: 4, help: [], guides: [makeGuide('', { commands: '#钓鱼 | ' + description })] }
  const first = page('工具 钓鱼游戏', {}, data)
  const second = page('工具 钓鱼游戏 第2页', {}, data)
  const rows = [...first.rows, ...second.rows]
  assert.equal(rows.map(row => row[1]).join(''), description)
  assert.deepEqual(rows.map(row => row[0]).filter(Boolean), ['#钓鱼'])
})

test('配置校验拒绝同级重名、编号冲突、错误分组及无效指令', () => {
  for (const guide of [
    makeGuide('分组//名称'), makeGuide('第2页'), makeGuide('3-1'),
    makeGuide('', { key: '插件' }), makeGuide('', { commands: '  ' }),
    makeGuide('', { commands: '#钓鱼 | ' }), makeGuide('', { masterOnly: 'false' })
  ]) {
    assert.throws(() => prepareConfig({ ...defaults, guides: [guide] }))
  }
  assert.throws(() => prepareConfig({ ...defaults, guides: [makeGuide('A'), makeGuide('a')] }))
  assert.throws(() => prepareConfig({ ...defaults, pageSize: 12 }))
  assert.throws(() => prepareConfig({ ...defaults, guides: [makeGuide('', { name: '原神插件' })] }), /已有帮助入口/)
})

test('插件新增自带帮助后，可停用说明并切换到唯一的帮助入口', () => {
  const original = makeGuide('', { enabled: false })
  const native = { name: '钓鱼游戏', category: '2', command: '#钓鱼帮助 / #钓鱼菜单' }
  const data = { pageSize: 8, guides: [original], help: [native] }
  assert.deepEqual(page('游戏', {}, data).rows, [[native.command, native.name]])
  assert.equal(page('工具 钓鱼游戏', {}, data), null)
  data.help.push({ ...native, name: ' 钓鱼游戏 ' })
  assert.throws(() => prepareConfig(data), /帮助入口重复/)
  data.help[1].enabled = false
  assert.equal(page('游戏', {}, data).count, 1)
})

// 只在临时的云崽目录读写配置，避免触及机器人的真实文件。
function install (t) {
  const root = mkdtempSync(join(tmpdir(), 'menu-plugin-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const plugin = join(root, 'plugins/menu-plugin')
  mkdirSync(join(root, 'lib/plugins'), { recursive: true })
  mkdirSync(plugin, { recursive: true })
  writeFileSync(join(root, 'package.json'), '{"type":"module"}')
  writeFileSync(join(root, 'lib/plugins/plugin.js'), 'export default class { constructor(o) {Object.assign(this, o)} }')
  for (const file of ['index.js', 'guoba.support.js', 'apps', 'model']) {
    cpSync(new URL('../' + file, import.meta.url), join(plugin, file), { recursive: true })
  }
  return { plugin, load: file => import(pathToFileURL(join(plugin, file))) }
}

test('锅巴按表单读写，保存即生效，输入错误保留原文件', async t => {
  const { plugin, load } = install(t)
  const { supportGuoba } = await load('guoba.support.js')
  const { configInfo: info } = supportGuoba()
  const { buildMenuPage } = await load('model/navigation.js')
  const Result = { ok: () => true, error: message => message }
  const config = await info.getConfigData()
  assert.equal(config.menuTheme, 'sigewinne')
  assert.equal(info.schemas.find(x => x.field === 'menuTheme').componentProps.options.length, 2)
  const forms = info.schemas.filter(x => x.component === 'GSubForm')
  assert.deepEqual(forms.map(item => item.field), ['categories', 'quick', 'related', 'help', 'guides'])
  assert.equal(info.schemas.filter(s => s.component === 'Divider').length, 13)
  assert.deepEqual(info.schemas.map(s => s.field).filter(Boolean).sort(), Object.keys(config).sort())
  for (const { field, componentProps } of forms) {
    const keys = componentProps.schemas.map(item => item.field)
    for (const row of config[field]) assert.deepEqual(Object.keys(row).sort(), keys.slice().sort())
  }
  config.guides.push(makeGuide('图鉴/稀有鱼'))
  assert.equal(await info.setConfigData(config, { Result }), true)
  assert.equal(buildMenuPage('工具 钓鱼游戏 图鉴 稀有鱼').rows[0][0], '#钓鱼')
  assert.equal(await info.setConfigData({ pageSize: 5 }, { Result }), true)
  assert.equal(await info.setConfigData({ menuTheme: 'klee' }, { Result }), true)
  assert.equal(buildMenuPage('').theme, 'klee')
  assert.match(await info.setConfigData({ menuTheme: 'unknown' }, { Result }), /失败/)
  const file = join(plugin, 'config/menu.json')
  const before = readFileSync(file, 'utf8')
  assert.match(await info.setConfigData({ guides: [makeGuide('A//B')] }, { Result }), /失败/)
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal((await info.getConfigData()).guides.length, config.guides.length)
  assert.equal(await info.setConfigData({ guides: [], help: [] }, { Result }), true)
  assert.equal(buildMenuPage('').children.length, 0)
})

test('兼容旧整份配置；升级默认入口不写回、不影响自定义指令和排序', async t => {
  const { plugin, load } = install(t)
  const { loadConfig } = await load('model/config.js')
  const data = structuredClone(defaults)
  delete data.menuTheme
  data.help[0].command = '#原神插件帮助 / #genshin菜单'
  data.help[1].command = '#图鉴帮助 / #我的指令 参数'
  data.help[1].order = 9
  const file = join(plugin, 'config/menu.json')
  mkdirSync(join(plugin, 'config'))
  writeFileSync(file, JSON.stringify(data))
  const upgraded = loadConfig()
  assert.equal(upgraded.menuTheme, 'sigewinne')
  assert.equal(upgraded.help[0].command, '#原神帮助 / #原神菜单')
  assert.deepEqual(upgraded.help[1], data.help[1])
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), data)
})

test('按钮按行分组，仅导航，不可用时依次降级到图片、文字', async t => {
  const { load } = install(t)
  const { apps } = await load('index.js')
  const app = new apps.MenuPlugin()
  const sent = []
  const image = { type: 'image' }
  const e = { msg: '#插件菜单可莉工具', runtime: { render: () => image }, reply: msg => { sent.push(msg); return true } }
  globalThis.segment = { button: (...rows) => ({ rows }) }
  t.after(() => { delete globalThis.segment })
  await app.showMenu(e)
  const [body, keyboard] = sent.pop()
  assert.equal(body, image)
  assert.deepEqual(keyboard.rows.map(r => r.length), [3, 2])
  assert.deepEqual(keyboard.rows.flat().map(x => x.callback), ['#插件菜单可莉3-1', '#插件菜单可莉3-2', '#插件菜单可莉3-3', '#插件菜单可莉3-4', '#插件菜单可莉'])
  await app.showMenu({ ...e, reply: msg => Array.isArray(msg) ? false : e.reply(msg) })
  assert.equal(sent.pop(), image)
  globalThis.segment.button = () => { throw new Error('unsupported') }
  await app.showMenu({ ...e, reply: msg => msg === image ? false : e.reply(msg) })
  assert.match(sent.pop(), /#插件菜单可莉3-2/)
  assert.equal(await app.showMenu({ ...e, msg: '#插件菜单工具重启' }), false)
  assert.equal(sent.length, 0)
})

test('入口、图片发送、文字回退和错误配置提示', async t => {
  const { plugin, load } = install(t)
  const { apps } = await load('index.js')
  const app = new apps.MenuPlugin()
  const sent = []
  const image = { type: 'image' }
  const e = { msg: '#功能总览 游戏', reply: value => { sent.push(value); return true } }
  e.runtime = { render (name, tpl, data, opts) {
    assert.equal(name, 'menu-plugin')
    assert.equal(tpl, 'menu/index')
    assert.equal(data.id, '2')
    assert.equal(opts.retType, 'base64')
    return image
  } }
  await app.showMenu(e)
  assert.deepEqual(sent, [image])
  for (const fail of [() => false, () => undefined, () => null, () => { throw new Error('failed') }]) {
    await app.showMenu({ ...e, reply: value => value === image ? fail() : e.reply(value) })
    assert.match(sent.pop(), /#星布谷地帮助/)
    await app.showMenu({ ...e, runtime: { render: fail } })
    assert.match(sent.pop(), /p帮助/)
  }
  assert.equal(await app.showMenu({ ...e, msg: '#帮助' }), false)
  mkdirSync(join(plugin, 'config'))
  writeFileSync(join(plugin, 'config/menu.json'), '{')
  await app.showMenu(e)
  assert.match(sent.pop(), /配置暂时不可用/)
})

async function panel (t) {
  const { load, plugin } = install(t)
  const { configInfo: info } = (await load('guoba.support.js')).supportGuoba()
  const app = new (await load('index.js')).apps.MenuPlugin()
  const Result = { ok: () => true, error: message => message }
  return {
    app, load, file: join(plugin, 'config/menu.json'),
    read: () => info.getConfigData(), save: patch => info.setConfigData(patch, { Result })
  }
}

const admin = { isGroup: true, member: { is_admin: true } }

test('1.x 整份配置只读升级，保留原条目、主题、排序与旧主人权限', async t => {
  const { file, read, save } = await panel(t)
  const old = {
    menuTheme: 'klee', pageSize: 5,
    help: [{ category: '1', order: 21, name: '原神插件', command: '#原神插件帮助 / #genshin菜单', enabled: true, masterOnly: true }],
    guides: [makeGuide('图鉴', { masterOnly: true, order: 6 }), makeGuide('图鉴/稀有鱼')]
  }
  mkdirSync(join(file, '..'))
  const src = '\uFEFF' + JSON.stringify(old)
  writeFileSync(file, src)
  const view = read()
  assert.equal(readFileSync(file, 'utf8'), src)
  assert.equal(view.categories.length, 4)
  assert.equal(view.help[0].scope, 'master')
  assert.equal(view.help[0].command, '#原神帮助 / #原神菜单')
  assert.equal(view.guides[0].order, 6)
  assert.equal(view.guides[0].scope, 'master')
  assert.equal(save({ ...view, title: '新的首页' }), true)
  assert.equal(read().pageSize, 5)
  assert.equal(read().menuTheme, 'klee')
  assert.equal(page('工具钓鱼游戏图鉴稀有鱼', admin, read()), null)
  assert.equal(page('工具钓鱼游戏图鉴稀有鱼', master, read()).rows[0][0], '#钓鱼')
  assert.deepEqual(page('', admin, read()).quick, [])
})

test('同次提交分类与内容，固定编号不随改名排序改变，误删保护与删除后不复用', async t => {
  const { read, save } = await panel(t)
  const view = read()
  view.categories.push({ title: '休闲娱乐', key: '娱乐', caption: '群游戏', icon: 'gift', order: 1 })
  view.help.push({ name: '猜谜', command: '#猜谜帮助', category: '娱乐' })
  view.guides.push(makeGuide('图鉴/稀有鱼', { category: '休闲娱乐' }))
  assert.equal(save(view), true)
  const next = read()
  assert.equal(next.categories[0].id, '5')
  assert.equal(next.help.at(-1).category, '5')
  assert.equal(page('', {}, next).children[0].icon, 'gift')
  assert.equal(page('娱乐钓鱼游戏图鉴稀有鱼', {}, next).id, '5-1-1-1')
  Object.assign(next.categories[0], { title: '玩乐中心', order: 400 })
  Object.assign(next.categories.find(c => c.id === '3'), { title: '聊天助手', key: '群聊' })
  assert.equal(save(next), true)
  assert.equal(page('玩乐中心', {}, read()).id, '5')
  assert.equal(page('工具群聊', {}, read()).id, '3-2')
  assert.equal(page('聊天助手群聊', {}, read()).id, '3-2')
  const remove = read()
  remove.categories = remove.categories.filter(c => c.id !== '5')
  assert.match(save(remove), /移动或移除/)
  remove.help.pop()
  remove.guides.pop()
  assert.equal(save(remove), true)
  assert.equal(page('5', master, read()), null)
  assert.equal(save({ categories: [...read().categories, { title: '全新分类' }] }), true)
  assert.equal(read().categories.at(-1).id, '6')
  assert(!page('', master, read()).children.some(c => c.id === '6'))
})

test('动态入口、按钮列数、开关以及自定义首页数据无需重建应用实例', async t => {
  const { read, save, app } = await panel(t)
  const rule = app.rule[0]
  assert(!rule.reg.test('#导航娱乐'))
  const data = read()
  Object.assign(data, { primary: '#总览', triggers: '#导航，#菜单大全', buttonColumns: 2, title: '旅行指南', brand: '旅人', subtitle: '指令本', intro: '试试新指令', footer: '测试页脚', showExample: false })
  data.categories.push({ title: '娱乐' })
  data.help.push({ name: '猜谜', command: '#猜谜帮助', category: '娱乐' })
  assert.equal(save(data), true)
  for (const cmd of ['#导航娱乐', '#菜单大全娱乐', '#总览5', '#插件菜单娱乐', '#功能总览可莉娱乐']) assert(rule.reg.test(cmd))
  for (const cmd of ['#导航重启', '#总览设置', '#原神帮助', '#帮助', '#菜单大全\n1']) assert(!rule.reg.test(cmd))
  let sent, rendered
  globalThis.segment = { button: (...rows) => rows }
  t.after(() => { delete globalThis.segment })
  const e = { msg: '#导航可莉', runtime: { render: (name, tpl, page) => { rendered = page; return '图片' } }, reply: value => { sent = value; return true } }
  await app.showMenu(e)
  assert.equal(rendered.title, '旅行指南')
  assert.equal(rendered.example, null)
  assert.equal(rendered.caption, '试试新指令')
  assert.match(menuText(rendered), /旅人 · 指令本/)
  assert.match(menuText(rendered), /测试页脚/)
  assert.deepEqual(sent[1].map(row => row.length), [2, 2])
  for (const b of sent[1].flat()) assert.match(b.callback, /^#总览可莉\d+$/)
  assert.equal(save({ showButtons: false }), true)
  await app.showMenu(e)
  assert.equal(sent, '图片')
  assert.equal(save({ enabled: false }), true)
  assert(!rule.reg.test('#插件菜单'))
  assert.equal(await app.showMenu(e), false)
  assert.equal(save({ enabled: true, triggers: '' }), true)
  assert(rule.reg.test('#总览'))
  assert(!rule.reg.test('#导航'))
})

test('受限菜单不回复越权查询，错误页码提示跟随主指令、首页标题和临时主题', async t => {
  const { save, app } = await panel(t)
  assert.equal(save({ scope: 'admin', primary: '#导航', triggers: '#群助手', title: '群聊指南' }), true)
  const sent = []
  const show = (msg, role = {}) => app.showMenu({ msg, ...role, reply: text => { sent.push(text); return true } })
  for (const cmd of ['#导航', '#群助手99', '#插件菜单 99', '#功能总览可莉3第99页']) {
    assert.equal(await show(cmd), false)
  }
  assert.equal(await show('#群助手工具重启', admin), false)
  assert.deepEqual(sent, [])
  await show('#群助手可莉3第99页', admin)
  assert.equal(sent.pop(), '没有可查看的分类或页码，请发送 #导航可莉 查看群聊指南。')
  await show('#插件菜单 99', master)
  assert.match(sent.pop(), /#导航 查看群聊指南/)
})

test('文字回退遵守首页示例开关，纯文字说明中的消息码仅展示', () => {
  const cfg = { ...defaults, primary: '#导航', guides: [makeGuide('', { commands: '示例 [CQ:at,qq=all]' })] }
  assert.match(menuText(page('希格雯', {}, cfg)), /发送 #导航希格雯3 查看「群聊与工具」/)
  cfg.showExample = false
  assert.doesNotMatch(menuText(page('', {}, cfg)), /发送 #导航/)
  assert.doesNotMatch(menuText(page('工具钓鱼游戏', {}, cfg)), /\[CQ:/i)
})

test('三级权限同步过滤首页、快捷入口、子页与按钮；管理分类不能降权', () => {
  const cfg = structuredClone(defaults)
  cfg.categories[2].scope = 'admin'
  cfg.categories[3].scope = 'all'
  cfg.help[0].scope = 'master'
  cfg.guides[0].scope = 'master'
  cfg.quick.push({ type: 'menu', target: '工具群聊', label: '隐藏快捷' }, { type: 'help', target: '椰奶插件', label: '椰奶' },
    { type: 'menu', target: '管理' }, { type: 'menu', target: '游戏', scope: 'admin' }, { type: 'help', target: '未收录项' })
  assert.equal(page('管理', admin, cfg), null)
  assert.equal(page('3', {}, cfg), null)
  assert.equal(page('3-2', admin, cfg), null)
  assert.equal(page('工具群聊', master, cfg).id, '3-2')
  assert.equal(page('工具', { member: { is_owner: true } }, cfg), null)
  assert.deepEqual(page('', {}, cfg).quick, [])
  const adminHome = page('', admin, cfg)
  assert.deepEqual(adminHome.quick, ['#插件菜单工具', '椰奶 · #椰奶帮助', '#插件菜单游戏'])
  assert.doesNotMatch(JSON.stringify(adminHome), /原神帮助|群聊小工具|机器人管理|隐藏快捷/)
  assert.doesNotMatch(JSON.stringify(page('3', admin, cfg)), /群聊小工具|3-2/)
  assert.match(menuText(page('可莉', master, cfg)), /隐藏快捷 · #插件菜单可莉工具群聊/)
  cfg.scope = 'admin'
  assert.equal(page('', {}, cfg), null)
  assert.equal(page('工具', { isGroup: true, sender: { role: 'owner' } }, cfg).id, '3')
  cfg.scope = 'master'
  assert.equal(page('', admin, cfg), null)
  assert.equal(page('4', master, cfg).id, '4')
})

test('首页也能分页，子页上一级回到第二屏且保留自定义主指令与临时背景', () => {
  const cfg = { ...structuredClone(defaults), primary: '#导航', homeSize: 4, pageSize: 8 }
  for (const name of ['娱乐', '问答']) {
    cfg.categories.push({ title: name })
    cfg.guides.push(makeGuide('', { category: name }))
  }
  const first = page('可莉', {}, cfg)
  assert.equal(first.next, '#导航可莉第2页')
  const second = page('可莉第2页', {}, cfg)
  assert.equal(second.prev, '#导航可莉')
  assert.equal(second.children[0].command, '#导航可莉6')
  const child = page('可莉问答', {}, cfg)
  assert.equal(child.parent.command, first.next)
  assert(child.buttons.some(x => x.callback === first.next))
  assert.match(menuText(child), /返回上级　#导航可莉第2页/)
})

test('恢复内置单分类及整套、备份、版本和配置损坏保护', async t => {
  const { read, save, file } = await panel(t)
  const view = read()
  view.title = '手册'
  view.menuTheme = 'klee'
  view.categories[0].title = '测试改名'
  view.categories.push({ title: '自定义' })
  view.help[0].command = '#自定义帮助'
  view.guides[0].commands = '另一个分类的说明'
  assert.equal(save(view), true)
  const before = readFileSync(file, 'utf8')
  assert.match(save({ ...view, reset: 'all' }), /刷新/)
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal(save({ ...read(), reset: '1', title: '不应保存' }), true)
  assert.equal(readFileSync(file + '.before-reset', 'utf8'), before)
  const after = read()
  assert.equal(after.categories[0].title, defaults.categories[0].title)
  assert.equal(after.help.find(h => h.name === '原神插件').command, defaults.help[0].command)
  assert.equal(after.title, '手册')
  assert.equal(after.guides[0].commands, '另一个分类的说明')
  assert.equal(after.categories.length, 5)
  assert.equal(after.menuTheme, 'klee')
  assert.equal(save({ ...after, reset: '1' }), true)
  assert.equal(readFileSync(file + '.before-reset', 'utf8'), before)
  assert.deepEqual(read(), after)
  assert.equal(save({ ...after, reset: 'all' }), true)
  assert.deepEqual(read(), { ...defaults, reset: 'none', revision: '3' })
  const backup = readFileSync(file + '.before-reset', 'utf8')
  assert.equal(save({ reset: 'all' }), true)
  assert.equal(readFileSync(file + '.before-reset', 'utf8'), backup)
  writeFileSync(file, '{破损')
  assert.match(save({ reset: 'all' }), /失败/)
  assert.equal(readFileSync(file, 'utf8'), '{破损')
})

test('拒绝有歧义的分类、指令、按钮和无效快捷配置，保留原菜单', async t => {
  const { read, save } = await panel(t)
  const before = read()
  for (const extra of [{ title: '工具' }, { title: '可莉专区' }, { title: '首页' }, { title: '游戏中心', key: '管理' }, { title: '娱乐', icon: '未知' }]) {
    assert.match(save({ categories: [...before.categories, extra] }), /失败/)
  }
  for (const patch of [{ primary: '#帮助' }, { triggers: '#原神帮助' }, { triggers: '#菜单 #菜单3' }, { triggers: '#插件菜单可莉' },
    { triggers: '#x #X' }, { triggers: '#.*' }, { scope: 'guest' }, { buttonColumns: 0 }, { buttonColumns: 5 },
    { quick: [{ type: 'exec', target: '#重启' }] }, { quick: Array(13).fill({ target: '工具' }) }, { reset: '999' }]) {
    assert.match(save(patch), /失败/)
  }
  assert.deepEqual(read(), before)
})
