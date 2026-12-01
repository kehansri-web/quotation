/**
 * QuoteCraft Pro - Digital Signature Pad & Uploader Engine
 * Ultra-smooth drawing engine with high-DPI (Retina) support,
 * Pointer Events, Touch & Mouse listeners, and robust dataURL export.
 */

class SignaturePad {
  constructor(canvasElement, options = {}) {
    if (!canvasElement) throw new Error("Canvas element is required for SignaturePad");
    this.canvas = canvasElement;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    this.isDrawing = false;
    this.hasDrawn = false;
    this.points = [];
    this.strokeColor = options.strokeColor || "#0f2b5c";
    this.lineWidth = options.lineWidth || 2.6;

    this.resizeCanvas();
    this.initEvents();
  }

  resizeCanvas() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    
    // Fallback to offsetWidth/clientHeight or parent if canvas is inside hidden container
    const cssWidth = Math.round(rect.width || this.canvas.offsetWidth || (this.canvas.parentElement ? this.canvas.parentElement.clientWidth : 500) || 500);
    const cssHeight = Math.round(rect.height || this.canvas.offsetHeight || 180);

    const targetWidth = Math.max(cssWidth * dpr, 300);
    const targetHeight = Math.max(cssHeight * dpr, 150);

    // Save current strokes before resizing if already drawn
    let tempImgData = null;
    if (this.hasDrawn && this.canvas.width > 0 && this.canvas.height > 0) {
      try {
        tempImgData = this.canvas.toDataURL();
      } catch (_) {}
    }

    this.canvas.width = targetWidth;
    this.canvas.height = targetHeight;

    // Reset transform and apply DPR scaling cleanly without accumulating
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";
    this.ctx.strokeStyle = this.strokeColor;
    this.ctx.fillStyle = this.strokeColor;
    this.ctx.lineWidth = this.lineWidth;

    // Restore previous drawing if exists
    if (tempImgData) {
      const img = new Image();
      img.onload = () => {
        this.ctx.drawImage(img, 0, 0, cssWidth, cssHeight);
        this.hasDrawn = true;
      };
      img.src = tempImgData;
    }
  }

  initEvents() {
    const getPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      let clientX = e.clientX;
      let clientY = e.clientY;

      if (e.touches && e.touches.length > 0) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      } else if (e.changedTouches && e.changedTouches.length > 0) {
        clientX = e.changedTouches[0].clientX;
        clientY = e.changedTouches[0].clientY;
      }

      return {
        x: clientX - rect.left,
        y: clientY - rect.top
      };
    };

    const startDraw = (e) => {
      if (e.button && e.button !== 0) return; // Only primary button
      e.preventDefault();
      this.isDrawing = true;
      this.hasDrawn = true;

      // Ensure dimensions are valid
      if (this.canvas.width === 0 || this.canvas.height === 0) {
        this.resizeCanvas();
      }

      const pos = getPos(e);
      this.points = [pos];

      // Draw initial dot for taps/clicks
      this.ctx.beginPath();
      this.ctx.arc(pos.x, pos.y, this.lineWidth / 2, 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.beginPath();
      this.ctx.moveTo(pos.x, pos.y);

      if (this.canvas.setPointerCapture && e.pointerId !== undefined) {
        try {
          this.canvas.setPointerCapture(e.pointerId);
        } catch (_) {}
      }
    };

    const draw = (e) => {
      if (!this.isDrawing) return;
      e.preventDefault();
      const pos = getPos(e);
      this.points.push(pos);

      if (this.points.length === 2) {
        // Line between first two points
        this.ctx.lineTo(pos.x, pos.y);
        this.ctx.stroke();
      } else if (this.points.length > 2) {
        // Smooth bezier curve for natural handwriting
        const p1 = this.points[this.points.length - 2];
        const p2 = this.points[this.points.length - 1];
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;

        this.ctx.quadraticCurveTo(p1.x, p1.y, midX, midY);
        this.ctx.stroke();
      }
    };

    const stopDraw = (e) => {
      if (!this.isDrawing) return;
      this.isDrawing = false;
      this.points = [];
      if (this.canvas.releasePointerCapture && e && e.pointerId !== undefined) {
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch (_) {}
      }
    };

    // Use Pointer Events where available for unified Mouse, Stylus & Touch support
    if (window.PointerEvent) {
      this.canvas.addEventListener("pointerdown", startDraw, { passive: false });
      window.addEventListener("pointermove", draw, { passive: false });
      window.addEventListener("pointerup", stopDraw);
      window.addEventListener("pointercancel", stopDraw);
    } else {
      // Fallback Mouse Listeners
      this.canvas.addEventListener("mousedown", startDraw);
      window.addEventListener("mousemove", draw);
      window.addEventListener("mouseup", stopDraw);

      // Fallback Touch Listeners
      this.canvas.addEventListener("touchstart", startDraw, { passive: false });
      this.canvas.addEventListener("touchmove", draw, { passive: false });
      this.canvas.addEventListener("touchend", stopDraw);
      this.canvas.addEventListener("touchcancel", stopDraw);
    }
  }

  clear() {
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.restore();
    this.points = [];
    this.hasDrawn = false;
  }

  isEmpty() {
    if (!this.hasDrawn) return true;
    if (this.canvas.width === 0 || this.canvas.height === 0) return true;

    try {
      // Inspect canvas physical bitmap data for non-transparent pixels
      const imgData = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
      const data = imgData.data;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 10) return false; // Found visible stroke pixel
      }
      return true;
    } catch (_) {
      // If getImageData is restricted (e.g. CORS), fallback to hasDrawn flag
      return !this.hasDrawn;
    }
  }

  toDataURL(format = "image/png") {
    if (this.isEmpty()) return "";
    return this.canvas.toDataURL(format);
  }
}

// Global Export to Window
if (typeof window !== "undefined") {
  window.SignaturePad = SignaturePad;
}
