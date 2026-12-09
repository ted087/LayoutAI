(() => {
  "use strict";

  const luminance = (pixels, offset) => (
    0.2126 * pixels[offset] + 0.7152 * pixels[offset + 1] + 0.0722 * pixels[offset + 2]
  );
  const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

  function surface(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function bounds(polygon) {
    const xs = polygon.map(point => point[0]);
    const ys = polygon.map(point => point[1]);
    return {x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys)};
  }

  function fit(context, text, width, height, maxSize = 100) {
    for (let size = Math.min(maxSize, Math.floor(height * 1.45)); size >= 8; size--) {
      const font = `700 ${size}px "Microsoft JhengHei", "PingFang TC", "Noto Sans CJK TC", sans-serif`;
      context.font = font;
      const lines = [];
      for (const paragraph of text.split("\n")) {
        let line = "";
        for (const token of paragraph.match(/[A-Za-z0-9_./-]+|\s+|./gu) ?? []) {
          const units = context.measureText(token).width > width ? Array.from(token) : [token];
          for (const unit of units) {
            if (line && context.measureText(line + unit).width > width) {
              lines.push(line.trimEnd());
              line = "";
            }
            if (line || unit.trim()) line += unit;
          }
        }
        lines.push(line.trimEnd());
      }
      const metrics = lines.map(line => context.measureText(line));
      const ascent = Math.max(1, ...metrics.map(metric => metric.actualBoundingBoxAscent));
      const descent = Math.max(0, ...metrics.map(metric => metric.actualBoundingBoxDescent));
      const spacing = Math.max(1, Math.round(size * 0.14));
      const step = ascent + descent + spacing;
      const total = step * lines.length - spacing;
      if (total <= height && metrics.every(metric => Math.max(
        metric.width, metric.actualBoundingBoxLeft + metric.actualBoundingBoxRight
      ) <= width)) return {size, font, lines, metrics, ascent, step, total};
    }
    return null;
  }

  function harmonizeListSizes(context, items) {
    const groups = [];
    for (const item of [...items].sort((a, b) => a.box.y0 - b.box.y0)) {
      const {x0, y0, y1} = item.box;
      const height = y1 - y0;
      const group = groups.find(({first, last}) => {
        const gap = y0 - last.y1;
        return Math.abs(first.x0 - x0) <= Math.max(3, first.height * 0.24) &&
          height >= first.height / 1.35 && height <= first.height * 1.35 &&
          gap >= -height * 0.25 && gap <= Math.max(height, first.height) * 3;
      });
      if (group) {
        group.items.push(item);
        group.last = item.box;
      } else {
        groups.push({first: {x0, height}, last: item.box, items: [item]});
      }
    }
    for (const {items: members} of groups) {
      if (members.length < 2) continue;
      let size = Math.min(...members.map(({layout}) => layout.size));
      while (size >= 8) {
        const layouts = members.map(({box, text, layout}) => layout.size === size
          ? layout : fit(context, text, box.x1 - box.x0, box.y1 - box.y0, size));
        if (layouts.every(layout => layout?.size === size)) {
          members.forEach((member, index) => { member.layout = layouts[index]; });
          break;
        }
        size = Math.min(...layouts.map(layout => layout?.size ?? 0));
      }
    }
  }

  function repairPatch(original, output, maskOutput, box, mode) {
    const pad = 4;
    const left = Math.max(0, box.x0 - pad), top = Math.max(0, box.y0 - pad);
    const width = Math.min(original.canvas.width, box.x1 + pad + 1) - left;
    const height = Math.min(original.canvas.height, box.y1 + pad + 1) - top;
    const pixelCount = width * height;
    const source = original.getImageData(left, top, width, height);
    const repaired = output.getImageData(left, top, width, height);
    const pixels = source.data;
    const ring = [[], [], []];
    const stride = Math.max(1, Math.floor(Math.max(width, height) / 160));
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        if (y + top >= box.y0 && y + top <= box.y1 && x + left >= box.x0 && x + left <= box.x1) continue;
        const offset = 4 * (y * width + x);
        ring.forEach((channel, index) => channel.push(pixels[offset + index]));
      }
    }
    const background = ring.map((channel, index) => channel.length ? median(channel) : pixels[index]);
    const bgLight = luminance(background, 0);
    const mask = new Uint8Array(pixelCount);
    const boxSize = (box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1);
    const frequency = new Uint32Array(256);
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const offset = ((y - top) * width + x - left) * 4;
        frequency[Math.round(Math.abs(luminance(pixels, offset) - bgLight))]++;
      }
    }
    let threshold = 0, sampled = 0;
    for (const count of frequency) {
      sampled += count;
      if (sampled >= boxSize * 0.88) break;
      threshold++;
    }
    threshold = Math.max(12, threshold * 0.19);
    const ink = [[], [], []];
    let inkCount = 0;
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const index = (y - top) * width + x - left;
        if (Math.abs(luminance(pixels, index * 4) - bgLight) <= threshold) continue;
        mask[index] = 1;
        if (inkCount % Math.max(1, Math.floor(boxSize / 1800)) === 0) {
          ink.forEach((channel, k) => channel.push(pixels[index * 4 + k]));
        }
        inkCount++;
      }
    }
    const precise = mode === "ink" && inkCount > boxSize * 0.02 && inkCount < boxSize * 0.57;
    const expanded = new Uint8Array(pixelCount);
    for (let y = box.y0 - top; y <= box.y1 - top; y++) {
      for (let x = box.x0 - left; x <= box.x1 - left; x++) {
        if (precise && !mask[y * width + x]) continue;
        for (let row = Math.max(0, y - 2); row <= Math.min(height - 1, y + 2); row++) {
          expanded.fill(1, row * width + Math.max(0, x - 2), row * width + Math.min(width, x + 3));
        }
      }
    }

    // Interpolate from unmasked pixels on each side of a contiguous run.
    // Blending horizontal and vertical estimates propagates local color gradients.
    const horizontalSpans = new Uint16Array(pixelCount);
    function interpolate(horizontal) {
      const outer = horizontal ? height : width;
      const inner = horizontal ? width : height;
      const indexFor = (line, position) => horizontal ? line * width + position : position * width + line;
      for (let line = 0; line < outer; line++) {
        for (let point = 0; point < inner;) {
          if (!expanded[indexFor(line, point)]) {
            point++;
            continue;
          }
          const start = point;
          while (point < inner && expanded[indexFor(line, point)]) point++;
          const before = start > 0 ? 4 * indexFor(line, start - 1) : -1;
          const after = point < inner ? 4 * indexFor(line, point) : -1;
          const span = point - start + 1;
          for (let current = start; current < point; current++) {
            const index = indexFor(line, current), offset = 4 * index;
            const horizontalSpan = horizontalSpans[index];
            if (horizontal && (before >= 0 || after >= 0)) horizontalSpans[index] = span;
            for (let channel = 0; channel < 3; channel++) {
              const a = before >= 0 ? pixels[before + channel] : pixels[after + channel];
              const b = after >= 0 ? pixels[after + channel] : a;
              const value = before < 0 && after < 0
                ? background[channel]
                : (a * (point - current) + b * (current - start + 1)) / span;
              if (horizontal || !horizontalSpan) repaired.data[offset + channel] = value;
              else if (before >= 0 || after >= 0) {
                repaired.data[offset + channel] = (
                  repaired.data[offset + channel] * span + value * horizontalSpan
                ) / (span + horizontalSpan);
              }
            }
          }
        }
      }
    }
    interpolate(true);
    interpolate(false);
    output.putImageData(repaired, left, top);
    const preview = maskOutput.getImageData(left, top, width, height);
    for (let i = 0; i < pixelCount; i++) {
      if (expanded[i]) preview.data.fill(255, i * 4, i * 4 + 3);
    }
    maskOutput.putImageData(preview, left, top);
    const color = ink.map(channel => channel.length ? median(channel) : (bgLight > 135 ? 26 : 245));
    if (Math.abs(luminance(color, 0) - bgLight) < 38) return bgLight > 135 ? "#17262c" : "#f7fbf7";
    return `rgb(${color.join(",")})`;
  }

  function rebuild(original, regions, mode) {
    const {width, height} = original;
    const repaired = surface(width, height);
    const result = surface(width, height);
    const mask = surface(width, height);
    const from = original.getContext("2d");
    const repairedContext = repaired.getContext("2d", {willReadFrequently: true});
    const write = result.getContext("2d");
    write.textAlign = "left";
    write.direction = "ltr";
    const maskContext = mask.getContext("2d", {alpha: false, willReadFrequently: true});
    repairedContext.drawImage(original, 0, 0);
    maskContext.fillStyle = "#000";
    maskContext.fillRect(0, 0, width, height);
    const fitted = [], warnings = [];
    for (const region of regions) {
      const text = region.translation.trim();
      if (!text || text === region.text) continue;
      const box = bounds(region.polygon);
      const layout = fit(write, text, box.x1 - box.x0, box.y1 - box.y0);
      if (!layout) {
        warnings.push(`${region.id} 譯文放不進原框，已保留原文。`);
        continue;
      }
      fitted.push({box, text, layout, alignment: region.alignment || "left"});
    }
    harmonizeListSizes(write, fitted);
    for (const item of fitted) item.color = repairPatch(from, repairedContext, maskContext, item.box, mode);
    write.drawImage(repaired, 0, 0);
    write.textBaseline = "alphabetic";
    for (const {box, layout, color, alignment} of fitted) {
      write.font = layout.font;
      write.fillStyle = color;
      const y = (box.y0 + box.y1 - layout.total) / 2 + layout.ascent;
      layout.lines.forEach((line, row) => {
        const {actualBoundingBoxLeft: left, actualBoundingBoxRight: right} = layout.metrics[row];
        const x = {
          left: box.x0 + left,
          center: (box.x0 + box.x1 + left - right) / 2,
          right: box.x1 - right,
        }[alignment];
        write.fillText(line, x, y + row * layout.step);
      });
    }
    return {result, repaired, mask, count: fitted.length, warnings};
  }

  window.LayoutAICanvas = {rebuild};
})();
