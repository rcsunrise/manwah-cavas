/**
 * 海报场景方向库：开阔、有大场景感的海报背景。
 * 不指定方向时，模型几乎每次都回到“极简客厅 + 落地窗 + 远山”；早期只有 10 个方向，且多半是
 * “弧形建筑 / 海边 / 星际”，同一款产品连出几张看起来都一个样。
 * 现在按类别（family）分组，每次给模型 3 个最近没用过的类别里的候选，由模型按产品卖点挑最贴切的一个。
 */
export type SceneFamily =
  | 'architecture'
  | 'urban'
  | 'cosmic'
  | 'water'
  | 'desert'
  | 'mountain'
  | 'snow'
  | 'forest'
  | 'flower'
  | 'surreal'
  | 'garden'
  | 'grand_interior'
  | 'coastal'
  | 'rural'
  | 'tropical'
  // 室内高 / 中 / 低：贵族 / 绅士 / 美居的真实住宅客厅（LIVING_DIRECTIONS，不进“不限”的轮换）
  | 'living_high'
  | 'living_mid'
  | 'living_low';

export interface SceneDirection {
  id: string;
  label: string;
  family: SceneFamily;
  /** 给模型的方向说明：空间类型、远景、光线、能呼应命名的道具 */
  brief: string;
}

