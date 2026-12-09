#!/usr/bin/env node
/**
 * Hexo 博客一键配置工具
 *
 * 原理：直接读写项目根目录的 _config.yml，不依赖 HexoHub 的任何界面，
 * 所以 Electron / Tauri、新旧版本都能用。
 *
 * 用法：
 *   node setup.js              自动查找 Hexo 项目
 *   node setup.js D:\blog      指定项目路径
 *   node setup.js D:\blog -y   跳过确认
 *   node setup.js --skip-generate  跳过本地生成验证
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const readline = require('readline/promises');

const ARGS = process.argv.slice(2);
const AUTO_YES = ARGS.includes('-y') || ARGS.includes('--yes');
const SKIP_GENERATE = ARGS.includes('--skip-generate');
const IS_WIN = process.platform === 'win32';

const IGNORE_DIRS = new Set([
  'node_modules', 'Windows', 'System Volume Information', '$Recycle.Bin',
  'Program Files', 'Program Files (x86)', 'ProgramData', 'AppData',
  'WindowsApps', 'Recovery', 'Config.Msi', 'PerfLogs', 'Intel',
  'Documents and Settings', '$WinREAgent', '.git', '.cache', 'venv',
  'AppData', 'Application Data', 'Local Settings'
]);

const say = (s = '') => console.log(s);
const ok = (s) => console.log('  [OK] ' + s);
const warn = (s) => console.log('  [!]  ' + s);
const fail = (s) => console.log('  [x]  ' + s);

/** 判断目录是不是 Hexo 项目 */
function isHexoProject(dir) {
  if (!dir) return false;
  try {
    if (!fs.existsSync(path.join(dir, '_config.yml'))) return false;
    return fs.existsSync(path.join(dir, 'source')) ||
      fs.existsSync(path.join(dir, 'scaffolds'));
  } catch {
    return false;
  }
}

/** 在 root 下按层数查找 Hexo 项目 */
function scanTree(root, depth) {
  const found = [];
  try {
    if (!fs.existsSync(root)) return found;
    for (const item of fs.readdirSync(root, { withFileTypes: true })) {
      if (!item.isDirectory()) continue;
      if (IGNORE_DIRS.has(item.name) || item.name.startsWith('$')) continue;
      const p = path.join(root, item.name);
      if (isHexoProject(p)) found.push(p);
      else if (depth > 1) found.push(...scanTree(p, depth - 1));
    }
  } catch { /* 没权限就跳过 */ }
  return found;
}

/** 收集可能的 Hexo 项目 */
function findCandidates() {
  const set = new Set();
  const add = (arr) => arr.forEach((p) => set.add(path.resolve(p)));

  if (isHexoProject(process.cwd())) add([process.cwd()]);

  const roots = [
    os.homedir(),
    path.join(os.homedir(), 'Documents'),
    path.join(os.homedir(), 'Desktop'),
    process.cwd()
  ];
  if (IS_WIN) {
    for (const d of ['C:\\', 'D:\\', 'E:\\']) {
      if (fs.existsSync(d)) roots.push(d);
    }
  }
  for (const r of roots) add(scanTree(r, 2));
  return [...set];
}

