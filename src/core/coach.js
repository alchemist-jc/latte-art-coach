import { getPatternById } from './constants.js';

function getScoreVerdict(score) {
  if (score >= 90) {
    return {
      id: 'open_great',
      label: '咖啡馆水准',
      tone: 'great',
      cheer: '哇，这杯拉得真漂亮，多项正向工艺全在线，已经有咖啡馆里端出来的水准啦！'
    };
  }
  if (score >= 80) {
    return {
      id: 'open_good',
      label: '业余高手',
      tone: 'good',
      cheer: '嘿，这杯在业余里已经很亮眼了，拿到明确正向工艺加分，再打磨细节就能冲上咖啡馆水准！'
    };
  }
  if (score >= 70) {
    return {
      id: 'open_steady',
      label: '稳步合格',
      tone: 'steady',
      cheer: '不错哦，基础框架已经站稳，把下面这项工艺再练精一点马上冲上 80+！'
    };
  }
  return {
    id: 'open_start',
    label: '找准手感',
    tone: 'start',
    cheer: '别着急呀，拉花刚开始都是在找手感，今天这杯又帮你攒了一次好经验！'
  };
}

function pickBestPraise(metrics, videoGoodPace = false) {
  if (videoGoodPace) {
    return {
      clip: 'praise_pace',
      text: '视频里的出白时机把握得很准，融合和出图衔接得特别顺。'
    };
  }
  const dims = [
    { key: 'contrast', val: metrics.contrast ?? 0, clip: 'praise_contrast', text: '黑白对比挺干净，前面融合打底打得比较稳。' },
    { key: 'centering', val: metrics.centering ?? 0, clip: 'praise_center', text: '图案落点位置很舒服，正好落在杯子中间。' },
    { key: 'symmetry', val: metrics.symmetry ?? 0, clip: 'praise_sym', text: '左右对称抓得挺稳，杯子和拉花缸对得很直。' },
    { key: 'texture', val: metrics.texture ?? 0, clip: 'praise_texture', text: '奶泡表面光泽柔和，打发细腻度拿捏得不错。' }
  ];
  if (metrics.definition != null) {
    dims.push({
      key: 'definition',
      val: metrics.definition,
      clip: 'praise_sym',
      text: '花型轮廓清晰饱满，边缘线条利落不发糊。'
    });
  }
  dims.sort((a, b) => b.val - a.val);
  const top = dims[0];
  if ((metrics.total ?? 70) < 66 && top.val < 80) {
    return {
      clip: top.clip,
      text: '白花已经顺利浮在油脂表面了，先把下面最关键的这一步理顺，分数很快就能往上蹿。'
    };
  }
  return top;
}

