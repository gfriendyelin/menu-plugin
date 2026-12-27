import { categories } from './model/menuTree.js'
import { loadConfig, saveConfig } from './model/config.js'

function editor (guide) {
  const label = guide ? '功能清单' : '帮助入口'
  const fields = guide
    ? [
        {
          field: 'path', label: '分组路径', component: 'Input',
          bottomHelpMessage: '可留空。为同一插件新增一项，填写“图鉴/稀有鱼”即可自动生成两层菜单。',
          componentProps: { placeholder: '留空显示在插件首页，或填写 图鉴/稀有鱼' }
        },
        {
          field: 'key', label: '本页简称', component: 'Input',
          componentProps: { placeholder: '选填，例如 钓鱼' },
          bottomHelpMessage: '可用简称访问，如 #插件菜单 工具 钓鱼。'
        },
        {
          field: 'caption', label: '页面简介', component: 'Input',
          componentProps: { placeholder: '选填，显示在上级分类中' }
        },
        {
          field: 'commands', label: '详细说明', component: 'InputTextArea',
          bottomHelpMessage: '可直接写说明，或每行输入“指令 | 说明”。长文自动分页。只放子菜单的页面可以留空。',
          componentProps: { autoSize: { minRows: 5, maxRows: 14 }, placeholder: '请在群里使用以下指令。\n#钓鱼 | 钓一条鱼\n#鱼篓 | 查看已经钓到的鱼' }
        }
      ]
    : [
        {
          field: 'command', label: '帮助指令', component: 'Input', required: true,
          componentProps: { placeholder: '#星布谷地帮助 / p帮助' },
          bottomHelpMessage: '保留原始前缀。多个别名可用空格和 / 分隔。'
        }
      ]
  return {
    field: guide ? 'guides' : 'help',
    label,
    component: 'GSubForm',
    bottomHelpMessage: guide
      ? '仅用于没有自带帮助的插件。插件名称和详细说明填好即可使用。分类和插件名相同的分组会自动合并。'
      : '已有帮助的插件，每项显示一个帮助入口。工具类入口集中在“工具 → 插件帮助”。',
    componentProps: {
      multiple: true,
      listModalProps: { title: label + ' · 点击卡片编辑，点新增添加插件', width: 760 },
      modalProps: { title: '编辑' + label, width: 620 },
      schemas: [
        {
          field: 'name', label: '插件名称', component: 'Input', required: true,
          componentProps: { maxLength: 16, placeholder: guide ? '钓鱼游戏' : '星布谷地' }
        },
        {
          field: 'category', label: '所属分类', component: 'Select', required: true, defaultValue: '3',
          componentProps: { options: categories.map(c => ({ label: c.key + (c.auth ? '（仅主人）' : ''), value: c.id })) }
        },
        ...fields,
        {
          field: 'order', label: '排序', component: 'InputNumber', defaultValue: 100,
          componentProps: { min: 0, max: 9999, precision: 0 },
          bottomHelpMessage: '数字越小越靠前。组内各项分别排序。'
        },
        { field: 'enabled', label: '启用', component: 'Switch', defaultValue: true },
        {
          field: 'masterOnly', label: '仅主人可见', component: 'Switch', defaultValue: false,
          bottomHelpMessage: '管理分类始终仅主人可见。上级的可见范围也适用于所有下级。'
        }
      ]
    }
  }
}

export function supportGuoba () {
  return {
    pluginInfo: {
      name: 'menu-plugin',
      title: '多级插件菜单',
      author: 'gfriendyelin',
      link: 'https://github.com/gfriendyelin/menu-plugin',
      description: '希格雯主题的手机菜单，可按分类维护插件帮助入口和功能清单。',
      icon: 'mdi:book-open-page-variant-outline',
      iconColor: '#4099bd',
      isV3: true,
      isV2: false,
      showInMenu: true
    },
    configInfo: {
      schemas: [
        { component: 'Divider', label: '菜单内容' },
        editor(false),
        editor(true),
        {
          field: 'pageSize', label: '每页条数', component: 'InputNumber', defaultValue: 8,
          componentProps: { min: 4, max: 8, precision: 0 },
          bottomHelpMessage: '每页显示 4 到 8 项。保存后重新发送 #插件菜单 即可查看。'
        }
      ],
      getConfigData () {
        return loadConfig()
      },
      setConfigData (data, { Result }) {
        try {
          saveConfig(data)
          return Result.ok({}, '菜单已保存，下次查看即生效')
        } catch (error) {
          return Result.error('菜单保存失败，' + error.message)
        }
      }
    }
  }
}
