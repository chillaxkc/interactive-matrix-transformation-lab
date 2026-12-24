/**
 * animation.js — 动画控制器
 *
 * 职责：只负责基于 requestAnimationFrame 的时间推进、暂停与恢复，
 * 不涉及矩阵数学，也不直接操作 DOM 或 Canvas。
 * 使用方通过 start({ duration, easing, onFrame, onComplete }) 注入逻辑。
 */
(function (global) {
  'use strict';

  /**
   * 常用缓动函数，输入输出都在 [0, 1]。
   */
  var Easing = {
    linear: function (t) {
      return t;
    },
    easeInOutCubic: function (t) {
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    },
    easeOutCubic: function (t) {
      return 1 - Math.pow(1 - t, 3);
    },
    easeInOutSine: function (t) {
      return -(Math.cos(Math.PI * t) - 1) / 2;
    }
  };

  /**
   * 单时间线动画控制器。
   *
   * 状态：
   *   'idle'    — 未开始 / 已停止
   *   'playing' — 播放中
   *   'paused'  — 已暂停（可恢复）
   *   'finished'— 已播放到终点
   *
   * 时间计算：elapsed 保存暂停前累计的时间，segmentStart 是当前播放片段的起点。
   * 这样暂停后再恢复不会产生时间跳变。
   */
  function AnimationController() {
    this.state = 'idle';
    this.rafId = null;
    this.duration = 0;
    this.easing = Easing.easeInOutCubic;
    this.onFrame = null;
    this.onComplete = null;
    this.elapsed = 0;
    this.segmentStart = 0;
    this._tick = this._tick.bind(this);
  }

  /**
   * 开始一段新动画。
   * 输入：
   *   options.duration   — 时长（毫秒）
   *   options.easing     — 缓动函数 (t) => easedT
   *   options.onFrame    — 每帧回调 (rawProgress, easedProgress, elapsedMs)
   *   options.onComplete — 完成回调 (finalProgress)
   * 输出：无
   * 副作用：立即以进度 0 调用一次 onFrame，确保图形从起点开始。
   */
  AnimationController.prototype.start = function (options) {
    this.stop();
    this.duration = Math.max(0, Number(options.duration) || 0);
    this.easing = options.easing || Easing.easeInOutCubic;
    this.onFrame = options.onFrame || null;
    this.onComplete = options.onComplete || null;
    this.elapsed = 0;
    this.segmentStart = performance.now();
    this.state = 'playing';

    if (this.onFrame) this.onFrame(0, this.easing(0), 0);

    if (this.duration === 0) {
      this._finish();
      return;
    }
    this.rafId = requestAnimationFrame(this._tick);
  };

  /**
   * 暂停当前动画，保留已播放时间。
   * 仅在 'playing' 状态下生效。
   */
  AnimationController.prototype.pause = function () {
    if (this.state !== 'playing') return false;
    this.elapsed += performance.now() - this.segmentStart;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.state = 'paused';
    return true;
  };

  /**
   * 从暂停处继续播放。
   * 仅在 'paused' 状态下生效。
   */
  AnimationController.prototype.resume = function () {
    if (this.state !== 'paused') return false;
    this.segmentStart = performance.now();
    this.state = 'playing';
    this.rafId = requestAnimationFrame(this._tick);
    return true;
  };

  /**
   * 立即停止并重置为 idle，不触发 onComplete。
   */
  AnimationController.prototype.stop = function () {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.state = 'idle';
    this.elapsed = 0;
    this.onFrame = null;
    this.onComplete = null;
  };

  AnimationController.prototype.isPlaying = function () {
    return this.state === 'playing';
  };

  AnimationController.prototype.isPaused = function () {
    return this.state === 'paused';
  };

  /**
   * 每帧推进时间并调用 onFrame；
   * rawProgress 达到 1 时结束，并调用 onComplete(easing(1))。
   */
  AnimationController.prototype._tick = function (now) {
    if (this.state !== 'playing') return;

    var current = this.elapsed + (now - this.segmentStart);
    var raw = this.duration > 0 ? Math.min(1, current / this.duration) : 1;
    var clampedTime = Math.min(this.duration, current);
    var eased = this.easing(raw);

    if (this.onFrame) this.onFrame(raw, eased, clampedTime);

    if (raw >= 1) {
      this._finish();
      return;
    }
    this.rafId = requestAnimationFrame(this._tick);
  };

  AnimationController.prototype._finish = function () {
    var complete = this.onComplete;
    var finalEased = this.easing(1);
    this.rafId = null;
    this.elapsed = this.duration;
    this.state = 'finished';
    this.onFrame = null;
    this.onComplete = null;
    if (complete) complete(finalEased);
  };

  global.Animation = {
    AnimationController: AnimationController,
    Easing: Easing
  };
})(window);
