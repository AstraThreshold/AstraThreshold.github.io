# AstraThreshold · WoooLAB

面向 GitHub Pages 的中英双语个人主页。使用原生 HTML、CSS、JavaScript，无运行时依赖，也无需安装静态站点框架。

界面使用以索尼卡口橙环为灵感的柔和橙色，配合暖纸色浅色模式与暖灰深色模式。右上角的单色日月图标可手动切换并记住选择；首次访问跟随系统，切换时平滑过渡。磁性光标使用无描边中性灰，照片与作品图片保留原色。

线上地址：[astrathreshold.github.io](https://astrathreshold.github.io/)

## 本地预览

安装 Node.js 22 或更新版本，然后运行：

```sh
npm run build
npm run preview
```

打开终端输出的本地地址（默认 `http://127.0.0.1:4173`）。修改源文件后重新构建并刷新页面。

构建时会为样式表、JavaScript 模块、品牌图标与网页清单链接加入内容哈希版本号；文件变化后，刷新页面会请求新的链接，避免继续复用旧缓存。

首屏字体在 HTML 中预加载，等待字体时在原文字位置显示灰色骨架条，字体就绪后换成正文，避免先显示系统字体再闪换。头像、照片及作品图片未就绪时保留对应尺寸的灰色占位，已加载图片可先显示；Logo 渐亮动画在文字就绪后从原始亮度开始。减少动态效果时占位静止，禁用 JavaScript 时仍使用原生字体加载显示机制。

照片墙在 30 秒无操作、移出视口、窗口失焦或页面进入后台时暂停；鼠标、键盘、滚动或重新聚焦后按当前可见状态恢复。暂停时撤掉滚动轨道的 `will-change` 提示。图片占位使用静态渐变，避免尚未加载的屏外照片持续重绘。大图按需加载，换图或关闭时取消未使用的加载及监听器，关闭后清空隐藏图片的资源引用。Logo 和磁性光标仍在动画结束或位置稳定后停止逐帧运行。

运行 `node --test scripts/gallery.test.mjs scripts/oled.test.mjs` 可检查照片浏览、手势、资源清理、模型解码和两套 OLED 引擎。

## 内容维护

- `index.html`：页面结构、中文默认内容及 `data-en` 英文文案、元数据和外链。
- `script.js` 负责导航定位、语言切换、公开统计、作品大图、演示入口和邮箱复制。首次载入时先根据已保存的选择或浏览器语言排版，避免英文版在首屏显示后大幅移动。
- `theme.js`：手动深浅模式切换、系统配色跟随与偏好保存；支持中英文可访问提示，刷新前提前应用主题。优先使用页面交叉淡化，不支持时采用颜色过渡与光晕快照淡化；减少动态效果时直接切换。
- `rolling-counter.js`：两个统计数字共用的逐位纵向滚轮动画，进入页面和手动刷新时从零开始；支持减少动态效果与后台中止。
- `gallery.js`：照片墙的循环滚动、悬停暂停、浮起放大与归位动画，以及点击查看大图和键盘浏览。吸附期间照片随鼠标轻微缓动，离开时同步消除位移再归位。点击时图片和底板从所点位置放大展开；点击留白、关闭或按 Esc 时缩回，按缩略图的裁切、焦点和圆角精确归位，再淡出交接。照片墙在弹窗关闭完成后的两帧保持暂停，避免末尾闪烁。整页黑色半透明遮罩仅淡入淡出。弹窗持续允许动画边缘溢出，避免底板边框触发横纵滚动条；打开时取消滚动槽并补偿页面宽度，保持遮罩覆盖整屏、底下页面不横移。弹窗每次先显示所选照片的缩略图，再替换为解码完成的大图；关闭或换图后旧加载结果失效，大图失败时保留正确的缩略图。
- `styles.css`：紧凑版式、响应式和跟随系统的深浅配色；中文苹方、英文 Times New Roman / Consolas / Arial、链接箭头等符号均随网站打包。项目标题使用内嵌的 Cascadia 花体斜体；个人简介、履历、荣誉与证书正文稍作放大，粉丝数与 GitHub stars 的滚轮数字维持原尺寸。
- `assets/fonts/`：本人提供的苹方字体生成的 WOFF2 子集与 CJK 专用样式，未安装字体的设备也会从同站加载。`coverage.json` 仅供构建时检查缺字，不发布。修改中文文案后，若构建提示缺字，使用 `fonttools[woff]` 运行 `python scripts/prepare-pingfang.py 字体源目录` 重新生成；源目录包含本人提供的 `msyhl.ttc`、`msyh.ttc`、`msyhbd.ttc`，原始字体文件不进入仓库。
- 项目标题的 Cascadia 子集覆盖 ASCII，并保留花体字形；`scripts/prepare-cascadia.py` 可从本人的斜体源文件重新生成，生成后同步 `styles.css` 中带哈希的字体路径。原字体采用 SIL Open Font License，许可文本随网页打包。
- 首页姓名和联系邮箱使用自绘的 WoooLAB Pixel 粗体。16 行像素字形和生成方法见 [字体说明](assets/fonts/SOURCES.md)，文本可以正常选择和复制。
- `pixel-motion.js` 从已加载的字体读取点阵，每 45 毫秒按整格切换一帧。姓名从左到右依次跳起，句点变成像素星。邮箱从 `@` 向两侧跳动，`@` 上方弹出信封。复制成功时动效反向收回，弹出对勾。首次进入视野时各播放一次，鼠标悬停、轻点姓名或用键盘聚焦邮箱可重播。开启减少动态效果或强制颜色时停用。
- `scripts/prepare-latin-fonts.py`：将本机提供的 Times New Roman、Consolas、Arial 各四个字重/字形，以及 Segoe UI Symbol 的所需符号转换为 WOFF2。浏览器按实际使用加载，`latin-coverage.json` 只在构建时检查缺字，不发布；网页不使用 `local()` 字体来源。
- `logo-glow.js`：光晕从 Logo 中心的小点向外扩展，同时从零亮度逐渐达到正常亮度，在 1 秒内停于完整范围。字形周围的近光使用浮点模糊与 16 位精度遮罩，与大光晕合成后统一去色带，避免再叠加浏览器模糊阴影产生色阶。优先使用 WebGL，支持 Canvas 2D 回退，动画结束后停止绘制。光晕始终位于头像和文字下方。
- `adaptive-cursor.js`：鼠标使用 iPad 风格的灰色无描边圆点光标，靠近链接、按钮和照片时缓动贴合轮廓并吸附；吸附期间统一维持下划线、作品预览和照片浮起等悬浮状态，小幅偏移不会反复开关。照片吸附区跟随浮起后的实际大小，查看大图时光标进入弹窗层。吸附区支持直接点击，保留键盘、组合键和拖选操作；触屏及高对比度模式使用原生交互，减少动态效果时直接定位，静止后停止绘制。
- `assets/brand/`：由 WoooLAB 原始素材裁剪制作的网页标识与 favicon；分享卡片 SVG 的文字已转为轮廓，不调用设备字体。
- `assets/projects/` 保存项目展示素材。四张作品图片可点开查看完整构图。AstraView 使用装饰性的光圈插图，素材说明见 [SOURCES.md](assets/projects/SOURCES.md)。两个“在线体验”按钮会切换到相应的 OLED 界面，窄屏会自动滚动到开发板。
- `oled-playground.js` / `oled-playground.css` 在个人资料栏显示 128×64 OLED 电路板。板下的选择器切换 astra UI 和 Lite，板上的短动画提示如何启动、拖动和按键。两个版本运行各自的原生 WebAssembly 和内嵌点阵字体。核心板的尺寸为 36.4×26.3×1.6 mm，玻璃为 35.8×17.1 mm，器件依照实物、BOM 和 Gerber 定位。
- `oled-stage.js` / `oled-model.js` 将双面模型、LED 发光和 OLED 点阵绘入同一 WebGL 画面。待机时板子在玻璃展柜里旋转，点击后出柜、放大并转正，途中通电。astra UI 每次重播原版开屏，Lite 接近正面时开始选择器归位。拖动已开机的板身立即关机，放手后缩小回柜。点击板子区域外或闲置 18 秒也会回柜。屏外、失焦和后台暂停绘制。器件模型来源见 [板子模型说明](simulator/models/README.md)。
- `oled-clock.js` 按实际经过的时间推进原生 UI，astra UI 每秒推进 240 步，Lite 每秒推进 120 步。Lite 每两步等效于原来的一个 60 Hz 缓动步长，保留列表、选择器和沙漏的动画时长。浏览器随屏幕刷新提交最新帧。卡顿后每帧最多补 50 毫秒，暂停或切换引擎时清空积压。
- `oled-grid.js` / `oled-keys.js` 保持板子和屏幕的实物比例，按资料栏空间缩放。短按两颗按钮可切换选项，长按 600 毫秒分别返回和确认。拖动、触屏滚动、失焦和切换引擎会取消未完成的长按。
- `simulator/`：固定上游版本的 UI 与 u8g2 源码、网页适配层及可复现编译脚本。参见其中的 README；`assets/simulator/source.zip` 提供完整对应源码与许可证。常规网页构建使用已编译的 WASM，无需本机 C/C++ 编译器。
- `assets/gallery/`：banner PSD 照片与本人提供的照片，共 26 张；`SOURCES.md` 记录来源。每张包含网页大图和缩略图。
- `assets/profile/`：Bilibili 个人头像与来源记录。
- `assets/data/bilibili.json`：最近一次成功读取的粉丝数与读取时间。
- `assets/data/github.json`：所有公开仓库的 stars 合计、各仓库数据及读取时间。
- `assets/affiliations/`：官方素材制作的黑白透明机构标志；CSS 随系统配色切换深浅。网站品牌和 favicon 保持 WoooLAB。
- `assets/icons/`：GitHub、Bilibili、小红书与邮箱的透明底 SVG 图标及许可证。小红书采用官网的椭圆胶囊外形，搭配 Simple Icons 字标与透明镂空。头像下方与底部联系区均横向排列，深浅模式自动变色；链接保留可访问名称及悬停提示。
- `github-stats.js`：浏览器与定时任务共用的 GitHub 分页统计逻辑。
- `scripts/build.mjs` 将公开网页与允许的媒体文件复制至 `dist/`。构建时把 PCB 网格编码为 JSON，默认载荷经过压缩，备用载荷兼容缺少解压接口的浏览器。原始二进制文件仅用于构建，源码包按需下载。

项目资料、简历原件、品牌源文件和研究目录不进入发布产物，也不加入此仓库。联系方式、身份和项目状态变更时，请同时维护两种语言。

照片墙在宽屏上固定在个人资料右侧，窄屏上排在资料下方。鼠标设备使用两列，触屏使用三列，相邻列反向滚动。缩略图接近可见区域时加载。照片墙右上角的按钮可暂停和继续滚动，系统开启“减少动态效果”时改为手动滚动。宽屏导航中的“照片”直接打开大图，窄屏会先定位到照片墙。大图支持左右滑动、方向键换图和 Esc 关闭。关闭 JavaScript 后仍可直接打开照片。

WebP 副本不放大原图、不带 EXIF 等原始元数据。新增照片时，维护 `index.html` 中连续的 `data-photo-index`、实际尺寸、缩略图路径与缩略图比例。

## GitHub Pages 发布

仓库：[AstraThreshold/AstraThreshold.github.io](https://github.com/AstraThreshold/AstraThreshold.github.io)

1. 将网站源文件推送到 `main` 分支。
2. 在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 检查 **Actions → Deploy GitHub Pages**。每次推送 `main`、手动运行或定时触发工作流，都会读取粉丝数和 GitHub stars、构建并发布 `dist/`。

工作流使用 GitHub 官方 Pages Actions，无需个人访问令牌。构建产物采用白名单，避免把原始简历或设计源文件当作网站文件发布。发布流程参考 [GitHub Pages 官方文档](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

## Bilibili 粉丝数更新

无需服务器、登录凭据或第三方代理。GitHub Actions 在每小时第 7、22、37、52 分钟尝试读取公开粉丝数接口；页面打开时及可见期间每分钟检查同站 JSON，刷新按钮也会检查最新发布的数据。数据保留在 Pages 发布产物中，不会每 15 分钟制造一次 Git 提交。

`scripts/update-bilibili.mjs` 先取回最近发布的数据，再请求 Bilibili。接口失败时保留上次成功结果和原始时间；页面不会把失败当成零粉丝，超过两小时会显示“最近可用”。构建时还会把这份数据写入 HTML，保证禁用 JavaScript 时仍有数字和日期。

这是定时更新，受 GitHub 调度、Bilibili 接口可用性和 CDN 缓存影响，不保证严格每 15 分钟完成。GitHub 公开仓库连续 60 天无活动时可能自动停用定时工作流，可在 Actions 中重新启用，见 [GitHub schedule 文档](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。

本地手动更新：`npm run refresh:stats`，然后 `npm run build`。头像使用当前保存的 Bilibili 图片，不随粉丝数任务替换。

## GitHub stars 更新

总数是 AstraThreshold 名下所有公开仓库收到的 stars 之和，包含 Fork 仓库；不是用户收藏过的仓库数。分页完整读取成功后才替换总数，任何一页失败都不会显示部分合计。

页面打开和点击“刷新”时优先请求 GitHub 公开 API，可见期间约每 5 分钟尝试直接更新。匿名访问遇到限流或网络错误时，使用同站 JSON 和最近一次有效缓存，并将自动重试间隔延长至 15 分钟。同站 JSON 随现有 GitHub Actions 任务约每 15 分钟更新，不需要服务器或个人令牌。任务只在运行时使用 GitHub 自动提供的短期令牌，提高 API 配额；凭据不进入公开文件。

顶部总数和项目列表的 stars 使用同一份数据，展示真实读取时间。Bilibili 粉丝数与 GitHub 总 stars 在进入页面及手动刷新时，均以老虎机式滚轮从零开始逐位滚动、依次停稳；后台检查不重复播放。动画期间收到新数据时会衔接到最新数值，系统开启“减少动态效果”或页面进入后台时直接显示最终值。

WoooLAB 标识和项目作品归原作者所有；各开源项目的许可以其独立仓库为准。