export const SCENE_DIRECTIONS: SceneDirection[] = [
  // ── 建筑 ──
  {
    id: 'future_arch',
    label: '未来弧形建筑',
    family: 'architecture',
    brief: '未来感建筑空间：大尺度弧形或螺旋结构、金属与石材饰面、天井或环形天窗透出蓝天白云，配金属弧形茶几与抽象雕塑（参考：银弧）。'
  },
  {
    id: 'art_gallery',
    label: '当代美术馆',
    family: 'architecture',
    brief: '当代建筑美术馆：清水混凝土或白色巨型体块，挑高十几米，顶部大天窗光柱洒下，尽头开向室外庭院或远山，旁边有大幅抽象雕塑，安静克制。'
  },
  {
    id: 'warm_arcade',
    label: '暖光拱廊',
    family: 'architecture',
    brief: '地中海或南欧风超长拱廊：连续拱窗外是湖景与山林，阳光斜照形成拱形光影，暖米色墙面，配石材圆几与陶罐植物（参考：煦岸）。'
  },
  {
    id: 'valley_window',
    label: '山谷落地窗',
    family: 'architecture',
    brief: '通高十米的大平层：整面落地玻璃外是山谷、湖面或日落远山，室内温润石材与木作（参考：栖谷）。这是最常见的方向，换别的方向更有辨识度。'
  },
  {
    id: 'glass_pavilion',
    label: '林间玻璃亭',
    family: 'architecture',
    brief: '极简钢构玻璃亭立在旷野或林间空地中央，四面无墙全透明，外面是一望无际的草原或树林，晨光穿透，地面是清水混凝土平台。'
  },
  // ── 城市 ──
  {
    id: 'night_city',
    label: '夜景城市',
    family: 'urban',
    brief: '摩天楼高层：整面玻璃外是城市天际线与江面灯火，室内环形灯带，冷暖对比，配金属或玻璃茶几（参考：弧光）。'
  },
  {
    id: 'rooftop_sky',
    label: '云端天台',
    family: 'urban',
    brief: '超高层开放式天台：无遮挡的 360° 城市全景与晚霞云层，玻璃护栏，风吹动纱帘，远处摩天楼尖顶没入云中，黄昏金粉色天光。'
  },
  // ── 星空 ──
  {
    id: 'cosmic',
    label: '星际窗景',
    family: 'cosmic',
    brief: '星际或月面基地：全景弧形舷窗外是月面山脉、星空与远处地球，室内深色石材与暖色灯光，配石材圆几与球形摆件（参考：月弧）。'
  },
  {
    id: 'aurora_tundra',
    label: '极光苔原',
    family: 'cosmic',
    brief: '北极圈苔原或冰岛熔岩原上的木平台，头顶是铺满天空的绿紫色极光与星河，远处雪山轮廓，地面有暖色篝火或灯笼光，冷暖强对比。'
  },
  {
    id: 'desert_stargaze',
    label: '沙漠观星',
    family: 'cosmic',
    brief: '沙漠营地夜晚：沙发放在沙丘之间的平台上，头顶是清晰的银河拱桥，远处沙丘剪影，脚边暖色地灯，适合表现躺姿与放松。'
  },
  // ── 水域 ──
  {
    id: 'seaside_platform',
    label: '海边弧形平台',
    family: 'water',
    brief: '海边弧形观景平台：落日海面、纱帘被海风吹起，蓝灰与暖金色调，配石材茶几与金属落地灯（参考：暮蓝）。'
  },
  {
    id: 'lakeside_terrace',
    label: '湖畔露台',
    family: 'water',
    brief: '山崖湖畔石材露台：背后是开阔湖面、远山与晨雾或暮色，旁边有低矮植物（参考：湖岚）。'
  },
  {
    id: 'salt_mirror',
    label: '天空之镜',
    family: 'water',
    brief: '盐湖“天空之镜”：浅水完美倒映整片天空与云朵，地平线无限延伸，沙发仿佛悬浮在天地之间，清晨或黄昏的柔和天光。'
  },
  {
    id: 'cliff_infinity_pool',
    label: '崖顶无边泳池',
    family: 'water',
    brief: '悬崖度假别墅平台：无边泳池的水面与远处海平线连成一线，石灰岩地面，白色遮阳帆，正午或午后的高亮天光，度假感。'
  },
  {
    id: 'waterfall_gorge',
    label: '峡谷瀑布',
    family: 'water',
    brief: '峡谷中的观景平台：对面是从高崖倾泻而下的巨型瀑布与水雾，彩虹横跨，苔藓岩壁，清新冷调与阳光穿透水雾。'
  },
  // ── 沙漠 ──
  {
    id: 'white_dunes',
    label: '白色沙丘',
    family: 'desert',
    brief: '连绵的白色或浅金沙丘：风吹出的流线纹理一路延伸到地平线，正午硬光或黄昏长影，极简、纯净，适合浅色产品。'
  },
  {
    id: 'red_canyon',
    label: '红岩峡谷',
    family: 'desert',
    brief: '红色砂岩峡谷或羚羊谷式的流线岩壁：巨大的层层岩纹，顶部一束光柱洒下，橙红与暖棕，适合焦糖、棕色与真皮质感。'
  },
  // ── 山野 ──
  {
    id: 'meadow_outdoor',
    label: '山野草地',
    family: 'mountain',
    brief: '开阔草地或艺术露台：远处湖泊与连绵山峦，自然天光（参考：云野舒境）。'
  },
  {
    id: 'cloud_peak',
    label: '云海之巅',
    family: 'mountain',
    brief: '高山之巅的岩石平台：脚下是翻涌的云海，远处一座座山尖刺出云层，日出金光从侧面照来，壮阔、静谧。'
  },
  {
    id: 'terraced_hills',
    label: '层叠梯田',
    family: 'mountain',
    brief: '层层叠叠的梯田或茶山：曲线一层层铺到远方山谷，晨雾在山腰流动，绿色与金色交错，节奏感与分段靠背呼应。'
  },
  // ── 冰雪 ──
  {
    id: 'glacier_lake',
    label: '冰川湖',
    family: 'snow',
    brief: '冰川湖畔：湖面漂着蓝白色浮冰，背后是巨大的冰川断面与雪峰，空气清冽，冷蓝与纯白，适合白色、灰色产品。'
  },
  {
    id: 'snowfield_lodge',
    label: '雪原木屋平台',
    family: 'snow',
    brief: '雪原上的木屋大平台：一望无际的雪野与雪松林，远处雪山，傍晚的暖色室内光从身后透出，冷暖对比，温暖包裹感。'
  },
  // ── 森林 ──
  {
    id: 'misty_pine',
    label: '雾中松林',
    family: 'forest',
    brief: '高大的松林或红杉林间空地：晨雾弥漫，光柱从树冠间斜射而下，林下苔藓与蕨类，深绿与暖光，安静而有纵深。'
  },
  {
    id: 'autumn_birch',
    label: '秋日白桦林',
    family: 'forest',
    brief: '金黄的秋日白桦林或枫林山谷：落叶铺满地面，林间小路延伸向远方，下午低角度暖光，金黄与橙红，温暖丰收感。'
  },
  {
    id: 'bamboo_grove',
    label: '竹海禅境',
    family: 'forest',
    brief: '无边竹海中的石材平台：高耸的竹林一层层延伸，绿色光线透过竹叶洒下，旁边一池静水倒映竹影，东方禅意。'
  },
  // ── 花田 ──
  {
    id: 'lavender_field',
    label: '薰衣草花海',
    family: 'flower',
    brief: '普罗旺斯式薰衣草花海：紫色花垄一行行延伸到地平线，远处石头农舍与橄榄树，黄昏暖金色侧光，浪漫柔和。'
  },
  {
    id: 'blossom_valley',
    label: '樱花山谷',
    family: 'flower',
    brief: '春日樱花或杏花山谷：粉白花树开满山坡，花瓣在风中飘落，远处雪山与蓝天，柔和明亮的春光，轻盈。'
  },
  // ── 超现实 ──
  {
    id: 'surreal_dream',
    label: '超现实梦境',
    family: 'surreal',
    brief: '超现实梦境空间：流动的白纱或拱形雕塑结构悬在水面与云海之上，浅色石材平台，光线柔和明亮（参考：昼梦）。'
  },
  {
    id: 'floating_isles',
    label: '悬浮岛屿',
    family: 'surreal',
    brief: '漂浮在云海中的巨大岩石岛屿：岛上有草地与瀑布垂落进云层，沙发在其中一座岛的平台上，远处还有更多悬浮岛，奇幻但光影真实。'
  },
  // ── 园林庭院（12-10 加：以前全是“户外石台 + 远景”，同一款连出几张像一个地方） ──
  {
    id: 'jiangnan_garden',
    label: '江南园林',
    family: 'garden',
    brief: '江南私家园林的临水敞轩：白墙黛瓦、月洞门、太湖石与曲桥，荷塘里锦鲤与倒影，沙发放在木地板敞轩里朝向池塘，上午柔和天光，雅致东方。'
  },
  {
    id: 'zen_dry_garden',
    label: '枯山水庭院',
    family: 'garden',
    brief: '日式枯山水庭院边的深檐木回廊：白砂耙出同心波纹、苔藓与置石、一棵红枫，回廊外远处是层叠山林，干净克制，适合简洁线条的产品。'
  },
  {
    id: 'riad_courtyard',
    label: '摩洛哥庭院',
    family: 'garden',
    brief: '摩洛哥 Riad 中庭：彩色几何瓷砖地面、连续尖拱回廊、中央方形水池与橘子树，头顶是一方湛蓝天空，阳光把拱形影子投在墙上，暖橙与孔雀蓝。'
  },
  {
    id: 'english_garden',
    label: '英式花园草坪',
    family: 'garden',
    brief: '英式庄园花园：修剪整齐的大草坪、玫瑰花拱门与花境，远处是石砌庄园和高大的橡树，沙发放在草坪上的浅色地毯上，午后明亮天光，优雅闲适。'
  },
  // ── 挑高大空间（必须透出天空或户外，不是普通客厅） ──
  {
    id: 'glass_conservatory',
    label: '玻璃温室花房',
    family: 'grand_interior',
    brief: '维多利亚式铸铁玻璃温室：拱形玻璃穹顶透下大片阳光，高大的棕榈、蕨类与垂吊植物环绕，马赛克地砖，空气里有微微的水汽光晕，绿意盎然。'
  },
  {
    id: 'library_atrium',
    label: '书墙中庭',
    family: 'grand_interior',
    brief: '多层环形书墙围合的挑高中庭：木质书架层层向上，顶部玻璃穹顶洒下天光，尽头整面落地窗外是庭院与树林，暖木色与米白，安静有书卷气。'
  },
  {
    id: 'hotel_atrium',
    label: '度假酒店中庭',
    family: 'grand_interior',
    brief: '热带度假酒店的开放式大堂：二十米高的木结构坡屋顶、四面敞开，外面是无边泳池和海面，石材地面与藤编灯，海风与明亮天光，度假松弛感。'
  },
  {
    id: 'modernist_villa',
    label: '现代主义别墅',
    family: 'architecture',
    brief: '中世纪现代主义别墅：低矮的白色平屋顶悬挑、整面推拉玻璃全部打开，室内外地面连成一片，外面是蓝色泳池、仙人掌与远处的荒漠山，加州正午阳光。'
  },
  // ── 海岸小镇 ──
  {
    id: 'aegean_island',
    label: '爱琴海白房子',
    family: 'coastal',
    brief: '希腊海岛悬崖上的白色露台：层叠的白房子与蓝色圆顶教堂，下方是深蓝的爱琴海，白墙、蓝门与九重葛花，强烈的地中海阳光，蓝白分明。'
  },
  {
    id: 'riviera_harbor',
    label: '地中海港湾',
    family: 'coastal',
    brief: '地中海彩色小镇港湾的临水露台：山坡上层叠的粉黄橙色房屋，港湾里停着小帆船，石板地面与条纹遮阳伞，午后暖光，热闹又惬意。'
  },
  {
    id: 'black_sand_coast',
    label: '玄武岩海岸',
    family: 'coastal',
    brief: '冰岛式黑沙滩海岸：巨大的六角玄武岩柱峭壁、白色浪花拍打黑沙，远处海蚀柱立在海中，阴天透亮的柔光，黑白灰的高级冷调，适合浅色产品形成强对比。'
  },
  // ── 田园 ──
  {
    id: 'tuscany_hills',
    label: '托斯卡纳丘陵',
    family: 'rural',
    brief: '托斯卡纳起伏的丘陵：一排排柏树沿小路蜿蜒、金色麦田与绿色草坡交错，山顶有石砌农庄，午后低角度暖阳拉出长影，温暖丰饶。'
  },
  {
    id: 'vineyard_terrace',
    label: '葡萄园酒庄',
    family: 'rural',
    brief: '酒庄露台俯瞰葡萄园：整齐的葡萄藤一垄垄铺满山坡，远处是石头酒庄与橡木桶，秋天金黄与酒红的叶色，傍晚前的暖光，醇厚、有质感。'
  },
  {
    id: 'sunflower_field',
    label: '向日葵花田',
    family: 'flower',
    brief: '一望无际的向日葵花田：金黄花盘朝着阳光一直铺到地平线，蓝天大朵积云，沙发放在田间的木平台上，正午明亮通透，热烈、有活力。'
  },
  {
    id: 'tulip_windmill',
    label: '郁金香风车',
    family: 'flower',
    brief: '荷兰郁金香花田：红黄粉白一条条色带延伸向远方，远处是传统风车与运河，春日清透的蓝天和柔和侧光，色彩明快。'
  },
  // ── 热带 ──
  {
    id: 'tropical_lagoon',
    label: '热带泻湖',
    family: 'tropical',
    brief: '马尔代夫式热带泻湖：沙发放在水上木栈道尽头的平台上，四周是透明的碧绿浅海与白沙，椰子树斜伸向海面，正午高亮的阳光与水面波光。'
  },
  {
    id: 'rainforest_canopy',
    label: '雨林树屋平台',
    family: 'tropical',
    brief: '热带雨林里的高架木平台：巨大的树木、藤蔓与芭蕉叶环绕，远处山谷里雾气升腾、细瀑垂落，光束穿过树冠，浓郁的绿与湿润的光感。'
  },
  {
    id: 'karst_river',
    label: '喀斯特山水',
    family: 'mountain',
    brief: '桂林式喀斯特山水：一座座青色石峰立在蜿蜒的江面两岸，江上有竹筏，岸边凤尾竹，晨雾在峰间流动，水墨般的东方山水，清新透亮。'
  }
];

