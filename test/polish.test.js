import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { defaults } from '../model/menuTree.js'
import { buildMenuPage, compileRule, menuText } from '../model/navigation.js'
import { prepareConfig } from '../model/config.js'

const master = { isMaster: true }
const admin = { isGroup: true, sender: { role: 'admin' } }
const custom = (name, path = '') => ({ name, path, category: '2', commands: '#示例 | 指令说明' })
async function install (t, data) {
  const dir = mkdtempSync(join(tmpdir(), 'menu-210-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'plugins/menu-plugin')
  mkdirSync(join(root, 'config'), { recursive: true })
  const file = join(root, 'config/menu.json')
  for (const name of ['package.json', 'model', 'guoba.support.js']) cpSync(new URL('../' + name, import.meta.url), join(root, name), { recursive: true })
  if (data) writeFileSync(file, JSON.stringify(data))
  const load = f => import(pathToFileURL(join(root, f)))
  const store = await load('model/config.js')
  const nav = await load('model/navigation.js')
  const { configInfo } = (await load('guoba.support.js')).supportGuoba()
  return { ...store, ...nav, file, configInfo, text: () => readFileSync(file, 'utf8'),
    query (msg, e = {}) {
      const match = nav.activeRule().exec(msg)
      return match ? nav.buildMenuPage(match[1], e) : null
    } }
}

test('2.0 自定义排序只读迁移，重排、改名、删除后旧地址不指错页面', async t => {
  const old = { pageSize: 4, revision: 7, help: [], guides: [custom('子项甲'), { ...custom('子项乙'), order: 1 }],
    quick: [{ type: 'menu', target: '2-1', label: '收藏' }] }
  const { formData, saveConfig, text, query } = await install(t, old)
  const view = formData()
  assert.equal(view.homeSize, 4)
  assert.equal(query('#插件菜单2-1').title, '子项乙')
  assert.equal(text(), JSON.stringify(old))
  view.guides[1].order = 800
  view.guides[1].name = '乙的新名称'
  saveConfig(view)
  assert.equal(query('#插件菜单2-1').title, '乙的新名称')
  assert.equal(query('#插件菜单游戏').children[0].id, '2-2')
  assert.equal(query('#插件菜单').quick[0], '收藏 · #插件菜单2-1')
  saveConfig({ guides: [formData().guides[0]] })
  saveConfig({ guides: [...formData().guides, custom('子项丙')] })
  assert.equal(query('#插件菜单2-1'), null)
  assert.equal(query('#插件菜单游戏子项丙').id, '2-3')
  assert.deepEqual(query('#插件菜单').quick, [])
  assert.equal(JSON.parse(text()).version, 3)
})

test('父页改名、跨分类移动时下级、快捷、示例和相关菜单跟随固定地址', async t => {
  const { formData, saveConfig, query } = await install(t)
  const cfg = formData()
  cfg.guides.push(custom('钓鱼'), custom('钓鱼', '图鉴/金鱼'))
  cfg.quick.push({ target: '游戏钓鱼图鉴金鱼', label: '图鉴' })
  cfg.example = '游戏钓鱼'
  cfg.related = [{ source: '工具群聊', target: '游戏钓鱼图鉴金鱼' }]
  saveConfig(cfg)
  const id = query('#插件菜单游戏钓鱼图鉴金鱼').id
  const edit = formData()
  Object.assign(edit.guides.at(-2), { name: '河畔垂钓', category: '3', aliases: '垂钓、钓鱼' })
  saveConfig(edit)
  const fish = query('#插件菜单工具垂钓图鉴金鱼')
  assert.equal(fish.id, id)
  assert.equal(query('#插件菜单' + id).title, '金鱼')
  assert.equal(query('#插件菜单游戏钓鱼'), null)
  assert.equal(query('#插件菜单').example.title, '河畔垂钓')
  assert.equal(query('#插件菜单可莉工具群聊').related[0].command, '#插件菜单可莉' + id)
  assert.equal(query('#插件菜单').quick.at(-1), '图鉴 · #插件菜单' + id)
  assert.equal(query(fish.parent.command).title, '图鉴')
  assert.equal(query(query(fish.parent.command).parent.command).title, '河畔垂钓')
  assert.match(fish.crumb, /群聊与工具 › 河畔垂钓 › 图鉴/)
  assert(!saveConfig(formData()).changed)
})

test('旧版外部快捷随帮助指令和插件改名；多余关联不显示两次', async t => {
  const { formData, saveConfig, query } = await install(t, { help: [{ category: '1', name: '原神插件', command: '#原神帮助 / #原神菜单' }], guides: [], quick: [{ type: 'help', target: '#原神帮助' }] })
  const cfg = formData()
  Object.assign(cfg.help[0], { name: '旅行插件', command: '#旅行手册 / #旅行帮助' })
  saveConfig(cfg)
  assert.deepEqual(query('#插件菜单').quick, ['#旅行手册'])
  const { warnings } = saveConfig({ quick: [{ type: 'help', target: '旅行插件' }, { type: 'help', target: '#旅行手册' }] })
  assert(warnings.length)
  assert.deepEqual(query('#插件菜单').quick, ['#旅行手册'])
  assert.throws(() => saveConfig({ quick: [{ type: 'help', target: '不存在' }] }), /找不到/)
  assert.throws(() => saveConfig({ related: [{ source: '1', target: '原神' }] }), /自身/)
})

test('恢复无实质改动的分类、重复整表保存均不会挤掉有效备份', async t => {
  const { formData, saveConfig, text, file } = await install(t)
  const cfg = formData()
  cfg.help[0].command = '#我的旅行手册'
  saveConfig(cfg)
  const original = text()
  saveConfig({ reset: '1' })
  const snapshot = text()
  assert.equal(saveConfig({ reset: '2' }).changed, false)
  assert.equal(saveConfig(formData()).changed, false)
  assert.equal(text(), snapshot)
  assert.equal(readFileSync(file + '.before-reset', 'utf8'), original)
  saveConfig({ reset: 'backup:1' })
  assert.equal(formData().help[0].command, '#我的旅行手册')
  assert.equal(readFileSync(file + '.before-reset', 'utf8'), snapshot)
})

test('三份快照轮换，恢复只读取已保存内容，损坏的备份不能覆盖当前配置', async t => {
  const { formData, saveConfig, text, file } = await install(t)
  for (const title of ['甲', '乙', '丙', '丁']) {
    saveConfig({ title, primary: '#导航' })
    saveConfig({ reset: 'home', primary: '#不应保存' })
    assert.equal(formData().primary, '#导航')
    assert.equal(formData().title, defaults.title)
  }
  assert.deepEqual(['', '.2', '.3'].map(s => JSON.parse(readFileSync(file + '.before-reset' + s)).title), ['丁', '丙', '乙'])
  saveConfig({ reset: 'backup:3' })
  assert.equal(formData().title, '乙')
  const snapshot = text()
  writeFileSync(file + '.before-reset.2', '{')
  assert.throws(() => saveConfig({ reset: 'backup:2' }), /备份/)
  assert.equal(text(), snapshot)
})

test('分类恢复保留已移动入口；单入口、单行和功能页恢复互不混淆', async t => {
  const { formData, saveConfig, query } = await install(t)
  const cfg = formData()
  Object.assign(cfg.help[1], { category: '3', command: '#查图鉴' })
  cfg.guides[0].commands = '#谁艾特我 | 修改说明\n#自建 | 保留'
  saveConfig(cfg)
  assert(saveConfig({ reset: '1' }).warnings.length)
  assert.match(menuText(query('#插件菜单3-1')), /#查图鉴/)
  saveConfig({ reset: 'help:h2' })
  assert.match(menuText(query('#插件菜单1')), /#图鉴帮助/)
  saveConfig({ reset: 'line:g1:1' })
  saveConfig({ reset: 'line:g1:4' })
  const text = formData().guides[0].commands
  assert.match(text, /近 24 小时/); assert.match(text, /#自建/); assert.match(text, /#复读/)
  saveConfig({ reset: 'guide:g1' })
  assert.deepEqual(formData().guides[0], defaults.guides[0])
})

test('切换临时主题、修改主入口和搜索词后，搜索结果指向原页且只导航', async t => {
  const { saveConfig, query, activeRule } = await install(t)
  saveConfig({ primary: '#导航', legacy: false, triggers: '#总览', searchWord: '查找', pageSize: 4, intro: '输入{主指令}' })
  assert(!activeRule().test('#插件菜单'))
  assert.equal(query('#导航').caption, '输入#导航')
  const result = query('#总览可莉查找hhsh')
  assert.equal(result.id, 'search')
  assert.equal(result.rowMeta[0].command, '#导航可莉3-2第2页')
  assert.equal(query(result.rowMeta[0].command).theme, 'klee')
  assert.match(menuText(query(result.rowMeta[0].command)), /#hhsh yyds/)
  assert(result.buttons.every(b => b.callback.startsWith('#导航可莉')))
  const second = query(query('#导航查找帮助').next)
  assert.equal(second.number, 2)
  assert.notEqual(query('#导航查找图鉴').saveId, query('#导航查找复读').saveId)
  saveConfig({ searchEnabled: false })
  assert(!activeRule().test('#导航查找复读'))
  assert.equal(query('#总览').searchHint, '')
})

test('搜索、跨页跳转、外部帮助、别名与新入口都使用同一个可见范围', () => {
  const cfg = structuredClone(defaults)
  cfg.categories[2].aliases = '辅助 实用'
  cfg.guides[0].aliases = '常用,消息'
  cfg.guides[0].scope = 'admin'
  cfg.categories[0].scope = 'master'
  cfg.related = [{ source: '游戏', target: '辅助消息', label: '管理可见' }, { source: '游戏', target: '管理系统' }]
  const view = (q, role = {}) => buildMenuPage(q, role, cfg)
  assert.equal(view('辅助常用'), null)
  assert.equal(view('实用消息', admin).id, '3-2')
  assert.equal(view('搜索消息', admin).rowMeta[0].command, '#插件菜单3-2')
  assert.equal(view('搜索复读').count, 0)
  assert.equal(view('搜索重启', admin).count, 0)
  assert(view('搜索重启', master).count > 0)
  assert.deepEqual(view('游戏').related, [])
  assert.equal(view('游戏', admin).related.length, 1)
  assert.equal(view('游戏', master).related.length, 2)
  assert.doesNotMatch(JSON.stringify(view('')), /原神帮助|机器人管理/)
  assert.throws(() => prepareConfig({ ...cfg, searchWord: '辅助' }), /冲突/)
})

test('目录联动只看已绑定的同级插件目录，隐藏与灰显都覆盖搜索和后代', async t => {
  const { query, saveConfig, formData, file } = await install(t)
  const data = formData()
  data.help[0].folder = 'test-plugin'
  data.guides.push({ ...custom('活动'), folder: 'test-plugin' }, custom('活动', '记录'))
  data.statusMode = 'mark'
  saveConfig(data)
  assert.match(menuText(query('#插件菜单搜索原神')), /未安装/)
  assert.match(menuText(query('#插件菜单游戏活动记录')), /未安装/)
  saveConfig({ statusMode: 'hide' })
  assert.equal(query('#插件菜单游戏活动记录'), null)
  assert.equal(query('#插件菜单搜索示例').count, 0)
  assert(!query('#插件菜单').quick.includes('#原神帮助'))
  mkdirSync(join(file, '../../../test-plugin'))
  assert.equal(query('#插件菜单游戏活动记录').title, '记录')
  assert(query('#插件菜单').quick.includes('#原神帮助'))
  const next = formData()
  next.help[0].folder = '../other'
  assert.throws(() => saveConfig(next), /目录名/)
})

test('长文按容量翻页，续写指令和条数正确，导航和展示开关互相独立', () => {
  const cfg = { ...structuredClone(defaults), showPage: false, showParent: true, showHome: false, showPath: false, showButtons: false,
    showQuick: false, showExample: false, guides: [{ ...custom('长说明'), commands: '#查询 | ' + '查询内容'.repeat(115) }] }
  const first = buildMenuPage('游戏长说明', {}, cfg)
  assert.equal(first.count, 1); assert.equal(first.caption, '1 条说明'); assert.equal(first.total, 2)
  const last = buildMenuPage(compileRule(cfg).exec(first.next)[1], {}, cfg)
  assert.equal(last.pageLabel, ''); assert.equal(last.crumb, ''); assert.deepEqual(last.buttons, [])
  assert.match(menuText(last), /#查询（续）/); assert.doesNotMatch(menuText(last), /返回首页/)
  assert.match(menuText(last), /返回上级/)
  assert.equal(buildMenuPage('游戏长说明', {}, { ...cfg, paginate: false }).total, 1)
  const home = buildMenuPage('', {}, cfg)
  assert.deepEqual(home.quick, []); assert.equal(home.example, null)
})

test('缓存按配置更新；热运行配置损坏时保留有效视图且禁止写回', async t => {
  const { file, text, saveConfig, query, activeState } = await install(t)
  saveConfig({ primary: '#新导航', title: '旧快照' })
  const clean = text()
  const state = activeState()
  assert.equal(state, activeState())
  writeFileSync(file, '{broken')
  assert.equal(query('#新导航').title, '旧快照')
  assert.throws(() => saveConfig({ title: '覆盖' }))
  assert.equal(text(), '{broken')
  writeFileSync(file, clean.replace('旧快照', '已修复'))
  assert.equal(query('#新导航').title, '已修复')
})

test('锅巴候选可搜索且允许手填；刷新后包含新地址和单条恢复选项', async t => {
  const { configInfo, query } = await install(t)
  const Result = { ok: (_, message) => message, error: error => { throw new Error(error) } }
  const cfg = configInfo.getConfigData()
  cfg.categories.push({ title: '休闲娱乐', key: '娱乐' })
  cfg.guides.push({ ...custom('夜钓'), category: '娱乐' })
  cfg.related.push({ source: '娱乐夜钓', target: '工具群聊' })
  assert.match(configInfo.setConfigData(cfg, { Result }), /已保存/)
  const schemas = JSON.parse(JSON.stringify(configInfo.schemas))
  const field = name => schemas.find(s => s.field === name)
  const sub = (key, name) => field(key).componentProps.schemas.find(s => s.field === name)
  assert.equal(sub('help', 'category').component, 'AutoComplete')
  assert(sub('help', 'category').componentProps.options.some(p => p.value === '5' && p.label.includes('休闲娱乐')))
  for (const key of ['quick', 'related']) assert(sub(key, 'target').componentProps.options.some(p => p.value === '5-1' && p.label.includes('夜钓')))
  assert(field('reset').componentProps.options.some(p => p.value === 'line:g1:1'))
  assert.equal(query('#插件菜单5-1').related[0].command, '#插件菜单3-2')
  assert.match(configInfo.setConfigData(configInfo.getConfigData(), { Result }), /没有变化/)
})

test('旧触发词占用搜索前缀时保留原入口，已改命令的旧快捷重新关联', async t => {
  const { query, formData, saveConfig } = await install(t, {
    triggers: '#插件菜单搜索', quick: [{ target: '#原神帮助', type: 'help' }],
    help: [{ name: '原神插件', category: '1', command: '#新帮助 / #新菜单' }], guides: []
  })
  assert.equal(formData().searchEnabled, false)
  assert.deepEqual(query('#插件菜单搜索').quick, ['#新帮助'])
  saveConfig({ searchEnabled: true, searchWord: '查找' })
  assert.equal(query('#插件菜单查找新帮助').count, 1)
})

test('不能删除限制中的父页而保留原路径下的公开子页', async t => {
  const { query, formData, saveConfig } = await install(t)
  saveConfig({ guides: [{ ...custom('自建'), scope: 'master' }, custom('自建', '下级')] })
  const view = formData()
  view.guides.shift()
  assert.throws(() => saveConfig(view), /子页/)
  assert.equal(query('#插件菜单游戏自建下级'), null)
  assert.equal(query('#插件菜单游戏自建下级', master).title, '下级')
})
