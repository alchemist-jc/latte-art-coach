export const PATTERNS = [
  {
    id: 'solid',
    name: '实心圆',
    shortName: '实心圆',
    stage: 1,
    passScore: 70,
    tagline: '练稳奶泡和居中落点',
    icon: '●',
    guideDurationSlow: 18,
    guideDurationStd: 15,
    steps: [
      {
        ratio: 0.35,
        audioSec: 5.8,
        holdSecLive: 1.2,
        title: '抬高融合',
        cue: '抬高奶缸五厘米，细流画圈融合到六分满，杯子保持倾斜。',
        visual: 'fuse',
        guideImg: './guides/solid-0.jpg',
        cupAngle: '杯倾 45°',
        pitcherPos: '抬高 5cm · 细流画圈',
        lookFor: '液面呈均匀焦糖金色，此时还看不到白点'
      },
      {
        ratio: 0.45,
        audioSec: 6.7,
        holdSecLive: 1.3,
        title: '压低注入',
        cue: '奶缸贴近液面正中心，稍微加大流量，让白点自然推开变圆。',
        visual: 'bloom',
        guideImg: './guides/solid-1.jpg',
        cupAngle: '杯倾 30°',
        pitcherPos: '贴近 1cm · 稳住加流',
        lookFor: '杯子正中出现干净小白圆，边缘利落不起泡'
      },
      {
        ratio: 0.20,
        audioSec: 5.4,
        holdSecLive: 0.9,
        title: '原地收口',
        cue: '杯子慢慢放平，原位置轻轻抬高奶缸收细水流，完成一个漂亮实心圆！',
        visual: 'cut',
        guideImg: './guides/solid-2.jpg',
        cupAngle: '杯身放平',
        pitcherPos: '原地抬高 · 细流收断',
        lookFor: '饱满大白圆居中，周围一圈完整金边、无拖尾'
      }
    ]
  },
  {
    id: 'heart',
    name: '大爱心',
    shortName: '爱心',
    stage: 2,
    passScore: 78,
    tagline: '经典入门第一杯，最有成就感',
    icon: '♥',
    guideDurationSlow: 24,
    guideDurationStd: 20,
    steps: [
      {
        ratio: 0.32,
        audioSec: 5.9,
        holdSecLive: 1.2,
        title: '高流融合',
        cue: '杯子倾斜四十五度，奶缸抬高四厘米，细流绕圈融合到六分满。',
        visual: 'fuse',
        guideImg: './guides/heart-0.jpg',
        cupAngle: '杯倾 45°',
        pitcherPos: '抬高 4cm · 细流绕圈',
        lookFor: '液面到六分满，底色焦糖均匀无白斑'
      },
      {
        ratio: 0.42,
        audioSec: 7.1,
        holdSecLive: 1.2,
        title: '贴面推白',
        cue: '奶缸压低几乎贴住杯口，稳在液面正中心，稍大水流把白色圆心撑饱满。',
        visual: 'bloom',
        guideImg: './guides/heart-1.jpg',
        cupAngle: '杯倾 35°',
        pitcherPos: '贴近杯口 · 稍大水流',
        lookFor: '正中白心向外撑大，顶部开始微微内凹'
      },
      {
        ratio: 0.12,
        audioSec: 5.3,
        holdSecLive: 1.0,
        title: '扶正杯身',
        cue: '液面快到八分满时，左手稳稳把杯子放平，水流先别停。',
        visual: 'push',
        guideImg: './guides/heart-2.jpg',
        cupAngle: '慢慢放平',
        pitcherPos: '保持低位 · 水流不停',
        lookFor: '白心变饱满双圆瓣，底部仍圆润、准备收尾'
      },
      {
        ratio: 0.14,
        audioSec: 5.4,
        holdSecLive: 0.9,
        title: '抬高收尾',
        cue: '奶缸迅速抬高收细水流，顺着正中线果断向前拉出心尖！',
        visual: 'cut',
        guideImg: './guides/heart-3.jpg',
        cupAngle: '杯身平稳',
        pitcherPos: '抬高 5cm · 细线前拉',
        lookFor: '左右对称饱满，心尖利落干脆、不拖粗白尾'
      }
    ]
  },
  {
    id: 'tulip',
    name: '三层郁金香',
    shortName: '郁金香',
    stage: 3,
    passScore: 82,
    tagline: '掌握推压叠层与节奏感',
    icon: '🌷',
    guideDurationSlow: 23,
    guideDurationStd: 20,
    steps: [
      {
        ratio: 0.28,
        audioSec: 6.2,
        holdSecLive: 1.2,
        title: '柔和融合',
        cue: '倾斜杯身，抬高奶缸画圈融合到五分满，留足叠层空间。',
        visual: 'fuse',
        guideImg: './guides/tulip-0.jpg',
        cupAngle: '杯倾 45°',
        pitcherPos: '抬高 4~5cm · 细流融合',
        lookFor: '液面停在五分满，给后面叠三层留足余量'
      },
      {
        ratio: 0.26,
        audioSec: 5.5,
        holdSecLive: 1.1,
        title: '第一层底座',
        cue: '压低缸嘴落点偏前，推出第一朵饱满的白弧，然后轻停半秒。',
        visual: 'bloom',
        guideImg: './guides/tulip-1.jpg',
        cupAngle: '杯倾 35°',
        pitcherPos: '贴面推白 · 停顿半秒',
        lookFor: '杯底形成第一道 U 形大白弧，包住中间油脂'
      },
      {
        ratio: 0.28,
        audioSec: 6.5,
        holdSecLive: 1.2,
        title: '推叠二三层',
        cue: '稍微往回退半厘米，再轻轻往前推入第二层和第三层心形花苞。',
        visual: 'push',
        guideImg: './guides/tulip-2.jpg',
        cupAngle: '渐放平杯',
        pitcherPos: '后退半厘米 · 轻推叠层',
        lookFor: '三层花瓣由大到小套叠清楚，层间留有细金边'
      },
      {
        ratio: 0.18,
        audioSec: 4.9,
        holdSecLive: 0.9,
        title: '拉高穿透',
        cue: '抬高拉花缸收细水流，笔直穿过三层中心收尾！',
        visual: 'cut',
        guideImg: './guides/tulip-3.jpg',
        cupAngle: '杯身放平',
        pitcherPos: '抬高 5cm · 细流直穿',
        lookFor: '顶瓣收出俏丽小爱心，中轴细直且底端干净收断'
      }
    ]
  },
  {
    id: 'rosetta',
    name: '经典树叶',
    shortName: '树叶',
    stage: 4,
    passScore: 85,
    tagline: '手腕轻摆出纹路，进阶高手',
    icon: '🌿',
    guideDurationSlow: 23,
    guideDurationStd: 19,
    steps: [
      {
        ratio: 0.28,
        audioSec: 6.2,
        holdSecLive: 1.2,
        title: '充分融合',
        cue: '抬高拉花缸绕圈融合至五六分满，把油脂基底打均匀。',
        visual: 'fuse',
        guideImg: './guides/rosetta-0.jpg',
        cupAngle: '杯倾 45°',
        pitcherPos: '抬高 4~5cm · 匀速融合',
        lookFor: '焦糖油脂深匀透亮，约五六分满、表面零杂纹'
      },
      {
        ratio: 0.24,
        audioSec: 6.0,
        holdSecLive: 1.2,
        title: '底座出纹',
        cue: '压低缸嘴贴近液面中下位置，稳定出白后手腕开始小幅左右轻摆。',
        visual: 'bloom',
        guideImg: './guides/rosetta-1.jpg',
        cupAngle: '杯倾 35°',
        pitcherPos: '贴面中下 · 手腕轻摆',
        lookFor: '中下方展开 3~4 对对称白叶纹，向两侧包裹'
      },
      {
        ratio: 0.30,
        audioSec: 5.1,
        holdSecLive: 1.2,
        title: '边摆边后退',
        cue: '保持放松均匀的左右摆动，一边摆一边慢慢向杯沿后退。',
        visual: 'push',
        guideImg: './guides/rosetta-2.jpg',
        cupAngle: '渐放平杯',
        pitcherPos: '均匀轻摆 · 稳步后退',
        lookFor: '叶纹沿中轴笔直向上铺满，左右叶片疏密均匀'
      },
      {
        ratio: 0.18,
        audioSec: 5.0,
        holdSecLive: 0.9,
        title: '停摆高收',
        cue: '退到边缘停住摆动，抬高细流顺着叶脉笔直穿过收尾！',
        visual: 'cut',
        guideImg: './guides/rosetta-3.jpg',
        cupAngle: '杯身放平',
        pitcherPos: '停摆抬高 · 沿脉直穿',
        lookFor: '顶部带小巧爱心叶尖，中脉笔直贯穿、不拖底尾'
      }
    ]
  },
  {
    id: 'free',
    name: '自由练习',
    shortName: '自由',
    stage: 0,
    passScore: 75,
    tagline: '随心拉一杯，照样打分给建议',
    icon: '☕',
    guideDurationSlow: 18,
    guideDurationStd: 15,
    steps: [
      { ratio: 0.33, audioSec: 5.8, holdSecLive: 1.2, title: '融合打底', cue: '高流绕圈融合到六分满。', visual: 'fuse', guideImg: './guides/heart-0.jpg', cupAngle: '杯倾 45°', pitcherPos: '抬高 5cm · 细流', lookFor: '液面焦糖均匀' },
      { ratio: 0.45, audioSec: 6.5, holdSecLive: 1.2, title: '贴面出图', cue: '压低缸嘴贴近液面，稳住水流画出你喜欢的图案。', visual: 'bloom', guideImg: './guides/heart-1.jpg', cupAngle: '杯倾 30°', pitcherPos: '贴面 1cm · 稳流', lookFor: '白花清晰居中' },
      { ratio: 0.22, audioSec: 5.2, holdSecLive: 0.9, title: '抬高收尾', cue: '扶正杯子，抬高细流干脆收尾。', visual: 'cut', guideImg: './guides/heart-3.jpg', cupAngle: '杯身放平', pitcherPos: '抬高 5cm · 细流收尾', lookFor: '收口干净利落' }
    ]
  }
];