/** 读取 HexoHub 版本（仅用于提示，工具本身不依赖它） */
function detectHexoHubVersion() {
  if (!IS_WIN) return '';
  const keys = [
    'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ];
  for (const key of keys) {
    const r = spawnSync('reg', ['query', key, '/s', '/f', 'HexoHub'], {
      encoding: 'utf8', timeout: 8000
    });
    if (r.status === 0 && r.stdout) {
      const m = r.stdout.match(/DisplayVersion\s+REG_SZ\s+([^\r\n]+)/i);
      if (m) return m[1].trim();
    }
  }
  return '';
}

/** 取 git 里配置的邮箱，作为默认值 */
function getGitEmail() {
  try {
    const r = spawnSync('git', ['config', 'user.email'], { encoding: 'utf8', timeout: 3000 });
    if (r.status === 0 && r.stdout && r.stdout.trim()) return r.stdout.trim();
  } catch { /* 忽略 */ }
  return '';
}

function quote(v) {
  return "'" + String(v).replace(/'/g, "''") + "'";
}

/** 修改顶层 key，保留文件其余内容与注释 */
function setTop(lines, key, value) {
  const re = new RegExp('^' + key + ':(\\s.*)?$');
  const i = lines.findIndex((l) => re.test(l));
  if (i >= 0) lines[i] = key + ': ' + value;
  else lines.push(key + ': ' + value);
  return lines;
}

/** 替换 deploy 段（含其缩进子行） */
function setDeploy(lines, repo, branch) {
  const block = ['deploy:', '  type: git', '  repo: ' + quote(repo), '  branch: ' + branch];
  const i = lines.findIndex((l) => /^deploy:\s*$/.test(l));
  if (i < 0) {
    lines.push('', ...block);
    return lines;
  }
  let end = i + 1;
  while (end < lines.length && /^\s+\S/.test(lines[end])) end++;
  lines.splice(i, end - i, ...block);
  return lines;
}

function backup(file) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const bak = file + '.bak-' + stamp;
  fs.copyFileSync(file, bak);
  return bak;
}

function nowText() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
    ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

/** 在项目目录里执行 hexo 命令 */
function runHexo(dir, args) {
  const local = path.join(dir, 'node_modules', 'hexo-cli', 'bin', 'hexo');
  if (fs.existsSync(local)) {
    return spawnSync(process.execPath, [local, ...args], { cwd: dir, stdio: 'inherit' });
  }
  return spawnSync('npx', ['hexo', ...args], { cwd: dir, stdio: 'inherit', shell: true });
}

/** 查 GitHub 仓库是否存在（公开接口） */
async function checkRepo(user) {
  if (typeof fetch !== 'function') return 0;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch('https://api.github.com/repos/' + user + '/' + user + '.github.io', {
      headers: { 'User-Agent': 'hexo-setup' },
      signal: ctrl.signal
    });
    return res.status;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  say('==================================================');
  say(' Hexo 博客一键配置工具');
  say(' 直接修改项目里的 _config.yml，不受 HexoHub 版本影响');
  say('==================================================');
  say();

  const hubVer = detectHexoHubVersion();
  if (hubVer) {
    ok('检测到 HexoHub ' + hubVer + '（本工具不依赖它的界面）');
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  try {
    // ---------- 1. 定位项目 ----------
    let project = null;

    const explicit = ARGS.find((a) => !a.startsWith('-'));
    if (explicit) {
      const abs = path.resolve(explicit.replace(/^"|"$/g, ''));
      if (isHexoProject(abs)) project = abs;
      else warn('你指定的目录不是 Hexo 项目：' + abs);
    }

    const candidates = project ? [] : findCandidates();

    if (project) {
      ok('使用指定项目：' + project);
    } else if (candidates.length === 1) {
      project = candidates[0];
      ok('已自动识别项目：' + project);
    } else if (candidates.length > 1) {
      say('找到多个 Hexo 项目：');
      candidates.forEach((c, i) => say('  ' + (i + 1) + '. ' + c));
      if (AUTO_YES) {
        project = candidates[0];
        ok('已选择第一个：' + project);
      } else {
        const ans = (await rl.question('请输入序号，或直接输入路径：')).trim();
        const n = parseInt(ans, 10);
        if (n >= 1 && n <= candidates.length) project = candidates[n - 1];
        else if (ans) {
          const abs = path.resolve(ans.replace(/^"|"$/g, ''));
          if (isHexoProject(abs)) project = abs;
        }
      }
    }

    let emptyTries = 0;
    while (!project) {
      say('没有自动找到 Hexo 项目，请输入项目文件夹路径（包含 _config.yml 的那个）：');
      const ans = (await rl.question('项目路径：')).trim().replace(/^"|"$/g, '');
      if (!ans) {
        if (++emptyTries >= 3) {
          fail('没有拿到路径，退出。可运行：node setup.js 你的项目路径');
          return;
        }
        continue;
      }
      emptyTries = 0;
      const abs = path.resolve(ans);
      if (isHexoProject(abs)) project = abs;
      else fail('这个目录里没有 _config.yml 或 source，请重试');
    }

    // ---------- 2. 收集信息 ----------
    const userRe = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
    let username = '';
    while (!userRe.test(username)) {
      username = (await rl.question('GitHub 用户名（github.com/ 后面那段）：')).trim();
      if (username && !userRe.test(username)) {
        fail('用户名只能包含字母、数字和减号');
      }
    }

    const lower = username.toLowerCase();
    const siteUrl = 'https://' + lower + '.github.io';
    const repoUrl = 'https://github.com/' + lower + '/' + lower + '.github.io.git';

    const defTitle = username + ' 的博客';
    const title = (await rl.question('博客标题（回车用「' + defTitle + '」）：')).trim() || defTitle;
    const author = (await rl.question('作者名（回车用「' + username + '」）：')).trim() || username;

    const gitEmail = getGitEmail();
    const emailHint = gitEmail ? '（回车用 ' + gitEmail + '）' : '';
    let email = (await rl.question('GitHub 邮箱' + emailHint + '：')).trim() || gitEmail;
    const emailRe = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
    while (!emailRe.test(email)) {
      email = (await rl.question('邮箱格式不对，请重新输入：')).trim();
    }

    const branch = (await rl.question('部署分支（回车用 main）：')).trim() || 'main';

    // ---------- 3. 检查 GitHub 仓库 ----------
    say();
    say('正在检查 GitHub 仓库...');
    const status = await checkRepo(lower);
    if (status === 200) {
      ok('仓库存在：' + lower + '/' + lower + '.github.io');
    } else if (status === 404) {
      warn('没找到公开仓库 ' + lower + '/' + lower + '.github.io');
      warn('请先去 GitHub 新建一个公开仓库，名字必须是 ' + lower + '.github.io');
    } else if (status === 403) {
      warn('GitHub 接口被限流，跳过检查，可继续');
    } else {
      warn('网络不通或超时，跳过检查，可继续');
    }

    // ---------- 4. 确认 ----------
    say();
    say('即将写入以下配置：');
    say('  项目目录 : ' + project);
    say('  博客标题 : ' + title);
    say('  作者     : ' + author);
    say('  邮箱     : ' + email);
    say('  站点地址 : ' + siteUrl);
    say('  仓库地址 : ' + repoUrl);
    say('  分支     : ' + branch);

    if (!AUTO_YES) {
      const ans = (await rl.question('\n确认写入？(Y/n)：')).trim().toLowerCase();
      if (ans === 'n' || ans === 'no') {
        say('已取消，未修改任何文件。');
        return;
      }
    }

    // ---------- 5. 备份并写入 _config.yml ----------
    const cfgPath = path.join(project, '_config.yml');
    const bak = backup(cfgPath);
    ok('已备份原配置：' + path.basename(bak));

    let text = fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    let lines = text.split(/\r?\n/);

    lines = setTop(lines, 'title', quote(title));
    lines = setTop(lines, 'author', quote(author));
    lines = setTop(lines, 'language', 'zh-CN');
    lines = setTop(lines, 'timezone', 'Asia/Shanghai');
    lines = setTop(lines, 'url', quote(siteUrl));
    lines = setDeploy(lines, repoUrl, branch);

    fs.writeFileSync(cfgPath, lines.join(eol), 'utf8');
    ok('已更新 _config.yml（标题 / 作者 / 语言 / 时区 / 网址 / 部署）');

    // ---------- 6. 确保有文章，避免首页 404 ----------
    const postsDir = path.join(project, 'source', '_posts');
    fs.mkdirSync(postsDir, { recursive: true });
    const posts = fs.readdirSync(postsDir).filter((f) => /\.(md|markdown)$/i.test(f));
    if (posts.length === 0) {
      const content = [
        '---',
        'title: 我的第一篇文章',
        'date: ' + nowText(),
        'tags:',
        '  - 随笔',
        '---',
        '',
        '这是你的第一篇文章，可以在 HexoHub 里编辑或删除它。',
        '',
        '> 提示：没有文章时，Hexo 生成不出首页，线上会 404。',
        ''
      ].join('\n');
      fs.writeFileSync(path.join(postsDir, 'first-post.md'), content, 'utf8');
      ok('已创建第一篇文章：source/_posts/first-post.md');
    } else {
      ok('项目中已有 ' + posts.length + ' 篇文章');
    }

    // ---------- 7. 检查依赖 ----------
    if (!fs.existsSync(path.join(project, 'node_modules', 'hexo'))) {
      say();
      say('未检测到项目依赖，正在执行 npm install（可能需要几分钟）...');
      const r = spawnSync('npm', ['install'], { cwd: project, stdio: 'inherit', shell: true });
      if (r.status === 0) ok('依赖安装完成');
      else warn('npm install 失败，请稍后手动在项目目录执行');
    }

    if (!fs.existsSync(path.join(project, 'node_modules', 'hexo-deployer-git'))) {
      say();
      say('正在安装部署插件 hexo-deployer-git ...');
      const r = spawnSync('npm', ['install', 'hexo-deployer-git', '--save'], {
        cwd: project, stdio: 'inherit', shell: true
      });
      if (r.status === 0) ok('部署插件已安装');
      else warn('安装失败，请手动执行 npm install hexo-deployer-git --save');
    } else {
      ok('部署插件已存在');
    }

    // ---------- 8. 本地生成验证 ----------
    if (!SKIP_GENERATE) {
      say();
      say('正在本地生成，验证配置是否可用...');
      runHexo(project, ['clean']);
      const g = runHexo(project, ['generate']);
      const indexFile = path.join(project, 'public', 'index.html');
      if (g.status === 0 && fs.existsSync(indexFile)) {
        ok('生成成功，public/index.html 已存在');
      } else {
        fail('生成失败，请查看上面的报错信息');
      }
    }

    // ---------- 9. 收尾提示 ----------
    say();
    say('全部完成。接下来的操作：');
    say('  1. HexoHub 如果正开着，完全退出后重新打开（它会缓存旧配置）');
    say('  2. 在 HexoHub 里点「一键发布」');
    say('  3. 首次推送若要求登录：用户名填 ' + username + '，密码填 GitHub Token（不是登录密码）');
    say('  4. 等 1~2 分钟后访问 ' + siteUrl);
    say('  5. 若看到 404，先等 Pages 构建完，再按 Ctrl+F5 强制刷新');
    say('  6. 别忘了在 HexoHub 面板设置里把「图片基础地址」改成 ' + siteUrl + '/images/');
  } finally {
    rl.close();
  }
}

main().catch((e) => {
  fail('出错了：' + (e && e.message ? e.message : e));
  process.exitCode = 1;
});
