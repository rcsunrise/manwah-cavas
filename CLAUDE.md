# manwah-cavas

## 运行
- 本地开发服务：端口 3100（launch.json 名称 `manwah-lan`，`PORT=3100`）。**不监听文件变化，改了 server/ 必须重启。**本机 3000 被别的容器（admin-panel）占用，别用。
- 本地部署：Docker 容器 `manwah-cavas`，端口 13100（容器内 3000）；`APT_MIRROR=mirrors.tuna.tsinghua.edu.cn docker compose build` 后 `docker compose up -d`。
- vite.config.ts 的 watch.ignored 已忽略 server/（12-08 起）、*.md、docs/、scripts/、素材文件夹（12-14 起）：改 server/ 不再整页刷新浏览器、不再打断正在跑的生成。改 src/、server.ts、vite.config.ts 仍会热更新或刷新 → **生成进行中别改这些**，否则请求中断且点数照扣。
- 类型检查 `npx tsc --noEmit`；测试 `npx vitest run <文件>`，全量只在提交前跑。
- Windows 下 Python 读写中文：脚本写成文件，用 `python -X utf8` 运行。

## 模板 A 海报（server/services/posterTemplate/，路由 /api/poster-templates）
流程：概念（posterConcept.ts，走 chat/completions：gpt-6-astra 和 gpt-6.1-sol 同时发，先返回可用 JSON 的赢、另一个取消，都失败再试 gpt-6-sol；整次构思限时 4 分钟，从请求到达算起，撞名重试共用这 4 分钟——云端单次请求 300 秒上限，超了浏览器只报 Failed to fetch，12-09 曾因撞名重试重新计时 4 分 44 秒被断）。textModelChain 已删掉网关没开通的 gemini-3-flash-preview，链为 gpt-6.1-sol → gpt-6-sol（智能体的“Gemini 3.6 Flash”选项 upstreamModel 仍指向它，没动）→ 主场景（/template-a/hero，网关生图 gpt-image-2.6-flare-c，**每张 5000 点 = ￥0.5**）→ 细节定位与裁切（detailCrop.ts，视觉模型 box_2d）→ 真实字体排版（templateA.ts + posterFonts.ts，sharp/Pango，Noto Serif/Sans SC）。
- 后台任务：海报路由（/api/poster-templates/*，模板 A/B/C/D 全部）请求带 `X-Poster-Job: 1` 时立刻回 202 + jobId，原处理函数在后台跑，结果存进内存（posterJobs.ts，保留 30 分钟，15 分钟没结果判失败）；前端 src/utils/posterJob.ts 的 postPosterJson 用 GET /jobs/:id?wait=25 长轮询（一直有请求在处理，云端按请求给 CPU 也不会停住），断网自动重连。处理函数只能用 res.status().json() 回结果。任务只在单个进程内存里：服务重启或云端多实例时轮询会 404（前端提示重试）；整套流程仍在浏览器里串，刷新页面会丢掉进行中的这张。
- 画布 2048×1536，主场景占 76.5%，底部三栏细节；标题按 productBox 避让，背景杂时加衬底。
- 细节标题（左图右文的 3/4 格）一排用同一字号：fitDetailTitleSize 取每格一行放得下的字号的最小值（3 格 40→32，4 格 32→24），最小字号仍放不下才换行；4 格以上提示词要 4–5 字标题（detailTitleRule）。
- 茶几：产品节点“搭配茶几”选贵族/绅士/美居时，构思把该系列茶几拼成编号目录图让模型按沙发款式挑（coffeeTableCatalog.ts，concept.tableStyle = `ct-商品编码`），出图把茶几图作为 secondary_product 传入；选“随机”走 coffeeTables.ts 文字款式库。摆放统一用 coffeeTables.ts 的 TABLE_PLACEMENT（正前方、对没打开的座位居中、不超出沙发两端；单椅用 SINGLE_SEAT_TABLE_PLACEMENT 放侧前方）；构思不写茶几位置（CONCEPT_TABLE_PLACEMENT），出图前 stripTableOffset 去掉场景里“偏左/错开/避开/不遮扶手”这类分句——以前模型会把茶几挪到沙发外侧。素材在 assets/coffee-tables，从 08_纯茶几素材 用 `python -X utf8 scripts/import_coffee_tables.py` 重新导入。
- 换茶几（tableSwap.ts）：海报“试试这样调整”的换贵族 / 绅士 / 美居茶几、随机换茶几，或对话里说“茶几换成X系列”，走 edit_image；parseTableSwap 认出后，系列款由视觉模型对着海报从该系列目录挑一款（避开 concept.tableStyle 现款），商品图作 secondary_product 传给改图，随机款从 COFFEE_TABLE_STYLES 换；只换茶几、其他不变，新款写回 templatePoster.concept.tableStyle。智能体每轮遇到换茶几会追加 tableSwapTurnHint，别让它反问要参考图（12-14 潮弧）。
- 单椅判断（不放抱枕、茶几放侧前方）：构思 / DNA 关键词 / 视觉问答任一为是就算。DNA 里出现双人、2+1、组合、模块等多座字眼时，“单人位、单人功能位”不算单椅（MULTI_SEAT_RE，12-09 霞栖、悬衡被误判）。
- 场景方向库 sceneDirections.ts（12-10 扩到 15 个类别：加园林庭院 / 挑高大空间 / 海岸小镇 / 田园 / 热带）：**整个库轮完之前用过的方向不再给**（用户要求不重复出现）：避开整张画布所有产品出过的（前端传 canvasUsed，存在画布里、重启不丢）+ 该用户近期（进程内存）+ 同批并发占住的类别；时刻 SCENE_TIMES、地面与前景 SCENE_STAGINGS、机位 SCENE_FRAMINGS 每次轮换，后两者存进 concept.staging / framing 给出图的 [构图]（旧 id 由 FRAMING_ALIAS 映射）。**机位只换焦段、远近和沙发大小，不换角度**：角度一律跟产品图（PRODUCT_ANGLE_RULE；12-11 以前的“接近正面”机位把 45° 产品图改成了正面）；命名列出最近 12 个名字用过的字让模型换字（overusedNameChars）。只有要求里说了场景（hintNamesScene）或有参考图才不给候选——以前任何要求都会关掉轮换，模型就回到竹林、薰衣草、湖景。namesCollide 防撞名（同字集合算撞）。
- 背景偏向：产品节点（和手机端产品栏）“背景偏向”不限 / 室内建筑 / 户外（node data.scenePreference，/concept 传 scenePreference）。室内 = INDOOR_DIRECTIONS 的 11 个建筑空间方向，其余都算户外；选了就只在这一类里轮换（同样轮完才重复），构思提示词加 SCENE_PREFERENCE_BRIEF，室内不给草地碎石地面。要求里写了场景或有参考图时不管偏向。
- 室内档次（12-15，docs/室内高中低场景构思.md）：背景偏向第二排“室内高 / 室内中 / 室内低”= 贵族 / 绅士 / 美居调性的真实住宅客厅（scenePreference indoor_high / mid / low，第一排“室内建筑”改名“建筑景观”）。方向库 LIVING_DIRECTIONS（每档 7–8 个，不进“不限”的轮换，同样轮完才重复），时刻 / 地面 / 机位按档（LIVING_TIMES / LIVING_STAGINGS / LIVING_FRAMINGS），构思第 4 步和主场景[背景]换成客厅版（livingSceneSteps / livingHeroBlock，原来写死“不能是客厅、不要夜景”），concept.livingTier 记档位。人物动作和人数照旧（最多 1 位），只有年龄、发型、服装、配饰、神态按档（LIVING_TIER_PERSON；前端“加入人物 · 贵族/绅士/美居”按钮用 LIVING_TIER_DRESS，样貌放在提示词最前面）；改图时前端传 templatePoster.concept.livingTier，涉及人物就由 tierPersonRule 自动补这档样貌，用户打字说“加个模特”也生效。节点没选茶几系列时 /concept 默认配同档系列（LIVING_TIER_TABLE_SERIES）。
- 产品图状态识别（productState.ts）：/template-a/hero 出图前用视觉模型（sol → astra）单独看一遍产品图的拍摄角度和打开的部件（脚托、靠背、头枕、扶手翻板 / 杯托 / 储物盖、小桌板），和读图并行，写进提示词的 [产品图拍摄角度] / [产品图里打开的部件]；失败就按原提示词。构思里的 functionOpen 只是布尔值，扶手翻板这类小部件常漏（12-11 黑色电动沙发）。
- 抱枕数量：多座沙发脚托没打开、没有人物 → 一对；功能位打开（concept.functionOpen / 识别出 openSeats）或有人物 → 只放 1 个，放在离打开座位最远的那一端（singlePillowRule + pillowSeatLine），构思里的“一对抱枕”出图前改成“一个”（toSinglePillow）。“加入人物（功能位）”按钮有时被智能体改成整张重做海报，所以主场景也要守这条（12-12 岩序）。茶几位置同理按识别结果写成“第几座正前方”（tableSpotLine）。
- 包装膜英文字样（如 CHEERS）在主场景提示词里逐字母拼出（packagingLetterRule），否则常画成“C EERS”。
- 前端：useCreativeCanvasWorkspace.ts 的 handleGenerateTemplatePoster / handleAddProductNode；按产品节点加锁，多产品可并发。只有主产品节点（img-node-1 / product-image-node-1）带 DNA 和企划，其他产品以图片为准。
- 对话框附件“加为新产品”，一次最多 4 张。
- 文案写法（学同行沙发海报）统一在 sofaCopyStyle.ts：细节标题“特征 + 部位名”、细节正文看得见→体感→生活片刻的整句（三个短分句：3 格 18–26 字、4 格 16–22、5–6 格一行 ≤16）、副标题 8–13 字（标题区一行约 13 字）。模板 A 构思和文案反推都引用它，改写法只改这一个文件。
- 文案 AI 反推：产品节点“填写文案”的标题框写特点 → 点「AI 反推」（细节格是 ✦），POST /api/poster-templates/copy-from-image（copyFromImage.ts，模型同智能体默认 gpt-6-astra，失败换 sol；不出图不扣点）。主文案 → 标题 + 正文（副标题\n灵感），细节格有实拍看实拍，否则看产品图。特点存在 aiHints，标题仍等于上次 aiTitle 时再点会沿用原特点重写。

## 单椅双场景功能海报（模板 D，server/services/posterTemplate/singleChairPoster.ts，路由 /api/poster-templates/template-d/*）
- 触发：仍走 /concept。明确入口：产品节点（和手机端产品栏）“单椅功能海报”区放第二张整图（data.secondImage）→ 点「单椅功能海报」；对话快捷按钮“单椅功能海报”；智能体 template_poster 带 singleChair:true（可带 secondImageUrl）。这几条都传 forceDual，服务端固定走 dual、按单椅处理，没写要求时 dualDefaultHint 补人物和功能；第二张整图优先 secondImageUrl → 节点 secondImage → 让模型从对话附图里认，认不出就停在构思（不出图不扣点）。普通 4/3 按钮不带第二张整图；只有对话附图时仍由模型自动判断 layout='dual'，applyDualLayout 校验不成立就退回模板 A。
- 出 2 张图（共 10000 点 = ￥1）：shot=main 竖幅 2:3 主场景（无人物），shot=second 横幅 4:3（第二张整图 + 主场景做场景参考，人物在这张）。compose 不出图。
- 版式 2048×1536：左 976px 主场景 + 居中标题 + 按摩透视窗/热浪/律动符号与图标徽章；右侧面板色取自椅子颜色压深，放靠背大圆 + 按摩机芯示意小圆、第二张画面（右侧大弧框）、扶手侧袋圆、功能清单、座面圆。
- 前端：handleGenerateTemplatePoster 里 concept.layout==='dual' 分支，节点 id `template-poster-d-*`，templatePoster.template === 'D'；对话附图上限放宽到 6 张。换细节格（swap-details）、成片只支持模板 A。

## 面料色卡海报（模板 C，server/services/posterTemplate/textilePoster.ts + textileConcept.ts，路由 /api/poster-templates/textile/*）
- 和“沙发面料海报”（fabric*，模板 B）不是一回事：这个是纯面料——本地面料文件夹里选一款做主色，同文件夹自动配色，大面料特写 + 名称说明 + 色卡 + 氛围图拼块。
- 三种版式 slant 斜切 / hex 六边形 / circle 圆形，坐标全在 TEXTILE_LAYOUTS；画布 2000×1414。底色 deriveBackground 取自主面料，文字是真实字体。
- 版式描述统一成 TextileLayoutSpec（textileLayouts.ts）：主面料形状、线条装饰、面板、文字、氛围图拼法、色卡槽位、底色倾向。参考图三种是固定 spec（输出与重构前逐像素一致）；另有 9 种生成骨架（editorial / immersive / central / cinematic / organic / scrapbook / bento / gallery / index），style + seed 决定镜像、形状、底色、装饰，同一 seed 可复现，存在 templatePoster.layoutStyle / layoutSeed。新增骨架后跑 server/__tests__/textileLayouts.test.ts（40 个种子 × 色卡 1/3/6 块：出界、互相压住、压住主面料都会报）；前端名单 src/utils/textileLayoutStyles.ts 要和服务端一致（有测试）。
- 随机排版：海报“再次生成”菜单里“随机排版 / 随机排版 ×3”（textile_edit 的 textileLayoutRandom），从本画布最近没用过的骨架里挑；对话里点名风格用 textileLayoutStyle。只重新排版、不扣点。生成骨架里底色和主面料明度太近会自动推开（参考图三种不动）。
- analyzeFabric 自动避开面料样卡照片上的白色标签纸，取与标签同色的干净区域；标签型号由视觉模型在 /textile/concept 里读出。
- compose 不出图不扣点；生成时氛围图默认 AI 出 3 张（textileMoods 不填=3，每张 5000 点 = ￥0.5，确认卡片写明），textileMoods=0 改用面料特写，textileMoodUrls 用用户发的图。
- 氛围拼贴（moodCollage）：compose 前用视觉模型定位每张图里的人物，有人物的做底图、裁切保住人物、小图避开人物；避不开就改成并排拼贴。大图/色卡按纹理尺度取图（textureFill），颗粒与参考图一致。
- 脚本里直接调这些服务要 `npx tsx --env-file=.env`，否则视觉模型没凭据会静默回退。
- 前端：useCreativeCanvasWorkspace.ts 的 handleGenerateTextilePoster / handleEditTextilePoster（动作 textile_poster / textile_edit）；素材卡“设为主色 · 面料海报”按钮；配色挑选 src/utils/textilePalette.ts。节点 id `template-poster-c-*`，templatePoster.template === 'C'，已存面料原图 URL，改版式/文字/底色只重新排版。
- 副面料：素材面板/全部大图里点“+ 副面料”勾 1–6 块（LocalAssetBridgePanel），再点某张“设为主色”→ textileSwatches=勾选的路径。此时主面料只做右侧大图（不拿同色照片顶替），色卡就是副面料、按选的顺序（compose mainInSwatches=false，存在 templatePoster.mainInSwatches）；不勾就自动配色（主面料 + 5 块，按明度排）。先点“设为主色”再勾也行：勾选通过 textile:secondary-change 同步进待确认卡片（params.textileFromPanel）。自动配色时同色照片要颜色差 ≤8 且纹理强度相当（sameFabricForHero）才顶替大图。
- 对话里让“再做一张”时智能体看不到面板：面板勾选存在 textilePalette 的 setPanelSecondaries，画布摘要列出已勾的副面料，智能体出 textile_poster 卡片没带 textileSwatches 就按面板勾选补上；待确认卡片随勾选同步。
- 对话里含“面料/色卡/配色/模板海报”的“做一张……海报”不再被 isPosterLayoutIntent 拦截。

## 摄影画册工作台（space-studio，/poster-studio/new?mode=space）
- 镜头出图 POST /api/space/shoot/render-candidates（基础机位和人物入座都是它）走后台任务：和海报同一套 posterJobs.ts，前端 postPosterJson(jobsBase '/api/space/shoot/jobs')，前端最多等 16 分钟（RENDER_JOB_TIMEOUT_SEC）。以前同步等，3-c 一张图常超 5 分钟被取消（12-16 A06）。“打断”只停止等待，后台照跑照扣点。
- 工程里的 base64 大图由 inlineImageUploader.ts 上传一次换成地址（键名同服务端 externalizeSnapshotImages）；保存工程、出图请求都只传地址。以前每次自动保存都整份上传，云端 413。
- Gemini 3 Pro 发给网关的名字是 gemini-3-pro-image-preview；不带 -preview 的没有渠道。
- 模型只留三个（SPACE_SELECTABLE_MODELS，12-17 新换景设定下对比 14 个模型后定）：默认 Nano Banana 3-c（取景、家具最贴实拍）、Nano Banana 2.1、GPT 2.6 Flare（材质最像母版但整张重画，家具轻微偏移）。其余模型网关没渠道、只收公开 URL、回传卡 300 秒或会拉远构图。已存的模型选择按 space_studio_model_default_version 重置一次，不在名单里的回到默认（normalizeSpaceModelChoice）。Gemini 系列慢在天token 回传整张图（同样 2.8MB 实测 19 秒 / 203 秒 / 300 秒没传完），GPT 只回地址。实测脚本 scripts/render-timing-bench.ts；每张图分段耗时打在服务端日志“用时 …”，生成记录悬停也能看。
- 自动轮换只在面板“多模型故障自动轮换”明确打开时生效（服务端 autoModelFallback === true，默认关）；以前人物版漏传开关被当成开启。轮换顺序 GPT 2.6 Flare → Nano Banana 3-c → Nano Banana 2.1（主模型跳过）。天token 的 3-c 通道 61 秒内没开始回图就断开（UND_ERR_SOCKET），不是我们的超时。
- 人物编排请求里的大 data URL 前端先缩到 1600px JPEG（云端 413）；本机存图 Supabase 备份在后台传，云端仍同步等备份。
- 换景镜头（A01+）窗口2 = 母版 6 块材质局部特写（buildMaterialCloseupBoard），提示词锁景别与家具大小、按窗口1 已有的面一对一换材质（12-17）。以前给整面背景墙拼图 + “沿用墙板造型、壁柱与壁灯”，近景/竖幅会拉远缩小家具、塞进整面墙和置物架、凭空加壁灯（A04/A05/A06/A08）。特写裁切比例假设母版背景墙居中、左窗右护墙板。本机 4K 收图常卡 300 秒，测试用 2K。
- 换景产品校色（spaceProductColorLock.ts，12-18）：换景模型会按新背景给家具调色（A01–A09 实测红色少约 2、偏黄约 1.5、略暗；提示词写“颜色与窗口1一致”没用）。出图去雾后用实拍图对齐，结构没变且颜色接近的区域当产品区，按 Lab 均值/标准差校回原图，只改产品区、背景不动；画幅和实拍图不同就跳过（日志“产品校色跳过”）。
- 实拍图画幅：上传镜头实拍 / 镜头素材时画幅跟随照片（最接近的标准比例，记 aspectRatioUserSet）；老工程没跟随的，换景出图前补测照片尺寸。以前按模板推荐比例（A08 固定 3:4），3:2 原图出 4:3 家具缩小一成、横图被出成竖图。

## 本地素材文件夹（本机调试兜底）
- 浏览器 showDirectoryPicker 在内嵌浏览器/受保护目录（桌面、文档、下载、用户目录、盘符根）会 AbortError，云端 Chrome 正常。
- 本机调试用素材面板里的“输入路径读取”：server/routes/localFolderRoutes.ts（/api/local-folder/*）让服务端按路径读；只在非生产环境 + 回环地址启用，云端部署永远 404。改了这个路由要重启服务。

## 调整画面（edit_image，imageTextEditService.editImageByInstruction）
- 指令涉及人物（involvesPerson）时自动追加 PERSON_EDIT_RULES：人物身边不放抱枕、全沙发最多 1 个；坐单个座位正中不压拼缝；不多出手脚。
- 出图后人物复核：看手（先框人物裁切放大，sol + astra 任一判多余就算）、抱枕、拼缝三项，再加一项原图对比（沙发座位/扶手箱/脚托是否被改、是否坐在功能位）并行；不合格时由前端 handleEditImage 带 fixIssues 另发一次请求重出（多扣 5000 点；同一请求里重出必超 300 秒，12-06 实测），问题没变少就用第一版，结果写在任务卡片和对话里；仍不合格时节点标题和 screenTitle（卡片上显示的是它）加“（复核未通过：…）”。
- 要求里提到功能位/脚托时，出图前先用视觉模型定位原图里脚托伸出的是从左数第几座（locateOpenSeat），写进提示词；只说“打开的功能位”时模型会坐错座位、另开脚托、凭空加扶手箱（12-07 雪序）。
- 4/3 海报“调整画面”只改无字主场景（sceneEditHero → /instruction 带 sceneOnly），改完 POST /template-a/rehero 用原标题文案真实字体重新排版、底部细节栏整条从原海报贴回（不出图不扣点），文字不再被改图模型重画走样（12-14 潮憩）。条件：主场景和海报对得上（templatePoster.heroFor === imageUrl；老海报只认没改过的原图），要求不涉及细节栏 / 文字；否则走整图修改。新海报存 templatePoster.productBox，重排时标题照原样避让，没存就重新框。
- 4/3 海报整图修改时底部细节栏原样贴回（bottomStripToKeep / keepBottomStrip），要求里提到细节格、底部、小图时才放开。
- 换细节格（swap-details）只改文案时，没换实拍的格子按 detailImageRects 从现有海报原样取回，不从主场景重裁。
- 改字前先按原文定位海报（src/utils/posterTextLocate.ts）：细节格文字自动改走 template_details；找不到就请用户 @，不默认改最新一张。画布摘要列全画布海报（不只当前对话）。整图问手几乎必漏，别改回去。

## 对话发送与重试（agentConversationRoutes.ts）
- 发消息前 validateContextSnapshot 会读库核对 DNA / 素材版本属于本画布：读库出错时放行（以前当成不属于直接拒收，消息不入库，同时改图时常见），确实不属于才拒收并打日志“拒收消息”。
- 重试：服务端跳过排在失败回复后面的海报 / 改图完成通知（assistant 且没有 parent_message_id）；前端只在最后一张、后面没有用户消息的失败卡片上显示“重试”，服务端没有可重试记录时把原话重新发一次。

## 画布删除撤销（src/utils/canvasUndo.ts）
- 删除走 deleteSelectedNodes / deleteNodeById → removeNodesWithUndo 记下被删节点和连线；Ctrl+Z 放回（之后新出的节点保留，不回滚别的改动），Ctrl+Shift+Z / Ctrl+Y 重做，最多 30 步，只在当前页面内存里（刷新就没了，找回旧内容仍靠“保存版本”）。删除后底部提示条 8 秒内可点撤销。ReactFlow 自带的 Backspace 删除已关（deleteKeyCode={null}），以前它会绕过锁定分组直接删。

## 已知问题
- Supabase 网络常 ECONNRESET，上传/读取会卡，重试即可。
- 对话里说“做一张……海报”会被 isPosterLayoutIntent 关键词拦截，回复写死的“2650 本地素材”提示；要用“模板 A 海报”按钮或节点上的“模板海报”。
- 同一批不同产品可能撞同一场景方向（尚未做批内互斥）。
- 生成卡片的操作按钮偶尔被挤成竖排文字（未处理）。

## 规矩
- 不代填密码，登录由用户本人完成。
- 不删除/清空画布，要从零跑就新建空画布。
- 不推送、不合并 main，除非用户明确要求。
- 省额度：能读文字就不截图，看海报先缩小，大文件先 Grep 再按行读。
