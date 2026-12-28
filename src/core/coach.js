import { getPatternById } from './constants.js';

function getScoreVerdict(score) {
  if (score >= 88) return { label: '咖啡馆水准', tone: 'great', cheer: '这杯拉花非常漂亮，已经可以端出来请客人喝啦！' };
  if (score >= 80) return { label: '进步明显', tone: 'good', cheer: '整体很稳很有型，稍微微调一个小动作就能更惊艳！' };
  if (score >= 70) return { label: '稳步上升', tone: 'steady', cheer: '形状已经出来啦，方向完全对，下一杯照着一个小要点练就会大变样！' };
  return { label: '打好基础', tone: 'start', cheer: '别着急，拉花前二十杯都是在找手感，今天又积累了一次宝贵经验！' };
}

export function generatePhotoCoaching({ pattern, foamFeel, metrics, geometry }) {
  const pat = getPatternById(pattern);
  const verdict = getScoreVerdict(metrics.total);

  const strengths = [];
  const tips = [];

  // Praise real strong dimensions first (encouraging dad!)
  if (metrics.contrast >= 80) {
    strengths.push('油脂和白奶泡黑白分明，前期融合打底很干净。');
  }
  if (metrics.centering >= 80) {
    strengths.push('图案居中且大小合适，杯面比例看着非常舒服。');
  }
  if (metrics.symmetry >= 80) {
    strengths.push('左右对称度很稳，拉花缸和杯子对得非常直。');
  }
  if (metrics.texture >= 80) {
    strengths.push('奶泡表面光泽细腻，打发厚度拿捏得不错。');
  }
  if (strengths.length === 0) {
    strengths.push('敢于上手练习并且完整收尾，油脂基底已经保留下来了。');
  }

  // Identify #1 concrete issue based on real measured geometry & weakest metric
  let nextCupFocus = '';

  const absX = Math.abs(geometry.offsetXNorm);
  const absY = Math.abs(geometry.offsetYNorm);

  if (!geometry.hasVisibleArt || geometry.fillRatio < 0.09) {
    nextCupFocus = '融合到六分满就马上压低缸嘴，贴住咖啡液面再大流量倒白！';
    tips.push({
      title: '出白太晚，图案偏小',
      detail: '白色奶泡沉在了杯底没浮上来。下次融合到半杯多一点，就把拉花缸嘴贴近液面（离表面不到1厘米），水流稍微加大，白点一下子就浮出来了。'
    });
  } else if (absX >= 0.13) {
    const dir = geometry.offsetXNorm > 0 ? '偏右' : '偏左';
    const fixDir = geometry.offsetXNorm > 0 ? '往左移半指' : '往右移半指';
    nextCupFocus = `下一杯落点${fixDir}，让拉花缸嘴正好对准杯口正中心！`;
    tips.push({
      title: `落点略微${dir}（偏移约 ${Math.round(absX * 100)}%）`,
      detail: `这杯图案整体${dir}了。倒奶前先把杯把转到正对着自己右手边，缸嘴瞄准咖啡正中间，眼睛盯着中心点落奶，图案一下子就正了。`
    });
  } else if (Math.abs(geometry.tiltDeg) >= 6) {
    const tiltDir = geometry.tiltDeg > 0 ? '向右歪' : '向左歪';
    nextCupFocus = '倾斜杯子时两只手保持在一条直线上，收尾别拐弯！';
    tips.push({
      title: `图案轴线略微${tiltDir}（约 ${Math.abs(geometry.tiltDeg)}°）`,
      detail: '通常是左手倾斜杯子的方向和右手拉花缸嘴没有完全对齐。下一次先对准再倒，最后抬高拉尾时手腕笔直往前走。'
    });
  } else if (metrics.texture <= metrics.symmetry && metrics.texture < 80) {
    nextCupFocus = '打奶泡最后十秒只让牛奶打漩涡，别再进气，出锅震两下消气泡！';
    tips.push({
      title: '奶泡细腻度还有提升空间',
      detail: '图案边缘有少许粗糙感或微小气泡。打奶泡进气发出轻柔“滋滋”声三四秒就够了，后面把蒸汽棒插深一点让奶液充分旋转，拉花前桌面轻磕两下、摇匀再倒。'
    });
  } else if (metrics.contrast < 78) {
    nextCupFocus = '前六分满融合时把奶缸抬高 4 厘米画圈，别让白沫提前浮上来！';
    tips.push({
      title: '底色偏浅，黑白对比可以更清晰',
      detail: '融合阶段如果奶缸太低，白奶泡会混在咖啡表面让背景变灰。前一半保持细流高冲，把白泡“藏”到咖啡下面，后面压低出图对比就特别漂亮。'
    });
  } else if (absY >= 0.14) {
    const vDir = geometry.offsetYNorm > 0 ? '偏下' : '偏上';
    nextCupFocus = geometry.offsetYNorm > 0 ? '出图落点稍微往杯子中心偏上方放一点，收尾更有空间！' : '出图时往前轻推一点，让图案正好落在杯子正中！';
    tips.push({
      title: `构图位置稍微${vDir}`,
      detail: `白花在杯中的纵向位置${vDir}了一点。配合左手扶正杯子的节奏，边推边把图案送到杯心。`
    });
  } else {
    nextCupFocus =
      pat.id === 'heart'
        ? '基础爱心已经很稳了！下一杯可以试着在出白时轻轻推一下，挑战三层郁金香！'
        : pat.id === 'solid'
        ? '实心圆已经很饱满啦！下一杯结束前抬高拉花缸往前拉一条细线，就能变出大爱心！'
        : '整体控制非常稳！下一杯重点练收尾那一瞬间的果断细流，让花尖更锋利漂亮！';
  }

  // Secondary tips based on optional foam feel or pattern specifics
  if (foamFeel === 'thick') {
    tips.push({
      title: '奶泡偏厚像酸奶怎么调',
      detail: '进气时间减少 1~2 秒，牛奶温度别超过 60°C（手摸缸壁感觉刚有点烫手就立刻关蒸汽）。'
    });
  } else if (foamFeel === 'thin') {
    tips.push({
      title: '奶泡偏稀挂不住怎么调',
      detail: '蒸汽棒刚开时贴近液面多听 2 秒轻柔进气声，倒完前充分摇晃奶缸让奶泡和热奶融合均匀。'
    });
  }

  if (tips.length < 2) {
    if (pat.id === 'tulip') {
      tips.push({
        title: '郁金香叠层小窍门',
        detail: '每推完一层稍微停顿半秒再退半厘米落下一层，层与层之间就能露出好看的咖啡金边。'
      });
    } else if (pat.id === 'rosetta') {
      tips.push({
        title: '树叶摆动小窍门',
        detail: '手腕放松像轻轻摇扇子，不要整条胳膊用力抖，后退速度越慢叶片越密。'
      });
    } else {
      tips.push({
        title: '收尾提亮小动作',
        detail: '杯子快满时左手先稳稳放平，右手抬高奶缸让水流变细，顺着中心线利落穿过，心尖立刻干脆漂亮。'
      });
    }
  }

  const speechScript = `这杯${pat.name}综合得分 ${metrics.total} 分，${verdict.label}！${strengths[0]} 下一杯咱们只练这一件事：${nextCupFocus}`;

  return {
    verdict,
    strengths: strengths.slice(0, 2),
    nextCupFocus,
    tips: tips.slice(0, 3),
    speechScript
  };
}

