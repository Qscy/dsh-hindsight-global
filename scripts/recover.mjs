#!/usr/bin/env node
/**
 * External recovery for dsh-hindsight-global.
 *
 * This script is deliberately dependency-free and lives OUTSIDE the plugin tree
 * (~/.dsh/hindsight-global/recover.mjs) so it keeps working when the plugin
 * itself is what stops DSH from booting.
 *
 * DSH boots all-or-nothing: one broken plugin entry and the whole tree fails
 * with `dsh: plugin tree failed to load`. The desktop profile is owned by the
 * Electron app (the CLI refuses to manage it), so recovery is file surgery +
 * an app restart.
 *
 * Usage:
 *   node recover.mjs status
 *   node recover.mjs disable      # make DSH boot again
 *   node recover.mjs enable       # re-attach the plugin
 *   node recover.mjs restore [ts] # restore package.json + patch files from a backup
 *   node recover.mjs doctor
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const BUNDLE = 'dsh-hindsight-global'
const ROW_ID = 'hindsight-global'
const KILL_BEGIN = '# HINDSIGHT-GLOBAL-KILL-BEGIN'
const KILL_END = '# HINDSIGHT-GLOBAL-KILL-END'

const HOME = homedir()
const DSH_HOME = process.env.DSH_HOME || join(HOME, '.dsh')
const PROFILE = process.env.DSH_PROFILE || 'desktop'
const PROFILE_DIR = process.env.DSH_PROFILE_DIR || join(DSH_HOME, 'profiles', PROFILE)
const PROFILE_PKG = join(PROFILE_DIR, 'package.json')
const PROFILE_PATCH = join(PROFILE_DIR, 'cordis.patch.yml')
const HOME_PATCH = join(DSH_HOME, 'cordis.patch.yml')
const STATE_DIR = join(DSH_HOME, 'hindsight-global')
const MARKER = join(STATE_DIR, 'DISABLED')
const BOOT_LOG = join(STATE_DIR, 'boot.log')
const BACKUP_ROOT = join(DSH_HOME, 'backups', 'hindsight-global')
const INSTALL_META = join(STATE_DIR, 'install.json')

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')
}

function say(text = '') {
  process.stdout.write(text + '\n')
}

function readText(path, fallback = null) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return fallback
  }
}

function atomicWrite(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.tmp-' + process.pid
  writeFileSync(tmp, text, 'utf8')
  try {
    renameSync(tmp, path)
  } catch {
    writeFileSync(path, text, 'utf8')
    try {
      rmSync(tmp)
    } catch {
      // ignore
    }
  }
}

function readJson(path) {
  const text = readText(path)
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch (error) {
    say('! JSON 解析失败: ' + path + ' — ' + error.message)
    return null
  }
}

function writeJson(path, value) {
  atomicWrite(path, JSON.stringify(value, null, 2) + '\n')
}

function backup(label = stamp()) {
  const dir = join(BACKUP_ROOT, label)
  mkdirSync(dir, { recursive: true })
  const copied = []
  for (const [name, source] of [
    ['package.json', PROFILE_PKG],
    ['cordis.patch.yml', PROFILE_PATCH],
    ['home-cordis.patch.yml', HOME_PATCH],
  ]) {
    if (!existsSync(source)) continue
    copyFileSync(source, join(dir, name))
    copied.push(name)
  }
  say('已备份到 ' + dir + '（' + (copied.join(', ') || '无文件') + '）')
  return dir
}

function latestBackup() {
  try {
    const entries = readdirSync(BACKUP_ROOT, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    return entries.length > 0 ? join(BACKUP_ROOT, entries[entries.length - 1]) : null
  } catch {
    return null
  }
}

/** Remove every YAML list row (plus its indented continuation) whose id is our row. */
function stripRowBlocks(text) {
  if (!text) return { text, removed: 0 }
  const lines = text.split(/\r?\n/)
  const out = []
  let removed = 0
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const row = /^(\s*)-\s+(?:id:\s*)?['"]?([A-Za-z0-9._:-]+)['"]?\s*$/.exec(line)
    if (row && row[2] === ROW_ID) {
      removed += 1
      const indent = row[1].length
      index += 1
      while (index < lines.length) {
        const next = lines[index]
        if (next.trim() === '') {
          let look = index + 1
          while (look < lines.length && lines[look].trim() === '') look += 1
          const follow = lines[look]
          if (follow !== undefined && /^\s+/.test(follow) && follow.match(/^\s*/)[0].length > indent) {
            index += 1
            continue
          }
          break
        }
        const nextIndent = next.match(/^\s*/)[0].length
        if (nextIndent <= indent && next.trim() !== '') break
        index += 1
      }
      index -= 1
      continue
    }
    out.push(line)
  }
  return { text: out.join('\n'), removed }
}

