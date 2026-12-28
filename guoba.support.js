import { access, categories, defaults, icons } from './model/menuTree.js'
import { activeState, formData, saveConfig } from './model/config.js'
import { imageSchemas } from './model/imageSettings.js'

const divider = label => ({ component: 'Divider', label })
const input = (field, label, maxLength, placeholder, required = false, bottomHelpMessage = '', defaultValue) => {
  const schema = { field, label, component: 'Input', required, componentProps: { maxLength, placeholder }, bottomHelpMessage }
  if (defaultValue !== undefined) schema.defaultValue = defaultValue
  return schema
}
const readonly = (field, label, placeholder = '', bottomHelpMessage = '') => ({
  field, label, component: 'Input', componentProps: { readonly: true, placeholder }, bottomHelpMessage
})
const toggle = (field, label, bottomHelpMessage, defaultValue = true) => ({ field, label, component: 'Switch', defaultValue, bottomHelpMessage })
const number = (field, label, min, max, defaultValue, bottomHelpMessage) => ({
  field, label, component: 'InputNumber', defaultValue, componentProps: { min, max, precision: 0 }, bottomHelpMessage
})
const select = (field, label, items, defaultValue, bottomHelpMessage) => ({
  field, label, component: 'Select', defaultValue, bottomHelpMessage,
  componentProps: { showSearch: true, optionFilterProp: 'label', options: (Array.isArray(items) ? items : Object.entries(items)).map(([value, label]) => ({ value, label })) }
})
const list = (field, label, schemas, bottomHelpMessage) => ({
  field, label, component: 'GSubForm', bottomHelpMessage,
  componentProps: {
    multiple: true, listModalProps: { title: label + ' · 点击卡片编辑，点新增添加', width: 760 },
    modalProps: { title: '编辑' + label, width: 640 }, schemas: [
      ...schemas,
      number('order', '排序', 0, 9999, 100, '数字越小越靠前。'),
      toggle('enabled', '启用', '关闭后保留配置，不显示该项及其下级。'),
      select('scope', '可见范围', access, 'all', '与上级取更严格的权限；04 管理分类始终仅主人可见。')
    ]
  }
})

function ownerFields () {
  return [
    input('name', '插件名称', 16, '例如：钓鱼游戏', true),
    { ...input('category', '所属分类', 16, '填写分类名称、简称或编号', true,
      '可填「工具」或「3」。新增分类后也可直接填名称，保存时转为固定编号。'), defaultValue: '3' }
  ]
}

function restoreOptions () {
  const builtinCategories = categories.slice(0, 4).map(c => [c.id, `恢复分类：0${c.id} ${c.title}`])
  const help = (defaults.help || []).map((item, index) => {
    const uid = item.uid || `h${index + 1}`
    return [`help:${uid}`, `恢复帮助入口：${item.name || uid}`]
  })
  const guides = (defaults.guides || []).map((item, index) => {
    const uid = item.uid || `g${index + 1}`
    return [`guide:${uid}`, `恢复功能页：${item.name || uid}${item.path ? ` / ${item.path}` : ''}`]
  })
  const guideLines = (defaults.guides || []).flatMap((item, index) => {
    const uid = item.uid || `g${index + 1}`
    return String(item.commands || '').split(/\r?\n/).flatMap((line, lineIndex) => {
      const text = line.trim()
      if (!text) return []
      const command = text.split(/[|｜]/, 1)[0].trim() || `第 ${lineIndex + 1} 行`
      return [[`line:${uid}:${lineIndex + 1}`, `单行 · ${item.name || uid} · ${command}`]]
    })
  })
  return [
    ['none', '不恢复'],
    ['all', '恢复全部（清空自定义内容并重置首页）'],
    ...builtinCategories,
    ['home', '只恢复首页与外观'],
    ['backup:1', '从备份 1 恢复'],
    ['backup:2', '从备份 2 恢复'],
    ['backup:3', '从备份 3 恢复'],
    ...help,
    ...guides,
    ...guideLines
  ]
}

