#!/usr/bin/env node
/**
 * 一次性迁移：把《应用开发规范-踩过的坑与好机制》按「三层 × 两板块」拆成卡片。
 * - 条目编号（D1、B13、F7、机制 16 等）原样保留，旧文档里的引用仍然有效。
 * - 已存在的同名卡片不覆盖，可重复运行。
 * 用法：node scripts/migrate-spec-v1.mjs <规范文件路径>
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LAYER_DIRS = { L1: 'L1-通用底盘', L2: 'L2-战术工具库', L3: 'L3-个人追求' };
const specPath = process.argv[2];
if (!specPath || !fs.existsSync(specPath)) {
  console.log('用法：node scripts/migrate-spec-v1.mjs <规范文件路径>');
  process.exit(1);
}
const lines = fs.readFileSync(specPath, 'utf8').split(/\r?\n/);
const d = new Date();
const TODAY = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function sectionLines(heading) {
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) throw new Error(`找不到章节：${heading}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^#{1,6}\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end);
}

function pick(part) {
  let ls = sectionLines(part.section);
  if (part.after) {
    const idx = ls.findIndex((l) => l.includes(part.after));
    ls = idx >= 0 ? ls.slice(idx + 1) : [];
  }
  if (part.only) ls = ls.filter((l) => part.only.some((s) => l.includes(s)));
  if (part.exclude) ls = ls.filter((l) => !part.exclude.some((s) => l.includes(s)));
  while (ls.length && (!ls[0].trim() || ls[0].trim() === '---')) ls.shift();
  while (ls.length && (!ls[ls.length - 1].trim() || ls[ls.length - 1].trim() === '---')) ls.pop();
  if (!ls.length) throw new Error(`章节 ${part.section} 按条件取到 0 行，请检查迁移映射`);
  return ls;
}

const S = {
  s0: '## 0. 开发工具先读这一节',
  s11: '### 1.1 产品取舍',
  s12: '### 1.2 AI 的行为',
  s13: '### 1.3 我保留的决定权',
  s14: '### 1.4 文案和界面观感',
  s2: '## 2. 最重要的 10 条教训',
  s31: '### 3.1 数据和状态 `通用`',
  s32: '### 3.2 后端和任务队列 `通用`',
  s33: '### 3.3 网页前端 `网页`',
  s34: '### 3.4 手机 `手机`',
  s35: '### 3.5 AI 调用 `AI`',
  s36: '### 3.6 本机模型和内存 `本机模型`',
  s37: '### 3.7 网络、权限、部署 `通用`',
  s38: '### 3.8 安卓套壳 `安卓壳`',
  s41: '### 4.1 底座',
  s42: '### 4.2 人和 AI 的配合',
  s43: '### 4.3 防止「改了还是旧的」',
  s44: '### 4.4 自检和纠错',
  s45: '### 4.5 安全和隐私',
  s5: '## 5. 原项目没做好、不要照搬的',
  s6: '## 6. 界面默认规格 【参考】',
  s71: '### 7.1 每次改动',
  s72: '### 7.2 验收清单',
  s73: '### 7.3 交付时回复格式',
  s8: '## 8. 按项目类型取用',
};

const MIG = ['**数据库版本迁移。**'];
const MIG5 = ['一开始没有规范的版本迁移'];
const LIVE43 = ['**决定记录。**'];
const LIVE44 = ['**改动风险地图。**', '**错误记录。**'];
const LIVE5 = ['错误记录积压', '待确认积压'];

const DEFS = [
  // ===== 第一层 · AI协作 =====
  { id: 'L1-C-001', slug: '开工方式与冲突先后', title: '开工方式、规则强度与冲突先后', layer: 'L1', track: 'AI协作', strength: '默认', tier: 'S1', tags: ['通用'], dims: ['开工对齐'], origin: '§0', parts: [{ section: S.s0 }],
    when: '所有交给 AI 助手开发的项目。S0 一次性脚本至少保留「先复述需求、确认后再动手」和冲突先后。' },
  { id: 'L1-C-002', slug: '我保留的决定权', title: '我保留的决定权（授权边界）', layer: 'L1', track: 'AI协作', strength: '必须', tier: 'S0', tags: ['通用'], dims: ['授权边界'], origin: '§1.3', parts: [{ section: S.s13 }],
    when: '所有项目、所有 AI 助手与 Bot；软件里内置的 AI 对用户也照此执行。' },
  { id: 'L1-C-003', slug: 'AI行为底线', title: 'AI 的行为底线', layer: 'L1', track: 'AI协作', strength: '必须', tier: 'S0', tags: ['通用'], dims: ['沟通', '验证交付'], origin: '§1.2（部分）',
    parts: [{ section: S.s12, only: ['没把握就先问', '你说过', '不编造', '被质疑时', '没做的事'] }],
    when: '开发助手、Bot 与软件内置 AI 通用。语气风格类偏好见 L3-C-001。',
    note: '原规范 §1.2 写的是原应用里 AI 对用户的表现；这几条底线同样是对开发时 AI 助手的要求，所以归 AI协作板块。' },
  { id: 'L1-C-004', slug: '每次改动的流程', title: '每次改动的流程', layer: 'L1', track: 'AI协作', strength: '必须', tier: 'S1', tags: ['通用'], dims: ['验证交付'], origin: '§7.1', parts: [{ section: S.s71 }],
    when: '所有持续迭代的项目；一次性脚本可只做第 4、5 步。' },
  { id: 'L1-C-005', slug: '验收清单', title: '验收清单', layer: 'L1', track: 'AI协作', strength: '必须', tier: 'S2', tags: ['通用'], dims: ['验证交付'], origin: '§7.2', parts: [{ section: S.s72 }],
    when: '有界面或接口的长期应用（S2 起）；没有手机端、没有深色模式的项目跳过对应条目并写明。' },
  { id: 'L1-C-006', slug: '交付回复格式', title: '交付回复格式', layer: 'L1', track: 'AI协作', strength: '必须', tier: 'S0', tags: ['通用'], dims: ['验证交付'], origin: '§7.3', parts: [{ section: S.s73 }],
    when: '所有 AI 助手和 Bot 的交付汇报。' },
  { id: 'L1-C-007', slug: '活文档三件套', title: '活文档三件套：决定记录、风险地图、错误记录', layer: 'L1', track: 'AI协作', strength: '必须', tier: 'S2', tags: ['通用'], dims: ['上下文与记忆'], origin: '§4.3-16、§4.4-18/19、§5',
    parts: [{ section: S.s43, only: LIVE43 }, { section: S.s44, only: LIVE44 }, { section: S.s5, only: LIVE5 }],
    when: 'S2 起建立；S1 个人小工具只需一份简短的决定记录。按 §5 的教训控制积压：同根因合并、设数量上限。',
    note: '原规范 §8 把机制 16、18、19 列为所有项目必建。这三份文档的作用是让 AI 跨会话记住「定过什么、改动会碰到什么、踩过什么坑」，所以归 AI协作板块。' },

  // ===== 第一层 · 产品工程 =====
  { id: 'L1-P-001', slug: '最重要的10条教训', title: '最重要的 10 条教训', layer: 'L1', track: '产品工程', strength: '必须', tier: 'S1', tags: ['通用'], dims: ['数据', '架构'], origin: '§2', parts: [{ section: S.s2 }],
    when: 'S1 起全部适用；S0 一次性脚本至少守住第 6、7 条。第 3、10 条同时也是对 AI 助手交付的要求（见 L1-C-004、L1-C-006）。' },
  { id: 'L1-P-002', slug: '数据和状态', title: '数据和状态（D1–D11）', layer: 'L1', track: '产品工程', strength: '逐条', tier: 'S1', tags: ['通用'], dims: ['数据'], origin: '§3.1', parts: [{ section: S.s31 }],
    when: '所有存数据的软件。D9、D10 只在有本地存储、跨夜使用时适用。' },
  { id: 'L1-P-003', slug: '后端和任务队列', title: '后端和任务队列（B1–B14）', layer: 'L1', track: '产品工程', strength: '逐条', tier: 'S2', tags: ['通用'], dims: ['架构', '运维'], origin: '§3.2', parts: [{ section: S.s32 }],
    when: '有后台服务、定时任务或队列的项目（S2 起）。纯前端或单次脚本可跳过，但 B1（外部调用硬超时）任何调用外部服务的脚本都要守。' },
  { id: 'L1-P-004', slug: '第一天就上版本管理和迁移', title: '第一天就上版本管理和数据迁移', layer: 'L1', track: '产品工程', strength: '必须', tier: 'S1', tags: ['通用'], dims: ['数据', '运维'], origin: '§4.1-6、§5',
    parts: [{ section: S.s41, only: MIG }, { section: S.s5, only: MIG5 }],
    when: '所有会长期保存数据的软件，从第一天开始。' },
  { id: 'L1-P-005', slug: '不要照搬的反面教训', title: '不要照搬的反面教训', layer: 'L1', track: '产品工程', strength: '默认', tier: 'S1', tags: ['通用'], dims: ['产品', '架构'], origin: '§5',
    parts: [{ section: S.s5, exclude: [...MIG5, ...LIVE5] }],
    when: '开新项目时逐条对照；越是想「先随便做个能用的」越要看。',
    note: '「没有规范的版本迁移」已并入 L1-P-004，「错误记录积压、待确认积压」已并入 L1-C-007。' },
  { id: 'L1-P-006', slug: '建议的搭建顺序', title: '建议的搭建顺序', layer: 'L1', track: '产品工程', strength: '默认', tier: 'S2', tags: ['通用'], dims: ['架构'], origin: '§8',
    parts: [{ section: S.s8, after: '**建议的搭建顺序**' }],
    when: 'S2 及以上的新项目；小工具可跳过第 4、7 步。' },

  // ===== 第二层 · 产品工程 =====
  { id: 'L2-P-001', slug: '网页前端', title: '网页前端（F1–F15）', layer: 'L2', track: '产品工程', strength: '逐条', tier: '-', tags: ['网页'], dims: ['体验', '性能'], origin: '§3.3', parts: [{ section: S.s33 }],
    when: '有网页界面的项目。' },
  { id: 'L2-P-002', slug: '手机', title: '手机（M1–M11）', layer: 'L2', track: '产品工程', strength: '逐条', tier: '-', tags: ['手机'], dims: ['体验'], origin: '§3.4', parts: [{ section: S.s34 }],
    when: '手机网页、主屏幕应用或 App。' },
  { id: 'L2-P-003', slug: 'AI调用', title: 'AI 调用（A1–A12）', layer: 'L2', track: '产品工程', strength: '逐条', tier: '-', tags: ['AI'], dims: ['AI', '安全', '成本'], origin: '§3.5', parts: [{ section: S.s35 }],
    when: '调用大模型的项目。' },
  { id: 'L2-P-004', slug: '本机模型和内存', title: '本机模型和内存（L1–L7）', layer: 'L2', track: '产品工程', strength: '逐条', tier: '-', tags: ['本机模型'], dims: ['AI', '性能'], origin: '§3.6', parts: [{ section: S.s36 }],
    when: '在本机或内网跑大模型的项目。',
    note: '本卡的条目编号 L1–L7 是原规范里本机模型的条目，和思想库的「第一层 L1」无关。' },
  { id: 'L2-P-005', slug: '网络权限部署', title: '网络、权限、部署（N1–N7）', layer: 'L2', track: '产品工程', strength: '逐条', tier: '-', tags: ['通用', '部署'], dims: ['运维', '安全'], origin: '§3.7', parts: [{ section: S.s37 }],
    when: '需要部署、跨设备访问或申请系统权限的项目。Windows 本机细节见 L2-P-015。' },
  { id: 'L2-P-006', slug: '安卓套壳', title: '安卓套壳（K1–K6）', layer: 'L2', track: '产品工程', strength: '逐条', tier: '-', tags: ['安卓壳'], dims: ['运维', '安全'], origin: '§3.8', parts: [{ section: S.s38 }],
    when: '把网页套成安卓 App 的项目。' },
  { id: 'L2-P-007', slug: '底座机制', title: '底座机制（机制 1–5、7）', layer: 'L2', track: '产品工程', strength: '默认', tier: '-', tags: ['AI', '个人数据', '通用'], dims: ['架构'], origin: '§4.1',
    parts: [{ section: S.s41, exclude: MIG }],
    when: '按原规范 §8：调用大模型的项目建 1、2、3；存个人数据的建 1、4、5；跑本机模型的再加 7。',
    note: '机制 6（数据库版本迁移）已上移到 L1-P-004。' },
  { id: 'L2-P-008', slug: '软件里的人和AI配合', title: '软件里的人和 AI 配合机制（机制 8–14）', layer: 'L2', track: '产品工程', strength: '默认', tier: '-', tags: ['AI'], dims: ['AI', '体验'], origin: '§4.2', parts: [{ section: S.s42 }],
    when: '软件内置 AI、并会替用户做判断的项目。',
    note: '这里讲的是「软件里的 AI 怎么对待用户」。开发时 AI 助手怎么配合你，见 AI协作板块；其中「三档处理」与 L1-C-002 授权边界同源。' },
  { id: 'L2-P-009', slug: '防旧值与自检机制', title: '防「改了还是旧的」与自检机制（机制 15、17、20–22）', layer: 'L2', track: '产品工程', strength: '默认', tier: '-', tags: ['通用'], dims: ['架构', '运维'], origin: '§4.3-15/17、§4.4-20~22',
    parts: [{ section: S.s43, exclude: LIVE43 }, { section: S.s44, exclude: LIVE44 }],
    when: '有自动任务、同一数据在多处显示的中大型项目（S2 起）。' },
  { id: 'L2-P-010', slug: '安全和隐私机制', title: '安全和隐私机制（机制 23–25）', layer: 'L2', track: '产品工程', strength: '默认', tier: '-', tags: ['个人数据', 'AI', '通用'], dims: ['安全'], origin: '§4.5', parts: [{ section: S.s45 }],
    when: '存个人数据、密钥，或会把内容外发的项目。' },
  { id: 'L2-P-011', slug: '界面默认规格', title: '界面默认规格', layer: 'L2', track: '产品工程', strength: '参考', tier: '-', tags: ['网页', '手机'], dims: ['体验'], origin: '§6', parts: [{ section: S.s6 }],
    when: '有界面的项目起步时直接用；数字按项目实际再定。' },

  // ===== 第三层 =====
  { id: 'L3-P-001', slug: '产品取舍', title: '产品取舍', layer: 'L3', track: '产品工程', strength: '偏好', tier: '-', inherit: '默认', tags: ['通用'], dims: ['产品'], origin: '§1.1', parts: [{ section: S.s11 }],
    when: '我做的所有软件默认继承。「主线：记录 → 产出价值」是原项目的主线，新项目要换成它自己的主线，但「说不清服务于哪一段就先不做」的判断方法保留。' },
  { id: 'L3-P-002', slug: '文案和界面观感', title: '文案和界面观感', layer: 'L3', track: '产品工程', strength: '偏好', tier: '-', inherit: '默认', tags: ['通用'], dims: ['体验'], origin: '§1.4', parts: [{ section: S.s14 }],
    when: '所有有界面的软件。' },
  { id: 'L3-C-001', slug: '我喜欢的AI沟通风格', title: '我喜欢的 AI 沟通风格', layer: 'L3', track: 'AI协作', strength: '偏好', tier: '-', inherit: '默认', tags: ['通用'], dims: ['沟通'], origin: '§1.2（部分）',
    parts: [{ section: S.s12, only: ['像平等的朋友', '话要短'] }],
    when: '所有和我对话的 AI 助手与 Bot；软件内置 AI 的人设也默认参考。' },
];

let written = 0;
let skipped = 0;
for (const def of DEFS) {
  const dir = path.join(ROOT, LAYER_DIRS[def.layer], def.track);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${def.id}-${def.slug}.md`);
  if (fs.existsSync(file)) {
    skipped += 1;
    continue;
  }
  const content = def.parts.flatMap((p, i) => (i > 0 ? ['', ...pick(p)] : pick(p)));
  const fm = [
    '---',
    `id: ${def.id}`,
    `title: ${def.title}`,
    `layer: ${def.layer}`,
    `track: ${def.track}`,
    `strength: ${def.strength}`,
    `tier_from: ${def.tier}`,
    `tags: [${def.tags.join(', ')}]`,
    `dims: [${def.dims.join(', ')}]`,
    ...(def.layer === 'L3' ? [`inherit: ${def.inherit || '默认'}`] : []),
    'status: 成熟',
    'confirmed: 待确认',
    'source: 本人资料导入',
    `origin: 应用开发规范 ${def.origin}`,
    'evidence: [原项目错误记录与决定记录（已去标识）]',
    'supersedes: []',
    'superseded_by:',
    'version: 1',
    `updated: ${TODAY}`,
    '---',
    '',
  ];
  const body = [
    `## 内容（迁自《应用开发规范》${def.origin}，条目编号保持不变）`,
    '',
    ...content,
    '',
    '## 什么时候用 / 什么时候别用',
    '',
    def.when,
    '',
    ...(def.note ? ['## 备注', '', def.note, ''] : []),
    '## 演变记录',
    '',
    `- v1 ${TODAY}：从《应用开发规范-踩过的坑与好机制》迁入思想库。内容是你本人写的，归层与板块由 AI 划分，待你确认。`,
    '',
  ];
  fs.writeFileSync(file, [...fm, ...body].join('\n'), 'utf8');
  written += 1;
}
console.log(`迁移完成：新写 ${written} 张，已存在跳过 ${skipped} 张。`);