export function generateVideoCoaching({ pattern, foamFeel, metrics, geometry, videoStats }) {
  const base = generatePhotoCoaching({ pattern, foamFeel, metrics, geometry });
  const tips = [...base.tips];
  let nextCupFocus = base.nextCupFocus;

  if (videoStats.firstWhitePct < 18) {
    nextCupFocus = '前 3 秒把奶缸抬高 4 厘米画圈融合，别急着贴近液面出白！';
    tips.unshift({
      title: `视频动作诊断：第 ${videoStats.firstWhiteTime} 秒就出白（略早）`,
      detail: '融合阶段时间偏短，油脂还没充分混匀就开始出白，容易让底色偏灰。下次先数三秒高流融合，再压低缸嘴出图。'
    });
  } else if (videoStats.firstWhitePct > 62) {
    nextCupFocus = '融合到六分满就果断压低缸嘴出白，留足时间把图案撑大！';
    tips.unshift({
      title: `视频动作诊断：第 ${videoStats.firstWhiteTime} 秒才出白（偏晚）`,
      detail: '前面融合时间占了一大半，杯子快满才开始出图导致空间不够。提前两秒压低缸嘴，图案会饱满一倍！'
    });
  } else {
    base.strengths.unshift(`出白时机很准（第 ${videoStats.firstWhiteTime} 秒开始出图，节奏把握得像老师傅）。`);
  }

  if (metrics.stability < 74) {
    tips.splice(1, 0, {
      title: `手腕稳定度 ${metrics.stability} 分（有轻微抖动）`,
      detail: '注入时右手手肘自然贴近身体两侧当支撑点，不要悬空端着，手立刻就不晃了。'
    });
  } else if (videoStats.duration < 6) {
    tips.splice(1, 0, {
      title: `拉花节奏偏快（全程仅 ${videoStats.duration} 秒）`,
      detail: '水流稍微放慢一点，全程控制在 10~14 秒左右，牛奶有足够时间温柔推开。'
    });
  }

  const pat = getPatternById(pattern);
  const speechScript = `刚才这段 ${videoStats.duration} 秒的${pat.name}视频分析好了！综合得分 ${metrics.total} 分，动作稳定度 ${metrics.stability} 分。${base.strengths[0]} 下一杯重点只改这一件事：${nextCupFocus}`;

  return {
    verdict: base.verdict,
    strengths: base.strengths.slice(0, 2),
    nextCupFocus,
    tips: tips.slice(0, 3),
    speechScript
  };
}