const ISSUE_SPECS = {
  dry_stiff: {
    badge: '奶泡过于干硬',
    clip: 'fix_coarse_bubbles',
    focus: '前段进气缩短 1~2 秒，牛奶温度别超过 65°C，中后段保持漩涡打匀，避免厚泡发干推不动！',
    primaryTip: {
      title: '奶泡过于干硬，发绵成团难以推开',
      detail: '这是打发时进气过多或温度过高（>65°C），奶泡变干失去流动性，倒进咖啡后只会浮成一坨厚白难以与油脂融合。下次开蒸汽只在前段轻柔进气 1~2 秒，随后立刻埋深蒸汽棒高速打漩涡，手摸奶缸刚开始微烫（55~60°C）就关停，奶泡会像丝绒一样顺滑流动。'
    }
  },
  stratified: {
    badge: '奶泡分层前淡后白',
    clip: 'fix_thin_blurry',
    focus: '打奶全程保持稳定漩涡，打完立刻轻震并画圈摇匀，10~15 秒内趁匀倒出，避免前稀后白！',
    primaryTip: {
      title: '奶泡出现分层（前淡后白），花型前段偏淡、后段结块',
      detail: '这是打完奶后静置太久或摇匀不够，热奶沉底、厚泡浮在上面，导致前半段倒出偏稀发灰、后半段突然倒出一坨厚白泡。下次打奶中后段持续保持漩涡融合，出锅轻敲排泡后立刻大力画圈摇至镜面光泽，10~15 秒内果断倒完。'
    }
  },
  coarse_bubbles: {
    badge: '表面有粗糙大气泡',
    clip: 'fix_coarse_bubbles',
    focus: '蒸汽棒尖端轻贴液面听细小“嘶嘶”声 1~2 秒就够，后面埋深打漩涡，倒前在桌面轻震消泡摇至镜面！',
    primaryTip: {
      title: '表面有明显粗气泡，图案边界易破碎断裂',
      detail: '这是打发进气过猛或打完没震泡摇匀导致的。蒸汽棒刚开时喷嘴尖端轻贴液面、听细小温和的“嘶嘶”进气声 1~2 秒即可，随后微插深让牛奶高速打漩涡把大泡卷碎；出锅在桌面“咚咚”轻敲排泡，再画圈旋转至镜面反光再倒。'
    }
  },
  thin_blurry: {
    badge: '奶泡太薄边缘发虚',
    clip: 'fix_thin_blurry',
    focus: '开蒸汽时喷嘴贴近液面多进 1~2 秒空气，打好后立刻画圈摇匀再倒，花型边缘马上清晰立住！',
    primaryTip: {
      title: '奶泡太薄偏稀，图案线条发虚、容易摊开难定型',
      detail: '蒸汽棒埋得太深进气不足时，热奶多、绵密奶泡少，倒进咖啡容易化成一片雾白、边界发糊。下次开蒸汽先让喷嘴轻贴液面听 2~3 秒细微进气声，打好后充分画圈摇匀再压低出图。'
    }
  },
  washed_out: {
    badge: '融合泛白底色灰',
    clip: 'fix_washed_out',
    focus: '前半杯把奶缸抬高 4~5 厘米，细流慢慢画圈把白泡“藏”到咖啡底下，别提前冲散！',
    primaryTip: {
      title: '底色偏浅泛白，融合阶段白泡浮出太早',
      detail: '前面融合如果奶缸压得太低或水流太猛，白色奶泡会直接冲散在油脂表面导致发灰脏底。下次前半段保持细流高冲画圈融合到六分满，把表面留成干净的焦糖金色，再压低出白对比立刻惊艳。'
    }
  },
  dirty_canvas: {
    badge: '底色不匀泛白花',
    clip: 'fix_washed_out',
    focus: '前半杯把奶缸抬高 4~5 厘米细流绕圈融合，别把白泡冲散在油脂表面，底色立刻干净透亮！',
    primaryTip: {
      title: '油脂底色有泛白杂纹，画面不够洁净',
      detail: '融合时水流偏急或缸嘴压得太低，容易在焦糖油脂上留下一片片浅白杂纹。下次融合阶段把奶缸抬高一点用细水流匀速画圈，先铺出一层均匀的焦糖金色“画布”，再压低出白花型会干净很多。'
    }
  },
  too_small: {
    badge: '图案偏小（出白晚）',
    clip: 'fix_too_small',
    focus: '融合到六分满就赶紧压低缸嘴贴近液面 1 厘米，稍微加大水流，白花一下子就撑大了！',
    primaryTip: {
      title: '出白太晚，花心偏小（占比偏低）',
      detail: '这杯大部分奶泡在前面融合时沉到了杯底，杯子快满才压低奶缸导致空间不够。下次杯子到六分满就立刻把缸嘴贴到杯口液面上，稍微加大流量推白，图案面积马上翻倍！'
    }
  },
  heavy_tail: {
    badge: '收尾拖长尾（没抬高）',
    clip: 'fix_heavy_tail',
    focus: '最后收尾前先果断抬高奶缸 4~5 厘米把水流收细，再干脆笔直穿过正中，尾端立刻利落！',
    primaryTip: {
      title: '收尾时奶缸抬得不够高，拖出明显长尾或尾端滴点',
      detail: '主体花型其实已经推出来了，但最后往前收尾时奶缸位置偏低或停流稍慢，沿着中轴一直拖到了杯沿。下次收尾前左手先把杯子放平，右手迅速抬高奶缸把水流收成一根细线，干脆利落往前拉断就特别漂亮。'
    }
  },
  collapsed_shape: {
    badge: '花型散塌不规整',
    clip: 'fix_tilted',
    focus: '出白时缸嘴贴近液面稳住水流，叠层前轻停半秒再推下一层，花型轮廓马上饱满立住！',
    primaryTip: {
      title: '花型轮廓偏散，层次或边缘还不够饱满',
      detail: '出图阶段水流忽大忽小或者奶缸离开液面太远，会让花瓣散开、顶部收塌或粘连在一起。下次贴近液面一厘米匀速推白，动作放慢半拍，花型会饱满规整很多。'
    }
  },
  offset_right: {
    badge: '落点偏右',
    clip: 'fix_offset_right',
    focus: '倒奶前先把杯把摆正，拉花缸嘴往左挪半指瞄准杯子正中心，图案一下就正了！',
    primaryTip: {
      title: '图案整体偏右，出白落点没对准杯心',
      detail: '新手很容易顺着右手习惯把落奶点放偏右。下次端杯时先对齐杯口中心点，眼睛盯住正中位置下奶，别盯着奶缸嘴看，左右马上就稳稳居中。'
    }
  },
  offset_left: {
    badge: '落点偏左',
    clip: 'fix_offset_left',
    focus: '倒奶前把杯把摆正，拉花缸嘴往右挪半指瞄准杯子正中心，图案立马居中！',
    primaryTip: {
      title: '图案整体偏左，落奶位置稍微靠左了',
      detail: '下次端好杯子后，先让右手奶缸嘴对准杯口正中再压低出白，倾斜杯子时两只手保持在同一条直线上，花型立刻居中舒展。'
    }
  },
  offset_high: {
    badge: '图案偏靠上',
    clip: 'fix_offset_high',
    focus: '开始出白时缸嘴往杯子中心退一点落奶，顺着左手扶正杯子把花送回正中间！',
    primaryTip: {
      title: '图案偏靠杯口上方，下半部留白较多',
      detail: '出白时缸嘴伸得太靠前（靠近远处杯沿），图案就会挤在上面。下次在液面正中心附近落白，随着杯子慢慢放平，花型会自动停在最舒服的正中央。'
    }
  },
  offset_low: {
    badge: '图案偏靠下',
    clip: 'fix_offset_low',
    focus: '出白落点稍微往杯心偏上放一点，配合左手稳稳扶正杯身，构图就会非常舒展！',
    primaryTip: {
      title: '图案位置稍微靠下，上方空间富余',
      detail: '落奶位置偏靠近自己这一侧，导致花型偏下。下次倾斜杯子到 45° 时让缸嘴更接近液面中心偏上一点，推出图案就更饱满大方。'
    }
  },
  tilted: {
    badge: '轴线略歪斜',
    clip: 'fix_tilted',
    focus: '左手倾斜杯子的方向和右手拉花缸嘴对齐成一条直线，收尾时手腕笔直往前走别拐弯！',
    primaryTip: {
      title: '图案左右略微偏斜，中轴不够直',
      detail: '通常是左手端杯的角度和右手奶缸不在同一条中轴线上，或者收尾一瞬间手腕往旁边带了一下。下一次先对齐再倒，收尾时目光盯着杯口正前方笔直拉过。'
    }
  },
  great_next: {
    badge: '居中稳准',
    clip: 'fix_great_next',
    focus: '这杯基础已经非常稳啦！下一杯保持这个好手感，重点把收尾细流拉得更干脆，或挑战下一关新图案！',
    primaryTip: {
      title: '五项基本功都很扎实，可以往精致细节进阶',
      detail: '杯口构图、花型完整度、黑白对比和奶泡细腻度都在线。想更上一层楼，可以试试控制牛奶温度在 55~60°C，让收尾最后一笔拉出更纤细锋利的花尖。'
    }
  }
};

