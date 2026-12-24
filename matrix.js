/**
 * matrix.js — 矩阵与二维仿射变换核心数学模块
 *
 * 约定：
 *   - 二维点使用列向量的齐次坐标 P = [x, y, 1]^T。
 *   - 矩阵采用行优先的二维数组表示：m[row][col]。
 *   - 仿射矩阵的末行始终固定为 [0, 0, 1]。
 *   - 角度参数统一使用“度”，内部计算旋转时转换为弧度。
 *
 * 本文件不依赖 DOM，所有函数都是纯计算函数，可直接在 Node.js 中测试。
 */
(function (global) {
  'use strict';

  var DEG_TO_RAD = Math.PI / 180;
  var RAD_TO_DEG = 180 / Math.PI;

  /* ------------------------------------------------------------------ */
  /* 基础矩阵运算                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * 生成 3×3 单位矩阵（恒等矩阵）。
   * 输入：无
   * 输出：[[1,0,0],[0,1,0],[0,0,1]]
   * 数学意义：I × A = A × I = A，对应“不改变任何点”的恒等变换。
   */
  function identity() {
    return [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ];
  }

  /**
   * 深拷贝一个 3×3 矩阵。
   * 输入：矩阵 m
   * 输出：与 m 数值相同的新矩阵（避免共享引用）
   */
  function clone(m) {
    return [
      [m[0][0], m[0][1], m[0][2]],
      [m[1][0], m[1][1], m[1][2]],
      [m[2][0], m[2][1], m[2][2]]
    ];
  }

  /**
   * 判断两个矩阵在给定误差内是否相等。
   * 输入：矩阵 a、b，容差 eps
   * 输出：布尔值
   */
  function equals(a, b, eps) {
    var tolerance = eps === undefined ? 1e-6 : eps;
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 3; c++) {
        if (Math.abs(a[r][c] - b[r][c]) > tolerance) return false;
      }
    }
    return true;
  }

  /**
   * 3×3 矩阵乘法 C = A × B。
   * 输入：矩阵 A、B
   * 输出：新的 3×3 矩阵 C
   * 数学意义：先作用 B、再作用 A（列向量约定下矩阵从右向左作用），
   *           即 (A × B) × P = A × (B × P)。
   */
  function multiply(A, B) {
    var C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 3; c++) {
        C[r][c] =
          A[r][0] * B[0][c] +
          A[r][1] * B[1][c] +
          A[r][2] * B[2][c];
      }
    }
    return C;
  }

  /**
   * 3×3 矩阵与三维列向量相乘：v' = M × v。
   * 输入：矩阵 M，向量 v = [v0, v1, v2]
   * 输出：新向量 [v0', v1', v2']
   * 数学意义：齐次坐标下 v2 通常为 1；仿射矩阵的末行 [0,0,1]
   *           保证变换后第三维仍为 1。
   */
  function multiplyVector(M, v) {
    return [
      M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
      M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
      M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]
    ];
  }

  /**
   * 使用仿射矩阵变换一个二维点 P = [x, y, 1]^T。
   * 输入：矩阵 M，二维坐标 x、y
   * 输出：{ x: x', y: y', w: 1 }
   * 数学意义：
   *   x' = a·x + b·y + tx
   *   y' = c·x + d·y + ty
   * 这是整个可视化中“点如何随矩阵移动”的唯一计算入口。
   */
  function transformPoint(M, x, y) {
    var result = multiplyVector(M, [x, y, 1]);
    return { x: result[0], y: result[1], w: result[2] };
  }

  /**
   * 生成只改写前两行、末行固定为 [0,0,1] 的仿射矩阵。
   * 输入：a, b, tx, c, d, ty
   * 输出：3×3 矩阵
   */
  function affineMatrix(a, b, tx, c, d, ty) {
    return [
      [a, b, tx],
      [c, d, ty],
      [0, 0, 1]
    ];
  }

  /* ------------------------------------------------------------------ */
  /* 基本变换矩阵生成                                                    */
  /* ------------------------------------------------------------------ */

  /**
   * 旋转矩阵（绕原点逆时针旋转）。
   * 输入：角度 angleDeg（度，正值为逆时针，负值为顺时针）
   * 输出：
   *   [cosθ  -sinθ  0]
   *   [sinθ   cosθ  0]
   *   [0      0     1]
   * 数学意义：保持点到原点的距离不变，只改变方向。
   */
  function rotationMatrix(angleDeg) {
    var theta = angleDeg * DEG_TO_RAD;
    var cos = Math.cos(theta);
    var sin = Math.sin(theta);
    // 消除 cos(90°) 这类浮点误差带来的 6.12e-17，让矩阵读数更干净。
    if (Math.abs(cos) < 1e-12) cos = 0;
    if (Math.abs(sin) < 1e-12) sin = 0;
    return affineMatrix(cos, -sin, 0, sin, cos, 0);
  }

  /**
   * 缩放矩阵（分别沿 X、Y 轴缩放）。
   * 输入：sx（X 方向系数）、sy（Y 方向系数）
   * 输出：
   *   [sx  0   0]
   *   [0   sy  0]
   *   [0   0   1]
   * 数学意义：x' = sx·x，y' = sy·y；负系数会同时翻转方向。
   */
  function scalingMatrix(sx, sy) {
    return affineMatrix(sx, 0, 0, 0, sy, 0);
  }

  /**
   * 剪切矩阵。
   * 输入：shx（水平剪切系数）、shy（垂直剪切系数）
   * 输出：
   *   [1   shx  0]
   *   [shy 1    0]
   *   [0   0    1]
   * 数学意义：x' = x + shx·y，y' = y + shy·x；
   *           一个坐标会影响另一个坐标，使图形倾斜。
   */
  function shearingMatrix(shx, shy) {
    return affineMatrix(1, shx, 0, shy, 1, 0);
  }

  /**
   * 反射矩阵，由对角线上的负数实现翻转。
   * 输入：axis — 'x'（关于 X 轴）、'y'（关于 Y 轴）、'origin'（关于原点）
   * 输出：对应的 3×3 矩阵，行列式为 -1
   * 数学意义：
   *   关于 X 轴：(x, y) → (x, -y)
   *   关于 Y 轴：(x, y) → (-x, y)
   *   关于原点：(x, y) → (-x, -y)
   */
  function reflectionMatrix(axis) {
    if (axis === 'y') {
      return affineMatrix(-1, 0, 0, 0, 1, 0);
    }
    if (axis === 'origin') {
      return affineMatrix(-1, 0, 0, 0, -1, 0);
    }
    return affineMatrix(1, 0, 0, 0, -1, 0);
  }

  /**
   * 平移矩阵（齐次坐标下的仿射变换）。
   * 输入：tx（X 方向平移量）、ty（Y 方向平移量）
   * 输出：
   *   [1  0  tx]
   *   [0  1  ty]
   *   [0  0  1]
   * 数学意义：x' = x + tx，y' = y + ty；原点会被移动到 (tx, ty)，
   *           因此平移不是严格意义上的线性变换。
   */
  function translationMatrix(tx, ty) {
    return affineMatrix(1, 0, tx, 0, 1, ty);
  }

  /**
   * 根据变换类型与参数生成对应矩阵。
   * 输入：type — identity | rotation | scaling | shearing | reflection | translation
   *       params — 该变换的参数对象
   * 输出：3×3 矩阵
   */
  function fromTransform(type, params) {
    var p = params || {};
    switch (type) {
      case 'rotation':
        return rotationMatrix(Number(p.angle) || 0);
      case 'scaling':
        return scalingMatrix(
          p.sx === undefined ? 1 : Number(p.sx),
          p.sy === undefined ? 1 : Number(p.sy)
        );
      case 'shearing':
        return shearingMatrix(Number(p.shx) || 0, Number(p.shy) || 0);
      case 'reflection':
        return reflectionMatrix(p.axis || 'x');
      case 'translation':
        return translationMatrix(Number(p.tx) || 0, Number(p.ty) || 0);
      case 'identity':
      default:
        return identity();
    }
  }

  /* ------------------------------------------------------------------ */
  /* 插值：用于平滑动画                                                  */
  /* ------------------------------------------------------------------ */

  function lerp(start, end, t) {
    return start + (end - start) * t;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /**
   * 对变换参数进行语义插值（从“无变换”状态插值到目标参数）。
   * 输入：type、目标 params、进度 t ∈ [0,1]
   * 输出：插值后的参数对象
   * 数学意义：
   *   - 旋转：对角度 θ 插值，再由 θ(t) 重新生成旋转矩阵，
   *     而不是对矩阵元素线性插值，避免出现非预期的缩放或剪切。
   *   - 缩放：sx、sy 分别从 1 插值到目标值。
   *   - 剪切：shx、shy 分别从 0 插值到目标值。
   *   - 平移：tx、ty 分别从 0 插值到目标值。
   *   - 反射：保持目标轴向不变（矩阵层面的连续插值在 createPath 中处理）。
   */
  function interpolateParams(type, target, t) {
    var p = target || {};
    switch (type) {
      case 'rotation':
        return { angle: (Number(p.angle) || 0) * t };
      case 'scaling':
        return {
          sx: lerp(1, p.sx === undefined ? 1 : Number(p.sx), t),
          sy: lerp(1, p.sy === undefined ? 1 : Number(p.sy), t),
          uniform: !!p.uniform
        };
      case 'shearing':
        return {
          shx: (Number(p.shx) || 0) * t,
          shy: (Number(p.shy) || 0) * t
        };
      case 'translation':
        return {
          tx: (Number(p.tx) || 0) * t,
          ty: (Number(p.ty) || 0) * t
        };
      case 'reflection':
        return { axis: p.axis || 'x' };
      case 'identity':
      default:
        return {};
    }
  }

  /**
   * 检测一个矩阵是否恰好是绕原点的纯旋转矩阵。
   * 输入：矩阵 M，容差 eps
   * 输出：{ angle: 角度(度) } 或 null
   * 数学意义：旋转矩阵满足 a = d = cosθ、c = -b = sinθ、
   *           a² + c² = 1、tx = ty = 0。用于让手动编辑得到的旋转矩阵
   *           在播放动画时也采用角度插值。
   */
  function detectRotation(M, eps) {
    var tolerance = eps === undefined ? 1e-6 : eps;
    if (Math.abs(M[0][2]) > tolerance || Math.abs(M[1][2]) > tolerance) return null;
    if (Math.abs(M[2][0]) > tolerance || Math.abs(M[2][1]) > tolerance || Math.abs(M[2][2] - 1) > tolerance) return null;
    var a = M[0][0];
    var b = M[0][1];
    var c = M[1][0];
    var d = M[1][1];
    if (Math.abs(a - d) > tolerance) return null;
    if (Math.abs(b + c) > tolerance) return null;
    if (Math.abs(a * a + c * c - 1) > tolerance) return null;
    if (Math.abs(a * d - b * c - 1) > tolerance) return null;
    return { angle: Math.atan2(c, a) * RAD_TO_DEG };
  }

  /**
   * 为任意目标矩阵生成从单位矩阵出发的插值路径。
   * 输入：目标矩阵 targetMatrix
   * 输出：函数 path(t) → 3×3 矩阵，t ∈ [0,1]
   * 数学意义：
   *   - 若目标恰好是旋转矩阵，使用角度插值生成 R(t)；
   *   - 否则对 2×3 的仿射部分逐元素线性插值（从单位矩阵出发）。
   *   通用情形没有唯一的“物理分解”，逐元素插值是稳定且连续的，
   *   但纯旋转一定会走角度插值分支。
   */
  function createGeneralPath(targetMatrix) {
    var target = clone(targetMatrix);
    var rotation = detectRotation(target);
    if (rotation) {
      return function (t) {
        return rotationMatrix(rotation.angle * t);
      };
    }
    var a = target[0][0];
    var b = target[0][1];
    var tx = target[0][2];
    var c = target[1][0];
    var d = target[1][1];
    var ty = target[1][2];
    return function (t) {
      return affineMatrix(
        lerp(1, a, t), lerp(0, b, t), lerp(0, tx, t),
        lerp(0, c, t), lerp(1, d, t), lerp(0, ty, t)
      );
    };
  }

  /**
   * 创建单次变换的动画路径。
   * 输入：config = { type, params, matrix, custom }
   *   - custom 为 false：按预设变换类型使用语义插值；
   *   - custom 为 true：使用通用仿射插值（旋转仍会被识别并走角度插值）。
   * 输出：函数 path(t) → 3×3 矩阵，t ∈ [0,1]，始终从单位矩阵出发
   * 数学意义：保证动画在 t=0 时图形处于原始状态，在 t=1 时精确到达目标矩阵。
   */
  function createPath(config) {
    var type = config.type;
    var params = config.params || {};
    var target = clone(config.matrix || fromTransform(type, params));

    if (config.custom) {
      return createGeneralPath(target);
    }

    if (type === 'reflection') {
      // 反射没有连续的“角度”参数：让对角线上的 ±1 从 +1 连续过渡到目标值。
      var a = target[0][0];
      var d = target[1][1];
      return function (t) {
        return affineMatrix(lerp(1, a, t), 0, 0, 0, lerp(1, d, t), 0);
      };
    }

    if (type === 'rotation') {
      var angle = Number(params.angle) || 0;
      return function (t) {
        return rotationMatrix(angle * t);
      };
    }

    return function (t) {
      return fromTransform(type, interpolateParams(type, params, t));
    };
  }

  /* ------------------------------------------------------------------ */
  /* 行列式、恒等判断与格式化辅助                                        */
  /* ------------------------------------------------------------------ */

  /**
   * 计算 3×3 矩阵的行列式。
   * 输入：矩阵 M
   * 输出：行列式数值
   */
  function determinant(M) {
    return (
      M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
      M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
      M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0])
    );
  }

  /**
   * 计算 2×2 线性部分的行列式 det(A) = a·d − b·c。
   * 输入：矩阵 M
   * 输出：行列式数值
   * 数学意义：|det(A)| 是面积缩放倍数；符号表示定向是否翻转；
   *           det(A) = 0 表示矩阵奇异（图形被压扁到一条线或一个点）。
   */
  function linearDeterminant(M) {
    return M[0][0] * M[1][1] - M[0][1] * M[1][0];
  }

  /**
   * 判断矩阵是否为单位矩阵。
   * 输入：矩阵 M，容差 eps
   * 输出：布尔值
   */
  function isIdentity(M, eps) {
    return equals(M, identity(), eps === undefined ? 1e-9 : eps);
  }

  /**
   * 四舍五入到指定小数位，并消除 -0。
   * 输入：数值 value，小数位数 digits
   * 输出：数字
   */
  function round(value, digits) {
    var factor = Math.pow(10, digits === undefined ? 2 : digits);
    var result = Math.round((value + Number.EPSILON) * factor) / factor;
    return Object.is(result, -0) ? 0 : result;
  }

  /**
   * 固定小数位格式化（用于坐标、矩阵读数）。
   * 输入：数值 value，小数位数 digits（默认 2）
   * 输出：字符串，如 "0.87"、"-0.50"、"0.00"
   */
  function formatFixed(value, digits) {
    if (!Number.isFinite(value)) return '—';
    var d = digits === undefined ? 2 : digits;
    var rounded = round(value, d);
    return rounded.toFixed(d);
  }

  /**
   * 去掉多余尾零的格式化（用于输入框、参数标签）。
   * 输入：数值 value，最多保留小数位数 digits（默认 3）
   * 输出：字符串，如 "2"、"-0.5"、"0.866"
   */
  function formatTrim(value, digits) {
    if (!Number.isFinite(value)) return '0';
    var d = digits === undefined ? 3 : digits;
    return String(round(value, d));
  }

  global.MatrixMath = {
    DEG_TO_RAD: DEG_TO_RAD,
    RAD_TO_DEG: RAD_TO_DEG,
    identity: identity,
    clone: clone,
    equals: equals,
    multiply: multiply,
    multiplyVector: multiplyVector,
    transformPoint: transformPoint,
    affineMatrix: affineMatrix,
    rotationMatrix: rotationMatrix,
    scalingMatrix: scalingMatrix,
    shearingMatrix: shearingMatrix,
    reflectionMatrix: reflectionMatrix,
    translationMatrix: translationMatrix,
    fromTransform: fromTransform,
    interpolateParams: interpolateParams,
    detectRotation: detectRotation,
    createGeneralPath: createGeneralPath,
    createPath: createPath,
    determinant: determinant,
    linearDeterminant: linearDeterminant,
    isIdentity: isIdentity,
    round: round,
    formatFixed: formatFixed,
    formatTrim: formatTrim,
    lerp: lerp,
    clamp: clamp
  };
})(typeof window !== 'undefined' ? window : globalThis);
