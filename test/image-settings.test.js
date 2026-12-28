import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { imageDefaults } from '../model/imageSettings.js'
import { defaults } from '../model/menuTree.js'
import { prepareConfig } from '../model/config.js'

const images = cfg => Object.fromEntries(Object.keys(imageDefaults).map(key => [key, cfg[key]]))

// 锅巴读取表单时会访问当前菜单，只在隔离的插件副本内调用真实接口。
async function panel (t, old) {
  const dir = mkdtempSync(join(tmpdir(), 'menu-image-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const name of ['package.json', 'model', 'guoba.support.js']) {
    cpSync(new URL('../' + name, import.meta.url), join(dir, name), { recursive: true })
  }
  const file = join(dir, 'config/menu.json')
  if (old) {
    mkdirSync(join(dir, 'config'))
    writeFileSync(file, JSON.stringify(old))
  }
  const load = name => import(pathToFileURL(join(dir, name)))
  const { configInfo } = (await load('guoba.support.js')).supportGuoba()
  const store = await load('model/config.js')
  const Result = { ok: () => true, error: message => message }
  return { store, configInfo, save: patch => configInfo.setConfigData(patch, { Result }), text: () => readFileSync(file, 'utf8') }
}

test('插件菜单：锅巴图片参数与实际默认值、选项类型及范围一致', async t => {
  const { configInfo } = await panel(t)
  assert.deepEqual(imageDefaults, {
    imageMode: 'lossless', imageWidth: 1560, imageMemory: true, imageDisk: true,
    imagePreload: true, imageMerge: true, imageMemoryMB: 32, imageDiskMB: 100, imageAutoClean: true
  })
  assert.deepEqual(images(configInfo.getConfigData()), imageDefaults)
  const fields = configInfo.schemas.filter(s => s.field?.startsWith('image'))
  const field = key => fields.find(s => s.field === key)
  assert.equal(fields.length, Object.keys(imageDefaults).length)
  for (const [key, value] of Object.entries(imageDefaults)) {
    assert.equal(field(key).defaultValue, value)
    if (typeof value === 'boolean') assert.equal(field(key).component, 'Switch')
  }
  assert.deepEqual(field('imageMode').componentProps.options.map(o => o.value), ['lossless', 'fast'])
  assert.equal(field('imageCompress'), undefined)
  assert.deepEqual(field('imageWidth').componentProps.options.map(o => o.value), [1040, 1300, 1560])
  assert.deepEqual(field('imageMemoryMB').componentProps, { min: 1, max: 256, precision: 0 })
  assert.deepEqual(field('imageDiskMB').componentProps, { min: 1, max: 2048, precision: 0 })
})

test('插件菜单：旧版智能高清和关闭压缩均保留原图，明确选择 JPEG 的配置不变', async t => {
  for (const patch of [{ imageMode: 'smart', imageCompress: true }, { imageMode: 'fast', imageCompress: false }]) {
    const old = { ...defaults, ...patch }
    const { configInfo, text, save } = await panel(t, old)
    assert.equal(configInfo.getConfigData().imageMode, 'lossless')
    assert.equal(text(), JSON.stringify(old))
    assert.equal(save({ imageMode: 'fast' }), true)
    assert.equal(configInfo.getConfigData().imageMode, 'fast')
    assert.equal('imageCompress' in JSON.parse(text()), false)
  }
  assert.equal(prepareConfig({ ...defaults, imageMode: 'fast', imageCompress: true }).config.imageMode, 'fast')
  assert.throws(() => prepareConfig({ ...defaults, imageCompress: 'false' }), /开关/)
})

test('插件菜单：旧版 JSON 只读补默认值，锅巴部分保存、热更新、恢复与撤销', async t => {
  const old = { ...defaults, version: 2, revision: 6, title: '自定义菜单', showButtons: false }
  for (const key of Object.keys(imageDefaults)) delete old[key]
  const { store, configInfo, save, text } = await panel(t, old)
  const before = store.activeState().config
  assert.deepEqual(images(before), imageDefaults)
  assert.equal(save(configInfo.getConfigData()), true)
  assert.equal(text(), JSON.stringify(old))
  const generation = store.generation
  const changes = {
    imageMode: 'fast', imageWidth: 1300, imageMemory: false, imageDisk: false,
    imagePreload: false, imageMerge: false, imageMemoryMB: 256, imageDiskMB: 2048, imageAutoClean: false
  }
  assert.equal(save({ ...changes, imageWidth: '1300', imageDiskMB: '2048', revision: '6' }), true)
  assert.equal(store.generation, generation + 1)
  assert.deepEqual(store.activeState().config, { ...before, ...changes })
  assert.deepEqual(store.readState().config, store.activeState().config)
  assert.equal(configInfo.getConfigData().revision, '7')
  const saved = text()
  assert.match(save({ imageMemoryMB: 257 }), /内存上限/)
  assert.equal(text(), saved)
  assert.equal(save({ reset: 'home', imageMode: 'smart' }), true)
  assert.deepEqual(images(store.activeState().config), changes)
  assert.equal(save({ reset: 'all' }), true)
  assert.deepEqual(images(store.activeState().config), imageDefaults)
  assert.equal(save({ reset: 'backup:1' }), true)
  assert.deepEqual(images(store.activeState().config), changes)
})

test('插件菜单：图片参数拒绝非法档位、开关和容量，接受边界值', () => {
  const low = { imageMode: 'lossless', imageWidth: 1040, imageMemoryMB: 1, imageDiskMB: 1 }
  assert.deepEqual(images(prepareConfig({ ...defaults, ...low }).config), { ...imageDefaults, ...low })
  for (const patch of [
    { imageMode: 'jpeg' }, { imageWidth: 1200 }, { imageWidth: [1040] }, { imageMemoryMB: 0 },
    { imageMemoryMB: 257 }, { imageMemoryMB: true }, { imageDiskMB: null }, { imageDiskMB: 1.5 },
    { imageDiskMB: 2049 }, { imageDiskMB: '1e2' }
  ]) assert.throws(() => prepareConfig({ ...defaults, ...patch }), /选项无效|整数/)
  for (const [key, value] of Object.entries(imageDefaults)) {
    if (typeof value === 'boolean') assert.throws(() => prepareConfig({ ...defaults, [key]: 'false' }), /开关/)
  }
})