export const FOAM_FEELS = [
  { id: 'unknown', label: '不选也可以' },
  { id: 'silky', label: '刚好绵密' },
  { id: 'thick', label: '偏厚像酸奶' },
  { id: 'thin', label: '偏稀水感' }
];

export const SAMPLE_PHOTOS = [
  {
    id: 'sample-beginner',
    title: '第一周 · 初学爱心',
    subtitle: '偏右且略小，看看教练怎么挑毛病',
    pattern: 'heart',
    foamFeel: 'thick',
    url: './samples/beginner-heart.jpg'
  },
  {
    id: 'sample-heart',
    title: '第三周 · 饱满大爱心',
    subtitle: '居中对称，对比清晰',
    pattern: 'heart',
    foamFeel: 'silky',
    url: './samples/classic-heart.jpg'
  },
  {
    id: 'sample-tulip',
    title: '进阶 · 三层郁金香',
    subtitle: '分层清楚，油脂浓郁',
    pattern: 'tulip',
    foamFeel: 'silky',
    url: './samples/three-tulip.jpg'
  }
];

export const SAMPLE_VIDEO = {
  id: 'sample-pour-video',
  title: '示范动作视频 · 9秒爱心拉花',
  subtitle: '自动拆解融合、出白、收尾四个关键帧',
  pattern: 'heart',
  foamFeel: 'silky',
  url: './samples/pour-demo.mp4'
};

