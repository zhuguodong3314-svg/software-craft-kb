#!/usr/bin/env node
/**
 * 软件构建思想库 · 维护脚本（零依赖，Node 18+）
 *
 *   node scripts/craft-kb.mjs index                       重建 INDEX.md 与 exports/L1-checklist.md
 *   node scripts/craft-kb.mjs validate                    校验卡片字段、编号、取代关系、出处与许可证
 *   node scripts/craft-kb.mjs scan                        同步前脱敏扫描（敏感词 + 密钥），命中则退出码 1
 *   node scripts/craft-kb.mjs select --tier S2 [--tags 网页,AI] [--track 产品工程|AI协作]
 *                                                         按项目规模与类型列出启动包应带的卡片
 *   node scripts/craft-kb.mjs harvest [--auto | 别名=项目目录 ...]
 *                                                         从项目 DECISIONS / ERROR_LOG 提名未入库且未忽略的候选到 inbox/
 *   node scripts/craft-kb.mjs ignore <条目 ... | --all-harvested [--except ID,ID]> [--reason 说明]
 *                                                         把已看过并决定跳过的项目条目记入 inbox/harvest-ignored.txt，避免重复提醒
 *   node scripts/craft-kb.mjs weekly                      每周只读体检与巡检汇总（不改正式卡片、不推送）
 *   node scripts/craft-kb.mjs pending                     列出待本人确认的卡片
 *   node scripts/craft-kb.mjs confirm <ID ...>            把指定卡片标记为「已确认」
 *   node scripts/craft-kb.mjs confirm --source 本人资料导入  按出处批量确认
 *   node scripts/craft-kb.mjs confirm --all [--except ID,ID]  全部确认，可排除个别卡片
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const LAYER_DIRS = { L1: 'L1-通用底盘', L2: 'L2-战术工具库', L3: 'L3-个人追求' };
const LAYER_NAMES = { L1: '第一层 · 通用底盘', L2: '第二层 · 战术工具库', L3: '第三层 · 个人追求' };
const TRACKS = { 产品工程: 'P', AI协作: 'C' };
const ENUMS = {
  layer: ['L1', 'L2', 'L3'],
  track: ['产品工程', 'AI协作'],
  strength: ['必须', '默认', '参考', '逐条', '偏好'],
  tier_from: ['S0', 'S1', 'S2', 'S3', 'S4', '-'],
  status: ['种子', '验证中', '成熟', '已取代', '已废止'],
  confirmed: ['待确认', '已确认'],
  source: ['本人资料导入', '本人原创', '采纳AI建议', '借鉴开源'],
  inherit: ['默认', '按需'],
};
const REQUIRED = ['id', 'title', 'layer', 'track', 'strength', 'tier_from', 'status', 'confirmed', 'source', 'updated'];
const TIER_ORDER = { S0: 0, S1: 1, S2: 2, S3: 3, S4: 4 };
const INACTIVE = new Set(['已取代', '已废止']);
const SCAN_SKIP_DIRS = new Set(['.git', 'node_modules', 'inbox', 'private']);
const SCAN_EXTS = new Set(['.md', '.mjs', '.js', '.json', '.txt', '.yml', '.yaml', '']);
const SECRET_RES = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bgho_[A-Za-z0-9]{20,}/,
  /\bcli_[a-f0-9]{16,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /(?:api[_-]?key|app[_-]?secret|access[_-]?token)\s*[:=]\s*['"][A-Za-z0-9_/+-]{16,}['"]/i,
];

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toArray(v) {
  if (Array.isArray(v)) return v;
  return v ? [v] : [];
}

function parseFrontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return null;
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('[') && v.endsWith(']')) {
      v = v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
    }
    meta[kv[1]] = v;
  }
  return { meta, body: text.slice(m[0].length) };
}

function loadCards() {
  const cards = [];
  for (const [layer, ldir] of Object.entries(LAYER_DIRS)) {
    for (const track of Object.keys(TRACKS)) {
      const dir = path.join(ROOT, ldir, track);
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir).sort()) {
        if (!f.endsWith('.md') || f.startsWith('_')) continue;
        const file = path.join(dir, f);
        const text = fs.readFileSync(file, 'utf8');
        const fm = parseFrontMatter(text);
        cards.push({
          file,
          rel: path.relative(ROOT, file).replace(/\\/g, '/'),
          dirLayer: layer,
          dirTrack: track,
          meta: fm ? fm.meta : null,
          body: fm ? fm.body : text,
          text,
        });
      }
    }
  }
  return cards;
}

function validate(cards) {
  const errors = [];
  const warnings = [];
  const ids = new Map();
  for (const c of cards) {
    if (!c.meta) {
      errors.push(`${c.rel}：缺少卡片头信息（--- 包起来的字段区）`);
      continue;
    }
    for (const k of REQUIRED) {
      if (c.meta[k] === undefined || c.meta[k] === '') errors.push(`${c.rel}：缺字段 ${k}`);
    }
    for (const [k, allowed] of Object.entries(ENUMS)) {
      const v = c.meta[k];
      if (v && !Array.isArray(v) && !allowed.includes(v)) errors.push(`${c.rel}：${k}=${v} 不在允许值（${allowed.join('/')}）内`);
    }
    if (c.meta.layer && c.meta.layer !== c.dirLayer) errors.push(`${c.rel}：layer=${c.meta.layer} 与所在目录 ${c.dirLayer} 不一致`);
    if (c.meta.track && c.meta.track !== c.dirTrack) errors.push(`${c.rel}：track=${c.meta.track} 与所在目录 ${c.dirTrack} 不一致`);
    const prefix = `${c.dirLayer}-${TRACKS[c.dirTrack]}-`;
    if (c.meta.id && !String(c.meta.id).startsWith(prefix)) errors.push(`${c.rel}：编号 ${c.meta.id} 应以 ${prefix} 开头`);
    if (c.meta.id) {
      if (ids.has(c.meta.id)) errors.push(`${c.rel}：编号 ${c.meta.id} 与 ${ids.get(c.meta.id).rel} 重复`);
      else ids.set(c.meta.id, c);
    }
    if (c.meta.source === '借鉴开源' && !c.meta.license) errors.push(`${c.rel}：出处为「借鉴开源」但没写 license`);
    if (c.dirLayer === 'L1' && c.meta.tier_from === '-') errors.push(`${c.rel}：第一层卡片必须写明从哪一级规模开始强制（tier_from）`);
    if (c.dirLayer === 'L3' && !c.meta.inherit) warnings.push(`${c.rel}：第三层卡片没写 inherit（默认/按需）`);
    if (c.meta.status === '已取代' && !c.meta.superseded_by) errors.push(`${c.rel}：状态为「已取代」但没写 superseded_by`);
    if (c.dirLayer === 'L3' && c.meta.source === '采纳AI建议' && c.meta.confirmed !== '已确认') {
      warnings.push(`${c.rel}：第三层只收本人认同的内容，这张出自 AI 建议，需要你确认或删除`);
    }
  }
  for (const c of cards) {
    if (!c.meta) continue;
    for (const id of toArray(c.meta.supersedes)) {
      if (!ids.has(id)) errors.push(`${c.rel}：supersedes 指向不存在的编号 ${id}`);
    }
    if (c.meta.superseded_by && !ids.has(c.meta.superseded_by)) errors.push(`${c.rel}：superseded_by 指向不存在的编号 ${c.meta.superseded_by}`);
  }
  return {
    errors,
    warnings,
    total: cards.length,
    pending: cards.filter((c) => c.meta?.confirmed === '待确认').length,
  };
}

function cmdValidate() {
  const cards = loadCards();
  const r = validate(cards);
  console.log(`卡片 ${r.total} 张 · 待你确认 ${r.pending} 张 · 错误 ${r.errors.length} · 提醒 ${r.warnings.length}`);
  for (const e of r.errors) console.log(`  [错误] ${e}`);
  for (const w of r.warnings) console.log(`  [提醒] ${w}`);
  if (r.errors.length) process.exit(1);
}

function linkOf(c) {
  return `[${c.meta.title}](${c.rel.replace(/ /g, '%20')})`;
}

function checklistLines(c) {
  const lines = c.body.split(/\r?\n/);
  let start = lines.findIndex((l) => /^##\s/.test(l) && /内容|要点/.test(l));
  let end = lines.length;
  if (start >= 0) {
    for (let i = start + 1; i < lines.length; i += 1) {
      if (/^##\s/.test(lines[i])) {
        end = i;
        break;
      }
    }
  } else {
    start = -1;
  }
  const scope = lines.slice(start + 1, end);
  const items = scope
    .filter((l) => /^\s*(?:[-*]\s+|\d+\.\s+)/.test(l) && !/^\s{2,}/.test(l))
    .map((l) => l.replace(/^\s*(?:[-*]\s+(?:\[[ x]\]\s+)?|\d+\.\s+)/, '').trim())
    .filter(Boolean);
  const must = c.meta?.strength === '逐条' ? items.filter((l) => l.includes('【必须】')) : [];
  return must.length ? must : items;
}

function cmdIndex() {
  const cards = loadCards();
  const r = validate(cards);
  const active = cards.filter((c) => c.meta && !INACTIVE.has(c.meta.status));
  const out = [
    '# 思想库索引（脚本自动生成，请勿手改）',
    '',
    `> 更新：${today()} · 卡片 ${cards.length} 张（生效 ${active.length}）· 待你确认 ${r.pending} 张`,
    '>',
    '> 分层看「多通用、多硬」；板块看「讲软件本身（产品工程），还是讲怎么和 AI 一起造软件（AI协作）」。',
    '',
  ];
  for (const layer of Object.keys(LAYER_DIRS)) {
    out.push(`## ${LAYER_NAMES[layer]}`, '');
    for (const track of Object.keys(TRACKS)) {
      const list = cards.filter((c) => c.meta && c.dirLayer === layer && c.dirTrack === track);
      out.push(`### ${track}`, '');
      if (!list.length) {
        out.push('（暂无）', '');
        continue;
      }
      out.push('| 编号 | 标题 | 强度 | 适用起点 | 状态 | 确认 | 出处 |', '|---|---|---|---|---|---|---|');
      for (const c of list) {
        const m = c.meta;
        out.push(`| ${m.id} | ${linkOf(c)} | ${m.strength} | ${m.tier_from} | ${m.status} | ${m.confirmed} | ${m.source} |`);
      }
      out.push('');
    }
  }
  out.push('## 其他', '', '- [演变记录](L3-个人追求/演变记录.md)', '- [灵感池](L3-个人追求/灵感池.md)', '- [新项目需求问卷](templates/新项目需求问卷.md)', '- [启动包取用表](templates/启动包取用表.md)', '- [第一层检查清单（供其他 Bot 引用）](exports/L1-checklist.md)', '');
  fs.writeFileSync(path.join(ROOT, 'INDEX.md'), out.join('\n'), 'utf8');

  const ck = [
    '# 第一层检查清单（脚本自动生成，请勿手改）',
    '',
    `> 更新：${today()}。供开发、应用工坊、质检等 Bot 引用。按项目规模取「适用起点 ≤ 项目等级」的卡片；强度为「逐条」的卡片只列【必须】条目，其余卡片列全部要点。`,
    '',
  ];
  for (const track of Object.keys(TRACKS)) {
    ck.push(`## ${track}`, '');
    for (const c of active.filter((x) => x.dirLayer === 'L1' && x.dirTrack === track)) {
      ck.push(`### ${c.meta.id} ${c.meta.title}（${c.meta.strength} · 从 ${c.meta.tier_from} 起）`, '');
      for (const item of checklistLines(c)) ck.push(`- [ ] ${item}`);
      ck.push('');
    }
  }
  fs.mkdirSync(path.join(ROOT, 'exports'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'exports', 'L1-checklist.md'), ck.join('\n'), 'utf8');
  console.log(`已更新 INDEX.md 与 exports/L1-checklist.md（卡片 ${cards.length} 张，待确认 ${r.pending} 张）`);
}

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SCAN_SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (!ent.name.includes('.local.') && SCAN_EXTS.has(path.extname(ent.name).toLowerCase())) out.push(full);
  }
  return out;
}

function maskWord(w) {
  if (w.length <= 2) return `${w[0]}*`;
  return `${w[0]}${'*'.repeat(w.length - 2)}${w[w.length - 1]}`;
}

function runScan() {
  const wordFile = path.join(ROOT, 'scripts', 'sensitive-words.local.txt');
  const words = fs.existsSync(wordFile)
    ? fs.readFileSync(wordFile, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
    : [];
  const hits = [];
  for (const file of walkFiles(ROOT)) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const w of words) {
        if (line.includes(w)) hits.push(`${rel}:${i + 1} 命中敏感词「${maskWord(w)}」`);
      }
      for (const re of SECRET_RES) {
        if (re.test(line)) hits.push(`${rel}:${i + 1} 疑似密钥（${re.source.slice(0, 18)}…）`);
      }
    });
  }
  return { ok: hits.length === 0, hits, wordCount: words.length, hasWordFile: words.length > 0 };
}

function cmdScan() {
  const r = runScan();
  if (!r.hasWordFile) console.log('[提醒] 没有找到 scripts/sensitive-words.local.txt，本次只扫描密钥。');
  if (!r.ok) {
    console.log(`脱敏扫描未通过：${r.hits.length} 处`);
    for (const h of r.hits) console.log(`  ${h}`);
    process.exit(1);
  }
  console.log(`脱敏扫描通过（敏感词 ${r.wordCount} 个、密钥规则 ${SECRET_RES.length} 条）。`);
}

function argValue(args, key) {
  const i = args.indexOf(key);
  return i >= 0 ? args[i + 1] : undefined;
}

function cmdSelect(args) {
  const tierKey = argValue(args, '--tier') || 'S2';
  const tier = TIER_ORDER[tierKey];
  if (tier === undefined) {
    console.log('--tier 只能是 S0/S1/S2/S3/S4');
    process.exit(1);
  }
  const wantTags = (argValue(args, '--tags') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  const wantTrack = argValue(args, '--track');
  const active = loadCards().filter((c) => c.meta && !INACTIVE.has(c.meta.status) && (!wantTrack || c.dirTrack === wantTrack));
  const line = (c) => `- ${c.meta.id} ${c.meta.title}（${c.meta.track} · ${c.meta.strength}${c.meta.tier_from !== '-' ? ` · 从 ${c.meta.tier_from} 起` : ''} · ${c.meta.confirmed}）→ ${c.rel}`;

  const l1 = active.filter((c) => c.dirLayer === 'L1' && TIER_ORDER[c.meta.tier_from] <= tier);
  const l1Skipped = active.filter((c) => c.dirLayer === 'L1' && TIER_ORDER[c.meta.tier_from] > tier);
  const l2 = active.filter((c) => c.dirLayer === 'L2');
  const l2Match = l2.filter((c) => toArray(c.meta.tags).some((t) => wantTags.includes(t)));
  const l2General = l2.filter((c) => !l2Match.includes(c) && toArray(c.meta.tags).includes('通用'));
  const l2Optional = l2.filter((c) => !l2Match.includes(c) && !l2General.includes(c));
  const l3Default = active.filter((c) => c.dirLayer === 'L3' && c.meta.inherit !== '按需');
  const l3Optional = active.filter((c) => c.dirLayer === 'L3' && c.meta.inherit === '按需');

  const out = [`# 启动包选卡结果（规模 ${tierKey}${wantTags.length ? ` · 类型 ${wantTags.join('、')}` : ''}）`, ''];
  const section = (title, list) => {
    out.push(`## ${title}（${list.length}）`, '');
    out.push(...(list.length ? list.map(line) : ['（无）']), '');
  };
  section(`必带 · 第一层（适用起点 ≤ ${tierKey}）`, l1);
  section('必带 · 第二层（与项目类型匹配）', l2Match);
  section('建议 · 第二层（通用战术）', l2General);
  section('默认继承 · 第三层（我的追求）', l3Default);
  section('可选 · 其余第二层', l2Optional);
  section('可选 · 第三层按需', l3Optional);
  section(`本次跳过 · 第一层（规模未到）`, l1Skipped);
  out.push('## 输出建议', '', '- 产品工程板块的卡片 → 新项目的 ARCHITECTURE.md（架构与需求说明）', '- AI协作板块的卡片 → 新项目的 AGENTS.md（交给 AI 助手的规则）或 Bot 系统提示词', '- 只带进项目的条目摘要与卡片编号，不复制全文；要豁免某条规则，写进项目的决定记录并注明理由与到期时间。', '');
  console.log(out.join('\n'));
}

function findFilesNamed(dir, names, depth = 0, out = []) {
  if (depth > 5 || !fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'uploads', 'vendor', 'dist'].includes(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) findFilesNamed(full, names, depth + 1, out);
    else if (names.includes(ent.name)) out.push(full);
  }
  return out;
}

function ignoredFilePath() {
  return path.join(ROOT, 'inbox', 'harvest-ignored.txt');
}

function loadIgnoredKeys() {
  const file = ignoredFilePath();
  const keys = new Set();
  if (!fs.existsSync(file)) return keys;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const key = raw.split('#')[0].trim();
    if (key) keys.add(key);
  }
  return keys;
}

function resolveAutoProjects() {
  const cfgFile = path.join(ROOT, 'scripts', 'harvest-projects.local.json');
  const cfg = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : {};
  const projectsRoot = cfg.projectsRoot ? path.resolve(cfg.projectsRoot) : path.resolve(ROOT, '../..');
  const aliases = cfg.aliases || {};
  const skipDirs = new Set(cfg.skipDirs || ['Home']);
  const found = [];
  const seenDirs = new Set();
  const pushIfHasLogs = (alias, dir) => {
    const abs = path.resolve(dir);
    if (seenDirs.has(abs) || !fs.existsSync(abs)) return;
    if (!findFilesNamed(abs, ['DECISIONS.md', 'ERROR_LOG.md']).length) return;
    seenDirs.add(abs);
    found.push({ alias, dir: abs });
  };
  if (fs.existsSync(projectsRoot)) {
    for (const ent of fs.readdirSync(projectsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!ent.isDirectory() || ent.name.startsWith('.') || skipDirs.has(ent.name)) continue;
      pushIfHasLogs(aliases[ent.name] || ent.name, path.join(projectsRoot, ent.name));
    }
  }
  for (const extra of cfg.extraProjects || []) {
    if (extra?.alias && extra?.dir) pushIfHasLogs(extra.alias, extra.dir);
  }
  return found;
}

function runHarvest(projects) {
  const extra = ['演变记录.md', '灵感池.md']
    .map((f) => path.join(ROOT, LAYER_DIRS.L3, f))
    .filter((f) => fs.existsSync(f))
    .map((f) => fs.readFileSync(f, 'utf8'));
  const referenced = [...loadCards().map((c) => c.text), ...extra].join('\n');
  const ignored = loadIgnoredKeys();
  const out = [
    `# 候选提名（${today()}）`,
    '',
    `> 以下项目决定与错误记录尚未被任何卡片引用，也未在忽略清单（已忽略 ${ignored.size} 条）中。只是提名：值得跨项目复用的才提炼成卡片，纯项目内的事实可记入忽略清单。`,
    '',
  ];
  let total = 0;
  let skippedIgnored = 0;
  const byProject = [];
  for (const { alias, dir } of projects) {
    const items = [];
    for (const f of findFilesNamed(dir, ['DECISIONS.md'])) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/^###\s*(DEC-\d+)\s*[｜|]\s*(.+)$/gm)) {
        const key = `${alias} ${m[1]}`;
        if (referenced.includes(key)) continue;
        if (ignored.has(key)) {
          skippedIgnored += 1;
          continue;
        }
        items.push({ key, line: `- [ ] ${key}｜${m[2].trim()}` });
      }
    }
    for (const f of findFilesNamed(dir, ['ERROR_LOG.md'])) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/^\|\s*\*\*(ERR-\d+)\*\*\s*\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|/gm)) {
        const key = `${alias} ${m[1]}`;
        if (referenced.includes(key)) continue;
        if (ignored.has(key)) {
          skippedIgnored += 1;
          continue;
        }
        items.push({ key, line: `- [ ] ${key}（${m[2]} · 出现 ${m[3]} 次）${m[4].slice(0, 80)}` });
      }
    }
    out.push(`## ${alias}（${items.length}）`, '', ...(items.length ? items.map((x) => x.line) : ['（无新增未处理条目）']), '');
    byProject.push({ alias, dir, items });
    total += items.length;
  }
  fs.mkdirSync(path.join(ROOT, 'inbox'), { recursive: true });
  const file = path.join(ROOT, 'inbox', `harvest-${today()}.md`);
  fs.writeFileSync(file, out.join('\n'), 'utf8');
  return { total, skippedIgnored, byProject, file, rel: path.relative(ROOT, file).replace(/\\/g, '/') };
}

function cmdHarvest(args) {
  const specs = args.filter((a) => a.includes('='));
  const projects = specs.length
    ? specs.map((spec) => {
        const eq = spec.indexOf('=');
        return { alias: spec.slice(0, eq), dir: spec.slice(eq + 1) };
      })
    : resolveAutoProjects();
  if (!projects.length) {
    console.log('未发现可扫描项目（可用 node scripts/craft-kb.mjs harvest 别名=项目目录 指定）。');
    process.exit(1);
  }
  const r = runHarvest(projects);
  console.log(`已扫描 ${projects.length} 个项目，提名 ${r.total} 条新候选（已自动跳过忽略清单 ${r.skippedIgnored} 条）→ ${r.rel}`);
}

function latestHarvestFile() {
  const dir = path.join(ROOT, 'inbox');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => /^harvest-\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort();
  return files.length ? path.join(dir, files[files.length - 1]) : null;
}

function cmdIgnore(args) {
  const reason = argValue(args, '--reason') || '非跨项目通用，已跳过';
  const except = new Set((argValue(args, '--except') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean));
  const allHarvested = args.includes('--all-harvested');
  let targets = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--reason' && args[i - 1] !== '--except');
  if (allHarvested) {
    const latest = latestHarvestFile();
    if (!latest) {
      console.log('inbox/ 中没有找到 harvest-*.md 文件。');
      process.exit(1);
    }
    const keys = [];
    for (const m of fs.readFileSync(latest, 'utf8').matchAll(/^- \[ \]\s+([^\s｜（]+?\s+(?:DEC|ERR)-\d+)/gm)) {
      keys.push(m[1].trim());
    }
    targets = [...new Set([...targets, ...keys])];
  }
  targets = targets.map((s) => s.trim()).filter((k) => k && !except.has(k));
  const existing = loadIgnoredKeys();
  const toAdd = targets.filter((k) => !existing.has(k));
  fs.mkdirSync(path.join(ROOT, 'inbox'), { recursive: true });
  const file = ignoredFilePath();
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, '# 已看过并决定跳过（不入思想库）的项目条目，仅本地保留，不同步 GitHub\n', 'utf8');
  }
  if (toAdd.length) {
    const lines = toAdd.map((k) => `${k} # ${today()} ${reason}`).join('\n') + '\n';
    fs.appendFileSync(file, lines, 'utf8');
  }
  console.log(`已新增忽略 ${toAdd.length} 条（累计忽略 ${existing.size + toAdd.length} 条）→ inbox/harvest-ignored.txt`);
}

function isoWeekNumber(d = new Date()) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
}

function gitSummary() {
  try {
    const raw = execFileSync('git', ['-C', ROOT, 'status', '-sb'], { encoding: 'utf8' }).trim();
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const branch = lines[0] || '';
    const dirty = lines.slice(1);
    const ahead = /\[ahead\s+(\d+)/.exec(branch)?.[1] || '0';
    return { ok: true, branch, dirtyCount: dirty.length, ahead: Number(ahead), dirty };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function listInboxCandidates() {
  const dir = path.join(ROOT, 'inbox');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('候选-') && f.endsWith('.md'))
    .sort()
    .map((f) => {
      const full = path.join(dir, f);
      const fm = parseFrontMatter(fs.readFileSync(full, 'utf8'));
      return {
        file: `inbox/${f}`,
        title: fm?.meta?.title || f.replace(/\.md$/, ''),
        layer: fm?.meta?.layer || '待定',
        track: fm?.meta?.track || '待定',
        source: fm?.meta?.source || '待定',
      };
    });
}

function pickWeeklyInspiration() {
  const file = path.join(ROOT, LAYER_DIRS.L3, '灵感池.md');
  if (!fs.existsSync(file)) return null;
  const open = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\|\s*(S-\d+)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*待你补充\s*\|$/);
    if (m) open.push({ id: m[1], question: m[2] });
  }
  if (!open.length) return null;
  return { picked: open[isoWeekNumber() % open.length], openCount: open.length };
}

function cmdWeekly() {
  const cards = loadCards();
  const val = validate(cards);
  const scan = runScan();
  const git = gitSummary();
  const projects = resolveAutoProjects();
  const harv = projects.length ? runHarvest(projects) : { total: 0, skippedIgnored: 0, byProject: [], rel: '' };
  const candidates = listInboxCandidates();
  const pendingCards = cards.filter((c) => c.meta?.confirmed === '待确认');
  const insp = pickWeeklyInspiration();

  const out = [
    `# 思想库每周只读巡检快照（${today()}）`,
    '',
    '## 1. 仓库健康与同步状态',
    `- 正式卡片：${val.total} 张（待确认 ${val.pending} 张 · 校验错误 ${val.errors.length} · 提醒 ${val.warnings.length}）`,
    `- 脱敏扫描：${scan.ok ? `通过（敏感词 ${scan.wordCount} 个、密钥规则 ${SECRET_RES.length} 条）` : `未通过（${scan.hits.length} 处命中）`}`,
    git.ok
      ? `- Git 同步：${git.dirtyCount === 0 && git.ahead === 0 ? '已与 GitHub 同步' : `本地未提交 ${git.dirtyCount} 项，待推送 ${git.ahead} 个提交`}`
      : `- Git 同步：无法检测（${git.error}）`,
    '',
    `## 2. 收件箱未决候选（${candidates.length}）`,
    ...(candidates.length
      ? candidates.map((c, i) => `${i + 1}. ${c.title}（建议 ${c.layer}/${c.track} · ${c.source}）→ ${c.file}`)
      : ['（无）']),
    '',
    `## 3. 待确认正式卡片（${pendingCards.length}）`,
    ...(pendingCards.length
      ? pendingCards.map((c) => `- ${c.meta.id} ${c.meta.title}（${c.meta.source}）→ ${c.rel}`)
      : ['（无）']),
    '',
    `## 4. 跨项目新发现未处理条目（${harv.total}，已自动跳过忽略清单 ${harv.skippedIgnored} 条）`,
  ];
  if (!projects.length) {
    out.push('（未发现包含 DECISIONS.md 或 ERROR_LOG.md 的项目目录）');
  } else {
    for (const p of harv.byProject) {
      out.push(`### ${p.alias}（${p.items.length}）`);
      out.push(...(p.items.length ? p.items.map((x) => x.line) : ['（无新增）']));
    }
    if (harv.rel) out.push('', `完整清单已落盘：${harv.rel}`);
  }
  out.push('', '## 5. 本周灵感池顺手 1 题（可选）');
  if (insp) out.push(`- ${insp.picked.id}：${insp.picked.question}（灵感池共 ${insp.openCount} 题待补）`);
  else out.push('（灵感池已全部清空）');
  console.log(out.join('\n'));
}

function cmdPending() {
  const list = loadCards().filter((c) => c.meta?.confirmed === '待确认');
  console.log(`待你确认 ${list.length} 张：`);
  for (const c of list) console.log(`  ${c.meta.id} ${c.meta.title}（${c.meta.source}）→ ${c.rel}`);
}

function cmdConfirm(args) {
  const source = argValue(args, '--source');
  const all = args.includes('--all');
  const except = (argValue(args, '--except') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  const ids = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--source' && args[i - 1] !== '--except');
  const targets = loadCards().filter(
    (c) =>
      c.meta &&
      c.meta.confirmed === '待确认' &&
      !except.includes(c.meta.id) &&
      (all || ids.includes(c.meta.id) || (source && c.meta.source === source)),
  );
  for (const c of targets) {
    const next = c.text.replace(/^confirmed:\s*待确认\s*$/m, 'confirmed: 已确认').replace(/^updated:.*$/m, `updated: ${today()}`);
    fs.writeFileSync(c.file, next, 'utf8');
    console.log(`  已确认 ${c.meta.id} ${c.meta.title}`);
  }
  console.log(`共确认 ${targets.length} 张。记得再跑一次 index。`);
}

const [cmd, ...rest] = process.argv.slice(2);
const table = {
  index: cmdIndex,
  validate: cmdValidate,
  scan: cmdScan,
  select: () => cmdSelect(rest),
  harvest: () => cmdHarvest(rest),
  ignore: () => cmdIgnore(rest),
  weekly: cmdWeekly,
  pending: cmdPending,
  confirm: () => cmdConfirm(rest),
};
if (!table[cmd]) {
  console.log('可用命令：index | validate | scan | select | harvest | ignore | weekly | pending | confirm（详见文件开头说明）');
  process.exit(cmd ? 1 : 0);
}
table[cmd]();