function stripSentinel(text) {
  if (!text || !text.includes(KILL_BEGIN)) return { text, removed: false }
  const lines = text.split(/\r?\n/)
  const out = []
  let inside = false
  for (const line of lines) {
    if (line.trim() === KILL_BEGIN) {
      inside = true
      continue
    }
    if (line.trim() === KILL_END) {
      inside = false
      continue
    }
    if (!inside) out.push(line)
  }
  return { text: out.join('\n'), removed: true }
}

function readProfile() {
  return readJson(PROFILE_PKG)
}

/** How this bundle was installed (link:/file:/workspace:*), recorded at install time. */
function readInstallMeta() {
  const meta = readJson(INSTALL_META)
  return meta && typeof meta === 'object' ? meta : null
}

function dependencySpec() {
  const meta = readInstallMeta()
  if (typeof meta?.dependencySpec === 'string' && meta.dependencySpec !== '') return meta.dependencySpec
  if (typeof meta?.pluginDir === 'string' && meta.pluginDir !== '') return 'link:' + meta.pluginDir
  const dir = latestBackup()
  const spec = dir ? readJson(join(dir, 'package.json'))?.dependencies?.[BUNDLE] : null
  if (typeof spec === 'string' && spec !== '') return spec
  return 'link:' + join(DSH_HOME, 'plugins', BUNDLE)
}

function bundlesOf(pkg) {
  const list = pkg?.dsh?.profile?.bundles
  return Array.isArray(list) ? list : []
}

function isAttached() {
  const pkg = readProfile()
  if (!pkg) return false
  return bundlesOf(pkg).includes(BUNDLE)
}

function detachPackageJson(pkg) {
  if (Array.isArray(pkg?.dsh?.profile?.bundles)) {
    pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((name) => name !== BUNDLE)
  }
  if (pkg?.dependencies && typeof pkg.dependencies === 'object' && BUNDLE in pkg.dependencies) {
    delete pkg.dependencies[BUNDLE]
  }
  return pkg
}

function attachPackageJson(pkg, spec = dependencySpec()) {
  if (!pkg.dsh) pkg.dsh = {}
  if (!pkg.dsh.profile) pkg.dsh.profile = {}
  if (!Array.isArray(pkg.dsh.profile.bundles)) pkg.dsh.profile.bundles = []
  if (!pkg.dsh.profile.bundles.includes(BUNDLE)) pkg.dsh.profile.bundles.push(BUNDLE)
  if (!pkg.dependencies || typeof pkg.dependencies !== 'object') pkg.dependencies = {}
  if (!(BUNDLE in pkg.dependencies)) pkg.dependencies[BUNDLE] = spec
  return pkg
}

function removeMarker() {
  try {
    rmSync(MARKER)
    return true
  } catch {
    return false
  }
}

function writeMarker(reason) {
  mkdirSync(STATE_DIR, { recursive: true })
  atomicWrite(MARKER, 'disabled by recover.mjs at ' + new Date().toISOString() + (reason ? ' — ' + reason : '') + '\n')
}

function scrubPatches() {
  const results = []
  for (const path of [PROFILE_PATCH, HOME_PATCH]) {
    const text = readText(path)
    if (text === null) continue
    const stripped = stripRowBlocks(text)
    const sentinel = stripSentinel(stripped.text)
    const next = sentinel.text
    if (next !== text) {
      copyFileSync(path, path + '.bak-' + stamp())
      atomicWrite(path, next)
      results.push(path + '（移除行 ' + stripped.removed + (sentinel.removed ? ' + 哨兵块' : '') + '）')
    }
  }
  return results
}

function commandStatus() {
  const pkg = readProfile()
  say('profile:        ' + PROFILE_DIR)
  say('package.json:   ' + (pkg ? 'ok' : '无法读取'))
  say('bundles 含插件: ' + (isAttached() ? '是（已挂载）' : '否'))
  say('marker:         ' + (existsSync(MARKER) ? '存在（已停用）' : '不存在'))
  say('profile patch:  ' + (existsSync(PROFILE_PATCH) ? '存在' : '不存在'))
  say('home patch:     ' + (existsSync(HOME_PATCH) ? '存在' : '不存在'))
  say('最近备份:       ' + (latestBackup() || '无'))
  const logText = readText(BOOT_LOG)
  if (logText) {
    const tail = logText.trim().split(/\r?\n/).slice(-15)
    say('')
    say('boot.log 末尾:')
    for (const line of tail) say('  ' + line)
  } else {
    say('boot.log:       无（插件从未成功加载过就会缺失）')
  }
}