// AutoComplete 保留自由输入，同一张表单新建的分类无需先保存才能引用。
function suggestTargets (fields) {
  let state
  try { state = activeState() } catch { return fields }
  const { config, groups } = state
  const top = [], pages = []
  function visit (siblings, prefix) {
    for (const node of [...siblings.values()].sort((a, b) => a.order - b.order)) {
      const name = `${prefix} › ${node.title}`
      pages.push({ value: node.id, label: `${node.id} · ${name}` })
      visit(node.children, name)
    }
  }
  for (const c of config.categories) {
    const option = { value: c.id, label: `${c.id} · ${c.title}` }
    top.push(option)
    pages.push(option)
    if (c.id === '3') pages.push({ value: '3-1', label: `3-1 · ${c.title} › 插件帮助` })
    visit(groups.get(c.id), c.title)
  }
  const quick = [...pages, ...config.help.filter(h => h.enabled).map(h => ({ value: h.name, label: `插件帮助 · ${h.name} · ${h.command}` }))]
  function suggest (field, options) {
    field.component = 'AutoComplete'
    Object.assign(field.componentProps, { options, optionFilterProp: 'label', filterOption: true, defaultActiveFirstOption: false })
  }
  for (const field of fields) {
    if (field.field === 'example') suggest(field, pages)
    for (const sub of field.componentProps?.schemas || []) {
      if (sub.field === 'category') suggest(sub, top)
      if (sub.field === 'source' || sub.field === 'target') suggest(sub, field.field === 'quick' ? quick : pages)
    }
  }
  return fields
}

