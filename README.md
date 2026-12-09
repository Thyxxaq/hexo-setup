# Hexo 博客一键配置（hexo-setup）

一个零依赖的 Node 小脚本，帮新手把 Hexo + GitHub Pages 博客的配置一次填对。

## 为什么需要它

用 HexoHub 建博客时，新手最容易卡在这几处：

- 不同版本的 HexoHub 界面不一样，教程里的「部署设置」可能根本不存在
- `_config.yml` 里 `deploy` 段默认是空的，点「一键发布」什么都不推
- 站点 `url` 还是 `example.com`，文章链接全错
- 项目里一篇文章都没有，Hexo 生成不出 `index.html`，上线直接 404
- 图片基础地址还是教程作者的域名

本工具直接读写项目里的 `_config.yml`，**不点任何界面**，所以 HexoHub 是 Electron 版还是 Tauri 版、新版还是旧版，都能用。

## 使用条件

- 已安装 Node.js 18 或更高版本
- 已用 HexoHub（或 `hexo init`）创建好博客项目
- 已有一个公开的 GitHub 仓库，名字必须是 `你的用户名.github.io`

## 用法

Windows 直接双击 `setup.bat`，或在命令行里：

```bash
# 自动查找项目
node setup.js

# 指定项目路径（包含 _config.yml 的那个文件夹）
node setup.js D:\blog

# 跳过确认
node setup.js D:\blog -y

# 不做本地生成验证
node setup.js D:\blog --skip-generate
```

运行后按提示回答 5 个问题：GitHub 用户名、博客标题、作者名、邮箱、分支。

## 它做了什么

1. 找到 Hexo 项目目录（自动搜索常见位置，找不到会让你输入）
2. 备份原配置为 `_config.yml.bak-时间戳`
3. 修改 `title / author / language / timezone / url`，保留文件里的注释和其他内容
4. 写入 `deploy` 段：`type: git`、仓库地址、分支
5. 检查 GitHub 上有没有对应的公开仓库，没有会提醒你去创建
6. 项目里没有文章时，创建一篇占位文章，避免线上 404
7. 缺少依赖或 `hexo-deployer-git` 时自动安装
8. 本地跑一次 `hexo clean && hexo generate`，确认能生成 `public/index.html`

## 跑完之后

1. 完全退出 HexoHub 再重新打开（它会缓存旧配置）
2. 在 HexoHub 里点「一键发布」
3. 首次推送要求登录时：用户名填 GitHub 用户名，密码填 **Personal Access Token**（不是登录密码）
4. 等 1~2 分钟访问 `https://你的用户名.github.io`
5. 如果 404，先等 Pages 构建完，再按 `Ctrl + F5` 强制刷新
6. 记得在 HexoHub 面板设置里把「图片基础地址」改成 `https://你的用户名.github.io/images/`

## 常见问题

**Q：提示找不到仓库？**
去 GitHub 新建一个 **Public** 仓库，名字必须是 `用户名.github.io`（不是昵称、不是显示名）。

**Q：推送时提示密码错误？**
GitHub 已不支持账号密码推送。到 Settings → Developer settings → Personal access tokens 生成 Token，勾选 `repo`，用它当密码。

**Q：发布成功但打开还是 404？**
先确认项目里有文章（没有文章就没有首页），再等 1~2 分钟。GitHub Pages 有构建延迟。

**Q：想用 SSH 而不是 HTTPS？**
把 `_config.yml` 里的 `deploy.repo` 改成 `git@github.com:用户名/用户名.github.io.git` 即可，本工具默认写 HTTPS。

**Q：改了配置但 HexoHub 里没变化？**
重启 HexoHub，它启动时会读取配置文件，运行中不会自动刷新。

## 原理

HexoHub 只是 Hexo 的图形界面外壳，真正决定博客行为的是项目根目录的 `_config.yml`。本工具用文本替换的方式修改其中指定的字段，不重写整份文件，也不依赖任何第三方库。

## 许可

建议以 MIT 协议开源。