export const CALIBRATION_SAMPLES = [
  {
    id: 'cal-too-small',
    title: '图案偏小（出白晚）',
    subtitle: '融合太满才贴面，花心只有一小点',
    pattern: 'heart',
    foamFeel: 'unknown',
    expectedIssue: 'too_small',
    url: './samples/cal-too-small.jpg'
  },
  {
    id: 'cal-washed-out',
    title: '底色发灰（融合脏）',
    subtitle: '白泡提前浮散，黑白对比弱',
    pattern: 'heart',
    foamFeel: 'unknown',
    expectedIssue: 'washed_out',
    url: './samples/cal-washed-out.jpg'
  },
  {
    id: 'cal-coarse-bubbles',
    title: '奶泡过厚起大泡',
    subtitle: '像酸奶推不开，表面明显粗泡',
    pattern: 'heart',
    foamFeel: 'unknown',
    expectedIssue: 'coarse_bubbles',
    url: './samples/cal-coarse-bubbles.jpg'
  },
  {
    id: 'cal-thin-blurry',
    title: '奶泡偏稀边缘散',
    subtitle: '进气不足发水，花边模糊不清',
    pattern: 'heart',
    foamFeel: 'unknown',
    expectedIssue: 'thin_blurry',
    url: './samples/cal-thin-blurry.jpg'
  },
  {
    id: 'cal-heavy-tail',
    title: '收尾没抬高拖粗尾',
    subtitle: '水流太粗穿过底端，把心尖拖变形',
    pattern: 'heart',
    foamFeel: 'unknown',
    expectedIssue: 'heavy_tail',
    url: './samples/cal-heavy-tail.jpg'
  },
  {
    id: 'cal-failed-tulip',
    title: '中轴粘连塌顶郁金香（防虚高）',
    subtitle: '检验粘连郁金香识别 + 拖长尾滴点 + 诚实打分',
    pattern: 'tulip',
    foamFeel: 'unknown',
    expectedIssue: 'heavy_tail',
    url: './samples/cal-failed-tulip.jpg'
  },
  {
    id: 'cal-tilt-wood',
    title: '斜拍校准 · 45°木桌白杯树叶',
    subtitle: '检验暖色木桌与斜拍椭圆杯面贴合',
    pattern: 'rosetta',
    foamFeel: 'unknown',
    expectedIssue: 'great_next',
    url: './samples/cal-tilt-wood.jpg'
  },
  {
    id: 'cal-tilt-marble',
    title: '斜拍校准 · 竖图40°石台爱心',
    subtitle: '检验竖构图斜拍智能居中与椭圆检测',
    pattern: 'heart',
    foamFeel: 'unknown',
    expectedIssue: 'great_next',
    url: './samples/cal-tilt-marble.jpg'
  }
];