function schemas () {
  return suggestTargets([
    divider('基础设置'),
    toggle('enabled', '启用菜单', '关闭后主指令、兼容入口和额外触发词全部停止响应。'),
    toggle('legacy', '保留旧版兼容入口', '默认开启；兼容 #插件菜单、#功能总览 等旧入口。关闭后只响应主指令和额外触发词。', true),
    input('primary', '主指令', 17, '#插件菜单', true, '图片、文字和按钮使用这个入口。开启旧版兼容时，#插件菜单、#功能总览 等入口也可用。'),
    input('triggers', '额外触发词', 120, '#导航 #功能大全', false, '最多 6 个，用空格或逗号分隔。避开其他插件已有指令，分类可直接连写。'),

    divider('首页与外观'),
    select('menuTheme', '菜单背景', { sigewinne: '希格雯 · 浅蓝', klee: '可莉 · 暖橙' }, 'sigewinne', '发送 #插件菜单可莉 或 #插件菜单希格雯工具 临时预览。'),
    input('brand', '页眉标识', 12, '插件菜单'),
    input('title', '首页标题', 12, '功能总览', true),
    input('subtitle', '副标题', 12, '指令手册'),
    input('intro', '首页提示', 60, '在 {主指令} 后直接加分类编号或名称', false,
      '支持占位符 {主指令}，发送时会替换为当前主指令；留空隐藏。'),
    input('section', '功能分类', 16, '功能分类', false, '分类卡片上方的小标题；留空隐藏。', '功能分类'),
    input('example', '首页示例目标', 128, '留空自动选择可见分类或入口', false,
      '可填写名称、完整路径或编号（如「工具群聊」「3-2」）；留空自动。', ''),
    input('footer', '页脚署名', 36, '插件菜单，留空隐藏'),
    toggle('showExample', '显示目录示例', '控制首页和分级目录顶部的示例。首页优先使用指定目标，分级目录自动选择本页入口。', true),
    select('density', '显示密度', { normal: '标准', compact: '紧凑', comfort: '舒适' }, 'normal', '影响卡片间距和说明行数，不改变数据。'),
    toggle('showRole', '显示主人/群管视图', '在页脚显示当前权限视图（主人或群管）；不代表业务权限。', true),

    divider('一级分类管理'),
    list('categories', '一级分类', [
      input('title', '分类名称', 16, '例如：休闲娱乐', true),
      readonly('id', '固定编号', '新增后自动分配', '内置 01～04 编号只读；新增分类保存后从 05 起分配。'),
      input('key', '分类简称', 16, '例如：娱乐', false, '内置分类改名后仍可用原名和原简称。'),
      input('aliases', '别名', 120, '例如：原神, 原神插件, Genshin', false, '可填多个名称，用空格、逗号或顿号分隔；用于搜索和路径匹配。'),
      input('caption', '首页简介', 42, '留空自动汇总可见内容'),
      select('icon', '分类图标', icons, 'star', '显示在首页分类卡片上；可从现有中文图标中选择。')
    ], '最多 40 个。新分类保存后按名称或编号添加内容。空分类自动隐藏，删除前请先移走条目；临时下架请关闭启用。'),

    divider('多级目录管理'),
    toggle('showPath', '显示目录路径', '卡片显示从所属分类到当前页的路径；实际目录仍在「指令与功能清单」的名称和分组路径中编辑。', true),
    toggle('showIds', '显示菜单编号', '在卡片上显示可直接输入的编号，关闭只隐藏编号，不改变编号解析。', true),

    divider('快捷入口管理'),
    toggle('showQuick', '显示首页快捷入口', '关闭后只隐藏快捷入口，不删除已有配置。', true),
    list('quick', '首页快捷入口', [
      input('label', '显示名称', 16, '选填，留空只显示指令'),
      select('type', '入口类型', { menu: '本菜单页面', help: '已收录的插件帮助' }, 'menu', '只显示当前用户有权查看的目标。'),
      input('target', '目标', 128, '例如：工具群聊、3-2 或 #原神帮助', true,
        '先选入口类型，再选对应页面或「插件帮助」项，也可手填路径、编号、插件名或单条帮助指令。')
    ], '最多 12 项。停用或无权查看的目标自动隐藏。快捷入口只展示，不代发业务指令。'),

    divider('相关菜单'),
    toggle('showRelated', '显示相关菜单', '关闭后隐藏跨页跳转，不删除关联配置。', true),
    list('related', '相关菜单', [
      input('source', '来源', 128, '菜单路径或编号，例如：工具群聊 或 3-2', true,
        '填当前卡片或入口的名称路径、编号；不要填实际业务指令。'),
      input('target', '目标', 128, '菜单路径或编号，例如：工具回复 或 3-3', true,
        '支持名称、别名、完整路径或编号，保存时按菜单解析。'),
      input('label', '显示文案', 16, '例如：也可以看看', false, '留空自动使用目标名称，最多 16 字。')
    ], '最多 60 条。来源和目标都是菜单路径或编号；可先按名称填写，新增目录后再回来检查解析结果。'),

    divider('插件帮助入口'),
    list('help', '帮助入口', [
      ...ownerFields(),
      readonly('uid', '固定标识', '新增后自动分配', '改名或排序后沿用原标识。'),
      input('folder', '本地插件目录名', 80, '例如：genshin；不确定可留空', false,
        '用于按插件目录联动状态；不确定时留空，不要填写安装路径。'),
      input('command', '帮助指令', 72, '#星布谷地帮助 / p帮助', true, '多个指令用「 / 」分隔，保留各自的前缀和参数空格。')
    ], '用于已有独立帮助的插件。03 工具类入口集中在「插件帮助」子页。可在恢复与备份里恢复单项。'),

    divider('指令与功能清单'),
    list('guides', '功能清单', [
      ...ownerFields(),
      readonly('uid', '固定标识', '新增后自动分配', '与菜单指令中的页面编号不同，无须手填。'),
      input('aliases', '插件/页面别名', 120, '例如：群聊, 复读, reply', false, '多个别名用空格、逗号或顿号分隔，可用于搜索和关联。'),
      input('path', '分组路径', 96, '图鉴/稀有鱼', false, '留空表示插件首页；多级用 / 分隔。父节点改名时会同步未单独编辑的子页。'),
      input('key', '本页简称', 16, '例如：钓鱼'),
      input('caption', '页面简介', 42, '留空自动显示子菜单数或说明条数'),
      select('icon', '页面图标', [['', '自动'], ...Object.entries(icons)], '', '留空自动选择；也可从现有中文图标中选择。'),
      input('folder', '本地插件目录名', 80, '例如：miao-plugin；不确定可留空', false,
        '用于按插件目录联动状态；只填目录名，不填完整路径。'),
      { field: 'commands', label: '详细说明', component: 'InputTextArea',
        componentProps: { autoSize: { minRows: 5, maxRows: 14 }, placeholder: '每天可以钓鱼五次。\n#钓鱼 | 钓一条鱼\n提示：先在群里发送 #钓鱼 查看状态。' },
        bottomHelpMessage: '每行写普通说明或「指令 | 说明」。以「提示：」开头的行按提示显示，不注册为指令；长文自动分页，有下级时可以留空。' }
    ], '用于没有自带帮助的插件。分类和插件名相同的分组会自动合并，支持多级连写；实际功能指令仍由原插件提供。'),

    divider('搜索'),
    toggle('searchEnabled', '启用菜单搜索', '允许在主指令后输入关键词查找可见入口。', true),
    toggle('showSearchHint', '显示搜索提示', '在首页提示搜索格式。', true),
    input('searchWord', '搜索触发词', 6, '例如：查找', true,
      '填写 2～6 个汉字或英文字母。默认发送 #插件菜单搜索复读，搜索内容最多 24 字。', '搜索'),

    divider('导航与分页 · 图片性能'),
    toggle('showButtons', '发送导航按钮', '关闭按钮不影响图片、文字和手动输入。按钮需要适配器支持。'),
    number('buttonColumns', '每行按钮数', 1, 4, 3, '每行 1～4 个。平台不支持时自动改发普通消息。'),
    number('columns', '菜单卡片列数', 1, 2, 2, '每行 1 或 2 列，手机屏幕建议 2 列。'),
    number('quickColumns', '快捷入口列数', 1, 2, 2, '每行 1 或 2 列，快捷入口较多时可选 1 列。'),
    toggle('paginate', '启用分页', '关闭后最多显示 24 项；长说明仍会按长度保护并拆分，避免单条消息过长。', true),
    toggle('showPage', '显示页码', '显示当前页/总页数；关闭只隐藏文字。', true),
    toggle('showParent', '显示返回上级', '子页显示返回上级入口。', true),
    toggle('showHome', '显示返回首页', '子页显示返回首页入口。', true),
    number('homeSize', '首页每页条数', 4, 12, 8, '首页每页显示 4～12 项；关闭分页时最多显示 24 项，长说明仍按长度保护。'),
    number('pageSize', '每页条数', 4, 8, 8, '子页每页显示 4～8 项；关闭分页时仍以安全上限截断单页。'),
    ...imageSchemas(),

    divider('插件状态联动'),
    select('statusMode', '目录状态显示', { off: '关闭', mark: '标记未安装', hide: '隐藏未安装' }, 'off',
      '仅按本地插件目录是否存在检测未安装，不代表业务功能实际可用；folder 留空的条目不参与检测。'),

    divider('权限管理'),
    select('scope', '整套菜单可见范围', access, 'all', '分类、快捷入口和条目可分别收紧。只限制谁能查询菜单，不改变业务权限，群内消息仍对全群可见。'),

    divider('恢复与备份'),
    select('reset', '恢复选项', restoreOptions(), 'none',
      '选好后单独保存，其他未提交的编辑不会写入。单行只恢复一条，整页会重置该页。备份 1 最近，最多保留三份。'),
    readonly('revision', '配置版本', '', '保存后重新发送菜单即可查看。新增分类、恢复配置或提示版本过期时，请刷新锅巴再编辑。')
  ])
}

export function supportGuoba () {
  return {
    pluginInfo: {
      name: 'menu-plugin', title: '多级插件菜单', author: 'gfriendyelin', link: 'https://github.com/gfriendyelin/menu-plugin',
      description: '2.1.0：双主题多级菜单，支持搜索、相关菜单、目录状态联动和可撤销备份。',
      icon: 'mdi:book-open-page-variant-outline', iconColor: '#4099bd', isV3: true, isV2: false, showInMenu: true
    },
    configInfo: {
      get schemas () { return schemas() },
      getConfigData () { return formData() },
      setConfigData (data, { Result }) {
        try {
          const result = saveConfig(data)
          const restore = data.reset && data.reset !== 'none'
          const changed = result && result.changed === false ? false : true
          const warnings = Array.isArray(result?.warnings) && result.warnings.length ? ` 警告：${result.warnings.join('；')}` : ''
          if (!changed) return Result.ok({}, `没有变化，未写入配置。${warnings}`)
          return Result.ok({}, `${restore ? '已恢复' : '菜单已保存'}${warnings}${restore ? '，请刷新锅巴查看' : '，下次查看即生效'}`)
        } catch (error) {
          return Result.error('菜单保存失败，' + error.message)
        }
      }
    }
  }
}
