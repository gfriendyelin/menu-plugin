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
  for (const text of ['#插件菜单', '#功能总览 工具 回复', '#插件菜单 3-2']) assert(menuReg.test(text))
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
})

test('有自带帮助的插件只列入口，原神和星布谷地各自独立', () => {
  const gs = page('原神')
  const games = page('游戏')
  assert.deepEqual(gs.rows[0], ['#原神插件帮助 / #genshin菜单', '原神插件'])
  assert.deepEqual(games.rows.at(-1), ['#星布谷地帮助 / p帮助', '星布谷地'])
  assert.deepEqual(gs.children, [])
  assert.deepEqual(games.children, [])
  assert.doesNotMatch(JSON.stringify(defaults), /，sk帮助|#喵喵|#绑定设备|#签到|#扫码登录/)
  assert(defaults.help.every(item => !item.commands && !item.caption && !item.path))
  assert(defaults.guides.every(item => !defaults.help.some(help => item.name === help.name)))
  assert.equal(page('管理', master).rows[0][0], '#锅巴帮助')
  assert.match(menuText(page('工具 云崽')), /#状态/)
  assert.match(menuText(page('工具 回复')), /#查看词条早安/)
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
  assert.equal(leaf.parent.command, '#插件菜单 3-5-2')
  assert.match(menuText(leaf), /夜间开放/)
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
  assert.equal(show('3').next, '#插件菜单 3 第2页')
  assert.equal(show('3-5').parent.command, '#插件菜单 3 第2页')
  assert.equal(show('3-5 第2页').prev, '#插件菜单 3-5')
  assert.equal(show('3-5 第2页').next, '#插件菜单 3-5 第3页')
  assert.equal(show('3-5 第3页').rows.length, 1)
  assert.equal(show('3-5 第4页'), null)
  assert.equal(show('原神').children.length, 1)
  assert.equal(show('原神').rows.length, 3)
  assert.deepEqual([...show('1').rows, ...show('1 第2页').rows], page('1').rows)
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
  const forms = info.schemas.filter(x => x.component === 'GSubForm')
  assert.deepEqual(forms.map(item => item.field), ['help', 'guides'])
  for (const { field, componentProps } of forms) {
    const keys = componentProps.schemas.map(item => item.field)
    for (const row of config[field]) assert.deepEqual(Object.keys(row).sort(), keys.slice().sort())
  }
  config.guides.push(makeGuide('图鉴/稀有鱼'))
  assert.equal(await info.setConfigData(config, { Result }), true)
  assert.equal(buildMenuPage('工具 钓鱼游戏 图鉴 稀有鱼').rows[0][0], '#钓鱼')
  assert.equal(await info.setConfigData({ pageSize: 5 }, { Result }), true)
  const file = join(plugin, 'config/menu.json')
  const before = readFileSync(file, 'utf8')
  assert.match(await info.setConfigData({ guides: [makeGuide('A//B')] }, { Result }), /失败/)
  assert.equal(readFileSync(file, 'utf8'), before)
  assert.equal((await info.getConfigData()).guides.length, config.guides.length)
  assert.equal(await info.setConfigData({ guides: [], help: [] }, { Result }), true)
  assert.equal(buildMenuPage('').children.length, 0)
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