export const VOICE_PERSONAS = [
  { id: 'xiaoxiao', name: '温柔女教练 · 晓晓', desc: '亲切柔和、耐心鼓励，最贴近真人聊天感' },
  { id: 'yunxi', name: '阳光男教练 · 云希', desc: '清晰沉稳、温暖自然，像咖啡馆老师傅陪练' }
];

export const CHINA_LLM_PRESETS = [
  {
    id: 'qwen',
    name: '阿里云百炼 · 通义千问 Qwen-VL',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-vl-plus',
    hint: '国内直连无需VPN，新用户有免费额度'
  },
  {
    id: 'zhipu',
    name: '智谱清言 · GLM-4V-Flash',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4v-flash',
    hint: '国内直连，视觉模型性价比高'
  },
  {
    id: 'doubao',
    name: '火山引擎 · 豆包视觉模型',
    endpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    model: 'doubao-1-5-vision-pro-32k-250115',
    hint: '字节跳动国内节点，速度极快'
  },
  {
    id: 'ollama',
    name: '本地私有部署 · Ollama / vLLM',
    endpoint: 'http://127.0.0.1:11434/v1/chat/completions',
    model: 'qwen2.5vl:7b',
    hint: '完全局域网运行，零费用不联网'
  }
];

export const LEVELS = [
  { minCups: 0, minAvg: 0, title: '拉花新秀', badge: '🌱', desc: '万事开头难，先练稳每一杯奶泡' },
  { minCups: 3, minAvg: 70, title: '稳步入门', badge: '☕', desc: '已经摸到融合与出白的门道啦' },
  { minCups: 8, minAvg: 77, title: '爱心熟手', badge: '❤️', desc: '每天一杯，手腕越来越稳了' },
  { minCups: 16, minAvg: 82, title: '家庭咖啡师', badge: '🏆', desc: '家里就能做出咖啡馆水准的拿铁' },
  { minCups: 30, minAvg: 86, title: '拉花匠人', badge: '👑', desc: '拉花游刃有余，可以教邻居啦' }
];

export function getPatternById(id) {
  return PATTERNS.find((p) => p.id === id) || PATTERNS[1];
}

export function getLevelForStats(totalCups, avgScore) {
  let current = LEVELS[0];
  for (const lv of LEVELS) {
    if (totalCups >= lv.minCups && avgScore >= lv.minAvg) {
      current = lv;
    }
  }
  return current;
}