/** 默认轮换时尽量少用的方向（太常见、模型自己就会往这里跑） */
const COMMON_DIRECTIONS = new Set(['valley_window']);

/**
 * 夜景 / 星空这类暗调方向：画面偏暗，沙发看不清，用户反馈要整体明亮。
 * 保留在库里（旧海报的记录还能查到名称），但不再参与自动轮换；用户自己要夜景时按用户要求来。
 */
export const DARK_DIRECTIONS = new Set(['night_city', 'cosmic', 'aurora_tundra', 'desert_stargaze']);
const ROTATION = SCENE_DIRECTIONS.filter(d => !DARK_DIRECTIONS.has(d.id));

/**
 * 背景偏向（产品节点“背景偏向”）：indoor = 沙发在建筑空间里（透过大窗、拱廊、天井看远景），outdoor = 户外自然与街景。
 * 不选就两类都轮换。
 */
export type ScenePreference = 'indoor' | 'outdoor' | LivingTier;

/**
 * 室内档次（12-15）：室内高 = 贵族、室内中 = 绅士、室内低 = 美居的品牌调性。
 * 都是真实住宅客厅，不是美术馆、酒店、展厅（依据 docs/室内高中低场景构思.md：三系列空间定位手册、贵族空间资产 Prompt System、
 * 绅士品牌调性表、美居产品包与画册）。选了某档只在这档里轮换，整档轮完才重复。
 */
export type LivingTier = 'indoor_high' | 'indoor_mid' | 'indoor_low';

export const LIVING_TIERS: LivingTier[] = ['indoor_high', 'indoor_mid', 'indoor_low'];

export function isLivingTier(v: unknown): v is LivingTier {
  return v === 'indoor_high' || v === 'indoor_mid' || v === 'indoor_low';
}

const TIER_FAMILY: Record<LivingTier, SceneFamily> = { indoor_high: 'living_high', indoor_mid: 'living_mid', indoor_low: 'living_low' };

/** 每档默认搭配的茶几系列（产品节点手动选了茶几系列时以节点为准） */
export const LIVING_TIER_TABLE_SERIES: Record<LivingTier, 'noble' | 'gentleman' | 'meiju'> = {
  indoor_high: 'noble',
  indoor_mid: 'gentleman',
  indoor_low: 'meiju'
};

