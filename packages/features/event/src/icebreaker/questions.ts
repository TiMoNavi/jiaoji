export const questions = [
  {
    topic: "突然放假",
    prompt: "明天突然放假，你最想怎么过？",
    followUp: "拼一拼你们的计划，会是怎样的一天？",
  },
  {
    topic: "小小快乐",
    prompt: "最近哪件小事，让你忍不住笑了一下？",
    followUp: "这里有什么东西，也能让你们会心一笑？",
  },
  {
    topic: "隐藏技能",
    prompt: "开堂五分钟的小课，你会教什么？",
    followUp: "现场试一试，你们会怎么教对方第一步？",
  },
  {
    topic: "城市漫游",
    prompt: "朋友初来这座城，你会带他去哪儿？",
    followUp: "把你们选的两站连起来，途中想吃点什么？",
  },
  {
    topic: "灵感交换",
    prompt: "哪件事你一直想试，却还没找到搭档？",
    followUp: "先花十分钟试一试，你们会从哪里开始？",
  },
  {
    topic: "晚餐搭子",
    prompt: "晚餐只用一种食材，你会选什么？",
    followUp: "两种食材放在一起，你们会做出什么新菜？",
  },
  {
    topic: "一日店长",
    prompt: "如果可以开一天小店，你想卖什么？",
    followUp: "合开一家店，你们会给它起什么名字？",
  },
  {
    topic: "时光旅行",
    prompt: "有一台时光机，你想去看哪个瞬间？",
    followUp: "只能带回一件纪念品，你们会选什么？",
  },
  {
    topic: "周末清单",
    prompt: "不用花钱的周末，你最喜欢做什么？",
    followUp: "哪件事最适合叫上刚认识的朋友一起做？",
  },
  {
    topic: "超能力",
    prompt: "选一种只能用十分钟的超能力，你想要哪种？",
    followUp: "用上两种超能力，你们能解决什么小麻烦？",
  },
  {
    topic: "快乐收藏",
    prompt: "给你一个专属展柜，你会放什么？",
    followUp: "两件展品摆在一起，这场展览叫什么？",
  },
  {
    topic: "眼前一刻",
    prompt: "刚到现场时，你第一眼注意到了什么？",
    followUp: "用刚才看到的两样东西，编一句暗号吧。",
  },
];

export type Question = (typeof questions)[number];
