/**
 * main.js — UI 交互与实验控制
 *
 * 职责：
 *   - 维护单步变换实验（左侧工作区）与矩阵组合实验（高级实验区）的状态。
 *   - 把滑块、矩阵输入、按钮事件转换为矩阵状态变化。
 *   - 调用 MatrixMath 计算、CanvasRenderer 绘制、AnimationController 播放动画。
 *   - 更新矩阵读数、坐标表格与学习说明。
 */
(function () {
  'use strict';

  var MM = window.MatrixMath;
  var AnimationNS = window.Animation;
  var AnimationController = AnimationNS.AnimationController;
  var Easing = AnimationNS.Easing;

  /* ====================================================================== */
  /* 基础辅助                                                                */
  /* ====================================================================== */

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  /** 显示用固定小数（Unicode 减号）。 */
  function fixed(value, digits) {
    return MM.formatFixed(value, digits === undefined ? 2 : digits).replace('-', '−');
  }

  /** 显示用去尾零小数（Unicode 减号）。 */
  function trimNum(value, digits) {
    return MM.formatTrim(value, digits === undefined ? 2 : digits).replace('-', '−');
  }

  /** 示例计算中，负数用括号括起来。 */
  function wrap(value, digits) {
    var d = digits === undefined ? 2 : digits;
    var rounded = MM.round(value, d);
    var text = fixed(rounded, d);
    return rounded < 0 ? '(' + text + ')' : text;
  }

  function signed(value, digits) {
    var d = digits === undefined ? 2 : digits;
    var rounded = MM.round(value, d);
    return (rounded > 0 ? '+' : '') + fixed(rounded, d);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  var CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧'];

  /**
   * 生成一个带方括号的数学矩阵 HTML。
   * 输入：rows — 3×3 的字符串/HTML 数组（按行）
   *       options — { size: 'xs'|'sm'|'md'|'lg', fixedRow: 行索引（淡化显示）, className }
   * 输出：HTML 字符串
   */
  function matrixMarkup(rows, options) {
    var opts = options || {};
    var size = opts.size || 'md';
    var fixedRow = opts.fixedRow === undefined ? -1 : opts.fixedRow;
    var html = '<span class="matrix matrix--' + size + (opts.className ? ' ' + opts.className : '') + '">';
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 3; c++) {
        var cls = 'matrix-entry' + (r === fixedRow ? ' is-fixed' : '');
        html += '<span class="' + cls + '">' + rows[r][c] + '</span>';
      }
    }
    return html + '</span>';
  }

  /** 将数值矩阵转换为两位小数的显示行。 */
  function numericRows(matrix, digits) {
    var d = digits === undefined ? 2 : digits;
    return matrix.map(function (row) {
      return row.map(function (value) { return fixed(value, d); });
    });
  }

  /* ====================================================================== */
  /* 变换元数据                                                              */
  /* ====================================================================== */

  var TYPE_ORDER = ['identity', 'rotation', 'scaling', 'shearing', 'reflection', 'translation'];

  var TRANSFORMS = {
    identity: {
      name: '恒等变换',
      en: 'Identity Matrix',
      tabEn: 'Identity',
      symbol: 'I',
      tabGlyph: 'I',
      defaults: function () { return {}; }
    },
    rotation: {
      name: '旋转',
      en: 'Rotation',
      symbol: 'R',
      tabGlyph: 'R',
      defaults: function () { return { angle: 0 }; }
    },
    scaling: {
      name: '缩放',
      en: 'Scaling',
      symbol: 'S',
      tabGlyph: 'S',
      defaults: function () { return { sx: 1, sy: 1, uniform: false }; }
    },
    shearing: {
      name: '剪切',
      en: 'Shearing',
      symbol: 'H',
      tabGlyph: 'Sh',
      defaults: function () { return { shx: 0, shy: 0 }; }
    },
    reflection: {
      name: '反射',
      en: 'Reflection',
      symbol: 'F',
      tabGlyph: 'F',
      defaults: function () { return { axis: 'x' }; }
    },
    translation: {
      name: '平移',
      en: 'Translation',
      symbol: 'T',
      tabGlyph: 'T',
      defaults: function () { return { tx: 0, ty: 0 }; }
    }
  };

  var PARAM_RANGES = {
    angle: [-360, 360],
    sx: [-3, 3],
    sy: [-3, 3],
    shx: [-2, 2],
    shy: [-2, 2],
    tx: [-5, 5],
    ty: [-5, 5]
  };

  var AXIS_NAMES = { x: 'X 轴', y: 'Y 轴', origin: '原点' };

  var SAMPLE_POINTS = [
    { tag: 'O', label: '原点', x: 0, y: 0, key: false },
    { tag: 'E₁', label: 'E₁', x: 1, y: 0, key: false },
    { tag: 'E₂', label: 'E₂', x: 0, y: 1, key: false },
    { tag: 'P', label: 'P<span class="point-note">（示例点）</span>', x: 1, y: 1, key: true }
  ];

  function paramDecimals(key) {
    return key === 'angle' ? 1 : 2;
  }

  /** 参数输入框/滑块显示文本（ASCII 减号，保证 number/range 输入可用）。 */
  function paramText(key, value) {
    return MM.formatTrim(Number(value), paramDecimals(key));
  }

  function clampParam(key, value) {
    var range = PARAM_RANGES[key] || [-9999, 9999];
    return MM.clamp(value, range[0], range[1]);
  }

  /* ====================================================================== */
  /* DOM 引用                                                                */
  /* ====================================================================== */

  var el = {
    headerType: $('#header-type'),
    headerSymbol: $('#header-type-symbol'),
    headerName: $('#header-type-name'),
    headerEn: $('#header-type-en'),
    headerMatrix: $('#header-matrix'),

    mainCanvas: $('#main-canvas'),
    canvasSummary: $('#canvas-summary'),
    coordBody: $('#coord-body'),

    tabs: $('#transform-tabs'),
    presetTitle: $('#preset-title'),
    presetSummary: $('#preset-summary'),
    presetPanel: $('#preset-panel'),
    desyncHint: $('#desync-hint'),

    matrixInputs: $all('#matrix-inputs input'),
    matrixDet: $('#matrix-det'),
    matrixOrientation: $('#matrix-orientation'),
    matrixInvertibility: $('#matrix-invertibility'),

    playPill: $('#play-state-pill'),
    btnPlay: $('#btn-play'),
    playLabel: $('#play-label'),
    btnPause: $('#btn-pause'),
    btnApply: $('#btn-apply'),
    btnReset: $('#btn-reset'),
    btnRestore: $('#btn-restore'),
    mainProgress: $('#main-progress'),
    mainProgressFill: $('#main-progress-fill'),
    playbackStatus: $('#playback-status'),

    learnBadge: $('#learn-badge'),
    learnContent: $('#learn-content'),

    compCanvas: $('#comp-canvas'),
    compLegend: $('#comp-legend'),
    compCanvasChip: $('#comp-canvas-chip'),
    compProductLabel: $('#comp-product-label'),
    compDet: $('#comp-det'),
    compFormulaChain: $('#comp-formula-chain'),
    compProduct: $('#comp-product'),
    compFormulaNote: $('#comp-formula-note'),
    compStepCount: $('#comp-step-count'),
    compSteps: $('#comp-steps'),
    compAddType: $('#comp-add-type'),
    compAddBtn: $('#comp-add-btn'),
    compExample: $('#comp-example'),
    compClear: $('#comp-clear'),
    compPlay: $('#comp-play'),
    compPlayLabel: $('#comp-play-label'),
    compPause: $('#comp-pause'),
    compReset: $('#comp-reset'),
    compProgress: $('#comp-progress'),
    compProgressFill: $('#comp-progress-fill'),
    compPlaybackStatus: $('#comp-playback-status'),
    compCompareBody: $('#comp-compare-body')
  };

  /* ====================================================================== */
  /* 状态与核心对象                                                          */
  /* ====================================================================== */

  var state = {
    type: 'rotation',
    params: { angle: 30 },
    matrix: MM.rotationMatrix(30),
    custom: false,
    view: { showGrid: true, showAxes: true, showOriginal: true },
    playState: 'ready',
    animProgress: 0,
    animTarget: null
  };

  var mainRenderer = new window.CanvasRenderer(el.mainCanvas, state.view);
  // 组合实验画布使用更广的视野，保证默认示例（放大 2 倍并剪切后）的图形完整可见
  var compRenderer = new window.CanvasRenderer(el.compCanvas, Object.assign({ viewWidth: 15.5, viewHeight: 12.8 }, state.view));
  var mainAnim = new AnimationController();
  var compAnim = new AnimationController();

  /* ====================================================================== */
  /* 描述文本                                                                */
  /* ====================================================================== */

  function describeTransform(type, params) {
    var p = params || {};
    switch (type) {
      case 'rotation':
        return '旋转 ' + trimNum(p.angle, 1) + '°';
      case 'scaling':
        return '缩放 sx = ' + trimNum(p.sx, 2) + '，sy = ' + trimNum(p.sy, 2);
      case 'shearing':
        return '剪切 shx = ' + trimNum(p.shx, 2) + '，shy = ' + trimNum(p.shy, 2);
      case 'reflection':
        return '关于 ' + (AXIS_NAMES[p.axis] || 'X 轴') + '反射';
      case 'translation':
        return '平移 (' + trimNum(p.tx, 2) + ', ' + trimNum(p.ty, 2) + ')';
      case 'identity':
      default:
        return '恒等变换';
    }
  }

  function getPresetSummary(type, params) {
    var p = params || {};
    switch (type) {
      case 'rotation':
        return 'θ = ' + trimNum(p.angle, 1) + '°';
      case 'scaling':
        return 'sx = ' + trimNum(p.sx, 2) + ' · sy = ' + trimNum(p.sy, 2);
      case 'shearing':
        return 'shx = ' + trimNum(p.shx, 2) + ' · shy = ' + trimNum(p.shy, 2);
      case 'reflection':
        return '关于 ' + (AXIS_NAMES[p.axis] || 'X 轴') + '反射';
      case 'translation':
        return 'tx = ' + trimNum(p.tx, 2) + ' · ty = ' + trimNum(p.ty, 2);
      case 'identity':
      default:
        return 'I（无参数）';
    }
  }

  function currentDescription() {
    return state.custom ? '自定义矩阵' : describeTransform(state.type, state.params);
  }

  /* ====================================================================== */
  /* 单步实验：动态界面刷新                                                  */
  /* ====================================================================== */

  function updateHeaderMeta() {
    var info = TRANSFORMS[state.type];
    el.headerType.classList.toggle('is-custom', state.custom);
    el.headerSymbol.textContent = state.custom ? 'M' : info.symbol;
    el.headerName.textContent = state.custom ? '自定义矩阵' : info.name;
    el.headerEn.textContent = state.custom ? 'Custom Matrix' : info.en;
  }

  function updateHeaderMatrix() {
    el.headerMatrix.innerHTML = matrixMarkup(numericRows(state.matrix, 2), { size: 'md', fixedRow: 2 });
  }

  /** 仅更新预设标签的选中样式（自定义矩阵时不选中任何标签）。 */
  function updateTabStates() {
    $all('.transform-tab', el.tabs).forEach(function (tab) {
      var active = !state.custom && tab.dataset.transform === state.type;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
  }

  function updateCanvasSummary() {
    el.canvasSummary.textContent = state.custom
      ? '自定义矩阵 M'
      : describeTransform(state.type, state.params);
  }

  function updateCoordTable() {
    var rows = '';
    SAMPLE_POINTS.forEach(function (point) {
      var mapped = MM.transformPoint(state.matrix, point.x, point.y);
      rows +=
        '<tr class="' + (point.key ? 'is-key' : '') + '">' +
          '<td><span class="coord-point"><span class="coord-tag">' + point.tag + '</span><span>' + point.label + '</span></span></td>' +
          '<td><span class="coord-value coord-value--before">(' + fixed(point.x) + ', ' + fixed(point.y) + ')</span></td>' +
          '<td class="col-homog"><span class="coord-value coord-value--before">(' + fixed(point.x) + ', ' + fixed(point.y) + ', 1.00)<sup>T</sup></span></td>' +
          '<td><span class="coord-value coord-value--after">(' + fixed(mapped.x) + ', ' + fixed(mapped.y) + ')</span></td>' +
        '</tr>';
    });
    el.coordBody.innerHTML = rows;
  }

  function updateMatrixReadouts() {
    var active = document.activeElement;
    el.matrixInputs.forEach(function (input) {
      if (input === active) return;
      var r = Number(input.dataset.row);
      var c = Number(input.dataset.col);
      input.value = MM.formatTrim(state.matrix[r][c], 3);
      input.classList.remove('is-invalid');
    });
  }

  function updateMatrixStats() {
    var detA = MM.linearDeterminant(state.matrix);
    var singular = Math.abs(detA) < 1e-6;

    el.matrixDet.textContent = fixed(detA, 2);
    el.matrixDet.classList.toggle('is-flip', detA < -1e-6);

    if (singular) {
      el.matrixOrientation.textContent = '退化为 0';
      el.matrixOrientation.className = 'is-warn';
      el.matrixInvertibility.textContent = '奇异 · 不可逆';
      el.matrixInvertibility.className = 'is-warn';
    } else {
      el.matrixOrientation.textContent = detA > 0 ? '保持定向' : '翻转定向';
      el.matrixOrientation.className = detA > 0 ? '' : 'is-flip';
      el.matrixInvertibility.textContent = '可逆';
      el.matrixInvertibility.className = '';
    }
  }

  /**
   * 同步预设参数区域的所有控件显示。
   * 正在输入的控件不会被覆盖，避免打断用户输入。
   */
  function updateParamControls() {
    var type = state.type;
    var p = state.params;
    var active = document.activeElement;
    var controls = $all('[data-param]', el.presetPanel);

    controls.forEach(function (input) {
      var key = input.dataset.param;
      if (!(key in p)) return;
      if (input.type === 'checkbox') {
        if (input !== active) input.checked = !!p[key];
        return;
      }
      if (input === active) return;
      input.value = paramText(key, p[key]);
      input.classList.remove('is-invalid');
    });

    // 旋转快捷角度
    $all('[data-quick-angle]', el.presetPanel).forEach(function (btn) {
      var target = Number(btn.dataset.quickAngle);
      btn.classList.toggle('is-active', Math.abs(Number(p.angle) - target) < 0.05);
    });

    // 缩放快捷倍数
    $all('[data-quick-scale]', el.presetPanel).forEach(function (btn) {
      var factor = Number(btn.dataset.quickScale);
      btn.classList.toggle('is-active', Math.abs(p.sx - factor) < 0.051 && Math.abs(p.sy - factor) < 0.051);
    });

    // 剪切快捷按钮
    $all('[data-quick-shear]', el.presetPanel).forEach(function (btn) {
      var mode = btn.dataset.quickShear;
      if (mode === 'clear') {
        btn.classList.toggle('is-active', Math.abs(p.shx) < 0.026 && Math.abs(p.shy) < 0.026);
      } else if (mode === 'shx:0.5') {
        btn.classList.toggle('is-active', Math.abs(p.shx - 0.5) < 0.026 && Math.abs(p.shy) < 0.026);
      } else if (mode === 'shy:0.5') {
        btn.classList.toggle('is-active', Math.abs(p.shy - 0.5) < 0.026 && Math.abs(p.shx) < 0.026);
      }
    });

    // 反射轴按钮
    $all('[data-reflection-axis]', el.presetPanel).forEach(function (btn) {
      btn.classList.toggle('is-active', p.axis === btn.dataset.reflectionAxis);
    });

    el.presetTitle.textContent = '参数设置 · ' + TRANSFORMS[type].name;
    el.presetSummary.textContent = getPresetSummary(type, p);

    var block = el.presetPanel.closest('.preset-block');
    if (block) block.classList.toggle('is-desynced', state.custom);
    el.desyncHint.hidden = !state.custom;
  }

  /**
   * 刷新单步实验的所有动态读数与画布（不重建参数面板）。
   * 动画逐帧调用时也走这里，因此读数与图形始终一致。
   */
  function renderMainDynamic() {
    mainRenderer.setMatrix(state.matrix);
    updateHeaderMeta();
    updateTabStates();
    updateHeaderMatrix();
    updateCanvasSummary();
    updateCoordTable();
    updateLearning();
    updateMatrixReadouts();
    updateMatrixStats();
    updateParamControls();
  }

  /* ====================================================================== */
  /* 单步实验：学习说明内容                                                  */
  /* ====================================================================== */

  function getFormula(type, params, custom) {
    var p = params || {};
    if (custom) {
      return {
        rows: [
          ['<span class="m-var">a</span>', '<span class="m-var">b</span>', '<span class="m-var">t<sub>x</sub></span>'],
          ['<span class="m-var">c</span>', '<span class="m-var">d</span>', '<span class="m-var">t<sub>y</sub></span>'],
          ['0', '0', '1']
        ],
        caption: '手动编辑的仿射矩阵：左上 2×2 的 a、b、c、d 控制旋转、缩放、剪切与反射，第三列 t<sub>x</sub>、t<sub>y</sub> 控制平移。'
      };
    }

    switch (type) {
      case 'rotation':
        return {
          rows: [
            ['<span class="m-fn">cos</span> <span class="m-var">θ</span>', '<span class="m-fn">−sin</span> <span class="m-var">θ</span>', '0'],
            ['<span class="m-fn">sin</span> <span class="m-var">θ</span>', '<span class="m-fn">cos</span> <span class="m-var">θ</span>', '0'],
            ['0', '0', '1']
          ],
          caption: 'θ = ' + trimNum(p.angle, 1) + '°（逆时针为正，负值为顺时针）。θ 同时决定两条坐标轴基向量旋转后的方向，t<sub>x</sub> = t<sub>y</sub> = 0。'
        };
      case 'scaling':
        return {
          rows: [
            ['<span class="m-var">s<sub>x</sub></span>', '0', '0'],
            ['0', '<span class="m-var">s<sub>y</sub></span>', '0'],
            ['0', '0', '1']
          ],
          caption: 's<sub>x</sub>、s<sub>y</sub> 分别沿 X、Y 轴缩放：|s| > 1 放大，0 < |s| < 1 缩小，s < 0 时同时翻转方向。'
        };
      case 'shearing':
        return {
          rows: [
            ['1', '<span class="m-var">sh<sub>x</sub></span>', '0'],
            ['<span class="m-var">sh<sub>y</sub></span>', '1', '0'],
            ['0', '0', '1']
          ],
          caption: 'sh<sub>x</sub> 为水平剪切系数，sh<sub>y</sub> 为垂直剪切系数；一个坐标会影响另一个坐标，图形的面积保持不变。'
        };
      case 'reflection':
        if (p.axis === 'y') {
          return {
            rows: [['−1', '0', '0'], ['0', '1', '0'], ['0', '0', '1']],
            caption: '关于 Y 轴的反射：x 坐标取相反数，y 坐标保持不变。矩阵元素只包含 1、−1 和 0。'
          };
        }
        if (p.axis === 'origin') {
          return {
            rows: [['−1', '0', '0'], ['0', '−1', '0'], ['0', '0', '1']],
            caption: '关于原点的反射：x、y 坐标同时取相反数，效果等同于绕原点旋转 180°，但矩阵行列式为 +1。'
          };
        }
        return {
          rows: [['1', '0', '0'], ['0', '−1', '0'], ['0', '0', '1']],
          caption: '关于 X 轴的反射：y 坐标取相反数，x 坐标保持不变。矩阵元素只包含 1、−1 和 0。'
        };
      case 'translation':
        return {
          rows: [
            ['1', '0', '<span class="m-var">t<sub>x</sub></span>'],
            ['0', '1', '<span class="m-var">t<sub>y</sub></span>'],
            ['0', '0', '1']
          ],
          caption: '平移写在齐次坐标的第三列：t<sub>x</sub> = ' + trimNum(p.tx, 2) + '，t<sub>y</sub> = ' + trimNum(p.ty, 2) + '。末行 0 0 1 让平移也可以用矩阵乘法表示。'
        };
      case 'identity':
      default:
        return {
          rows: [['1', '0', '0'], ['0', '1', '0'], ['0', '0', '1']],
          caption: 'I 是 3×3 单位矩阵：主对角线为 1，其余为 0。它对任何向量都满足 I · P = P。'
        };
    }
  }

  function getReason(type, custom) {
    if (custom) {
      return '当前矩阵由你手动编辑，图形的每个顶点仍按 x′ = a·x + b·y + t<sub>x</sub>、y′ = c·x + d·y + t<sub>y</sub> 真实计算。改变 a、b、c、d 会重新组合两条坐标轴的方向与长度，改变 t<sub>x</sub>、t<sub>y</sub> 则整体平移图形。';
    }
    switch (type) {
      case 'rotation':
        return '旋转矩阵的两列分别是旋转后的 x 轴、y 轴单位向量，它们仍然互相垂直且长度都是 1。因此每个点到原点的距离不变，整个图形像刚体一样绕原点转动 θ，不会拉伸或剪切。';
      case 'scaling':
        return 'x、y 坐标各自乘上缩放系数：x′ = s<sub>x</sub>·x，y′ = s<sub>y</sub>·y。|s| > 1 时沿该方向拉伸，0 < |s| < 1 时压缩，s < 0 时还会把该方向翻到另一侧；s = 0 会把图形压扁到坐标轴上，矩阵变为奇异矩阵。';
      case 'shearing':
        return '剪切让一个坐标去“影响”另一个坐标：x′ = x + sh<sub>x</sub>·y，y′ = y + sh<sub>y</sub>·x。离 x 轴越远的点水平偏移越多，离 y 轴越远的点垂直偏移越多，于是矩形被推成平行四边形，图形像被斜推了一下。';
      case 'reflection':
        return '负数元素改变了坐标的符号：关于 X 轴反射时 y 变成 −y，关于 Y 轴反射时 x 变成 −x，关于原点反射时两者同时取反。图形大小不变，但左右或上下镜像翻转，行列式为 −1 的反射会改变定向。';
      case 'translation':
        return '平移不是在缩放坐标，而是给每个坐标加上常数：x′ = x + t<sub>x</sub>，y′ = y + t<sub>y</sub>。齐次坐标把二维点写成 (x, y, 1)，于是平移也能写成矩阵乘法。原点 O 会被移动到 (t<sub>x</sub>, t<sub>y</sub>)，所以它属于仿射变换，而不是严格意义上的线性变换。';
      case 'identity':
      default:
        return '恒等矩阵不会改变任何向量：x′ = 1·x + 0·y + 0 = x，y′ = 0·x + 1·y + 0 = y。所以变换后的图形与原始图形完全重合，它也是所有变换动画的起点。';
    }
  }

  function getMeanings(type, params, matrix, custom) {
    var p = params || {};
    var a = matrix[0][0];
    var b = matrix[0][1];
    var tx = matrix[0][2];
    var c = matrix[1][0];
    var d = matrix[1][1];
    var ty = matrix[1][2];

    if (custom) {
      return [
        { sym: 'a', expr: fixed(a), text: 'x 对 x′ 的贡献：x 每增加 1，x′ 增加 a' },
        { sym: 'b', expr: fixed(b), text: 'y 对 x′ 的贡献：y 每增加 1，x′ 增加 b' },
        { sym: 't<sub>x</sub>', expr: fixed(tx), text: 'x′ 的常数项（平移量）' },
        { sym: 'c', expr: fixed(c), text: 'x 对 y′ 的贡献：x 每增加 1，y′ 增加 c' },
        { sym: 'd', expr: fixed(d), text: 'y 对 y′ 的贡献：y 每增加 1，y′ 增加 d' },
        { sym: 't<sub>y</sub>', expr: fixed(ty), text: 'y′ 的常数项（平移量）' }
      ];
    }

    switch (type) {
      case 'rotation':
        return [
          { sym: 'a', expr: 'cos θ = ' + fixed(a), text: 'θ = ' + trimNum(p.angle, 1) + '°：x 轴单位向量旋转后的 x 分量' },
          { sym: 'b', expr: '−sin θ = ' + fixed(b), text: 'y 轴单位向量旋转后的 x 分量（y 对 x′ 的贡献）' },
          { sym: 't<sub>x</sub>', expr: '0', text: '不平移：原点保持在 (0, 0)' },
          { sym: 'c', expr: 'sin θ = ' + fixed(c), text: 'x 轴单位向量旋转后的 y 分量（x 对 y′ 的贡献）' },
          { sym: 'd', expr: 'cos θ = ' + fixed(d), text: 'θ = ' + trimNum(p.angle, 1) + '°：y 轴单位向量旋转后的 y 分量' },
          { sym: 't<sub>y</sub>', expr: '0', text: '不平移：原点保持在 (0, 0)' }
        ];
      case 'scaling':
        return [
          { sym: 'a', expr: 's<sub>x</sub> = ' + trimNum(p.sx, 2), text: '水平缩放系数：x′ = s<sub>x</sub>·x' },
          { sym: 'b', expr: '0', text: '不把 y 分量混入 x′' },
          { sym: 't<sub>x</sub>', expr: '0', text: '不平移：原点保持不动' },
          { sym: 'c', expr: '0', text: '不把 x 分量混入 y′' },
          { sym: 'd', expr: 's<sub>y</sub> = ' + trimNum(p.sy, 2), text: '垂直缩放系数：y′ = s<sub>y</sub>·y' },
          { sym: 't<sub>y</sub>', expr: '0', text: '不平移：原点保持不动' }
        ];
      case 'shearing':
        return [
          { sym: 'a', expr: '1', text: '保留 x 自身的系数' },
          { sym: 'b', expr: 'sh<sub>x</sub> = ' + trimNum(p.shx, 2), text: '水平剪切：y 每增加 1，x′ 额外增加 sh<sub>x</sub>' },
          { sym: 't<sub>x</sub>', expr: '0', text: '不平移：原点保持不动' },
          { sym: 'c', expr: 'sh<sub>y</sub> = ' + trimNum(p.shy, 2), text: '垂直剪切：x 每增加 1，y′ 额外增加 sh<sub>y</sub>' },
          { sym: 'd', expr: '1', text: '保留 y 自身的系数' },
          { sym: 't<sub>y</sub>', expr: '0', text: '不平移：原点保持不动' }
        ];
      case 'reflection':
        return [
          { sym: 'a', expr: trimNum(a, 2), text: (p.axis === 'y' || p.axis === 'origin') ? 'x 坐标取相反数' : 'x 坐标保持不变' },
          { sym: 'b', expr: '0', text: '不混合 x、y 坐标' },
          { sym: 't<sub>x</sub>', expr: '0', text: '不平移：原点保持不动' },
          { sym: 'c', expr: '0', text: '不混合 x、y 坐标' },
          { sym: 'd', expr: trimNum(d, 2), text: (p.axis === 'x' || p.axis === 'origin') ? 'y 坐标取相反数' : 'y 坐标保持不变' },
          { sym: 't<sub>y</sub>', expr: '0', text: '不平移：原点保持不动' }
        ];
      case 'translation':
        return [
          { sym: 'a', expr: '1', text: 'x 保持不变' },
          { sym: 'b', expr: '0', text: 'y 不影响 x′' },
          { sym: 't<sub>x</sub>', expr: 't<sub>x</sub> = ' + trimNum(p.tx, 2), text: '所有点的 x 坐标统一加上 t<sub>x</sub>' },
          { sym: 'c', expr: '0', text: 'x 不影响 y′' },
          { sym: 'd', expr: '1', text: 'y 保持不变' },
          { sym: 't<sub>y</sub>', expr: 't<sub>y</sub> = ' + trimNum(p.ty, 2), text: '所有点的 y 坐标统一加上 t<sub>y</sub>' }
        ];
      case 'identity':
      default:
        return [
          { sym: 'a', expr: '1', text: 'x′ = 1·x，x 保持不变' },
          { sym: 'b', expr: '0', text: 'y 不影响 x′' },
          { sym: 't<sub>x</sub>', expr: '0', text: '不平移' },
          { sym: 'c', expr: '0', text: 'x 不影响 y′' },
          { sym: 'd', expr: '1', text: 'y′ = 1·y，y 保持不变' },
          { sym: 't<sub>y</sub>', expr: '0', text: '不平移' }
        ];
    }
  }

  function describeScale(factor) {
    if (Math.abs(factor - 1) < 1e-9) return '保持 1 倍不变';
    if (Math.abs(factor) < 1e-9) return '压缩为 0';
    if (factor > 1) return '放大 ' + trimNum(factor, 2) + ' 倍';
    if (factor > 0) return '缩小为 ' + trimNum(factor, 2) + ' 倍';
    if (Math.abs(factor + 1) < 1e-9) return '翻转方向（−1 倍）';
    return '翻转到另一侧，缩放为 ' + trimNum(Math.abs(factor), 2) + ' 倍';
  }

  function getConclusion(type, params, mapped, custom) {
    var p = params || {};
    var px = fixed(mapped.x);
    var py = fixed(mapped.y);

    if (custom) {
      return '按当前矩阵计算，P = (1, 1, 1) 被送到 (' + px + ', ' + py + ')。试着只改一个元素，观察哪一部分坐标发生了变化。';
    }

    switch (type) {
      case 'rotation': {
        var angle = Number(p.angle) || 0;
        if (Math.abs(angle) < 1e-9) {
          return 'θ = 0° 时旋转矩阵退化为单位矩阵，P = (1, 1) 停在原地；拖动角度滑块即可看到它绕原点转动。';
        }
        return 'P = (1, 1) 到原点的距离是 √2 ≈ 1.41。旋转只改变方向，所以它绕原点' +
          (angle > 0 ? '逆时针' : '顺时针') + '转过 ' + trimNum(Math.abs(angle), 1) + '° 后到达 (' + px + ', ' + py + ')，到原点的距离仍然是 √2。';
      }
      case 'scaling':
        if (Math.abs(p.sx - 1) < 1e-9 && Math.abs(p.sy - 1) < 1e-9) {
          return 'sx = sy = 1 时缩放矩阵就是单位矩阵，P = (1, 1) 保持在原地；把 sx 改成 2 再观察水平方向的变化。';
        }
        return '水平方向' + describeScale(Number(p.sx)) + '，垂直方向' + describeScale(Number(p.sy)) +
          '，所以 P = (1, 1) 到达 (' + px + ', ' + py + ')。';
      case 'shearing':
        if (Math.abs(p.shx) < 1e-9 && Math.abs(p.shy) < 1e-9) {
          return '两个剪切系数都是 0，此时剪切矩阵退化为单位矩阵，图形不会倾斜；把 shx 调到 0.5 试试。';
        }
        return '水平方向每增加 1 个 y 就额外偏移 ' + trimNum(p.shx, 2) + '，垂直方向每增加 1 个 x 就额外偏移 ' + trimNum(p.shy, 2) +
          '；因此 P = (1, 1) 被推到 (' + px + ', ' + py + ')。';
      case 'reflection':
        if (p.axis === 'y') {
          return '关于 Y 轴反射把每个点的 x 坐标取相反数，所以 P = (1, 1) 翻到 (' + px + ', ' + py + ')，y 坐标保持不变。';
        }
        if (p.axis === 'origin') {
          return '关于原点反射同时把 x、y 坐标取相反数，所以 P = (1, 1) 到达 (' + px + ', ' + py + ')，效果等同于绕原点旋转 180°。';
        }
        return '关于 X 轴反射把每个点的 y 坐标取相反数，所以 P = (1, 1) 翻到 (' + px + ', ' + py + ')，x 坐标保持不变。';
      case 'translation':
        if (Math.abs(p.tx) < 1e-9 && Math.abs(p.ty) < 1e-9) {
          return 'tx = ty = 0 时没有平移，图形保持不动；给 tx 或 ty 一个非零值，所有点都会整体移动，原点 O 也会离开原位。';
        }
        return 'tx = ' + trimNum(p.tx, 2) + '、ty = ' + trimNum(p.ty, 2) + ' 把所有点整体平移；例如 P = (1, 1) 移到 (' + px + ', ' + py + ')，原点 O 则移到 (' + fixed(p.tx) + ', ' + fixed(p.ty) + ')。';
      case 'identity':
      default:
        return '恒等变换下，每个点都停在原位，图形没有变化。试着切换到旋转、缩放或剪切，观察矩阵元素如何改变坐标。';
    }
  }

  function updateLearning() {
    var type = state.type;
    var info = TRANSFORMS[type];
    var matrix = state.matrix;
    var a = matrix[0][0];
    var b = matrix[0][1];
    var tx = matrix[0][2];
    var c = matrix[1][0];
    var d = matrix[1][1];
    var ty = matrix[1][2];
    var mapped = MM.transformPoint(matrix, 1, 1);
    var formula = getFormula(type, state.params, state.custom);
    var reason = getReason(type, state.custom);
    var meanings = getMeanings(type, state.params, matrix, state.custom);
    var conclusion = getConclusion(type, state.params, mapped, state.custom);
    var detA = MM.linearDeterminant(matrix);

    el.learnBadge.textContent = state.custom ? '自定义矩阵 · Custom' : info.name + ' · ' + info.en;

    var meaningHtml = meanings.map(function (item) {
      return '<div class="meaning-item">' +
        '<span class="meaning-sym"><span>' + item.sym + '</span></span>' +
        '<div class="meaning-body"><span class="meaning-expr">' + item.expr + '</span><span class="meaning-text">' + item.text + '</span></div>' +
      '</div>';
    }).join('');

    el.learnContent.innerHTML =
      '<div class="learn-formula-row">' +
        '<section class="learn-block">' +
          '<h4>数学公式</h4>' +
          '<div class="formula-display"><span class="formula-lead">M</span><span class="formula-eq">=</span>' + matrixMarkup(formula.rows, { size: 'md', fixedRow: 2 }) + '</div>' +
          '<p class="formula-caption">' + formula.caption + '</p>' +
        '</section>' +
        '<section class="learn-block">' +
          '<h4>当前矩阵</h4>' +
          '<div class="live-matrix-wrap">' +
            '<div class="live-matrix-readout">' + matrixMarkup(numericRows(matrix, 2), { size: 'md', fixedRow: 2 }) + '</div>' +
            '<span class="live-matrix-note">det(A) = ' + fixed(detA, 2) + '</span>' +
          '</div>' +
          '<p class="formula-caption">' + (state.custom
            ? '当前矩阵来自手动编辑，下方逐项解释与示例都按实际数值实时计算。'
            : '当前矩阵随参数或输入实时更新；显示保留两位小数。') + '</p>' +
        '</section>' +
      '</div>' +
      '<section class="learn-block">' +
        '<h4>每个矩阵元素在做什么</h4>' +
        '<div class="meaning-grid">' + meaningHtml + '</div>' +
      '</section>' +
      '<section class="learn-block">' +
        '<h4>图形为什么变化</h4>' +
        '<p class="learn-reason">' + reason + '</p>' +
      '</section>' +
      '<section class="learn-block example-block">' +
        '<h4>跟着算一遍 <span class="example-point">P = (1, 1)</span></h4>' +
        '<div class="example-lines">' +
          '<div class="example-line"><span class="ex-var">x′</span> = a·x + b·y + t<sub>x</sub> = ' + wrap(a) + '×1 + ' + wrap(b) + '×1 + ' + wrap(tx) + ' = <strong>' + fixed(mapped.x) + '</strong></div>' +
          '<div class="example-line"><span class="ex-var">y′</span> = c·x + d·y + t<sub>y</sub> = ' + wrap(c) + '×1 + ' + wrap(d) + '×1 + ' + wrap(ty) + ' = <strong>' + fixed(mapped.y) + '</strong></div>' +
        '</div>' +
        '<div class="example-result"><span>齐次坐标 P = (1, 1, 1)<sup>T</sup> 变换后</span><strong>P′ = (' + fixed(mapped.x) + ', ' + fixed(mapped.y) + ')</strong></div>' +
        '<p class="example-conclusion">' + conclusion + '</p>' +
      '</section>';
  }

  /* ====================================================================== */
  /* 单步实验：参数面板                                                      */
  /* ====================================================================== */

  function rangeRowHtml(id, key, labelHtml, expr, value, min, max, step, unit) {
    var unitHtml = unit ? '<span class="unit">' + unit + '</span>' : '';
    var inputClass = unit ? ' class="has-unit"' : '';
    return '<div class="param-row">' +
      '<div class="param-label"><label for="' + id + '">' + labelHtml + '</label><span class="param-expr">' + expr + '</span></div>' +
      '<div class="param-controls">' +
        '<input type="range" id="' + id + '" data-param="' + key + '" data-control="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '" aria-label="' + key + ' 滑块">' +
        '<div class="num-unit"><input type="number" data-param="' + key + '" data-control="number" min="' + min + '" max="' + max + '" step="' + step + '" inputmode="decimal" autocomplete="off"' + inputClass + ' value="' + value + '" aria-label="' + key + ' 数值">' + unitHtml + '</div>' +
      '</div>' +
    '</div>';
  }

  function presetPanelHtml(type) {
    var p = state.params;
    var checkSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="m3 7.2 2.6 2.6L11 4.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    switch (type) {
      case 'rotation': {
        var chips = [-90, -45, 45, 90, 180].map(function (angle) {
          return '<button type="button" class="chip" data-quick-angle="' + angle + '">' + (angle > 0 ? '+' : '') + trimNum(angle, 0) + '°</button>';
        }).join('');
        return rangeRowHtml('param-angle-range', 'angle', '<span class="param-symbol">θ</span> 旋转角度', '逆时针为正 · −360° ~ 360°', paramText('angle', p.angle), -360, 360, 1, '°') +
          '<div class="quick-row"><span class="quick-label">快速角度</span><div class="chips">' + chips + '</div></div>' +
          '<p class="param-note"><strong>旋转矩阵由角度 θ 生成。</strong>动画对 θ 做插值，再由 θ(t) 重新生成矩阵，而不是逐项插值矩阵元素，因此不会出现意外的缩放或剪切。</p>';
      }
      case 'scaling': {
        var scaleChips = [0.5, 1.5, 2, 3].map(function (factor) {
          return '<button type="button" class="chip" data-quick-scale="' + factor + '">' + trimNum(factor, 2) + '×</button>';
        }).join('');
        return rangeRowHtml('param-sx-range', 'sx', '<span class="param-symbol">s<sub>x</sub></span> X 方向缩放', '−3 ~ 3', paramText('sx', p.sx), -3, 3, 0.1, '') +
          rangeRowHtml('param-sy-range', 'sy', '<span class="param-symbol">s<sub>y</sub></span> Y 方向缩放', '−3 ~ 3', paramText('sy', p.sy), -3, 3, 0.1, '') +
          '<div class="option-row">' +
            '<label class="check-chip"><input type="checkbox" data-param="uniform" data-control="checkbox"' + (p.uniform ? ' checked' : '') + '><span class="check-box">' + checkSvg + '</span><span>等比例缩放（s<sub>x</sub> = s<sub>y</sub>）</span></label>' +
            '<div class="chips">' + scaleChips + '</div>' +
          '</div>' +
          '<p class="param-note"><strong>s<sub>x</sub>、s<sub>y</sub> 相互独立。</strong>大于 1 放大，0 到 1 之间缩小，负值会翻转方向；勾选“等比例缩放”后两个方向同步变化。</p>';
      }
      case 'shearing':
        return rangeRowHtml('param-shx-range', 'shx', '<span class="param-symbol">sh<sub>x</sub></span> 水平剪切系数', '−2 ~ 2', paramText('shx', p.shx), -2, 2, 0.05, '') +
          rangeRowHtml('param-shy-range', 'shy', '<span class="param-symbol">sh<sub>y</sub></span> 垂直剪切系数', '−2 ~ 2', paramText('shy', p.shy), -2, 2, 0.05, '') +
          '<div class="quick-row"><span class="quick-label">快速剪切</span><div class="chips">' +
            '<button type="button" class="chip" data-quick-shear="shx:0.5">水平 +0.5</button>' +
            '<button type="button" class="chip" data-quick-shear="shy:0.5">垂直 +0.5</button>' +
            '<button type="button" class="chip" data-quick-shear="clear">清零</button>' +
          '</div></div>' +
          '<p class="param-note"><strong>剪切让 x 与 y 相互影响：</strong>x′ = x + sh<sub>x</sub>·y，y′ = y + sh<sub>y</sub>·x。图形会被斜推成平行四边形，而面积保持不变（det = 1）。</p>';
      case 'reflection':
        return '<div class="reflection-options" role="group" aria-label="反射轴选择">' +
            '<button type="button" class="reflect-btn" data-reflection-axis="x"><strong>关于 X 轴</strong><code>(x, −y)</code></button>' +
            '<button type="button" class="reflect-btn" data-reflection-axis="y"><strong>关于 Y 轴</strong><code>(−x, y)</code></button>' +
            '<button type="button" class="reflect-btn" data-reflection-axis="origin"><strong>关于原点</strong><code>(−x, −y)</code></button>' +
          '</div>' +
          '<p class="param-note"><strong>通过矩阵中的负数实现翻转。</strong>反射矩阵的行列式为 −1，图形大小不变，但定向发生镜像翻转。</p>';
      case 'translation':
        return rangeRowHtml('param-tx-range', 'tx', '<span class="param-symbol">t<sub>x</sub></span> X 方向平移量', '−5 ~ 5', paramText('tx', p.tx), -5, 5, 0.05, '') +
          rangeRowHtml('param-ty-range', 'ty', '<span class="param-symbol">t<sub>y</sub></span> Y 方向平移量', '−5 ~ 5', paramText('ty', p.ty), -5, 5, 0.05, '') +
          '<p class="param-note"><strong>平移是齐次坐标下的仿射变换</strong>，不属于严格意义上的二维线性变换：原点也会被移动到 (t<sub>x</sub>, t<sub>y</sub>)。</p>';
      case 'identity':
      default:
        return '<div class="info-box"><strong>恒等变换：图形保持不动</strong>单位矩阵的主对角线为 1，其余元素为 0。无论点 P 在哪里，都有 P′ = I · P = P，因此变换后的图形与原始图形完全重合。选择上方其他变换或直接编辑矩阵，开始观察图形变化。</div>';
    }
  }

  function renderPresetPanel() {
    el.presetPanel.innerHTML = presetPanelHtml(state.type);
    updateParamControls();
  }

  function renderTransformTabs() {
    el.tabs.innerHTML = TYPE_ORDER.map(function (type) {
      var info = TRANSFORMS[type];
      var active = !state.custom && state.type === type;
      return '<button type="button" class="transform-tab' + (active ? ' is-active' : '') + '" role="tab" aria-selected="' + active + '" data-transform="' + type + '">' +
        '<span class="tab-glyph">' + info.tabGlyph + '</span>' +
        '<span class="tab-label"><strong>' + info.name + '</strong><small>' + (info.tabEn || info.en) + '</small></span>' +
      '</button>';
    }).join('');
  }

  /* ====================================================================== */
  /* 单步实验：状态变更                                                      */
  /* ====================================================================== */

  function stopMainPlayback() {
    mainAnim.stop();
    state.playState = 'ready';
    state.animProgress = 0;
    state.animTarget = null;
  }

  /** 由当前参数重新生成矩阵并刷新整个单步实验界面。 */
  function applyParamsToMatrix() {
    state.matrix = MM.fromTransform(state.type, state.params);
    renderMainDynamic();
  }

  /** 选择预设变换类型。 */
  function selectTransform(type) {
    if (!TRANSFORMS[type]) return;
    stopMainPlayback();
    state.type = type;
    state.params = TRANSFORMS[type].defaults();
    state.custom = false;
    state.playState = 'ready';
    state.matrix = MM.fromTransform(type, state.params);
    renderTransformTabs();
    renderPresetPanel();
    renderMainDynamic();
    updatePlaybackUI();
  }

  /** 重置当前变换的参数与矩阵到该变换的初始状态。 */
  function resetMatrix() {
    stopMainPlayback();
    state.params = TRANSFORMS[state.type].defaults();
    state.custom = false;
    state.playState = 'ready';
    state.matrix = MM.fromTransform(state.type, state.params);
    renderTransformTabs();
    renderPresetPanel();
    renderMainDynamic();
    updatePlaybackUI();
  }

  /** 恢复原始图形：回到恒等变换。 */
  function restoreOriginal() {
    stopMainPlayback();
    state.type = 'identity';
    state.params = {};
    state.custom = false;
    state.playState = 'ready';
    state.matrix = MM.identity();
    renderTransformTabs();
    renderPresetPanel();
    renderMainDynamic();
    updatePlaybackUI();
  }

  /** 应用变换：停止动画并立即到达当前目标矩阵（或当前编辑结果）。 */
  function applyTransform() {
    var wasAnimating = (state.playState === 'playing' || state.playState === 'paused') && !!state.animTarget;
    if (wasAnimating) {
      state.matrix = MM.clone(state.animTarget.matrix);
      if (!state.animTarget.custom) state.params = Object.assign({}, state.animTarget.params);
      state.custom = state.animTarget.custom;
    }
    stopMainPlayback();
    if (document.activeElement && el.matrixInputs.indexOf(document.activeElement) !== -1) {
      document.activeElement.blur();
    }
    state.playState = 'applied';
    state.animProgress = 1;
    renderMainDynamic();
    updatePlaybackUI();
  }

  /** 当参数输入框失焦/确认时，归一化数值并应用。 */
  function commitParamInput(target) {
    var key = target.dataset.param;
    if (target.type === 'checkbox') {
      stopMainPlayback();
      state.custom = false;
      state.params.uniform = target.checked;
      state.playState = 'ready';
      if (target.checked) state.params.sy = state.params.sx;
      applyParamsToMatrix();
      updatePlaybackUI();
      return;
    }
    var raw = target.value.trim();
    var value = Number(raw);
    if (raw === '' || !Number.isFinite(value)) {
      target.value = paramText(key, state.params[key]);
      target.classList.remove('is-invalid');
      return;
    }
    var clamped = MM.round(clampParam(key, value), paramDecimals(key));
    setNumericParam(key, clamped);
    target.value = paramText(key, state.params[key]);
    target.classList.remove('is-invalid');
  }

  function setNumericParam(key, value) {
    var clamped = MM.clamp(Number(value), PARAM_RANGES[key][0], PARAM_RANGES[key][1]);
    stopMainPlayback();
    state.custom = false;
    state.playState = 'ready';
    if (state.type === 'scaling' && state.params.uniform && (key === 'sx' || key === 'sy')) {
      state.params.sx = clamped;
      state.params.sy = clamped;
    } else {
      state.params[key] = clamped;
    }
    applyParamsToMatrix();
    updatePlaybackUI();
  }

  function setQuickScale(factor) {
    stopMainPlayback();
    state.custom = false;
    state.playState = 'ready';
    state.params.sx = factor;
    state.params.sy = factor;
    applyParamsToMatrix();
    updatePlaybackUI();
  }

  function setQuickShear(mode) {
    stopMainPlayback();
    state.custom = false;
    state.playState = 'ready';
    if (mode === 'clear') {
      state.params.shx = 0;
      state.params.shy = 0;
    } else if (mode === 'shx:0.5') {
      state.params.shx = 0.5;
      state.params.shy = 0;
    } else if (mode === 'shy:0.5') {
      state.params.shx = 0;
      state.params.shy = 0.5;
    }
    applyParamsToMatrix();
    updatePlaybackUI();
  }

  function setReflectionAxis(axis) {
    stopMainPlayback();
    state.custom = false;
    state.playState = 'ready';
    state.params.axis = axis;
    applyParamsToMatrix();
    updatePlaybackUI();
  }

  /**
   * 手动编辑矩阵后，尝试把矩阵同步回预设参数。
   * 只有矩阵与所选变换类型的形式精确匹配时才视为“同步”，
   * 否则进入自定义矩阵模式（custom = true）。
   */
  function syncParamsFromMatrix() {
    var m = state.matrix;
    var synced = false;
    var p;

    switch (state.type) {
      case 'rotation': {
        var rotation = MM.detectRotation(m, 1e-6);
        if (rotation) {
          state.params.angle = rotation.angle;
          synced = true;
        }
        break;
      }
      case 'scaling': {
        if (Math.abs(m[0][1]) < 1e-9 && Math.abs(m[1][0]) < 1e-9 && Math.abs(m[0][2]) < 1e-9 && Math.abs(m[1][2]) < 1e-9) {
          var sx = m[0][0];
          var sy = m[1][1];
          if (sx >= PARAM_RANGES.sx[0] - 1e-9 && sx <= PARAM_RANGES.sx[1] + 1e-9 && sy >= PARAM_RANGES.sy[0] - 1e-9 && sy <= PARAM_RANGES.sy[1] + 1e-9) {
            state.params.sx = sx;
            state.params.sy = sy;
            if (Math.abs(sx - sy) > 1e-9) state.params.uniform = false;
            synced = true;
          }
        }
        break;
      }
      case 'shearing': {
        if (Math.abs(m[0][0] - 1) < 1e-9 && Math.abs(m[1][1] - 1) < 1e-9 && Math.abs(m[0][2]) < 1e-9 && Math.abs(m[1][2]) < 1e-9) {
          var shx = m[0][1];
          var shy = m[1][0];
          if (shx >= PARAM_RANGES.shx[0] - 1e-9 && shx <= PARAM_RANGES.shx[1] + 1e-9 && shy >= PARAM_RANGES.shy[0] - 1e-9 && shy <= PARAM_RANGES.shy[1] + 1e-9) {
            state.params.shx = shx;
            state.params.shy = shy;
            synced = true;
          }
        }
        break;
      }
      case 'reflection': {
        var axes = ['x', 'y', 'origin'];
        for (var i = 0; i < axes.length; i++) {
          if (MM.equals(m, MM.reflectionMatrix(axes[i]), 1e-9)) {
            state.params.axis = axes[i];
            synced = true;
            break;
          }
        }
        break;
      }
      case 'translation': {
        if (Math.abs(m[0][0] - 1) < 1e-9 && Math.abs(m[1][1] - 1) < 1e-9 && Math.abs(m[0][1]) < 1e-9 && Math.abs(m[1][0]) < 1e-9) {
          var tx = m[0][2];
          var ty = m[1][2];
          if (tx >= PARAM_RANGES.tx[0] - 1e-9 && tx <= PARAM_RANGES.tx[1] + 1e-9 && ty >= PARAM_RANGES.ty[0] - 1e-9 && ty <= PARAM_RANGES.ty[1] + 1e-9) {
            state.params.tx = tx;
            state.params.ty = ty;
            synced = true;
          }
        }
        break;
      }
      case 'identity':
        synced = MM.isIdentity(m, 1e-9);
        if (synced) state.params = {};
        break;
      default:
        synced = false;
    }

    state.custom = !synced;
  }

  function handleMatrixInput(input) {
    var raw = input.value.trim();
    var value = Number(raw);
    if (raw === '' || !Number.isFinite(value)) {
      input.classList.add('is-invalid');
      return;
    }
    input.classList.remove('is-invalid');
    stopMainPlayback();
    state.playState = 'ready';
    var r = Number(input.dataset.row);
    var c = Number(input.dataset.col);
    state.matrix[r][c] = value;
    state.matrix[2] = [0, 0, 1];
    syncParamsFromMatrix();
    renderMainDynamic();
    updatePlaybackUI();
  }

  function normalizeMatrixInput(input) {
    var raw = input.value.trim();
    var value = Number(raw);
    var r = Number(input.dataset.row);
    var c = Number(input.dataset.col);
    if (raw === '' || !Number.isFinite(value)) {
      input.value = MM.formatTrim(state.matrix[r][c], 3);
    } else {
      input.value = MM.formatTrim(value, 3);
    }
    input.classList.remove('is-invalid');
  }

  /* ====================================================================== */
  /* 单步实验：动画与进度显示                                                */
  /* ====================================================================== */

  function getMainStatusText() {
    var desc = currentDescription();
    switch (state.playState) {
      case 'playing':
        return state.custom
          ? '播放中 · 自定义矩阵（按真实矩阵平滑插值，旋转会被识别为角度插值）'
          : '播放中 · ' + desc + '，图形从原始状态逐步变换到目标矩阵';
      case 'paused':
        return '已暂停 · ' + desc + '；点击“继续动画”从当前位置恢复';
      case 'completed':
        if (!state.custom && state.type === 'identity') {
          return '动画完成 · 恒等变换不改变图形，变换后的图形与原始图形重合';
        }
        return '动画完成 · 已到达目标：' + desc + '。点击“播放动画”可从原始图形重新开始';
      case 'applied':
        return '已应用当前矩阵 · ' + desc + '。继续编辑参数或矩阵，图形会立即更新';
      case 'ready':
      default:
        if (!state.custom && state.type === 'identity') {
          return '就绪 · 恒等变换保持图形不变；选择其他变换或直接编辑矩阵开始实验';
        }
        return '就绪 · ' + desc + '；修改参数或矩阵即可实时预览';
    }
  }

  function updatePlaybackUI() {
    var progress = MM.clamp(state.animProgress || 0, 0, 1);
    var percent = Math.round(progress * 100);
    el.mainProgressFill.style.width = (progress * 100).toFixed(2) + '%';
    el.mainProgress.setAttribute('aria-valuenow', String(percent));

    el.btnPlay.disabled = state.playState === 'playing';
    el.btnPause.disabled = state.playState !== 'playing';
    el.playLabel.textContent = state.playState === 'paused' ? '继续动画' : '播放动画';

    var labels = {
      ready: '就绪',
      playing: '播放中',
      paused: '已暂停',
      completed: '已完成',
      applied: '已应用'
    };
    el.playPill.textContent = labels[state.playState] || '就绪';
    el.playPill.dataset.state = state.playState;
    el.playbackStatus.textContent = getMainStatusText();
  }

  function playMainAnimation() {
    if (state.playState === 'paused' && mainAnim.isPaused()) {
      mainAnim.resume();
      state.playState = 'playing';
      updatePlaybackUI();
      return;
    }
    if (mainAnim.isPlaying()) return;

    var type = state.type;
    var custom = state.custom;
    var paramsSnapshot = Object.assign({}, state.params);
    var targetMatrix = custom ? MM.clone(state.matrix) : MM.fromTransform(type, paramsSnapshot);
    var path = MM.createPath({ type: type, params: paramsSnapshot, matrix: targetMatrix, custom: custom });
    var duration = (!custom && type === 'identity') ? 650 : 1000;

    state.playState = 'playing';
    state.animProgress = 0;
    state.animTarget = { matrix: targetMatrix, params: paramsSnapshot, custom: custom, type: type };
    updatePlaybackUI();

    mainAnim.start({
      duration: duration,
      easing: Easing.easeInOutCubic,
      onFrame: function (raw, eased) {
        state.matrix = path(eased);
        if (!custom) state.params = MM.interpolateParams(type, paramsSnapshot, eased);
        state.animProgress = eased;
        renderMainDynamic();
        updatePlaybackUI();
      },
      onComplete: function () {
        state.matrix = MM.clone(targetMatrix);
        if (!custom) state.params = Object.assign({}, paramsSnapshot);
        state.animProgress = 1;
        state.playState = 'completed';
        state.animTarget = null;
        renderMainDynamic();
        updatePlaybackUI();
      }
    });
  }

  function pauseMainAnimation() {
    if (mainAnim.pause()) {
      state.playState = 'paused';
      updatePlaybackUI();
    }
  }

  /* ====================================================================== */
  /* 单步实验：事件绑定                                                      */
  /* ====================================================================== */

  el.tabs.addEventListener('click', function (ev) {
    var tab = ev.target.closest('[data-transform]');
    if (tab) selectTransform(tab.dataset.transform);
  });

  el.presetPanel.addEventListener('input', function (ev) {
    var target = ev.target;
    if (!target.matches || !target.matches('[data-param]')) return;
    var key = target.dataset.param;
    if (target.type === 'checkbox') return; // 复选框统一在 change 中处理

    var raw = target.value.trim();
    var value = Number(raw);
    if (raw === '' || !Number.isFinite(value)) {
      target.classList.add('is-invalid');
      return;
    }
    var bounds = PARAM_RANGES[key];
    if (value < bounds[0] - 1e-9 || value > bounds[1] + 1e-9) {
      target.classList.add('is-invalid');
      return;
    }
    target.classList.remove('is-invalid');
    setNumericParam(key, value);
  });

  el.presetPanel.addEventListener('change', function (ev) {
    var target = ev.target;
    if (target.matches && target.matches('[data-param]')) commitParamInput(target);
  });

  el.presetPanel.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('input[type="number"][data-param]')) {
      ev.target.blur();
    }
  });

  el.presetPanel.addEventListener('click', function (ev) {
    var angleBtn = ev.target.closest('[data-quick-angle]');
    if (angleBtn) { setNumericParam('angle', Number(angleBtn.dataset.quickAngle)); return; }

    var scaleBtn = ev.target.closest('[data-quick-scale]');
    if (scaleBtn) { setQuickScale(Number(scaleBtn.dataset.quickScale)); return; }

    var shearBtn = ev.target.closest('[data-quick-shear]');
    if (shearBtn) { setQuickShear(shearBtn.dataset.quickShear); return; }

    var reflectBtn = ev.target.closest('[data-reflection-axis]');
    if (reflectBtn) { setReflectionAxis(reflectBtn.dataset.reflectionAxis); }
  });

  el.matrixInputs.forEach(function (input) {
    input.addEventListener('focus', function () { input.select(); });
    input.addEventListener('input', function () { handleMatrixInput(input); });
    input.addEventListener('blur', function () { normalizeMatrixInput(input); });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') input.blur();
    });
  });

  el.btnPlay.addEventListener('click', playMainAnimation);
  el.btnPause.addEventListener('click', pauseMainAnimation);
  el.btnApply.addEventListener('click', applyTransform);
  el.btnReset.addEventListener('click', resetMatrix);
  el.btnRestore.addEventListener('click', restoreOriginal);

  $all('[data-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.dataset.toggle;
      state.view[key] = !state.view[key];
      btn.setAttribute('aria-checked', String(state.view[key]));
      mainRenderer.setVisibility(state.view);
      compRenderer.setVisibility(state.view);
      updateCompLegend();
    });
  });

  /* ====================================================================== */
  /* 矩阵组合实验：状态                                                      */
  /* ====================================================================== */

  var COMP_MAX_STEPS = 5;
  var GHOST_PALETTE = ['#8b5cf6', '#0ea5e9', '#10b981', '#d97706', '#ec4899'];

  var COMP_STEP_DEFAULTS = {
    rotation: function () { return { angle: 45 }; },
    scaling: function () { return { sx: 2, sy: 2 }; },
    shearing: function () { return { shx: 0.5, shy: 0 }; },
    translation: function () { return { tx: 1, ty: 0.5 }; },
    reflection: function () { return { axis: 'x' }; }
  };

  var COMP_PARAM_RANGES = {
    angle: [-360, 360],
    sx: [-4, 4],
    sy: [-4, 4],
    shx: [-3, 3],
    shy: [-3, 3],
    tx: [-6, 6],
    ty: [-6, 6]
  };

  var compUid = 0;

  function makeStep(type, overrides) {
    var step = {
      id: 'comp-step-' + (++compUid),
      type: type,
      params: COMP_STEP_DEFAULTS[type]()
    };
    if (overrides) {
      Object.keys(overrides).forEach(function (key) { step.params[key] = overrides[key]; });
    }
    return step;
  }

  function exampleSteps() {
    return [
      makeStep('rotation', { angle: 45 }),
      makeStep('scaling', { sx: 2, sy: 2 }),
      makeStep('shearing', { shx: 0.5, shy: 0 })
    ];
  }

  var compState = {
    steps: exampleSteps(),
    stepMatrices: [],
    bases: [],
    total: MM.identity(),
    currentMatrix: MM.identity(),
    ghostIndices: [],
    progress: 1,
    status: 'ready',      // ready | playing | paused | completed
    viewMode: 'final',    // final | initial | anim
    activeStep: -1
  };

  function getStepColor(index, total) {
    var n = total === undefined ? compState.steps.length : total;
    if (index === n - 1) return '#e8592e';
    return GHOST_PALETTE[index % GHOST_PALETTE.length];
  }

  function stepSymbolHtml(step) {
    var p = step.params;
    switch (step.type) {
      case 'rotation':
        return 'R(' + trimNum(p.angle, 1) + '°)';
      case 'scaling':
        return 'S(' + trimNum(p.sx, 2) + ', ' + trimNum(p.sy, 2) + ')';
      case 'shearing':
        return 'H(' + trimNum(p.shx, 2) + ', ' + trimNum(p.shy, 2) + ')';
      case 'translation':
        return 'T(' + trimNum(p.tx, 2) + ', ' + trimNum(p.ty, 2) + ')';
      case 'reflection': {
        var sub = p.axis === 'origin' ? 'O' : p.axis;
        return 'F<sub>' + sub + '</sub>';
      }
      default:
        return 'I';
    }
  }

  function stepSymbolText(step) {
    return stepSymbolHtml(step).replace(/<[^>]+>/g, '');
  }

  function stepFieldsHtml(step) {
    var p = step.params;
    var id = step.id;
    function field(sym, key, min, max, stepSize, unit) {
      return '<label class="comp-field"><span class="field-sym">' + sym + '</span>' +
        '<input type="number" data-comp-param="' + key + '" data-step-id="' + id + '" min="' + min + '" max="' + max + '" step="' + stepSize + '" inputmode="decimal" autocomplete="off" value="' + MM.formatTrim(p[key], 2) + '" aria-label="' + key + '">' +
        (unit ? '<span>' + unit + '</span>' : '') +
      '</label>';
    }

    switch (step.type) {
      case 'rotation':
        return field('θ', 'angle', -360, 360, 5, '°');
      case 'scaling':
        return field('s<sub>x</sub>', 'sx', -4, 4, 0.1) + field('s<sub>y</sub>', 'sy', -4, 4, 0.1);
      case 'shearing':
        return field('sh<sub>x</sub>', 'shx', -3, 3, 0.05) + field('sh<sub>y</sub>', 'shy', -3, 3, 0.05);
      case 'translation':
        return field('t<sub>x</sub>', 'tx', -6, 6, 0.25) + field('t<sub>y</sub>', 'ty', -6, 6, 0.25);
      case 'reflection':
        return '<div class="mini-reflect" role="group" aria-label="反射轴">' +
          ['x', 'y', 'origin'].map(function (axis) {
            var label = axis === 'x' ? 'X 轴' : (axis === 'y' ? 'Y 轴' : '原点');
            return '<button type="button" data-comp-axis="' + axis + '" data-step-id="' + id + '" class="' + (p.axis === axis ? 'is-active' : '') + '">' + label + '</button>';
          }).join('') +
        '</div>';
      default:
        return '';
    }
  }

  function compStepHtml(step, index) {
    var info = TRANSFORMS[step.type];
    var n = compState.steps.length;
    var color = getStepColor(index, n);
    var disabledUp = index === 0 ? ' disabled' : '';
    var disabledDown = index === n - 1 ? ' disabled' : '';

    return '<article class="comp-step" data-step-id="' + step.id + '" style="--step-color:' + color + '">' +
      '<div class="comp-step-head">' +
        '<span class="comp-step-order" aria-hidden="true">' + CIRCLED[index] + '</span>' +
        '<div class="comp-step-name"><strong>' + info.name + '</strong><small>' + info.en + '</small><span class="comp-step-symbol">' + stepSymbolHtml(step) + '</span></div>' +
        '<div class="comp-step-tools">' +
          '<button type="button" class="icon-btn" data-comp-action="up" data-step-id="' + step.id + '" title="上移（更早执行）" aria-label="上移" ' + disabledUp + '><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15.5v-11M5.5 9.5 10 5l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
          '<button type="button" class="icon-btn" data-comp-action="down" data-step-id="' + step.id + '" title="下移（更晚执行）" aria-label="下移" ' + disabledDown + '><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M5.5 10.5 10 15l4.5-4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
          '<button type="button" class="icon-btn icon-btn--danger" data-comp-action="remove" data-step-id="' + step.id + '" title="删除这一步" aria-label="删除这一步"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 6h10M8 6V4.5h4V6M6.5 6l.6 9h5.8l.6-9M8.5 8.5v4M11.5 8.5v4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
        '</div>' +
      '</div>' +
      '<div class="comp-step-body">' +
        '<div class="comp-step-fields">' + stepFieldsHtml(step) + '</div>' +
        '<div class="comp-step-matrix" data-step-matrix="' + step.id + '">' + matrixMarkup(numericRows(compState.stepMatrices[index], 2), { size: 'xs', fixedRow: 2 }) + '</div>' +
      '</div>' +
    '</article>';
  }

  /* ====================================================================== */
  /* 矩阵组合实验：计算与刷新                                                */
  /* ====================================================================== */

  /**
   * 重新计算每一步矩阵、前缀累计矩阵（bases）与完整组合矩阵。
   * bases[i] = T(i-1) × … × T(0)，bases[n] = 完整组合矩阵。
   * 列向量约定下，新的一步总是乘在已有累计矩阵的左边。
   */
  function rebuildComposition() {
    var n = compState.steps.length;
    var stepMatrices = compState.steps.map(function (step) {
      return MM.fromTransform(step.type, step.params);
    });
    var bases = [MM.identity()];
    var acc = MM.identity();
    for (var i = 0; i < n; i++) {
      acc = MM.multiply(stepMatrices[i], acc);
      bases.push(acc);
    }
    compState.stepMatrices = stepMatrices;
    compState.bases = bases;
    compState.total = MM.clone(acc);

    if (compState.viewMode === 'initial') {
      compState.currentMatrix = MM.identity();
      compState.ghostIndices = [];
      compState.progress = 0;
      compState.activeStep = -1;
    } else if (compState.viewMode === 'final') {
      compState.currentMatrix = MM.clone(acc);
      compState.ghostIndices = [];
      for (var k = 0; k < n - 1; k++) compState.ghostIndices.push(k);
      compState.progress = n === 0 ? 0 : 1;
      compState.activeStep = -1;
    }
  }

  function renderCompSteps() {
    var n = compState.steps.length;
    if (n === 0) {
      el.compSteps.innerHTML = '<div class="comp-empty">还没有变换步骤。在下方选择一种变换并点击“添加变换”，或点击“载入示例组合”开始实验。</div>';
      return;
    }
    el.compSteps.innerHTML = compState.steps.map(compStepHtml).join('');
  }

  function updateCompStepContents() {
    compState.steps.forEach(function (step, index) {
      var card = el.compSteps.querySelector('[data-step-id="' + step.id + '"]');
      if (!card) return;
      var symbolEl = card.querySelector('.comp-step-symbol');
      if (symbolEl) symbolEl.innerHTML = stepSymbolHtml(step);
      var matrixEl = card.querySelector('[data-step-matrix]');
      if (matrixEl) {
        matrixEl.innerHTML = matrixMarkup(numericRows(compState.stepMatrices[index], 2), { size: 'xs', fixedRow: 2 });
      }
    });
  }

  function updateCompStepStates() {
    var n = compState.steps.length;
    var cards = $all('.comp-step', el.compSteps);
    var isAnim = compState.viewMode === 'anim' && (compState.status === 'playing' || compState.status === 'paused');
    var activeIdx = compState.activeStep;

    cards.forEach(function (card, index) {
      var active = isAnim && index === activeIdx;
      var done = (isAnim && activeIdx >= 0 && index < activeIdx) || (compState.viewMode === 'final' && compState.status === 'completed' && n > 0);
      var pending = isAnim && activeIdx >= 0 && index > activeIdx;
      card.classList.toggle('is-active', active);
      card.classList.toggle('is-done', done && !active);
      card.classList.toggle('is-pending', pending);
    });
  }

  function updateCompLegend() {
    var n = compState.steps.length;
    var html = '';

    if (state.view.showOriginal) {
      html += '<span class="legend-pill legend-pill--original"><i class="legend-mark legend-mark--original"></i>原始图形</span>';
    }

    compState.ghostIndices.forEach(function (index) {
      if (index >= n) return;
      var step = compState.steps[index];
      if (!step) return;
      var color = getStepColor(index, n);
      html += '<span class="legend-pill"><i class="legend-mark" style="color:' + color + '"></i>' + CIRCLED[index] + ' ' + TRANSFORMS[step.type].name + '后</span>';
    });

    var showCurrent = compState.viewMode !== 'initial' && n > 0;
    if (showCurrent) {
      var label = (compState.viewMode === 'anim') ? '当前结果' : '最终结果';
      html += '<span class="legend-pill"><i class="legend-mark" style="color:#e8592e"></i>' + label + '</span>';
    }

    el.compLegend.innerHTML = html;
  }

  function buildCompGhosts() {
    var ghosts = [];
    compState.ghostIndices.forEach(function (index) {
      if (index >= compState.stepMatrices.length) return;
      ghosts.push({
        matrix: compState.stepMatrices[index],
        color: getStepColor(index, compState.steps.length)
      });
    });
    return ghosts;
  }

  function updateCompChain() {
    var n = compState.steps.length;
    if (n === 0) {
      el.compFormulaChain.innerHTML = '<span class="chain-m">M</span> <span class="chain-op">=</span> <span class="chain-m">I</span> <span class="chain-empty">（尚未添加变换步骤）</span>';
      return;
    }
    var terms = [];
    for (var i = n - 1; i >= 0; i--) {
      terms.push('<span class="chain-term">' + stepSymbolHtml(compState.steps[i]) + '</span>');
    }
    el.compFormulaChain.innerHTML = '<span class="chain-m">M</span> <span class="chain-op">=</span> ' + terms.join(' <span class="chain-op">×</span> ');
  }

  function getCompFormulaNote() {
    var n = compState.steps.length;
    if (n === 0) {
      return '还没有变换步骤。添加变换后，组合矩阵会按 M = T<sub>n</sub> × … × T<sub>1</sub> 实时计算（列向量约定，右侧先作用）。';
    }

    if (compState.viewMode === 'initial') {
      return '尚未开始：当前累计矩阵为单位矩阵 I。点击“播放组合动画”后，会按 ' + CIRCLED.slice(0, n).join(' → ') + ' 的顺序逐步把每一步乘到左边。';
    }

    if (compState.viewMode === 'anim' && compState.activeStep >= 0) {
      var activeStep = compState.steps[compState.activeStep];
      var verb = compState.status === 'paused' ? '暂停在' : '正在执行';
      return verb + '第 ' + (compState.activeStep + 1) + ' 步 ' + CIRCLED[compState.activeStep] + ' ' + TRANSFORMS[activeStep.type].name +
        '（' + stepSymbolText(activeStep) + '）。还未执行的步骤尚未乘入当前累计矩阵。';
    }

    if (n === 1) {
      return '只有一个变换 ' + CIRCLED[0] + ' ' + TRANSFORMS[compState.steps[0].type].name + '，组合矩阵就是它本身。';
    }

    var orderText = compState.steps.map(function (step, index) {
      var prefix = index === 0 ? '先做' : (index === n - 1 ? '最后做' : '再做');
      return prefix + ' ' + CIRCLED[index] + ' ' + TRANSFORMS[step.type].name;
    }).join('，');
    return '矩阵从右向左作用：' + orderText + '。因此最后执行的 ' + TRANSFORMS[compState.steps[n - 1].type].name +
      ' 的矩阵 ' + stepSymbolHtml(compState.steps[n - 1]) + ' 位于乘积最左边。';
  }

  function updateCompProductArea() {
    var n = compState.steps.length;
    var inAnim = compState.viewMode === 'anim' && (compState.status === 'playing' || compState.status === 'paused');
    var label = '组合矩阵 M';
    if (inAnim) label = '当前累计矩阵 M(t)';
    else if (compState.viewMode === 'initial') label = '当前累计矩阵（尚未开始）';
    el.compProductLabel.textContent = label;

    var det = MM.linearDeterminant(compState.currentMatrix);
    el.compDet.textContent = 'det(A) = ' + fixed(det, 2);
    el.compDet.classList.toggle('pill--accent', det < -1e-6);

    el.compProduct.innerHTML = matrixMarkup(numericRows(compState.currentMatrix, 2), { size: 'md', fixedRow: 2 });
    el.compFormulaNote.innerHTML = getCompFormulaNote();
    el.compCanvasChip.textContent = (inAnim ? '当前 M(t) = ' : 'M = ') + '[' + compState.currentMatrix.map(function (row) {
      return row.map(function (v) { return fixed(v, 2); }).join(', ');
    }).join('; ') + ']';
  }

  function updateCompCompare() {
    var rows = '';
    SAMPLE_POINTS.forEach(function (point) {
      var mapped = MM.transformPoint(compState.currentMatrix, point.x, point.y);
      rows += '<tr class="' + (point.key ? 'is-key' : '') + '">' +
        '<td><span class="coord-point"><span class="coord-tag">' + point.tag + '</span><span>' + point.label + '</span></span></td>' +
        '<td><span class="coord-value coord-value--before">(' + fixed(point.x) + ', ' + fixed(point.y) + ')</span></td>' +
        '<td><span class="coord-value coord-value--after">(' + fixed(mapped.x) + ', ' + fixed(mapped.y) + ')</span></td>' +
        '<td class="col-delta"><span class="coord-delta">(' + signed(mapped.x - point.x) + ', ' + signed(mapped.y - point.y) + ')</span></td>' +
      '</tr>';
    });
    el.compCompareBody.innerHTML = rows;
  }

  function getCompStatusText() {
    var n = compState.steps.length;
    if (n === 0) return '还没有变换步骤 · 添加一个变换或载入示例组合';
    if (compState.status === 'playing') {
      var idx = compState.activeStep >= 0 ? compState.activeStep : 0;
      var step = compState.steps[idx];
      return '播放中 · 第 ' + (idx + 1) + ' / ' + n + ' 步：' + CIRCLED[idx] + ' ' + TRANSFORMS[step.type].name + '（' + stepSymbolText(step) + '）';
    }
    if (compState.status === 'paused') {
      var pIdx = compState.activeStep >= 0 ? compState.activeStep : 0;
      return '已暂停 · 停在第 ' + (pIdx + 1) + ' / ' + n + ' 步；点击“继续组合动画”从当前位置恢复';
    }
    if (compState.status === 'completed') {
      return '组合动画完成 · 已按 ' + CIRCLED.slice(0, n).join(' → ') + ' 逐步得到最终组合矩阵';
    }
    if (compState.viewMode === 'initial') {
      return '已回到变换前 · 点击“播放组合动画”逐步观察每一步';
    }
    return '就绪 · 点击“播放组合动画”逐步观察每一步；修改步骤参数会实时更新最终矩阵';
  }

  function updateCompPlaybackUI() {
    var n = compState.steps.length;
    var progress = MM.clamp(compState.progress, 0, 1);
    el.compProgressFill.style.width = (progress * 100).toFixed(2) + '%';
    el.compProgress.setAttribute('aria-valuenow', String(Math.round(progress * 100)));

    el.compPlay.disabled = compState.status === 'playing' || n === 0;
    el.compPause.disabled = compState.status !== 'playing';
    el.compReset.disabled = n === 0;
    el.compClear.disabled = n === 0;
    el.compAddBtn.disabled = n >= COMP_MAX_STEPS;
    el.compAddType.disabled = n >= COMP_MAX_STEPS;
    el.compStepCount.textContent = n + ' / ' + COMP_MAX_STEPS + ' 步';
    el.compPlayLabel.textContent = compState.status === 'paused' ? '继续组合动画' : '播放组合动画';
    el.compPlaybackStatus.textContent = getCompStatusText();
  }

  /** 刷新组合实验的全部动态显示（不重建步骤卡片 DOM）。 */
  function renderCompAll() {
    compRenderer.setScene(compState.currentMatrix, buildCompGhosts());
    updateCompLegend();
    updateCompChain();
    updateCompProductArea();
    updateCompCompare();
    updateCompStepStates();
    updateCompPlaybackUI();
  }

  /** 步骤内容变化后的统一入口：停止动画并立即显示新的完整组合。 */
  function compContentChanged(rebuildCards) {
    compAnim.stop();
    compState.status = 'ready';
    compState.viewMode = 'final';
    compState.activeStep = -1;
    rebuildComposition();
    if (rebuildCards) {
      el.compSteps.innerHTML = '';
      renderCompSteps();
    } else {
      updateCompStepContents();
    }
    renderCompAll();
  }

  /* ====================================================================== */
  /* 矩阵组合实验：动画与控制                                                */
  /* ====================================================================== */

  function playComposition() {
    if (compState.status === 'paused' && compAnim.isPaused()) {
      compAnim.resume();
      compState.status = 'playing';
      updateCompPlaybackUI();
      return;
    }
    if (compAnim.isPlaying()) return;

    var n = compState.steps.length;
    if (n === 0) {
      updateCompPlaybackUI();
      return;
    }

    // 始终以完整目标状态为基准重新计算前缀矩阵，确保每次播放从干净状态开始
    rebuildComposition();

    var stepMatrices = compState.stepMatrices.map(function (m) { return MM.clone(m); });
    var bases = compState.bases.map(function (m) { return MM.clone(m); });
    var paths = compState.steps.map(function (step, index) {
      return MM.createPath({
        type: step.type,
        params: Object.assign({}, step.params),
        matrix: stepMatrices[index],
        custom: false
      });
    });

    var stepDuration = 850;
    var totalDuration = n * stepDuration;

    compState.viewMode = 'anim';
    compState.status = 'playing';
    compState.activeStep = 0;
    compState.ghostIndices = [];
    compState.progress = 0;
    compState.currentMatrix = MM.identity();

    compAnim.start({
      duration: totalDuration,
      easing: Easing.linear,
      onFrame: function (raw) {
        var scaled = raw * n;
        var index;
        var local;
        if (raw >= 1) {
          index = n - 1;
          local = 1;
        } else {
          index = Math.min(Math.floor(scaled), n - 1);
          local = scaled - index;
        }
        var localEased = Easing.easeInOutCubic(local);
        var partial = paths[index](localEased);
        compState.currentMatrix = MM.multiply(partial, bases[index]);
        compState.activeStep = raw >= 1 ? -1 : index;
        compState.ghostIndices = [];
        for (var k = 0; k < index; k++) compState.ghostIndices.push(k);
        compState.progress = raw >= 1 ? 1 : (index + localEased) / n;
        renderCompAll();
      },
      onComplete: function () {
        var count = compState.steps.length;
        compState.viewMode = 'final';
        compState.status = 'completed';
        compState.activeStep = -1;
        compState.ghostIndices = [];
        for (var k = 0; k < count - 1; k++) compState.ghostIndices.push(k);
        compState.currentMatrix = MM.clone(compState.total);
        compState.progress = 1;
        renderCompAll();
      }
    });
  }

  function pauseComposition() {
    if (compAnim.pause()) {
      compState.status = 'paused';
      updateCompPlaybackUI();
    }
  }

  function resetCompositionToInitial() {
    compAnim.stop();
    compState.status = 'ready';
    compState.viewMode = 'initial';
    compState.activeStep = -1;
    rebuildComposition();
    renderCompAll();
  }

  /* ====================================================================== */
  /* 矩阵组合实验：步骤操作                                                  */
  /* ====================================================================== */

  function findStepIndex(id) {
    for (var i = 0; i < compState.steps.length; i++) {
      if (compState.steps[i].id === id) return i;
    }
    return -1;
  }

  function addCompStep() {
    if (compState.steps.length >= COMP_MAX_STEPS) return;
    var type = el.compAddType.value;
    if (!COMP_STEP_DEFAULTS[type]) return;
    compState.steps.push(makeStep(type));
    compContentChanged(true);
    var added = el.compSteps.lastElementChild;
    if (added) {
      added.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function loadCompExample() {
    compState.steps = exampleSteps();
    compContentChanged(true);
  }

  function clearComp() {
    compState.steps = [];
    compContentChanged(true);
  }

  el.compSteps.addEventListener('click', function (ev) {
    var axisBtn = ev.target.closest('[data-comp-axis]');
    if (axisBtn) {
      var axisId = axisBtn.dataset.stepId;
      var axisIndex = findStepIndex(axisId);
      if (axisIndex === -1) return;
      compState.steps[axisIndex].params.axis = axisBtn.dataset.compAxis;
      compContentChanged(true);
      return;
    }

    var actionBtn = ev.target.closest('[data-comp-action]');
    if (!actionBtn) return;
    var id = actionBtn.dataset.stepId;
    var action = actionBtn.dataset.compAction;
    var index = findStepIndex(id);
    if (index === -1) return;

    if (action === 'remove') {
      compState.steps.splice(index, 1);
      compContentChanged(true);
    } else if (action === 'up' && index > 0) {
      var prev = compState.steps[index - 1];
      compState.steps[index - 1] = compState.steps[index];
      compState.steps[index] = prev;
      compContentChanged(true);
    } else if (action === 'down' && index < compState.steps.length - 1) {
      var next = compState.steps[index + 1];
      compState.steps[index + 1] = compState.steps[index];
      compState.steps[index] = next;
      compContentChanged(true);
    }
  });

  el.compSteps.addEventListener('input', function (ev) {
    var input = ev.target;
    if (!input.matches || !input.matches('[data-comp-param]')) return;
    var index = findStepIndex(input.dataset.stepId);
    if (index === -1) return;
    var key = input.dataset.compParam;
    var range = COMP_PARAM_RANGES[key];
    if (!range) return;
    var raw = input.value.trim();
    var value = Number(raw);
    if (raw === '' || !Number.isFinite(value) || value < range[0] - 1e-9 || value > range[1] + 1e-9) {
      input.classList.add('is-invalid');
      return;
    }
    input.classList.remove('is-invalid');
    compState.steps[index].params[key] = value;
    compContentChanged(false);
  });

  el.compSteps.addEventListener('change', function (ev) {
    var input = ev.target;
    if (!input.matches || !input.matches('[data-comp-param]')) return;
    var index = findStepIndex(input.dataset.stepId);
    if (index === -1) return;
    var key = input.dataset.compParam;
    var range = COMP_PARAM_RANGES[key];
    if (!range) return;
    var raw = input.value.trim();
    var value = Number(raw);
    if (raw === '' || !Number.isFinite(value)) {
      input.value = MM.formatTrim(compState.steps[index].params[key], 2);
      input.classList.remove('is-invalid');
      return;
    }
    var clamped = MM.round(MM.clamp(value, range[0], range[1]), 2);
    compState.steps[index].params[key] = clamped;
    compContentChanged(false);
    input.value = MM.formatTrim(compState.steps[index].params[key], 2);
    input.classList.remove('is-invalid');
  });

  el.compSteps.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('[data-comp-param]')) {
      ev.target.blur();
    }
  });

  el.compAddBtn.addEventListener('click', addCompStep);
  el.compExample.addEventListener('click', loadCompExample);
  el.compClear.addEventListener('click', clearComp);
  el.compPlay.addEventListener('click', playComposition);
  el.compPause.addEventListener('click', pauseComposition);
  el.compReset.addEventListener('click', resetCompositionToInitial);

  /* ====================================================================== */
  /* 初始化                                                                  */
  /* ====================================================================== */

  // 单步实验
  renderTransformTabs();
  renderPresetPanel();
  renderMainDynamic();
  updatePlaybackUI();

  // 组合实验：默认载入示例组合（先旋转 45°，再缩放 2 倍，最后水平剪切 0.5）
  rebuildComposition();
  renderCompSteps();
  renderCompAll();

  // 布局稳定后再让两个画布校准一次尺寸（ResizeObserver 也会处理后续变化）
  window.addEventListener('load', function () {
    mainRenderer.resize();
    mainRenderer.render();
    compRenderer.resize();
    compRenderer.render();
  });
})();