export const LIVING_DIRECTIONS: SceneDirection[] = [
  // ── 室内高 · 贵族：宽、稳、贵 ──
  { id: 'noble_river_flat', label: '江景大平层 · 国际静奢', family: 'living_high', brief: '江景大平层的超大横厅：整面落地窗外是开阔江景与城市远景，暖灰大板石材背景墙与胡桃木饰面拼接，哑光金属细节，大尺寸浅色羊毛地毯，克制高级的真实豪宅住宅。' },
  { id: 'noble_hill_hall', label: '山景横厅 · 现代美式', family: 'living_high', brief: '宽敞的山景横厅：一侧是整面落地窗，窗外山林绿意与远山，米色落地纱帘加驼色厚帘，背景墙是竖向浅木饰面格栅，浅灰木地板配大块浅灰地毯，角落一株大型橄榄树。' },
  { id: 'noble_villa_double', label: '别墅挑空客厅 · 深色木饰面', family: 'living_high', brief: '别墅双层挑空客厅：深色木饰面通高墙面与灰色岩板墙拼接，嵌入式暖光灯槽，高窗外是庭院树影与傍晚天光，室内暖色灯光层次分明，深色地面配浅色大地毯。' },
  { id: 'noble_collector', label: '都会收藏家客厅', family: 'living_high', brief: '收藏家气质的宽厅：背景墙挂一幅大尺度经典艺术挂画，边柜上有马主题铜雕与复古车模，黑胶唱机，木饰面与石材墙面，暖色侧光照出皮面光泽；陈设少而精。' },
  { id: 'noble_lake_retreat', label: '湖居度假私宅', family: 'living_high', brief: '湖畔私宅客厅：通高落地窗外是平静湖面与远山倒影，浅木与米色石材，大尺寸羊毛地毯，室内明亮的自然光，安静松弛的高端度假住宅感。' },
  { id: 'noble_manor', label: '现代庄园客厅', family: 'living_high', brief: '现代庄园客厅：石材壁炉墙，大地色厚重织物窗帘，窗外是修剪整齐的庄园草坪与树林，深棕与暖米为主色，皮质托盘与水晶酒具点缀，稳重私享。' },
  { id: 'noble_oriental', label: '温润东方融合宅', family: 'living_high', brief: '温润东方融合的宽厅：浅木饰面与米色艺术涂料墙，大窗外庭院竹影，茶几上一套茶具与一盆东方花艺，留白克制、不堆砌，暖色侧光。' },
  { id: 'noble_salon', label: '高端社交会客宅', family: 'living_high', brief: '用于待客的正式会客宽厅：大板石材背景墙，两侧落地窗透进白天的光，茶几上水晶酒具与托盘，大尺寸地毯撑住沙发体量，体面雅致、有仪式感但不像酒店大堂。' },
  // ── 室内中 · 绅士：矜贵 卓越 智性 从容，都市天际线 ──
  { id: 'gent_skyline_dusk', label: '高层天际线客厅 · 黄昏', family: 'living_mid', brief: '高层大平层客厅：整面落地窗外是黄昏的城市天际线，大理石地面，灯带吊顶的暖光与窗外天光交织，米白与暖灰主调，一件金属不规则雕塑点缀。' },
  { id: 'gent_fireplace', label: '壁炉大平层', family: 'living_mid', brief: '都市大平层客厅：深色石材壁炉墙，炉火微亮，侧面落地窗外是城市公园与远处高楼，大理石地面配几何图案地毯，精致利落。' },
  { id: 'gent_duplex_night', label: '挑高复式 · 夜景', family: 'living_mid', brief: '挑高复式客厅：双层通高落地窗外是城市夜景灯火，玻璃与金属楼梯，嵌入式灯带勾出空间线条，室内暖光把沙发照亮，高端生活剧场感。' },
  { id: 'gent_library', label: '书房会客厅', family: 'living_mid', brief: '客厅与书房相连：一整面嵌入式深色木书柜与阅读灯，金属摆件与飞机模型，落地窗外城市楼群，柔和窗光，理性有智性。' },
  { id: 'gent_blue_salon', label: '蓝调会客厅', family: 'living_mid', brief: '深海蓝调的会客厅：深海蓝天鹅绒落地窗帘，蓝金几何图案地毯，大理石墙面与金属细节，窗外城市天际线，矜贵沉稳。' },
  { id: 'gent_bar_corner', label: '酒吧角客厅', family: 'living_mid', brief: '带吧台角的都市客厅：一侧大理石吧台与水晶酒具陈列，嵌入式柜体，落地窗外城市景观，灯带暖光，精致生活方式。' },
  { id: 'gent_day_urban', label: '白天都会客厅', family: 'living_mid', brief: '白天的都市客厅：通透的落地窗外是晴朗的城市天际线，燕麦灰窗帘叠白纱，大理石地面，米白暖灰主调，干净利落、留白充足。' },
  // ── 室内低 · 美居：暖、松、家 ──
  { id: 'meiju_lawn_window', label: '草坪落地窗客厅', family: 'living_low', brief: '明亮的家庭客厅：大落地窗外是绿色草坪与树，浅色木地板，白色墙面挂一幅简约装饰画，有机曲线图案的地毯，白纱帘，阳光洒进来，真实可住。' },
  { id: 'meiju_city_family', label: '城市景观家庭客厅', family: 'living_low', brief: '城市里的家庭客厅：落地窗外是城市楼群，白纱帘加浅棕布帘，浅木地板配曲线形地毯，百褶灯罩落地灯，奶油白与浅灰主调，温馨柔和。' },
  { id: 'meiju_movie_room', label: '家庭观影客厅', family: 'living_low', brief: '家庭观影客厅：沙发对面是简洁的电视墙（画面里只露出一角），柔和的暖白灯光，沙发上搭一条盖毯，浅木地板与编织地毯，舒适放松。' },
  { id: 'meiju_tea_time', label: '下午茶客厅', family: 'living_low', brief: '下午茶时光的客厅：茶几上有果盘、茶具和一束鲜花，白墙与浅木家具，窗外午后阳光，焦糖色点缀，生活感强但整洁有序。' },
  { id: 'meiju_warm_home', label: '温馨家庭客厅', family: 'living_low', brief: '温馨的家庭客厅：边柜上摆着家庭照片相框和绿植，柔和的奶油白与浅木色，一盆龟背竹，波点或曲线图案地毯，亲切自然。' },
  { id: 'meiju_glass_block', label: '玻璃砖隔断客厅', family: 'living_low', brief: '有玻璃砖隔断墙的现代家庭客厅：玻璃砖透光，浅灰与白色墙面，弧形落地灯，天堂鸟盆栽，浅木地板，明亮通透。' },
  { id: 'meiju_landscape_wall', label: '大屏风景墙客厅', family: 'living_low', brief: '家庭客厅的一整面墙是巨幅风景画面（雪山湖泊或海岸），另一侧墙是洞洞板置物架摆着书和小物，浅色地毯，轨道射灯，明亮轻松。' }
];

/** 三档共用的要求：真实住宅，标题区留白 */
const LIVING_COMMON =
  '这是真实长期居住的住宅客厅，不是酒店、会所、售楼部、家具展厅或美术馆；饰品最多两三件、有秩序，不堆砌；沙发上方的墙面或窗景留出一块干净区域给海报标题。画面里最多 1 位人物（没有要求就不放人），不要一家几口围坐。';

