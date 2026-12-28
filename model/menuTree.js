import { imageDefaults } from './imageSettings.js'

// 顶级编号与已有快捷指令保持一致。工具的 3-1 留给插件自带的帮助。
export const categories = [
  { id: '1', key: '原神', title: '原神与攻略图鉴', icon: 'flower' },
  { id: '2', key: '游戏', title: '其他游戏', icon: 'sword' },
  { id: '3', key: '工具', title: '群聊与工具', icon: 'compass' },
  { id: '4', key: '管理', title: '机器人管理', icon: 'gear' }
].map(c => ({ ...c, aliases: '', caption: '', order: Number(c.id) * 10, enabled: true, scope: c.id === '4' ? 'master' : 'all' }))

export const themes = { 希格雯: 'sigewinne', 可莉: 'klee' }
export const icons = { user: '账号', calendar: '日历', flower: '花朵', sword: '双剑', star: '星星', gift: '礼物', compass: '指南针', gear: '设置' }
export const access = { all: '所有人', admin: '群管理及主人', master: '仅主人' }
export const originalHelp = '#原神帮助 / #原神菜单'

const help = (category, order, name, command) =>
  ({ category, order, name, command, enabled: true, scope: category === '4' ? 'master' : 'all' })

const guide = (category, order, key, name, caption, lines) => ({
  category, order, key, name, caption, path: '',
  commands: lines.join('\n'),
  enabled: true,
  scope: category === '4' ? 'master' : 'all'
})