function commandDisable() {
  say('== 应急停用 ' + BUNDLE + ' ==')
  backup()
  const pkg = readProfile()
  if (pkg) {
    detachPackageJson(pkg)
    writeJson(PROFILE_PKG, pkg)
    say('已从 dsh.profile.bundles / dependencies 移除 ' + BUNDLE)
  } else {
    say('! 跳过 package.json（无法解析）')
  }
  const scrubbed = scrubPatches()
  if (scrubbed.length === 0) say('patch 文件中没有指向 ' + ROW_ID + ' 的行，无需清理')
  else for (const line of scrubbed) say('已清理 ' + line)
  writeMarker('recover.mjs disable')
  say('已写入停用标记 ' + MARKER)
  say('')
  say('现在重启 DSH。恢复：node ' + join(STATE_DIR, 'recover.mjs') + ' enable')
}

function commandEnable() {
  say('== 重新启用 ' + BUNDLE + ' ==')
  const pkg = readProfile()
  if (!pkg) {
    say('! 无法读取 ' + PROFILE_PKG + '，请先用 restore 恢复备份')
    process.exitCode = 1
    return
  }
  const spec = dependencySpec()
  const pkgDir = join(PROFILE_DIR, 'node_modules', BUNDLE)
  if (!existsSync(pkgDir) && spec.startsWith('link:')) {
    say('! 插件目录不存在: ' + spec.slice(5) + '（先恢复工作区里的包，再 enable）')
    process.exitCode = 1
    return
  }
  attachPackageJson(pkg, spec)
  writeJson(PROFILE_PKG, pkg)
  removeMarker()
  say('已重新挂载 ' + BUNDLE + '（' + spec + '）并删除停用标记')
  say('重启 DSH 生效。若仍无法启动：node ' + join(STATE_DIR, 'recover.mjs') + ' disable')
}

function commandRestore(requested) {
  const dir = requested
    ? existsSync(join(BACKUP_ROOT, requested))
      ? join(BACKUP_ROOT, requested)
      : requested
    : latestBackup()
  if (!dir || !existsSync(dir)) {
    say('! 没有可用备份：' + BACKUP_ROOT)
    process.exitCode = 1
    return
  }
  const pairs = [
    ['package.json', PROFILE_PKG],
    ['cordis.patch.yml', PROFILE_PATCH],
    ['home-cordis.patch.yml', HOME_PATCH],
  ]
  backup('pre-restore-' + stamp())
  for (const [name, target] of pairs) {
    const source = join(dir, name)
    if (!existsSync(source)) continue
    copyFileSync(source, target)
    say('已还原 ' + target)
  }
  removeMarker()
  say('还原完成（来自 ' + dir + '）。重启 DSH 验证。')
}

function commandDoctor() {
  let failures = 0
  const pkg = readProfile()
  if (!pkg) {
    say('✗ package.json 无法解析')
    failures += 1
  } else {
    say('✓ package.json 可解析')
    if (bundlesOf(pkg).includes(BUNDLE)) {
      const dir = join(PROFILE_DIR, 'node_modules', BUNDLE)
      if (existsSync(dir)) say('✓ 插件目录存在: ' + dir)
      else {
        say('✗ bundles 列出了 ' + BUNDLE + '，但目录不存在（很可能就是启动失败的原因）')
        failures += 1
      }
    }
  }
  for (const path of [PROFILE_PATCH, HOME_PATCH]) {
    const text = readText(path)
    if (text === null) continue
    const begins = (text.match(new RegExp(KILL_BEGIN, 'g')) || []).length
    const ends = (text.match(new RegExp(KILL_END, 'g')) || []).length
    if (begins !== ends) {
      say('✗ 哨兵块不配对: ' + path)
      failures += 1
    } else {
      say('✓ 哨兵块配对: ' + path)
    }
  }
  const config = readJson(join(DSH_HOME, 'hindsight-global.json'))
  if (config === null) say('· 尚未生成插件配置（首次保存设置后出现）')
  else say('✓ 插件配置可解析')
  say(failures === 0 ? '结论：未发现结构性问题' : '结论：发现 ' + failures + ' 个问题，建议先 disable 再排查')
  if (failures > 0) process.exitCode = 1
}

const [command = 'status', arg] = process.argv.slice(2)
switch (command) {
  case 'status':
    commandStatus()
    break
  case 'disable':
    commandDisable()
    break
  case 'enable':
    commandEnable()
    break
  case 'restore':
    commandRestore(arg)
    break
  case 'doctor':
    commandDoctor()
    break
  case 'backup':
    backup(arg)
    break
  default:
    say('用法: node recover.mjs <status|disable|enable|restore [ts]|doctor|backup>')
    process.exitCode = 2
}