export const LIVING_TIER_BRIEF: Record<LivingTier, string> = {
  indoor_high:
    '背景是贵族系列调性的高端客厅（室内高）：大平层宽厅或别墅客厅，空间宽阔、沉稳、有尊贵感，一眼看得出是豪宅。高档感靠这些体现（至少用上四样）：层高 3.6 米以上或双层挑空，看得见叠级吊顶与暗藏灯槽；一盏雕塑感的现代艺术吊灯或成对的壁灯；通高落地窗配厚重的落地帘；大板石材（带天然纹理）与木饰面、细金属收边线条层层拼接；一幅大尺度艺术画或一面通高装饰墙；沙发两侧对称摆边几与台灯；背景里能看到相连的餐厅、走廊或楼梯，显出整套房子的纵深。地面浅灰木地板或石材配大尺寸地毯；色彩暖米、驼、深棕、咖、暖灰，少量黑金；光线是白天大面积窗光加暖色侧光，照出皮面光泽。' +
    '禁用：拥挤小户型、廉价亮面、鲜艳撞色、宫廷欧式、酒店大堂、巨型水晶吊灯。' + LIVING_COMMON,
  indoor_mid:
    '背景是绅士系列调性的都市精英客厅（室内中）：矜贵、卓越、智性、从容，现代奢华与城市天际线结合；高层大平层，落地窗外是城市景观，大理石地面、嵌入式柜体、灯带吊顶；色彩米白、暖灰、深咖，配藏青或深海蓝与金属银；饰品是金属不规则雕塑、飞机或游艇模型、建筑抽象画、水晶酒具。' +
    '禁用：乡村碎花、卡通摆件、过多抱枕、杂乱背景、传统中式堆砌。' + LIVING_COMMON,
  indoor_low:
    '背景是美居系列调性的温馨家庭客厅（室内低）：中等尺度、真实可住、暖、松、有家的感觉；浅色木地板、白色或浅灰墙面、简约装饰画，曲线或波点图案地毯；色彩奶油白、米、浅灰、浅木色，点缀焦糖、橙、绿或蓝；生活感用盖毯、花器、果盘、绿植、书体现，整洁有序；光线是明亮的白天自然光、柔和阴影。' +
    '禁用：冷白商务空间、空旷豪宅、深色石材大背景、过度金属、严肃商务人物。' + LIVING_COMMON
};

/**
 * 每档的空间尺度：客厅里模型常把沙发画得太大、天花压得很低（12-15 室内中逸界、研光，贵族看不出豪宅感），
 * 出图的[构图]用这里的沙发宽度占比，代替通用机位的宽度。
 */
export const LIVING_TIER_SCALE: Record<LivingTier, { width: string; rule: string }> = {
  indoor_high: {
    width: '40%–48%',
    rule: '空间尺度：这是一间超大宽厅，层高 3.6 米以上（或双层挑空），沙发只是空间里的一组家具；画面上部要露出天花（叠级吊顶、灯槽或吊灯），沙发左右两侧都要看到大段的背景墙、落地窗和地面，沙发体量相对房间要显得小而稳，不要让沙发顶天立地塞满画面。'
  },
  indoor_mid: {
    width: '44%–52%',
    rule: '空间尺度：高层大平层客厅，层高 3.2 米以上，画面上部要露出天花和灯带吊顶，落地窗从地面一直通到天花；沙发左右两侧都留出大段的窗景和墙面，沙发相对房间不要显得过大，不要压低天花、不要让沙发塞满画面。'
  },
  indoor_low: {
    width: '50%–58%',
    rule: '空间尺度：中等尺度的真实家庭客厅，层高约 2.8 米，沙发和房间比例真实，四周留出墙面、窗和地面，不要把沙发画得比房间还大。'
  }
};

/** 加人物时按档位写服装和样貌；动作和人数照现有规则 */
export const LIVING_TIER_PERSON: Record<LivingTier, string> = {
  indoor_high: '人物是 40–55 岁、成熟稳重、气质高雅的成年人：发型利落整洁（男士短发后梳，女士低盘发），妆容淡雅；穿米白、驼色或深棕的真丝衬衫、羊绒开衫或高支棉衣物，质感好、偏正式；配饰低调（一块简约腕表或珍珠耳钉）；神态沉静从容，像在自家宅邸里阅读或小憩',
  indoor_mid: '人物是 30–45 岁的都市精英：发型干净有型，神情自信放松；男士穿针织 polo、休闲西装或条纹衬衫，女士穿亚麻西装、百褶裙或粗花呢连衣裙，米白、驼、灰、藏青色系；配饰精致克制（金属腕表、细框眼镜或一只简约手镯）；姿态从容舒展，像下班后在家放松或翻阅杂志',
  indoor_low: '人物是 25–35 岁的年轻家庭成员：自然蓬松的发型或随意扎起的马尾，素颜或淡妆，笑容亲和；穿浅色居家针织衫、卫衣或棉麻家居服，可光脚或穿居家袜；不戴首饰；姿态松弛随意，像周末在家看电影、喝茶或刷手机'
};

/** 室内高 / 中 / 低的简称（按钮、提示语里用） */
export const LIVING_TIER_LABEL: Record<LivingTier, string> = { indoor_high: '贵族', indoor_mid: '绅士', indoor_low: '美居' };

/** 每档的时刻（室内光线） */
export const LIVING_TIMES: Record<LivingTier, Array<{ id: string; brief: string }>> = {
  indoor_high: [
    { id: 'lv_high_day', brief: '白天：大面积落地窗光洒进客厅，明亮通透，暖色侧光在皮面上形成柔和高光' },
    { id: 'lv_high_afternoon', brief: '午后：阳光斜射进来，在地毯和地面上拉出暖色光影，室内层次丰富' },
    { id: 'lv_high_dusk', brief: '傍晚：窗外天光转暖，室内灯槽与台灯亮起，暖光把沙发照亮，层次分明但不昏暗' }
  ],
  indoor_mid: [
    { id: 'lv_mid_dusk', brief: '黄昏：窗外城市天际线染上暖橙与淡紫，室内灯带暖光，明暗层次清楚，沙发正面被照亮' },
    { id: 'lv_mid_night', brief: '入夜：窗外城市灯火璀璨，室内嵌入式灯带与落地灯的暖光照亮沙发，沙发清晰明亮、不昏暗' },
    { id: 'lv_mid_day', brief: '白天：通透的自然窗光，色彩真实，大理石地面有淡淡反光' }
  ],
  indoor_low: [
    { id: 'lv_low_morning', brief: '上午：明亮的自然光从落地窗照进来，白纱帘透光，阴影柔和，色彩清新' },
    { id: 'lv_low_noon', brief: '中午前后：大面积暖白日光，客厅明亮温暖，不过曝' },
    { id: 'lv_low_afternoon', brief: '午后：温暖的阳光斜照在地毯和沙发上，氛围放松' }
  ]
};

/** 每档的地面与前景（室内） */
export const LIVING_STAGINGS: Record<LivingTier, SceneStaging[]> = {
  indoor_high: [
    { id: 'lv_high_wood_rug', brief: '浅灰色宽板木地板，沙发下一块大尺寸浅灰羊毛地毯，地毯撑得住沙发体量' },
    { id: 'lv_high_marble_rug', brief: '浅色大理石大板地面，沙发下一块大尺寸暖米色长绒地毯' },
    { id: 'lv_high_herringbone', brief: '人字拼深色实木地板，沙发下一块带低调几何纹的大地毯' }
  ],
  indoor_mid: [
    { id: 'lv_mid_marble_geo', brief: '大理石地面，沙发下一块藏青与金色几何图案地毯' },
    { id: 'lv_mid_marble_plain', brief: '浅灰大理石地面，沙发下一块燕麦色素面短绒地毯，干净利落' },
    { id: 'lv_mid_dark_wood', brief: '深色木地板，沙发下一块灰蓝色调的抽象纹地毯' }
  ],
  indoor_low: [
    { id: 'lv_low_wood_curve', brief: '浅色木地板，沙发下一块有机曲线形状的浅色地毯' },
    { id: 'lv_low_wood_dots', brief: '浅色木地板，沙发下一块米白底波点或小格纹地毯' },
    { id: 'lv_low_wood_jute', brief: '浅橡木地板，沙发下一块黄麻编织地毯，温暖有手作感' }
  ]
};