export function getIssueBadgeLabel(issueId, geometry = {}) {
  if (issueId === 'offset_right') return `落点偏右 ${Math.round(Math.abs(geometry.offsetXNorm || 0) * 100)}%`;
  if (issueId === 'offset_left') return `落点偏左 ${Math.round(Math.abs(geometry.offsetXNorm || 0) * 100)}%`;
  if (issueId === 'offset_high') return `图案偏上 ${Math.round(Math.abs(geometry.offsetYNorm || 0) * 100)}%`;
  if (issueId === 'offset_low') return `图案偏下 ${Math.round(Math.abs(geometry.offsetYNorm || 0) * 100)}%`;
  if (issueId === 'tilted') return `左右略歪斜`;
  if (issueId === 'coarse_bubbles' && (geometry.macroBubbleCount || 0) >= 2) {
    return `表面有 ${geometry.macroBubbleCount} 颗大泡`;
  }
  if (issueId === 'heavy_tail' && geometry.hasDripDot) {
    return '收尾拖长尾带滴点';
  }
  if (issueId === 'collapsed_shape' && (geometry.scoreFeatures?.topCleftDepth || 0) >= 0.28) {
    return '心形顶部裂口偏深';
  }
  return ISSUE_SPECS[issueId]?.badge || '居中稳准';
}

