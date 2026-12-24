/**
 * canvas-renderer.js — Canvas 坐标系与图形渲染器
 *
 * 职责：
 *   - 自适应画布尺寸与高清屏（devicePixelRatio）。
 *   - 绘制背景、坐标网格、坐标轴、原点。
 *   - 把“几何图形定义”中的每一个点通过真实矩阵运算投影到屏幕。
 *   - 绘制原始图形（灰色虚线）、中间步骤图形（幽灵轮廓）与当前变换图形。
 *
 * 本文件不修改矩阵状态，只负责把传入的矩阵画出来。
 */
(function (global) {
  'use strict';

  var MM = global.MatrixMath;

  var THEME = {
    background: '#fbfcff',
    gridMinor: '#eef2f8',
    gridMajor: '#dfe6f1',
    axis: '#7b879e',
    axisLabel: '#55617a',
    tick: '#8b96ab',
    origin: '#33415c',
    originalFill: 'rgba(148, 163, 184, 0.07)',
    originalFeatureFill: 'rgba(148, 163, 184, 0.10)',
    originalStroke: '#8794ab',
    originalFeature: 'rgba(112, 127, 150, 0.78)',
    primaryFill: 'rgba(242, 100, 61, 0.16)',
    primaryStroke: '#e8592e',
    primaryFeature: 'rgba(196, 68, 29, 0.82)',
    primaryFeatureFill: 'rgba(232, 89, 46, 0.20)'
  };

  /** 组合实验中，各中间步骤幽灵轮廓使用的颜色（与步骤卡片一一对应）。 */
  var GHOST_COLORS = ['#8b5cf6', '#0ea5e9', '#10b981', '#d97706', '#ec4899'];

  /**
   * 默认几何图形：一只由轮廓点与内部线条组成的“几何猫”。
   * 所有坐标都在以原点为中心的数学坐标系中，单位为 1。
   * 每个顶点、每条线都会经过与矩阵相同的变换，因此旋转、缩放、剪切、反射
   * 都由真实的点坐标计算产生，而不是切换图片。
   */
  var SHAPE = {
    outer: [
      [-2.35, 0.15],   // 左耳外侧根部
      [-2.18, 2.28],   // 左耳尖
      [-1.25, 1.02],   // 两耳之间左侧凹点
      [-0.52, 1.34],   // 额头左侧隆起
      [0.12, 1.14],    // 额头中间
      [0.72, 1.36],    // 额头右侧隆起
      [1.25, 1.02],    // 两耳之间右侧凹点
      [2.12, 2.08],    // 右耳尖（略低于左耳，让轮廓不完全对称）
      [2.35, 0.15],    // 右耳外侧根部
      [2.64, -0.42],   // 右脸颊
      [1.78, -1.38],   // 右下颌
      [0.62, -1.68],   // 下巴右侧
      [-0.35, -1.50],  // 下巴
      [-1.42, -1.46],  // 左下颌
      [-2.42, -0.78]   // 左脸颊
    ],
    features: [
      // 内耳
      { type: 'polygon', fill: true, points: [[-1.96, 0.58], [-1.88, 1.72], [-1.42, 0.98]] },
      { type: 'polygon', fill: true, points: [[1.95, 0.50], [1.86, 1.58], [1.42, 0.96]] },
      // 左眼（菱形，睁眼）
      { type: 'polygon', fill: true, points: [[-1.15, 0.14], [-0.86, 0.38], [-0.57, 0.14], [-0.86, -0.08]] },
      // 右眼（眨眼折线）
      { type: 'polyline', points: [[0.56, 0.28], [0.88, 0.06], [1.18, 0.28]] },
      // 鼻子
      { type: 'polygon', fill: true, points: [[-0.20, -0.34], [0.20, -0.34], [0.0, -0.54]] },
      // 嘴巴
      { type: 'polyline', points: [[0.0, -0.54], [0.0, -0.70]] },
      { type: 'polyline', points: [[-0.34, -0.74], [-0.17, -0.58], [0.0, -0.70], [0.17, -0.58], [0.34, -0.74]] },
      // 左侧胡须
      { type: 'polyline', points: [[-1.45, -0.22], [-2.48, 0.02]] },
      { type: 'polyline', points: [[-1.52, -0.44], [-2.60, -0.42]] },
      { type: 'polyline', points: [[-1.42, -0.66], [-2.40, -0.98]] },
      // 右侧胡须（与左侧略有差异）
      { type: 'polyline', points: [[1.45, -0.20], [2.48, 0.08]] },
      { type: 'polyline', points: [[1.50, -0.42], [2.60, -0.34]] },
      { type: 'polyline', points: [[1.40, -0.64], [2.34, -0.92]] }
    ]
  };

  var FONT_SANS = '"Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  var FONT_MATH = '"STIX Two Text", "Cambria Math", "Times New Roman", Georgia, "Songti SC", serif';

  /**
   * 把 #rrggbb 颜色转换为带透明度的 rgba 字符串。
   * 输入：hex 颜色，alpha ∈ [0,1]
   * 输出：rgba(...) 字符串
   */
  function hexToRgba(hex, alpha) {
    var clean = String(hex).replace('#', '');
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    var num = parseInt(clean, 16);
    if (!Number.isFinite(num)) return 'rgba(232, 89, 46, ' + alpha + ')';
    var r = (num >> 16) & 255;
    var g = (num >> 8) & 255;
    var b = num & 255;
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  }

  /**
   * 构造函数。
   * 输入：canvas 元素，options 可选 { showGrid, showAxes, showOriginal }
   */
  function CanvasRenderer(canvas, options) {
    if (!canvas) throw new Error('CanvasRenderer 需要一个 canvas 元素');
    var opts = options || {};
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.matrix = MM.identity();
    this.intermediate = [];
    this.showGrid = opts.showGrid !== false;
    this.showAxes = opts.showAxes !== false;
    this.showOriginal = opts.showOriginal !== false;
    // 可视范围（世界坐标单位）：数值越大，图形显示得越小、可见范围越广
    this.viewWidth = opts.viewWidth || 12.4;
    this.viewHeight = opts.viewHeight || 8.6;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.unit = 60;
    this.originX = 0;
    this.originY = 0;

    this._onWindowResize = this._onWindowResize.bind(this);
    this.resize();
    this.render();

    if (typeof ResizeObserver !== 'undefined') {
      this._observer = new ResizeObserver(function () {
        this.resize();
        this.render();
      }.bind(this));
      this._observer.observe(canvas);
    } else {
      global.addEventListener('resize', this._onWindowResize);
    }
  }

  CanvasRenderer.prototype._onWindowResize = function () {
    this.resize();
    this.render();
  };

  /**
   * 根据画布显示尺寸重新计算像素尺寸与坐标系比例。
   * 输入：无（读取 canvas.getBoundingClientRect）
   * 输出：无
   * 说明：unit 表示“1 个数学单位对应多少 CSS 像素”，
   *       由 min(宽/12.4, 高/8.6) 决定，因此不同屏幕比例下网格都会自适应，
   *       且原点始终位于画布中心，图形缩放比例不会被非等比拉伸。
   */
  CanvasRenderer.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    var cssWidth = Math.max(1, Math.round(rect.width));
    var cssHeight = Math.max(1, Math.round(rect.height));
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    var pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    var pixelHeight = Math.max(1, Math.round(cssHeight * dpr));

    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }

    this.width = cssWidth;
    this.height = cssHeight;
    this.dpr = dpr;
    this.unit = Math.max(12, Math.min(cssWidth / this.viewWidth, cssHeight / this.viewHeight));
    this.originX = cssWidth / 2;
    this.originY = cssHeight / 2;
  };

  /**
   * 设置当前主变换矩阵并重绘。
   * 输入：3×3 矩阵 matrix
   */
  CanvasRenderer.prototype.setMatrix = function (matrix) {
    this.matrix = matrix;
    this.render();
  };

  /**
   * 设置中间步骤幽灵轮廓列表并重绘。
   * 输入：数组 [{ matrix, color }]
   */
  CanvasRenderer.prototype.setIntermediate = function (list) {
    this.intermediate = Array.isArray(list) ? list : [];
    this.render();
  };

  /**
   * 一次性设置当前矩阵与中间步骤，只触发一次重绘（动画逐帧调用时更高效）。
   * 输入：matrix、intermediate 列表
   */
  CanvasRenderer.prototype.setScene = function (matrix, intermediate) {
    this.matrix = matrix;
    this.intermediate = Array.isArray(intermediate) ? intermediate : [];
    this.render();
  };

  /**
   * 更新显示开关。
   * 输入：{ showGrid?, showAxes?, showOriginal? }
   */
  CanvasRenderer.prototype.setVisibility = function (options) {
    var opts = options || {};
    if (opts.showGrid !== undefined) this.showGrid = !!opts.showGrid;
    if (opts.showAxes !== undefined) this.showAxes = !!opts.showAxes;
    if (opts.showOriginal !== undefined) this.showOriginal = !!opts.showOriginal;
    this.render();
  };

  /**
   * 销毁监听器。
   */
  CanvasRenderer.prototype.destroy = function () {
    if (this._observer) this._observer.disconnect();
    global.removeEventListener('resize', this._onWindowResize);
  };

  /* --------------------------- 坐标换算 --------------------------- */

  /** 数学坐标 → 屏幕坐标（注意屏幕 y 轴向下）。 */
  CanvasRenderer.prototype._point = function (matrix, point) {
    var mapped = MM.transformPoint(matrix, point[0], point[1]);
    return {
      x: this.originX + mapped.x * this.unit,
      y: this.originY - mapped.y * this.unit
    };
  };

  /** 将整个几何图形按矩阵投影到屏幕坐标。 */
  CanvasRenderer.prototype._project = function (matrix) {
    var self = this;
    return {
      outer: SHAPE.outer.map(function (pt) { return self._point(matrix, pt); }),
      features: SHAPE.features.map(function (feature) {
        return {
          type: feature.type,
          fill: !!feature.fill,
          points: feature.points.map(function (pt) { return self._point(matrix, pt); })
        };
      })
    };
  };

  /**
   * 将世界坐标的可见范围换算为左/右/下/上边界（用于网格与刻度）。
   */
  CanvasRenderer.prototype._bounds = function () {
    return {
      left: -this.originX / this.unit,
      right: (this.width - this.originX) / this.unit,
      bottom: -(this.height - this.originY) / this.unit,
      top: this.originY / this.unit
    };
  };

  /* --------------------------- 背景 / 网格 / 坐标轴 --------------------------- */

  CanvasRenderer.prototype._drawBackground = function (ctx) {
    ctx.fillStyle = THEME.background;
    ctx.fillRect(0, 0, this.width, this.height);
  };

  /**
   * 绘制坐标网格。
   * - 主网格间隔为 1 个单位；
   * - 当 1 个单位对应的像素足够多（≥27px）时，额外绘制 0.5 单位的细网格；
   * - 网格数量由当前可见范围计算，因此会随画布尺寸自动增减。
   */
  CanvasRenderer.prototype._drawGrid = function (ctx) {
    var bounds = this._bounds();
    var originX = this.originX;
    var originY = this.originY;
    var unit = this.unit;
    var minorStep = unit >= 27 ? 0.5 : 1;
    var majorStep = 1;

    function crisp(value) {
      return Math.round(value) + 0.5;
    }

    ctx.save();
    ctx.lineWidth = 1;

    var kStart = Math.ceil(bounds.left / minorStep - 1e-9);
    var kEnd = Math.floor(bounds.right / minorStep + 1e-9);
    var k, value, ratio, isMajor, screen, ratioMajor;

    for (k = kStart; k <= kEnd; k++) {
      value = k * minorStep;
      if (Math.abs(value) < 1e-9) continue;
      ratio = value / majorStep;
      ratioMajor = Math.abs(ratio - Math.round(ratio)) < 1e-7;
      isMajor = ratioMajor;
      screen = crisp(originX + value * unit);
      ctx.strokeStyle = isMajor ? THEME.gridMajor : THEME.gridMinor;
      ctx.beginPath();
      ctx.moveTo(screen, 0);
      ctx.lineTo(screen, this.height);
      ctx.stroke();
    }

    kStart = Math.ceil(bounds.bottom / minorStep - 1e-9);
    kEnd = Math.floor(bounds.top / minorStep + 1e-9);
    for (k = kStart; k <= kEnd; k++) {
      value = k * minorStep;
      if (Math.abs(value) < 1e-9) continue;
      ratio = value / majorStep;
      ratioMajor = Math.abs(ratio - Math.round(ratio)) < 1e-7;
      isMajor = ratioMajor;
      screen = crisp(originY - value * unit);
      ctx.strokeStyle = isMajor ? THEME.gridMajor : THEME.gridMinor;
      ctx.beginPath();
      ctx.moveTo(0, screen);
      ctx.lineTo(this.width, screen);
      ctx.stroke();
    }

    ctx.restore();
  };

  /**
   * 绘制 X 轴、Y 轴、箭头、轴名称、刻度数字与原点 O。
   */
  CanvasRenderer.prototype._drawAxes = function (ctx) {
    var bounds = this._bounds();
    var x0 = this.originX;
    var y0 = this.originY;
    var unit = this.unit;
    var width = this.width;
    var height = this.height;

    function crisp(value) {
      return Math.round(value) + 0.5;
    }

    ctx.save();
    ctx.strokeStyle = THEME.axis;
    ctx.fillStyle = THEME.axis;
    ctx.lineWidth = 1.35;

    // X 轴与箭头
    ctx.beginPath();
    ctx.moveTo(0, crisp(y0));
    ctx.lineTo(width - 3, crisp(y0));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(width - 2, y0);
    ctx.lineTo(width - 11, y0 - 4.5);
    ctx.lineTo(width - 11, y0 + 4.5);
    ctx.closePath();
    ctx.fill();

    // Y 轴与箭头
    ctx.beginPath();
    ctx.moveTo(crisp(x0), height);
    ctx.lineTo(crisp(x0), 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x0, 2);
    ctx.lineTo(x0 - 4.5, 11);
    ctx.lineTo(x0 + 4.5, 11);
    ctx.closePath();
    ctx.fill();

    // 轴名称
    ctx.fillStyle = THEME.axisLabel;
    ctx.font = 'italic 13px ' + FONT_MATH;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('x', width - 15, y0 - 7);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('y', x0 + 9, 10);

    // 刻度数字（单位 < 26px 时每隔 2 个单位标注一次，避免拥挤）
    var labelStep = unit < 26 ? 2 : 1;
    var kStart = Math.ceil(bounds.left);
    var kEnd = Math.floor(bounds.right);
    var k, sx, sy;
    ctx.font = '11px ' + FONT_SANS;
    ctx.fillStyle = THEME.tick;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (k = kStart; k <= kEnd; k++) {
      if (k === 0 || Math.abs(k % labelStep) !== 0) continue;
      sx = x0 + k * unit;
      if (sx < 14 || sx > width - 22) continue;
      ctx.fillText(String(k), sx, y0 + 7);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    kStart = Math.ceil(bounds.bottom);
    kEnd = Math.floor(bounds.top);
    for (k = kStart; k <= kEnd; k++) {
      if (k === 0 || Math.abs(k % labelStep) !== 0) continue;
      sy = y0 - k * unit;
      if (sy < 24 || sy > height - 10) continue;
      ctx.fillText(String(k), x0 - 8, sy);
    }

    // 原点：白色描边圆 + 深色圆点 + 字母 O
    ctx.beginPath();
    ctx.arc(x0, y0, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = THEME.background;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x0, y0, 3.1, 0, Math.PI * 2);
    ctx.fillStyle = THEME.origin;
    ctx.fill();

    ctx.fillStyle = THEME.axisLabel;
    ctx.font = 'italic 12px ' + FONT_MATH;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('O', x0 - 8, y0 + 7);

    ctx.restore();
  };

  /* --------------------------- 路径与图形绘制 --------------------------- */

  CanvasRenderer.prototype._tracePolygon = function (ctx, points, close) {
    if (!points.length) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (var i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    if (close !== false) ctx.closePath();
  };

  /**
   * 绘制当前变换后的图形（实线、主色、带半透明填充）。
   */
  CanvasRenderer.prototype._drawTransformed = function (ctx, projected) {
    var i, feature, pts;

    // 外轮廓：先填充，再加一点柔和投影描边
    this._tracePolygon(ctx, projected.outer, true);
    ctx.fillStyle = THEME.primaryFill;
    ctx.fill();

    ctx.save();
    ctx.shadowColor = 'rgba(226, 81, 42, 0.20)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    ctx.strokeStyle = THEME.primaryStroke;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // 内部细节
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (i = 0; i < projected.features.length; i++) {
      feature = projected.features[i];
      pts = feature.points;
      this._tracePolygon(ctx, pts, feature.type === 'polygon');
      if (feature.fill) {
        ctx.fillStyle = THEME.primaryFeatureFill;
        ctx.fill();
      }
      ctx.strokeStyle = THEME.primaryStroke;
      ctx.lineWidth = feature.type === 'polygon' ? 1.8 : 1.7;
      ctx.stroke();
    }
    ctx.restore();
  };

  /**
   * 绘制原始图形的半透明填充（在变换后图形之下，避免遮挡）。
   */
  CanvasRenderer.prototype._drawOriginalFill = function (ctx, original) {
    this._tracePolygon(ctx, original.outer, true);
    ctx.fillStyle = THEME.originalFill;
    ctx.fill();

    for (var i = 0; i < original.features.length; i++) {
      var feature = original.features[i];
      if (!feature.fill) continue;
      this._tracePolygon(ctx, feature.points, true);
      ctx.fillStyle = THEME.originalFeatureFill;
      ctx.fill();
    }
  };

  /**
   * 绘制原始图形的灰色虚线轮廓（始终位于最上层，重合时也能看清）。
   */
  CanvasRenderer.prototype._drawOriginalOutline = function (ctx, original) {
    var i, feature;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = THEME.originalStroke;
    ctx.lineWidth = 1.5;
    this._tracePolygon(ctx, original.outer, true);
    ctx.stroke();

    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = THEME.originalFeature;
    ctx.lineWidth = 1.25;
    for (i = 0; i < original.features.length; i++) {
      feature = original.features[i];
      this._tracePolygon(ctx, feature.points, feature.type === 'polygon');
      ctx.stroke();
    }
    ctx.restore();
  };

  /**
   * 绘制一个中间步骤的“幽灵”图形（细实线 + 对应步骤颜色）。
   */
  CanvasRenderer.prototype._drawGhost = function (ctx, projected, color) {
    var i, feature;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    this._tracePolygon(ctx, projected.outer, true);
    ctx.fillStyle = hexToRgba(color, 0.07);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(color, 0.74);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(color, 0.55);
    ctx.lineWidth = 1.2;
    for (i = 0; i < projected.features.length; i++) {
      feature = projected.features[i];
      this._tracePolygon(ctx, feature.points, feature.type === 'polygon');
      if (feature.fill) {
        ctx.fillStyle = hexToRgba(color, 0.09);
        ctx.fill();
      }
      ctx.stroke();
    }
    ctx.restore();
  };

  /**
   * 完整重绘一帧。
   * 绘制顺序：背景 → 网格 → 坐标轴 → 原始填充 → 步骤幽灵 → 变换后图形 → 原始虚线。
   */
  CanvasRenderer.prototype.render = function () {
    if (!this.ctx || this.width < 2 || this.height < 2) return;
    var ctx = this.ctx;
    var i, projected;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    this._drawBackground(ctx);
    if (this.showGrid) this._drawGrid(ctx);
    if (this.showAxes) this._drawAxes(ctx);

    var original = null;
    if (this.showOriginal) {
      original = this._project(MM.identity());
      this._drawOriginalFill(ctx, original);
    }

    for (i = 0; i < this.intermediate.length; i++) {
      var item = this.intermediate[i];
      if (!item || !item.matrix) continue;
      projected = this._project(item.matrix);
      this._drawGhost(ctx, projected, item.color || GHOST_COLORS[i % GHOST_COLORS.length]);
    }

    var current = this._project(this.matrix);
    this._drawTransformed(ctx, current);

    if (original) this._drawOriginalOutline(ctx, original);
  };

  CanvasRenderer.GHOST_COLORS = GHOST_COLORS;
  CanvasRenderer.SHAPE = SHAPE;

  global.CanvasRenderer = CanvasRenderer;
})(window);