/** 每档偏好的机位：贵族要看得出空间体量，美居偏中景平视 */
const LIVING_FRAMINGS: Record<LivingTier, string[]> = {
  indoor_high: ['wide_env', 'airy'],
  indoor_mid: ['standard', 'wide_env'],
  indoor_low: ['close', 'standard', 'tele']
};

export const INDOOR_DIRECTIONS = new Set([
  'future_arch', 'art_gallery', 'warm_arcade', 'valley_window', 'glass_pavilion',
  'jiangnan_garden', 'riad_courtyard', 'glass_conservatory', 'library_atrium', 'hotel_atrium', 'modernist_villa'
]);

export function isScenePreference(v: unknown): v is ScenePreference {
  return v === 'indoor' || v === 'outdoor' || isLivingTier(v);
}

export function directionSetting(d: SceneDirection): ScenePreference {
  const tier = LIVING_TIERS.find(t => TIER_FAMILY[t] === d.family);
  if (tier) return tier;
  return INDOOR_DIRECTIONS.has(d.id) ? 'indoor' : 'outdoor';
}

/** 给构思的一句话：候选已经按偏向筛过，这句防模型自己把场景改到另一类 */
export const SCENE_PREFERENCE_BRIEF: Record<ScenePreference, string> = {
  indoor: '这张背景要在建筑空间里：沙发放在有屋顶或连续结构的建筑内部或廊下（美术馆、拱廊、挑高大平层、中庭、温室、庭院回廊等），透过整面落地窗、拱门、天井或敞开的立面看到远景与天空；不要把沙发放到旷野、草地、沙滩这类纯户外地面上。',
  outdoor: '这张背景要在户外：沙发放在露天的自然或街景环境里（平台、草地、沙地、水边、山野、花田、海岸、小镇露台等），头顶就是天空，四周没有屋顶和墙；不要放进建筑内部或玻璃房里。',
  ...LIVING_TIER_BRIEF
};

export function findSceneDirection(id: unknown): SceneDirection | undefined {
  return typeof id === 'string' ? SCENE_DIRECTIONS.find(d => d.id === id) || LIVING_DIRECTIONS.find(d => d.id === id) : undefined;
}

/**
 * 选一个本画布还没用过的方向；都用过了就从最久没用的里面选。
 * usedIds 按时间顺序（旧 → 新）。random 便于测试时固定结果。
 */
export function pickSceneDirection(usedIds: string[], random: () => number = Math.random): SceneDirection {
  const used = new Set(usedIds);
  let pool = ROTATION.filter(d => !used.has(d.id) && !COMMON_DIRECTIONS.has(d.id));
  if (pool.length === 0) {
    // 全用过了：排除最近用过的一半，从更早用过的里面挑
    const recent = new Set(usedIds.slice(-Math.ceil(SCENE_DIRECTIONS.length / 2)));
    pool = ROTATION.filter(d => !recent.has(d.id));
  }
  if (pool.length === 0) pool = ROTATION;
  return pool[Math.floor(random() * pool.length) % pool.length];
}

/**
 * 给模型挑的候选方向：n 个，彼此类别不同，且避开最近 4 张用过的类别和用过的方向。
 * 这样连出几张时，类别（建筑 / 水域 / 沙漠 / 森林……）一定在变，而不是在“弧形建筑、海边、星际”里打转。
 */
export function pickSceneCandidates(usedIds: string[], n = 3, random: () => number = Math.random, preference?: ScenePreference): SceneDirection[] {
  const used = new Set(usedIds);
  // 选了背景偏向：只在这一类里轮换（轮完这一类之前同样不重复）
  const pool = isLivingTier(preference)
    ? LIVING_DIRECTIONS.filter(d => d.family === TIER_FAMILY[preference])
    : preference
      ? ROTATION.filter(d => directionSetting(d) === preference)
      : ROTATION;
  const recentFamilies = new Set(
    usedIds
      .slice(-4)
      .map(id => findSceneDirection(id)?.family)
      .filter(Boolean)
  );
  const shuffled = [...pool]
    .map(d => ({ d, k: random() }))
    .sort((a, b) => a.k - b.k)
    .map(x => x.d);

  const out: SceneDirection[] = [];
  const families = new Set<SceneFamily>();
  const tryAdd = (filter: (d: SceneDirection) => boolean, sameFamilyOk = false) => {
    for (const d of shuffled) {
      if (out.length >= n) return;
      if (out.includes(d) || (!sameFamilyOk && families.has(d.family)) || !filter(d)) continue;
      out.push(d);
      families.add(d.family);
    }
  };
  // 12-10 用户：库再大也不要重复出现。整个库没轮完之前，用过的方向一律不再给；只在类别上逐步放宽
  // 1) 没用过的方向 + 最近没用过的类别 + 不是用滥的方向
  tryAdd(d => !used.has(d.id) && !recentFamilies.has(d.family) && !COMMON_DIRECTIONS.has(d.id));
  // 2) 放宽类别：仍然只要没用过的
  tryAdd(d => !used.has(d.id) && !COMMON_DIRECTIONS.has(d.id));
  tryAdd(d => !used.has(d.id));
  // 没用过的只剩同一类别的几个（室内库里园林、中庭各有好几个）：宁可同类，也不给用过的
  tryAdd(d => !used.has(d.id), true);
  // 3) 整个库都用过了：从最早用过的一半里挑，最近用过的一半不给
  const recentHalf = new Set(usedIds.filter(id => pool.some(d => d.id === id)).slice(-Math.ceil(pool.length / 2)));
  tryAdd(d => !recentHalf.has(d.id));
  // 4) 兜底
  tryAdd(() => true);
  return out;
}

/**
 * 每个用户最近用过的场景方向（跨画布、跨产品）。前端只把“这张产品图在本画布出过的海报”传上来：
 * 换个画布、换个产品就从零开始，模型又挑回竹林、薰衣草、湖景这几个最顺手的（12-10 反馈场景重复）。
 * 只存在单进程内存里，重启清空——这里只是让候选更分散，丢了也不影响出图。
 */
