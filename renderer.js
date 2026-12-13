/**
 * High-DPI HTML5 Canvas Renderer for Aviator Demo.
 * Renders starfield, rotating sunburst rays, scrolling axis dots,
 * Aviator red flight curve with vertical drop-off fill, animated propeller plane,
 * waiting countdown bar, and fly-away crash animation.
 */
(function (global) {
  class AviatorRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.width = 800;
      this.height = 450;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.animationsEnabled = true;

      // Starfield particles
      this.stars = Array.from({ length: 75 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 0.6 + Math.random() * 1.4,
        alpha: 0.18 + Math.random() * 0.55,
        speed: 0.015 + Math.random() * 0.045,
        twinkleOffset: Math.random() * Math.PI * 2
      }));

      this.exhaust = [];
      this.resize();
    }

    setAnimationsEnabled(enabled) {
      this.animationsEnabled = Boolean(enabled);
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(300, Math.floor(rect.width));
      this.height = Math.max(220, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    draw(state) {
      const {
        phase,          // 'WAITING' | 'FLYING' | 'CRASHED'
        multiplier,     // current multiplier e.g. 4.08
        elapsedFlight,  // seconds since takeoff
        waitProgress,   // 0..1 remaining during WAITING
        crashElapsed,   // seconds since crash
        nowSec          // monotonic clock in seconds
      } = state;

      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;

      ctx.clearRect(0, 0, W, H);

      // 1. Background space gradient
      const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.6, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
      bgGrad.addColorStop(0, '#0f1829');
      bgGrad.addColorStop(0.55, '#080c14');
      bgGrad.addColorStop(1, '#050609');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // 2. Subtle rotating sunburst rays from bottom-left (authentic Aviator ambiance)
      if (this.animationsEnabled) {
        this.drawSunburst(ctx, W, H, nowSec, phase, multiplier);
      }

      // 3. Starfield
      this.drawStars(ctx, W, H, nowSec, phase === 'FLYING');

      // 4. Coordinate Margin Guides (subtle scrolling axis dots)
      const padLeft = Math.max(26, W * 0.045);
      const padBottom = Math.max(24, H * 0.065);
      this.drawAxisDots(ctx, W, H, padLeft, padBottom, phase === 'FLYING' ? elapsedFlight : 0);

      if (phase === 'WAITING') {
        this.exhaust.length = 0;
        this.drawWaitingOverlay(ctx, W, H, waitProgress, nowSec);
        return;
      }

      if (phase === 'FLYING') {
        this.drawFlightScene(ctx, W, H, padLeft, padBottom, elapsedFlight, multiplier, nowSec);
        this.drawCenterMultiplier(ctx, W, H, multiplier, false);
        return;
      }

      if (phase === 'CRASHED') {
        this.drawFlyAwayPlane(ctx, W, H, padLeft, padBottom, elapsedFlight, crashElapsed, nowSec);
        this.drawCenterMultiplier(ctx, W, H, multiplier, true);
      }
    }

    drawSunburst(ctx, W, H, nowSec, phase, multiplier) {
      ctx.save();
      const ox = W * 0.04;
      const oy = H * 0.94;
      ctx.translate(ox, oy);
      ctx.rotate(nowSec * 0.05);

      let rayColor = 'rgba(255, 255, 255, 0.025)';
      if (phase === 'FLYING') {
        if (multiplier >= 10) rayColor = 'rgba(236, 29, 141, 0.05)';
        else if (multiplier >= 2) rayColor = 'rgba(145, 62, 248, 0.045)';
        else rayColor = 'rgba(52, 180, 255, 0.035)';
      }

      const radius = Math.max(W, H) * 1.4;
      const numRays = 16;
      ctx.fillStyle = rayColor;
      for (let i = 0; i < numRays; i++) {
        const a1 = (i / numRays) * Math.PI * 2;
        const a2 = a1 + (Math.PI / numRays) * 0.45;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a1) * radius, Math.sin(a1) * radius);
        ctx.lineTo(Math.cos(a2) * radius, Math.sin(a2) * radius);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    drawStars(ctx, W, H, nowSec, flying) {
      const driftSpeed = flying && this.animationsEnabled ? 1.0 : 0.15;
      for (const s of this.stars) {
        if (this.animationsEnabled) {
          s.x -= s.speed * 0.008 * driftSpeed;
          s.y += s.speed * 0.003 * driftSpeed;
          if (s.x < 0) s.x += 1;
          if (s.y > 1) s.y -= 1;
        }
        const twinkle = 0.7 + 0.3 * Math.sin(nowSec * 2.2 + s.twinkleOffset);
        ctx.fillStyle = `rgba(220, 232, 255, ${(s.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawAxisDots(ctx, W, H, padLeft, padBottom, scrollTime) {
      const baseY = H - padBottom;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';

      // Bottom horizontal axis ticks
      const xStep = 56;
      const xOffset = (scrollTime * 38) % xStep;
      for (let x = padLeft + xStep - xOffset; x < W - 20; x += xStep) {
        ctx.beginPath();
        ctx.arc(x, baseY + 10, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Left vertical axis ticks
      const yStep = 46;
      const yOffset = (scrollTime * 28) % yStep;
      for (let y = baseY - yStep + yOffset; y > 20; y -= yStep) {
        ctx.beginPath();
        ctx.arc(padLeft - 10, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    computeCurveTip(W, H, padLeft, padBottom, elapsedFlight, nowSec) {
      const usableW = W - padLeft - Math.max(88, W * 0.14);
      const usableH = H - padBottom - Math.max(58, H * 0.15);

      const safeElapsed = Math.max(0, elapsedFlight);
      // Smoothly ramp from 0 -> cruising position over ~7 seconds
      const tNorm = Math.max(0, Math.min(1, 1 - Math.exp(-safeElapsed / 4.2)));
      const cruiseBobX = this.animationsEnabled && safeElapsed > 3.5
        ? Math.sin((safeElapsed - 3.5) * 1.4) * Math.min(1, (safeElapsed - 3.5) / 3) * 10
        : 0;
      const cruiseBobY = this.animationsEnabled && safeElapsed > 3.5
        ? Math.cos((safeElapsed - 3.5) * 1.9) * Math.min(1, (safeElapsed - 3.5) / 3) * 14
        : 0;

      const tipX = padLeft + usableW * (0.04 + 0.96 * tNorm) + cruiseBobX;
      const tipY = (H - padBottom) - usableH * (0.03 + 0.94 * Math.pow(tNorm, 1.15)) + cruiseBobY;

      return { tipX, tipY, baseY: H - padBottom, startX: padLeft };
    }

    drawFlightScene(ctx, W, H, padLeft, padBottom, elapsedFlight, multiplier, nowSec) {
      const { tipX, tipY, baseY, startX } = this.computeCurveTip(
        W, H, padLeft, padBottom, elapsedFlight, nowSec
      );

      // Control point creates classic upward exponential sweep
      const cpX = startX + (tipX - startX) * 0.56;
      const cpY = baseY - (baseY - tipY) * 0.1;

      // Ambient glow under multiplier
      const glowColor =
        multiplier >= 10
          ? 'rgba(236, 29, 141, 0.20)'
          : multiplier >= 2
          ? 'rgba(145, 62, 248, 0.18)'
          : 'rgba(52, 180, 255, 0.14)';
      const ambient = ctx.createRadialGradient(W * 0.5, H * 0.45, 10, W * 0.5, H * 0.45, Math.min(W, H) * 0.48);
      ambient.addColorStop(0, glowColor);
      ambient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ambient;
      ctx.fillRect(0, 0, W, H);

      // Red fill wedge straight vertically down from tipX to baseY (exact match to screenshot)
      const fillGrad = ctx.createLinearGradient(0, tipY, 0, baseY);
      fillGrad.addColorStop(0, 'rgba(218, 12, 28, 0.58)');
      fillGrad.addColorStop(0.65, 'rgba(150, 6, 18, 0.45)');
      fillGrad.addColorStop(1, 'rgba(95, 2, 10, 0.34)');

      ctx.beginPath();
      ctx.moveTo(startX, baseY);
      ctx.quadraticCurveTo(cpX, cpY, tipX, tipY);
      ctx.lineTo(tipX, baseY);
      ctx.closePath();
      ctx.fillStyle = fillGrad;
      ctx.fill();

      // Glowing red flight curve stroke
      ctx.save();
      ctx.shadowColor = 'rgba(255, 25, 45, 0.75)';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = '#ec1c31';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(startX, baseY);
      ctx.quadraticCurveTo(cpX, cpY, tipX, tipY);
      ctx.stroke();
      ctx.restore();

      // Calculate tangent angle at curve tip
      const dx = tipX - cpX;
      const dy = tipY - cpY;
      const tangentAngle = Math.atan2(dy, dx);
      // Keep nose gently pitched up, easing slightly during cruise
      const planeAngle = Math.max(-0.52, Math.min(-0.14, tangentAngle * 0.65));

      if (this.animationsEnabled) {
        // Spawn subtle exhaust trail particles
        if (Math.random() < 0.7) {
          this.exhaust.push({
            x: tipX - Math.cos(planeAngle) * 10,
            y: tipY - Math.sin(planeAngle) * 10,
            vx: -1.8 - Math.random() * 1.2,
            vy: 0.4 + (Math.random() - 0.5) * 0.6,
            life: 1.0,
            size: 1.5 + Math.random() * 2.2
          });
        }
        this.updateAndDrawExhaust(ctx);
      }

      this.drawAviatorPlane(ctx, tipX, tipY, planeAngle, nowSec, W);
    }

    updateAndDrawExhaust(ctx) {
      for (let i = this.exhaust.length - 1; i >= 0; i--) {
        const p = this.exhaust[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.045;
        if (p.life <= 0) {
          this.exhaust.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(255, 80, 95, ${(p.life * 0.38).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawFlyAwayPlane(ctx, W, H, padLeft, padBottom, elapsedFlight, crashElapsed, nowSec) {
      const { tipX, tipY } = this.computeCurveTip(
        W, H, padLeft, padBottom, elapsedFlight, nowSec
      );
      const t = Math.min(crashElapsed / 0.85, 1.5);
      const speedX = W * 0.85 * Math.pow(t, 1.35);
      const speedY = -H * 0.55 * Math.pow(t, 1.25);

      const px = tipX + speedX;
      const py = tipY + speedY;

      if (px < W + 160 && py > -160) {
        this.drawAviatorPlane(ctx, px, py, -0.34, nowSec, W);
      }
    }

    /**
     * Draws the iconic red stylized propeller biplane/monoplane matching the screenshot.
     * Anchor (x, y) is near the tail wheel / rear attachment so the curve leads right into the tail.
     */
    drawAviatorPlane(ctx, x, y, angle, nowSec, canvasWidth) {
      const scale = Math.max(0.72, Math.min(1.18, canvasWidth / 760));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(scale, scale);

      // Offset so the red flight line connects cleanly at the rear tail/belly
      ctx.translate(33, -9);

      // Subtle red glow around aircraft
      ctx.shadowColor = 'rgba(235, 15, 35, 0.45)';
      ctx.shadowBlur = 12;

      // Tail vertical stabilizer + rudder
      ctx.fillStyle = '#e11428';
      ctx.strokeStyle = '#120305';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-40, 2);
      ctx.lineTo(-42, -21);
      ctx.quadraticCurveTo(-34, -22, -26, -7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Main fuselage body
      ctx.fillStyle = '#eb162b';
      ctx.beginPath();
      ctx.moveTo(-40, 2);
      ctx.quadraticCurveTo(-18, -8, 12, -12);
      ctx.quadraticCurveTo(32, -13, 38, -2);
      ctx.quadraticCurveTo(39, 9, 26, 13);
      ctx.quadraticCurveTo(0, 16, -24, 10);
      ctx.quadraticCurveTo(-38, 7, -40, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Upper cockpit canopy bubble
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(-12, -8);
      ctx.quadraticCurveTo(-1, -21, 16, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cockpit glass dark window
      ctx.fillStyle = '#171923';
      ctx.beginPath();
      ctx.moveTo(-7, -9);
      ctx.quadraticCurveTo(1, -17, 11, -11);
      ctx.closePath();
      ctx.fill();

      // Fuselage speed highlight & dark trim stripe
      ctx.strokeStyle = '#ff6b7a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-25, 0);
      ctx.quadraticCurveTo(4, -5, 30, -3);
      ctx.stroke();

      // Swept lower wing
      ctx.fillStyle = '#c80d20';
      ctx.strokeStyle = '#120305';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-8, 4);
      ctx.lineTo(14, 1);
      ctx.lineTo(4, 21);
      ctx.lineTo(-15, 19);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Landing strut + wheel
      ctx.strokeStyle = '#120305';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(18, 12);
      ctx.lineTo(22, 22);
      ctx.stroke();

      ctx.fillStyle = '#e11428';
      ctx.beginPath();
      ctx.arc(23, 23, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Engine cowling nose cone
      ctx.fillStyle = '#b90c1c';
      ctx.beginPath();
      ctx.ellipse(37, 2, 5, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Animated spinning propeller blur disc & blades
      const spinPhase = this.animationsEnabled ? nowSec * 42 : 0.6;
      const bladeLen = 22 * (0.45 + 0.55 * Math.abs(Math.sin(spinPhase)));

      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255, 210, 215, 0.35)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(41, 2, 3.5, 22, 0.08, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ff3b4e';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(41, 2 - bladeLen);
      ctx.lineTo(41, 2 + bladeLen);
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(41, 2, 2.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    drawCenterMultiplier(ctx, W, H, multiplier, isCrashed) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const baseSize = Math.max(44, Math.min(82, Math.floor(W * 0.105)));

      if (isCrashed) {
        const labelSize = Math.max(18, Math.floor(baseSize * 0.34));
        ctx.font = `800 ${labelSize}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText('FLEW AWAY!', W * 0.5, H * 0.38 - baseSize * 0.65);

        ctx.font = `800 ${baseSize}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = '#ef4444';
        ctx.shadowColor = 'rgba(239, 68, 68, 0.45)';
        ctx.shadowBlur = 18;
        ctx.fillText(`${multiplier.toFixed(2)}x`, W * 0.5, H * 0.44);
      } else {
        ctx.font = `800 ${baseSize}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 12;
        ctx.fillText(`${multiplier.toFixed(2)}x`, W * 0.5, H * 0.44);
      }

      ctx.restore();
    }

    drawWaitingOverlay(ctx, W, H, waitProgress, nowSec) {
      ctx.save();
      const cx = W * 0.5;
      const cy = H * 0.46;

      // Spinning Aviator propeller emblem
      ctx.save();
      ctx.translate(cx, cy - 34);
      ctx.rotate(this.animationsEnabled ? nowSec * 5.2 : 0.4);
      ctx.strokeStyle = '#e50914';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -24);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Label
      ctx.textAlign = 'center';
      ctx.font = '800 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#f3f4f6';
      ctx.fillText('WAITING FOR NEXT ROUND', cx, cy + 16);

      // Progress bar
      const barW = Math.min(240, W * 0.52);
      const barH = 5;
      const bx = cx - barW / 2;
      const by = cy + 36;

      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      this.roundRect(ctx, bx, by, barW, barH, 3);
      ctx.fill();

      const fillW = Math.max(0, Math.min(1, waitProgress)) * barW;
      if (fillW > 0) {
        const barGrad = ctx.createLinearGradient(bx, 0, bx + barW, 0);
        barGrad.addColorStop(0, '#e50914');
        barGrad.addColorStop(1, '#fb7185');
        ctx.fillStyle = barGrad;
        this.roundRect(ctx, bx, by, fillW, barH, 3);
        ctx.fill();
      }

      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  global.AviatorRenderer = AviatorRenderer;
})(window);
