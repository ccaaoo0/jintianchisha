/* 今天吃啥 · 本地菜品库与偏好选项
 * 纯前端可运行；Node 测试环境也可直接 require。
 */
(function (global) {
  "use strict";

  const TASTES = [
    { id: "all", label: "都行", emoji: "✨" },
    { id: "spicy", label: "想吃辣", emoji: "🌶️" },
    { id: "light", label: "清淡", emoji: "🍃" },
    { id: "rice", label: "下饭", emoji: "🍚" },
    { id: "noodle", label: "面食", emoji: "🍜" },
    { id: "fresh", label: "轻食", emoji: "🥗" }
  ];

  const BUDGETS = [
    { value: 15, label: "¥15 内" },
    { value: 25, label: "¥25 内" },
    { value: 35, label: "¥35 内" },
    { value: null, label: "不限" }
  ];

  const TIME_OPTIONS = [
    { value: 10, label: "10 分钟内" },
    { value: 20, label: "20 分钟内" },
    { value: null, label: "不限" }
  ];

  const RESTRICTIONS = [
    { id: "no_spicy", label: "不吃辣", emoji: "🌶️" },
    { id: "no_cilantro", label: "不吃香菜", emoji: "🌿" },
    { id: "no_seafood", label: "不吃海鲜", emoji: "🦐" },
    { id: "no_beef", label: "不吃牛肉", emoji: "🐂" },
    { id: "no_pork", label: "不吃猪肉", emoji: "🐖" },
    { id: "veggie", label: "蛋奶素", emoji: "🥚" }
  ];

  // tastes: 用于“今天想吃什么感觉”筛选；spicy: 0 不辣 / 1 微辣 / 2 中辣 / 3 重辣。
  // contains: 可能含有的主要食材/配料（不吃牛肉、猪肉、海鲜、香菜时用于避开）。
  // veggie: 是否符合蛋奶素（可含蛋、奶，不含肉、海鲜）。
  const DISHES = [
    { id: "mala-xiangguo", name: "麻辣香锅", emoji: "🥘", desc: "荤素一锅，香辣过瘾又下饭", price: 28, wait: 20, tastes: ["spicy", "rice"], spicy: 3, veggie: false, contains: ["pork", "cilantro"], hue: 12, popularity: 96 },
    { id: "fanqie-danmian", name: "番茄鸡蛋面", emoji: "🍜", desc: "酸甜开胃，热汤面很暖胃", price: 16, wait: 10, tastes: ["light", "noodle"], spicy: 0, veggie: true, contains: [], hue: 28, popularity: 93 },
    { id: "huangmenji", name: "黄焖鸡米饭", emoji: "🍗", desc: "酱香浓郁，土豆和鸡肉超下饭", price: 22, wait: 18, tastes: ["rice"], spicy: 0, veggie: false, contains: [], hue: 36, popularity: 96 },
    { id: "xiangla-burger", name: "香辣鸡腿堡", emoji: "🍔", desc: "外酥里嫩，快手的香辣快乐", price: 18, wait: 12, tastes: ["spicy"], spicy: 2, veggie: false, contains: [], hue: 18, popularity: 89 },
    { id: "luosifen", name: "螺蛳粉", emoji: "🍜", desc: "酸笋酸辣上头，配料很满足", price: 16, wait: 15, tastes: ["spicy", "noodle"], spicy: 2, veggie: false, contains: ["cilantro"], hue: 5, popularity: 95 },
    { id: "qingtang-niuroumian", name: "清汤牛肉面", emoji: "🍜", desc: "清汤鲜甜，牛肉大片又暖胃", price: 20, wait: 15, tastes: ["light", "noodle"], spicy: 0, veggie: false, contains: ["beef", "cilantro"], hue: 30, popularity: 86 },
    { id: "suancai-yu", name: "酸菜鱼饭", emoji: "🐟", desc: "酸辣开胃，鱼片滑嫩很下饭", price: 30, wait: 25, tastes: ["rice"], spicy: 1, veggie: false, contains: ["seafood", "cilantro"], hue: 45, popularity: 88 },
    { id: "shiguo-banfan", name: "石锅拌饭", emoji: "🍲", desc: "锅巴香脆，蔬菜丰富又饱腹", price: 24, wait: 18, tastes: ["light", "rice"], spicy: 0, veggie: true, contains: [], hue: 20, popularity: 91 },
    { id: "salmon-salad", name: "三文鱼牛油果沙拉", emoji: "🥗", desc: "清新不腻，补充优质蛋白", price: 32, wait: 12, tastes: ["light", "fresh"], spicy: 0, veggie: false, contains: ["seafood"], hue: 135, popularity: 84 },
    { id: "chicken-quinoa", name: "鸡胸藜麦碗", emoji: "🥙", desc: "高蛋白低负担，清爽又管饱", price: 26, wait: 15, tastes: ["light", "fresh"], spicy: 0, veggie: false, contains: [], hue: 88, popularity: 86 },
    { id: "veggie-quinoa", name: "杂蔬藜麦碗", emoji: "🥗", desc: "五颜六色，清爽轻负担", price: 24, wait: 12, tastes: ["light", "fresh"], spicy: 0, veggie: true, contains: [], hue: 110, popularity: 84 },
    { id: "jianbing", name: "煎饼果子", emoji: "🌯", desc: "薄脆加蛋，边走边吃也方便", price: 10, wait: 6, tastes: ["noodle"], spicy: 0, veggie: true, contains: ["cilantro"], hue: 38, popularity: 88 },
    { id: "shouzhuabing", name: "手抓饼加蛋", emoji: "🥞", desc: "酥脆热乎，赶时间时的好搭子", price: 9, wait: 6, tastes: ["noodle"], spicy: 0, veggie: true, contains: [], hue: 34, popularity: 86 },
    { id: "pidan-zhou", name: "皮蛋瘦肉粥", emoji: "🥣", desc: "绵软暖胃，咸香又舒服", price: 12, wait: 10, tastes: ["light"], spicy: 0, veggie: false, contains: ["pork"], hue: 40, popularity: 85 },
    { id: "xiaolongbao", name: "鲜肉小笼包", emoji: "🥟", desc: "皮薄多汁，一口一个超满足", price: 14, wait: 12, tastes: ["light", "noodle"], spicy: 0, veggie: false, contains: ["pork"], hue: 42, popularity: 90 },
    { id: "jiucai-shuijiao", name: "韭菜鸡蛋水饺", emoji: "🥟", desc: "家常鲜香，热腾腾一份很踏实", price: 18, wait: 15, tastes: ["light", "noodle"], spicy: 0, veggie: true, contains: [], hue: 100, popularity: 82 },
    { id: "kaolengmian", name: "烤冷面", emoji: "🥡", desc: "酸甜香辣，夜市人气王", price: 12, wait: 8, tastes: ["spicy", "noodle"], spicy: 1, veggie: false, contains: ["cilantro", "pork"], hue: 24, popularity: 86 },
    { id: "zhaji-burger", name: "香酥炸鸡汉堡套餐", emoji: "🍔", desc: "酥脆炸鸡配薯条，快乐加倍", price: 26, wait: 15, tastes: [], spicy: 0, veggie: false, contains: [], hue: 15, popularity: 80 },
    { id: "gali-jirou", name: "咖喱鸡肉饭", emoji: "🍛", desc: "浓郁咖喱拌饭，一口超满足", price: 22, wait: 18, tastes: ["rice"], spicy: 0, veggie: false, contains: [], hue: 35, popularity: 89 },
    { id: "luroufan", name: "台式卤肉饭", emoji: "🍚", desc: "卤汁咸香，拌着米饭超下饭", price: 20, wait: 15, tastes: ["rice"], spicy: 0, veggie: false, contains: ["pork"], hue: 30, popularity: 88 },
    { id: "guilin-mifen", name: "桂林米粉", emoji: "🍜", desc: "酸辣鲜香，米粉顺滑有嚼劲", price: 15, wait: 10, tastes: ["spicy", "noodle"], spicy: 1, veggie: false, contains: ["beef", "cilantro"], hue: 15, popularity: 86 },
    { id: "guoqiao-mixian", name: "云南小锅米线", emoji: "🍲", desc: "滚烫鲜香，酸辣开胃有肉香", price: 18, wait: 12, tastes: ["spicy", "noodle"], spicy: 1, veggie: false, contains: ["pork", "cilantro"], hue: 10, popularity: 88 },
    { id: "mala-tang", name: "骨汤麻辣烫", emoji: "🥘", desc: "汤底香辣，食材可以自由搭", price: 22, wait: 16, tastes: ["spicy"], spicy: 2, veggie: false, contains: ["seafood", "pork", "cilantro"], hue: 4, popularity: 87 },
    { id: "majiang-liangpi", name: "麻酱凉皮", emoji: "🍝", desc: "芝麻酱香浓，爽滑开胃", price: 12, wait: 7, tastes: ["noodle", "light"], spicy: 0, veggie: true, contains: ["cilantro"], hue: 28, popularity: 82 },
    { id: "hongyou-chaoshou", name: "川味红油抄手", emoji: "🥟", desc: "红油香麻，鲜肉馅一口一个", price: 16, wait: 10, tastes: ["spicy", "noodle"], spicy: 2, veggie: false, contains: ["pork", "cilantro"], hue: 6, popularity: 84 },
    { id: "jixiongfan", name: "香煎鸡胸肉饭", emoji: "🍱", desc: "外焦里嫩，配菜清爽不油腻", price: 25, wait: 15, tastes: ["light", "fresh", "rice"], spicy: 0, veggie: false, contains: [], hue: 25, popularity: 83 },
    { id: "xilanhua-taocan", name: "蒜蓉西兰花套餐", emoji: "🥦", desc: "清爽鲜香，一份菜也能吃得满足", price: 18, wait: 12, tastes: ["light", "rice"], spicy: 0, veggie: true, contains: [], hue: 110, popularity: 80 },
    { id: "su-mapo-tofu", name: "素麻婆豆腐盖饭", emoji: "🍚", desc: "麻辣鲜香，豆腐嫩到入口即化", price: 16, wait: 12, tastes: ["spicy", "rice"], spicy: 2, veggie: true, contains: [], hue: 8, popularity: 86 },
    { id: "shucai-chaofan", name: "蔬菜鸡蛋炒饭", emoji: "🍚", desc: "粒粒分明，清淡也有锅气", price: 15, wait: 10, tastes: ["light", "rice"], spicy: 0, veggie: true, contains: [], hue: 45, popularity: 82 },
    { id: "dongyingong-mian", name: "冬阴功海鲜面", emoji: "🍜", desc: "酸辣椰香，海鲜料足很过瘾", price: 28, wait: 20, tastes: ["spicy", "noodle"], spicy: 2, veggie: false, contains: ["seafood", "cilantro"], hue: 6, popularity: 83 },
    { id: "zhaoshao-ji", name: "日式照烧鸡排饭", emoji: "🍱", desc: "甜咸照烧汁，鸡肉嫩滑超下饭", price: 24, wait: 18, tastes: ["rice"], spicy: 0, veggie: false, contains: [], hue: 32, popularity: 86 },
    { id: "jidan-guanbing", name: "鸡蛋灌饼", emoji: "🌯", desc: "酥香管饱，早餐饭点都合适", price: 8, wait: 5, tastes: ["noodle", "light"], spicy: 0, veggie: true, contains: ["cilantro"], hue: 44, popularity: 83 }
  ];

  const TASTE_BY_ID = Object.fromEntries(TASTES.map((t) => [t.id, t]));
  const DISH_BY_ID = Object.fromEntries(DISHES.map((d) => [d.id, d]));
  const DEFAULT_PREFS = Object.freeze({ budget: 25, taste: "all", time: 20 });

  const api = {
    TASTES,
    BUDGETS,
    TIME_OPTIONS,
    RESTRICTIONS,
    DISHES,
    TASTE_BY_ID,
    DISH_BY_ID,
    DEFAULT_PREFS,
    tasteLabel(id) {
      return (TASTE_BY_ID[id] && TASTE_BY_ID[id].label) || "都行";
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.AppData = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