/** 记满整个轮换库：库没轮完之前，同一位用户不会再见到用过的方向 */
const RECENT_KEEP = 64;
const RESERVE_MS = 6 * 60 * 1000;
const recentByUser = new Map<string, string[]>();
/** 构思进行中已经发给模型的候选：同一批并发出的几张互相避开（以前同批不同产品会撞同一方向） */
const reservedByUser = new Map<string, Array<{ ids: string[]; until: number }>>();

export function recentSceneDirections(userId: string): string[] {
  const now = Date.now();
  const reserved = (reservedByUser.get(userId) || []).filter(r => r.until > now);
  reservedByUser.set(userId, reserved);
  return [...(recentByUser.get(userId) || []), ...reserved.flatMap(r => r.ids)];
}

/** 把这次发给模型的候选先占住，构思结束后调用返回的函数释放并记下最终选中的方向 */
export function reserveSceneCandidates(userId: string, ids: string[]): (chosen?: string) => void {
  const entry = { ids, until: Date.now() + RESERVE_MS };
  reservedByUser.set(userId, [...(reservedByUser.get(userId) || []), entry]);
  return chosen => {
    reservedByUser.set(userId, (reservedByUser.get(userId) || []).filter(r => r !== entry));
    if (chosen) rememberSceneDirection(userId, chosen);
  };
}

export function rememberSceneDirection(userId: string, id: string): void {
  const list = (recentByUser.get(userId) || []).filter(x => x !== id);
  list.push(id);
  recentByUser.set(userId, list.slice(-RECENT_KEEP));
}

/** 测试用：清空近期记录 */
export function resetSceneMemory(): void {
  recentByUser.clear();
  reservedByUser.clear();
  recentPicksByKey.clear();
  recentNamesByUser.clear();
}

/**
 * 时刻与天气：方向一样时光线也是同一套（午后暖光），画面更显重复。每次轮换一个，都是明亮的白天。
 */
export const SCENE_TIMES: Array<{ id: string; brief: string }> = [
  { id: 'dawn_mist', brief: '清晨：低角度柔和的日出光，远处有薄雾，空气清透，冷暖过渡' },
  { id: 'morning_blue', brief: '上午：通透的蓝天与少量白云，光线清爽明亮，色彩干净' },
  { id: 'noon_high', brief: '正午：高亮的顶光，影子短而清晰，色彩饱和、对比强' },
  { id: 'afternoon_slant', brief: '午后：斜射的阳光拉出长影，暖色轮廓光勾出沙发边缘' },
  { id: 'golden_hour', brief: '日落前一小时：金色暖光从侧后方照来，天空带粉橙渐变，但沙发正面仍被照亮' },
  { id: 'after_rain', brief: '雨后初晴：空气格外清透，地面有浅浅的水光倒影，云层间透出阳光' },
  { id: 'soft_overcast', brief: '薄云天：明亮均匀的散射光，阴影柔和，色彩温润细腻' },
  { id: 'cumulus_day', brief: '晴天大朵积云：蓝天上堆着体积感很强的白云，阳光明亮，云影落在远景上' }
];
/** 各类轮换（时刻、地面、机位）每位用户最近用过的 id，键是 `${kind}:${userId}` */
const recentPicksByKey = new Map<string, string[]>();

/** 从 list 里挑一个这位用户最近 avoidLast 次没用过的，并记下 */
function pickRotating<T extends { id: string }>(kind: string, list: T[], userId: string, avoidLast: number, random: () => number, alsoUsed: string[] = []): T {
  const key = `${kind}:${userId}`;
  const recent = recentPicksByKey.get(key) || [];
  // 画布里存的记录（重启不丢）+ 进程内存，最近 avoidLast 次都避开
  const avoid = new Set([...alsoUsed, ...recent].slice(-avoidLast));
  const pool = list.filter(t => !avoid.has(t.id));
  const from = pool.length ? pool : list;
  const picked = from[Math.floor(random() * from.length) % from.length];
  recentPicksByKey.set(key, [...recent.filter(x => x !== picked.id), picked.id].slice(-list.length));
  return picked;
}

/** 选一个这位用户最近 4 次没用过的时刻，并记下 */
export function pickSceneTime(userId: string, random: () => number = Math.random, preference?: ScenePreference): { id: string; brief: string } {
  if (isLivingTier(preference)) return pickRotating(`time_${preference}`, LIVING_TIMES[preference], userId, 1, random);
  return pickRotating('time', SCENE_TIMES, userId, 4, random);
}

/**
 * 地面与前景：12-10 试跑 18 个新方向，背景各不相同，但前景几乎都是“浅色石板 + 大块地毯”，
 * 整组看起来像同一套摆拍。每次轮换一种，构思的 props 和出图的 [构图] 都按它写。
 */
export interface SceneStaging {
  id: string;
  brief: string;
}

export const SCENE_STAGINGS: SceneStaging[] = [
  { id: 'native_ground', brief: '不铺地毯：沙发直接落在场景本身的地面上（草坪、木栈道、细沙上的平台、碎石或水边石滩，按场景选），地面的真实质感清楚可见' },
  { id: 'wood_deck', brief: '温润的宽板木地板或柚木甲板，木纹清楚；沙发下一块比沙发略小的手工编织羊毛地毯' },
  { id: 'terrazzo', brief: '水磨石或彩色碎石磨光地面，沙发下一块圆形或不规则形状的短绒地毯，颜色取自场景配色' },
  { id: 'terracotta', brief: '陶土方砖或手工烧制砖地面，带自然的色差；沙发下一块剑麻或黄麻编织地毯，有手作感' },
  { id: 'water_edge', brief: '沙发所在平台的前景边缘外是一片平静的浅水面或倒影池，水面映出沙发和天空；平台不铺地毯' },
  { id: 'dark_stone', brief: '深色板岩或火山石地面，沙发下一块浅色厚绒地毯，深浅对比把沙发托出来' },
  { id: 'gravel_moss', brief: '细碎石与苔藓、踏步石组成的地面，前景角落有少量低矮的地被植物；不铺地毯' },
  { id: 'pale_stone', brief: '浅色石灰石或洞石大板地面，沙发下一块大尺寸的浅色羊毛地毯' }
];

export function findSceneStaging(id: unknown): SceneStaging | undefined {
  if (typeof id !== 'string') return undefined;
  return SCENE_STAGINGS.find(s => s.id === id) || LIVING_TIERS.map(t => LIVING_STAGINGS[t].find(s => s.id === id)).find(Boolean);
}

/** 选一个这位用户最近 4 次没用过的地面与前景，并记下 */
/** 只适合户外的地面（室内偏向时不给） */
const OUTDOOR_ONLY_STAGINGS = new Set(['native_ground', 'gravel_moss']);