export function generatePhotoCoaching({ pattern, foamFeel, metrics, geometry = {}, issueId }) {
  const pat = getPatternById(pattern);
  const verdict = getScoreVerdict(metrics.total);
  const praise = pickBestPraise(metrics, false);
  const spec = ISSUE_SPECS[issueId] || ISSUE_SPECS.great_next;

  const strengths = [praise.text];
  if (metrics.contrast >= 84 && praise.key !== 'contrast') {
    strengths.push('焦糖色油脂底面保持得挺干净，黑白层次清楚。');
  } else if (metrics.texture >= 86 && praise.key !== 'texture') {
    strengths.push('表面几乎看不到大泡，奶泡打得挺细腻。');
  } else if ((metrics.definition ?? 0) >= 85 && praise.key !== 'definition') {
    strengths.push('花瓣边缘利落，整体造型完整清晰。');
  }

  let nextCupFocus = spec.focus;
  const earnedMeritIds = new Set((geometry.positiveMerits || []).map((pm) => pm.id));
  const isTornHeart = pat.id === 'heart' && (geometry.scoreFeatures?.topCleftDepth || 0) >= 0.28;
  if (issueId === 'great_next') {
    if (pat.id === 'solid') {
      nextCupFocus =
        metrics.total >= 80
          ? '白心基本功已经非常稳了（实心圆封顶 87 分）！下一杯结束前抬高拉花缸笔直往前拉一条细线，马上解锁 90+ 大爱心！'
          : '实心圆已经成形无明显硬伤！下一杯把边缘推得更锐利、居中更饱满，再试着抬高收尾拉出大爱心！';
    } else if (metrics.total < 90) {
      if (!earnedMeritIds.has('razor_edge')) {
        nextCupFocus = '这杯没有明显硬伤！下一杯出图时缸嘴再贴近液面 0.5 厘米并稳住流量，把花瓣边缘拉得像刀锋一样锐利，马上冲上 90+！';
      } else if (!earnedMeritIds.has('silky_gloss')) {
        nextCupFocus = '花型已经很稳了！下一杯把奶泡打得更细腻像镜面丝绸，打完多摇匀两圈，奶泡正向加分拉满就上咖啡馆水准！';
      } else if (!earnedMeritIds.has('rich_canvas')) {
        nextCupFocus = '动作已经很不错！下一杯前半段抬高细流把焦糖底色融合得更深匀，黑白高反差拉满立刻突破 90+！';
      } else if (pat.id === 'heart') {
        nextCupFocus = '大爱心已经达到业余高手水准啦！下一杯可以把心形推得更饱满尖锐，或者挑战叠出三层立体郁金香！';
      }
    } else if (pat.id === 'heart') {
      nextCupFocus = '大爱心已经达到咖啡馆水准啦！下一杯可以试试出白时轻推叠层，挑战三层立体郁金香！';
    }
  } else if (issueId === 'collapsed_shape' && isTornHeart) {
    nextCupFocus = '出白推圆大爱心后再抬高奶缸 4~5 厘米用细水流轻柔拉断，别把顶部劈得太深，心形马上饱满圆润！';
  } else if (issueId === 'collapsed_shape' && pat.id === 'tulip') {
    nextCupFocus = '郁金香推完第一层轻停半秒再往回退半厘米叠下一层，最后抬高缸嘴细流穿过，层次就不会糊在一起！';
  } else if (issueId === 'collapsed_shape' && pat.id === 'solid') {
    nextCupFocus = '出白时缸嘴稳稳贴在杯子正中心别乱晃，匀速加大流量，白泡自然就会长成规整大白圆！';
  }

  let primaryTip = { ...spec.primaryTip };
  if (issueId === 'great_next' && metrics.total < 90) {
    primaryTip = {
      title:
        pat.id === 'solid'
          ? '实心圆基本功已达业余高手，进阶花型可解锁 90+ 咖啡馆水准'
          : '无明显硬伤 · 再补齐 1~2 项正向工艺即可跨入 90+ 咖啡馆水准',
      detail:
        pat.id === 'solid'
          ? '这杯白心已经非常圆润干净，但实心圆属于第 1 关基础花型，最高封顶 87 分。下次收尾时抬高奶缸往前拉出心尖，就能挑战 90+ 咖啡馆水准！'
          : '没有明显失误是稳稳过关的基础，想拿到 90+ 咖啡馆评分，需要在「丝滑零泡镜面、刀锋级锐利花边、高反差深焦糖底、黄金居中对称、高阶立体层次」五项正向工艺上同时发力。'
    };
  } else if (issueId === 'coarse_bubbles' && (geometry.macroBubbleCount || 0) >= 2) {
    primaryTip = {
      title: `油脂表面检测到约 ${geometry.macroBubbleCount} 颗明显大气泡`,
      detail: spec.primaryTip.detail
    };
  } else if (issueId === 'heavy_tail' && geometry.hasDripDot) {
    primaryTip = {
      title: '收尾拖出细长白尾，并在杯沿附近留下滴点',
      detail: spec.primaryTip.detail
    };
  } else if (issueId === 'collapsed_shape' && isTornHeart) {
    primaryTip = {
      title: '大爱心顶部裂口偏深，花瓣像被劈开两半不够饱满',
      detail: '收尾时奶缸抬得不够高或水流偏大，容易从正中把心形顶部冲裂；同时占比略小会显得不够舒展。下次融合到六分满尽早贴近液面撑大白圆，收尾前先把奶缸抬高 4~5 厘米收成细线再轻轻向前拉断，心形立刻圆润饱满。'
    };
  } else if (issueId === 'collapsed_shape' && pat.id === 'tulip') {
    primaryTip = {
      title: '郁金香层间粘连或顶部花苞收塌',
      detail: '推完第一、二层后稍微往回退半厘米并停顿半秒，再压入顶部小爱心；最后一定要把奶缸抬高 4~5 厘米用细流笔直穿透，才不会把花心扯塌粘成一片。'
    };
  } else if (issueId === 'collapsed_shape' && pat.id === 'solid') {
    primaryTip = {
      title: '白心形状偏散，还没聚成规整圆形',
      detail: '倒奶时手腕稳住别来回晃动，融合到六分满后把奶缸嘴贴近正中心匀速推白，让白泡向四周均匀撑开，就能做出饱满的大白圆。'
    };
  }

  const tips = [primaryTip];

  // Add targeted secondary nuance tips based on real CV detections
  if (foamFeel === 'thick' && issueId !== 'coarse_bubbles' && issueId !== 'dry_stiff') {
    tips.push({
      title: '结合你的手感：奶泡偏厚怎么调',
      detail: '蒸汽进气时间减少 1~2 秒，牛奶温度别超过 60°C（手摸奶缸刚开始有点烫手就立刻关蒸汽）。'
    });
  } else if (foamFeel === 'thin' && issueId !== 'thin_blurry' && issueId !== 'stratified') {
    tips.push({
      title: '结合你的手感：奶泡偏稀怎么调',
      detail: '刚开蒸汽时喷嘴贴近液面多听 2 秒轻柔进气声，倒奶前画圈摇匀再出图。'
    });
  } else if (
    ((geometry.macroBubbleCount || 0) >= 1 || (geometry.totalCremaSmallCount || 0) >= 6) &&
    issueId !== 'coarse_bubbles'
  ) {
    const smCnt = geometry.totalCremaSmallCount || 0;
    const mbCnt = geometry.macroBubbleCount || 0;
    tips.push({
      title:
        smCnt >= 6
          ? `顺带消掉油脂表面约 ${smCnt} 颗明显小气泡`
          : mbCnt >= 2
          ? `顺带消掉表面 ${mbCnt} 颗明显小气泡`
          : '顺带消掉表面 1 颗明显大气泡',
      detail: '油脂周围还能看到明显小气泡，出图前把奶缸在桌面轻轻磕两下、画圈摇匀至镜面反光，奶泡细腻度马上拉高。'
    });
  } else if ((geometry.tailSeverity || 0) >= 0.44 && issueId !== 'heavy_tail' && pat.id !== 'solid') {
    tips.push({
      title: '收尾可以再抬高一点，避免拖尾',
      detail: '底部中轴略带一点白色收尾尾迹，拉断前左手先扶平杯子、右手再抬高两厘米，心尖/花茎会更干脆利落。'
    });
  } else if (geometry.bubbleScore >= 1.7 && issueId !== 'coarse_bubbles') {
    tips.push({
      title: '顺带消一下表面小气泡',
      detail: '油脂边缘还能看到少量小气泡，拉花前记得把奶缸在桌面轻轻磕两下、摇匀，成品光泽会更像丝绸。'
    });
  } else if (pat.id === 'tulip' && issueId !== 'great_next') {
    tips.push({
      title: '郁金香叠层小窍门',
      detail: '推完第一层轻停半秒，稍微往回退半厘米再压入第二、三层，层与层之间的咖啡金边就出来了。'
    });
  } else if (pat.id === 'rosetta' && issueId !== 'great_next') {
    tips.push({
      title: '树叶摆动小窍门',
      detail: '靠手腕放松左右轻晃，不要整条胳膊使劲，后退越稳叶片纹路越清晰。'
    });
  }

  const audioClips = [verdict.id, praise.clip, spec.clip];
  const speechScript = `${verdict.cheer} ${praise.text} 下一杯咱们只改这一件事：${nextCupFocus}`;

  return {
    issueId,
    verdict,
    strengths: strengths.slice(0, 2),
    nextCupFocus,
    tips: tips.slice(0, 3),
    audioClips,
    speechScript
  };
}