// 锅巴与未安装锅巴的云崽使用同一套默认数据。
export const defaults = {
  enabled: true, primary: '#插件菜单', triggers: '', scope: 'all', legacy: true,
  brand: '插件菜单', title: '功能总览', subtitle: '指令手册',
  intro: '在指令后直接加分类编号或名称', footer: '插件菜单', showExample: true,
  menuTheme: 'sigewinne', section: '功能分类', example: '',
  columns: 2, quickColumns: 2, density: 'normal', showIds: true, showRole: true, showPath: true,
  showQuick: true, showRelated: true, related: [], statusMode: 'off',
  searchEnabled: true, searchWord: '搜索', showSearchHint: true,
  paginate: true, homeSize: 8, pageSize: 8, showButtons: true, buttonColumns: 3,
  showPage: true, showParent: true, showHome: true,
  ...imageDefaults,
  categories,
  quick: [
    { type: 'help', target: '原神插件', label: '', order: 10, enabled: true, scope: 'all' },
    { type: 'menu', target: '工具', label: '', order: 20, enabled: true, scope: 'all' }
  ],
  help: [
    help('1', 10, '原神插件', originalHelp),
    help('1', 20, 'Atlas 图鉴', '#图鉴帮助'),
    help('1', 30, '摩拉插件', '#摩拉帮助'),
    help('1', 40, '梁氏计算', '#梁氏帮助'),
    help('1', 50, '队伍伤害', '#队伍伤害帮助'),
    help('2', 10, '星穹铁道', '#星铁帮助 / *帮助'),
    help('2', 20, '绝区零', '#绝区零帮助'),
    help('2', 30, '星布谷地', '#星布谷地帮助 / p帮助'),
    help('3', 10, '椰奶插件', '#椰奶帮助'),
    help('3', 20, '清语表情', '#表情帮助'),
    help('3', 30, '小飞插件', '#小飞帮助'),
    help('3', 40, 'R 插件', '#R帮助'),
    help('3', 50, 'ChatAI', '#ai帮助'),
    help('4', 10, '锅巴插件', '#锅巴帮助')
  ],
  guides: [
    guide('3', 10, '群聊', '群聊小工具', '艾特记录、复读、缩写与入群欢迎', [
      '#谁艾特我 | 查询本群近 24 小时的艾特记录',
      '#谁艾特他 @群友 | 在群内提及对方，查看谁艾特过他',
      '#清除艾特数据 | 清除自己在本群的艾特记录',
      '#复读 | 按提示再发一条消息，机器人复读后 5 秒撤回',
      '#hhsh yyds | 查询字母缩写，把 yyds 换成要查的内容',
      '入群欢迎（自动） | 有新成员入群时触发，每群间隔 30 秒'
    ]),
    guide('3', 20, '回复', '关键词回复', '增删权限由群设置决定', [
      '#添加早安 | 按提示发送要回复的文字或表情',
      '#添加图片早安 | 附上一张图片，保存为普通图片回复',
      '早安 | 触发关键词，多条回复中随机选一条',
      '#词条列表 / #词条列表2 | 查看本群词条，末尾数字是页码',
      '#词条早 / #全局词条列表 | 搜索含“早”的关键词，或列出全局词条',
      '#查看词条早安 | 查看回复内容、编号及添加人',
      '#删除早安 / #删除早安2 | 删除最后一条回复，或按编号删除第 2 条',
      '#删除全部早安 | 清空本群“早安”的全部回复'
    ]),
    guide('3', 30, '云崽', '云崽信息', '状态、版本与更新记录', [
      '#状态 | 在群内查看运行状态，主人可查看详细信息',
      '#版本 | 查看云崽版本及版本介绍',
      '#更新日志 | 查看云崽的 Git 更新记录',
      '#更新日志Atlas | 查看指定插件的更新记录，Atlas 可换成插件目录名'
    ]),
    guide('4', 10, '系统', '云崽维护', '建议私聊操作，强制更新可能覆盖本地修改', [
      '#重启 | 重启云崽，重新上线后通知',
      '#停机 / #关机 | 停止机器人，需从服务端重新启动',
      '#运行日志50 / #错误日志 | 查看最近 50 条运行日志或最近的错误日志',
      '#日志登录 | 筛选含“登录”的日志，关键词可替换',
      '#更新 / #更新Atlas | 更新云崽和喵喵，或指定插件目录名更新',
      '#全部更新 / #静默全部更新 | 更新云崽与插件，静默模式减少回执',
      '#强制更新 | 强制更新，可在末尾加插件目录名',
      '#全部强制更新 / #静默全部强制更新 | 强制更新云崽与插件，可能覆盖本地修改'
    ]),
    guide('4', 20, '群管', '群管理', '全局关键词和艾特记录', [
      '#全局添加早安 | 按提示添加所有群通用的关键词回复',
      '#全局添加图片早安 | 附图发送，保存为全局图片回复',
      '#全局删除早安 / #全局删除全部早安 | 删除一条或清空“早安”的全局回复',
      '#清除全部艾特数据 | 清空所有群的艾特记录'
    ]),
    guide('4', 30, '自动', '云崽自动处理', '按云崽配置触发，无需发送指令', [
      '好友申请 | 开启自动加好友后，机器人会同意好友申请',
      '邀请入群 | 主人邀请机器人时，自动同意并私信主人',
      '小群自动退出 | 入群时人数不超过设定值，且群内无主人、机器人不是群主时退出',
      '私聊限制 | 启用后，普通用户私聊仅响应云崽允许的消息'
    ]),
    guide('4', 40, 'LLBot', 'LLBot 适配器', '需安装并启用 LLBot 适配器', [
      '#LLBot状态 | 查看连接状态、登录账号和待处理请求',
      '#LLBot诊断 | 检查当前账号的登录状态及基础接口',
      '#LLBot统计 | 查看收发量、错误率及平均耗时',
      '#LLBot刷新 | 刷新当前账号的好友和群列表',
      '#LLBot重载 | 重读配置，结果见云崽日志',
      '#LLBot重连 | 重新连接当前账号，期间可能短暂离线'
    ])
  ]
}

// 内置标识只用来跟踪恢复和引用，不是显示顺序。新增默认项只在末尾追加。
defaults.help.forEach((item, i) => Object.assign(item, { uid: `h${i + 1}`, folder: '' }))
defaults.guides.forEach((item, i) => Object.assign(item, { uid: `g${i + 1}`, folder: '', aliases: '', icon: '' }))