export function pickSceneStaging(userId: string, alsoUsed: string[] = [], random: () => number = Math.random, preference?: ScenePreference): SceneStaging {
  if (isLivingTier(preference)) return pickRotating(`staging_${preference}`, LIVING_STAGINGS[preference], userId, 1, random, alsoUsed);
  const list = preference === 'indoor' ? SCENE_STAGINGS.filter(s => !OUTDOOR_ONLY_STAGINGS.has(s.id)) : SCENE_STAGINGS;
  return pickRotating('staging', list, userId, preference === 'indoor' ? 3 : 4, random, alsoUsed);
}

/**
 * 机位与构图：以前固定“三分之四侧前方、广角低机位、沙发宽 50%–58%”，18 张图沙发的位置、大小、角度都一样。
 * 几种机位都守住排版要的约束：沙发顶部不高于 42%、底边在 72%–80%、标题那一侧上方留空（templateA 按 productBox 避让）；
 * 沙发宽度不低于 44%，细节裁切才有足够像素。
 * 12-11 起只轮换镜头焦段、远近和沙发大小，**不改沙发的拍摄角度**：角度一律跟产品图（PRODUCT_ANGLE_RULE）。
 * 以前有“接近正面”“侧前方 40°–50°”两种机位，会把 45° 拍的产品图改成正面图（弧庭）。
 */
export interface SceneFraming {
  id: string;
  /** 镜头焦段与远近（不含俯仰和偏转：角度跟产品图） */
  camera: string;
  /** 沙发宽度占画面的比例 */
  width: string;
}

/** 沙发角度跟产品图：所有机位共用 */
export const PRODUCT_ANGLE_RULE =
  '沙发的拍摄角度必须和产品图完全一致：沙发正面朝向哪边、水平偏转多少度、机位高低（俯仰）都照产品图——产品图是约 45° 的三分之四侧面就画同样的三分之四侧面，产品图里看得见哪一侧的扶手和侧面就画哪一侧；不要转成正面图，不要换成另一侧，不要左右镜像。场景、地面和远景的透视按这个角度来配合沙发。';

export const SCENE_FRAMINGS: SceneFraming[] = [
  { id: 'standard', camera: '约 28mm 镜头，正常距离，空间显得开阔', width: '50%–58%' },
  { id: 'close', camera: '约 35mm 镜头，机位稍近，沙发更饱满、细节更清楚', width: '54%–60%' },
  { id: 'wide_env', camera: '约 28mm 镜头、机位退远一些，前景多留一段地面和道具，环境感更强', width: '44%–50%' },
  { id: 'tele', camera: '约 50mm 镜头，透视压缩，远景显得更大、更贴近沙发', width: '48%–56%' },
  { id: 'airy', camera: '广角镜头（约 24mm），四周留出更多天空与远景', width: '46%–54%' }
];

/** 旧概念 / 画布记录里的机位 id */
const FRAMING_ALIAS: Record<string, string> = { three_quarter: 'standard', near_front: 'close', eye_level_tele: 'tele', deep_angle: 'airy' };

export function findSceneFraming(id: unknown): SceneFraming | undefined {
  if (typeof id !== 'string') return undefined;
  const key = FRAMING_ALIAS[id] || id;
  return SCENE_FRAMINGS.find(s => s.id === key);
}

/** 选一个这位用户最近 3 次没用过的机位，并记下 */
export function pickSceneFraming(userId: string, alsoUsed: string[] = [], random: () => number = Math.random, preference?: ScenePreference): SceneFraming {
  if (isLivingTier(preference)) {
    const list = SCENE_FRAMINGS.filter(f => LIVING_FRAMINGS[preference].includes(f.id));
    return pickRotating(`framing_${preference}`, list, userId, 1, random, alsoUsed);
  }
  return pickRotating('framing', SCENE_FRAMINGS, userId, 3, random, alsoUsed);
}

/**
 * 最近用过的命名：只看整名撞车时，模型爱用的几个字（序、岩、栖、境）会反复出现（12-10 试跑花序 / 书序 / 岩序）。
 * 记下每位用户最近的名字，构思时列出这些字让模型避开。
 */
const recentNamesByUser = new Map<string, string[]>();
/** 只看最近 12 个名字：看得太多，几乎每个常用字都出现过两次，就没字可用了 */
const NAME_KEEP = 12;

export function rememberPosterName(userId: string, name: string): void {
  const n = name.trim();
  if (!n) return;
  const list = (recentNamesByUser.get(userId) || []).filter(x => x !== n);
  list.push(n);
  recentNamesByUser.set(userId, list.slice(-NAME_KEEP));
}

/** 这位用户最近命名里出现过 2 次及以上的字，加上最近 4 个名字用过的字 */
export function overusedNameChars(userId: string, extraNames: string[] = []): string[] {
  const names = [...extraNames, ...(recentNamesByUser.get(userId) || [])].filter(Boolean).slice(-NAME_KEEP);
  const count = new Map<string, number>();
  for (const n of names) for (const c of new Set(Array.from(n))) count.set(c, (count.get(c) || 0) + 1);
  const out = new Set<string>();
  for (const [c, k] of count) if (k >= 2) out.add(c);
  for (const n of names.slice(-4)) for (const c of Array.from(n)) out.add(c);
  return [...out].filter(c => /[\u4e00-\u9fff]/.test(c));
}

/**
 * 用户要求里是不是自己定了场景（地点 / 背景 / 环境）。只有这种情况才不给候选场景；
 * 以前只要写了要求（哪怕只是“加个人物”“抱枕要同款”）就不给候选，模型就挑回自己最顺手的那几个。
 */
export function hintNamesScene(hint: string | undefined): boolean {
  return /场景|背景|环境|室内|室外|户外|客厅|卧室|书房|阳台|露台|庭院|花园|园林|海|湖|江|河|溪|瀑布|山|峡谷|森林|树林|竹|草原|草地|沙漠|沙丘|雪|冰|城市|夜景|天台|星空|极光|建筑|美术馆|酒店|别墅|花田|花海|田野|梯田|乡村|岛|泳池|温室|日落|黄昏|清晨|夜晚/.test(String(hint || ''));
}

/** 两个命名算不算撞名：完全相同，或用字集合相同（云栖 / 栖云） */
export function namesCollide(a: string, b: string): boolean {
  const ca = Array.from(a.trim());
  const cb = Array.from(b.trim());
  if (ca.length === 0 || cb.length === 0) return false;
  if (ca.join('') === cb.join('')) return true;
  return ca.length === cb.length && [...ca].sort().join('') === [...cb].sort().join('');
}