export function generateVideoCoaching({ pattern, foamFeel, metrics, geometry, issueId, videoStats }) {
  const base = generatePhotoCoaching({ pattern, foamFeel, metrics, geometry, issueId });
  const tips = [...base.tips];
  let nextCupFocus = base.nextCupFocus;
  let fixClip = base.audioClips[2];
  let praiseClip = base.audioClips[1];

  if (videoStats.firstWhitePct < 18) {
    nextCupFocus = '前 3 秒把奶缸抬高 4~5 厘米画圈融合，别急着压低出白！';
    fixClip = 'fix_vid_early';
    tips.unshift({
      title: `动作节奏：第 ${videoStats.firstWhiteTime} 秒就出白（略早）`,
      detail: '融合阶段时间偏短，油脂还没混匀就开始出白容易让底色泛灰。下次先默数三秒高流画圈融合，再压低缸嘴出图。'
    });
  } else if (videoStats.firstWhitePct > 62) {
    nextCupFocus = '融合到六分满就果断压低缸嘴出白，留足空间把图案撑饱满！';
    fixClip = 'fix_vid_late';
    tips.unshift({
      title: `动作节奏：第 ${videoStats.firstWhiteTime} 秒才出白（偏晚）`,
      detail: '前面融合时间太久，杯子快满才开始出图导致空间不够。提前两秒压低缸嘴，图案马上大一圈！'
    });
  } else {
    praiseClip = 'praise_pace';
    base.strengths.unshift(`视频里第 ${videoStats.firstWhiteTime} 秒开始出白，融合和出图节奏衔接很顺。`);
  }

  if (metrics.stability < 74) {
    if (fixClip === 'fix_great_next') {
      fixClip = 'fix_vid_shake';
      nextCupFocus = '倒奶时右手手肘自然贴近身体当支撑点，手腕一下子就稳住了！';
    }
    tips.splice(1, 0, {
      title: `手腕稳定度 ${metrics.stability} 分（有轻微晃动）`,
      detail: '悬空端奶缸容易抖，下次把右手手肘轻轻贴住身体两侧借力，水流立刻变得又直又稳。'
    });
  }

  const audioClips = [base.verdict.id, praiseClip, fixClip];
  const speechScript = `${base.verdict.cheer} ${base.strengths[0]} 下一杯咱们重点改这一件事：${nextCupFocus}`;

  return {
    issueId,
    verdict: base.verdict,
    strengths: base.strengths.slice(0, 2),
    nextCupFocus,
    tips: tips.slice(0, 3),
    audioClips,
    speechScript
  };
}
