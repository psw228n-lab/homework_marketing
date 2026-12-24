"use strict";

const ExamInk = (() => {
  const epsilon = 0.000001;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  function paint(context, strokes) {
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of strokes) {
      const [first, ...rest] = stroke.points;
      if (!first) continue;
      context.globalAlpha = stroke.tool === "marker" ? .34 : 1;
      context.strokeStyle = stroke.color;
      context.fillStyle = stroke.color;
      context.lineWidth = stroke.width;
      context.beginPath();
      if (rest.length) {
        context.moveTo(first.x, first.y);
        for (const point of rest) context.lineTo(point.x, point.y);
        context.stroke();
      } else {
        context.arc(first.x, first.y, stroke.width / 2, 0, 2 * Math.PI);
        context.fill();
      }
    }
    context.restore();
  }

  function contains(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i];
      const b = polygon[j];
      if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  function polygonCuts(a, b, polygon) {
    const cuts = [];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    for (const [index, start] of polygon.entries()) {
      const end = polygon[(index + 1) % polygon.length];
      const sx = end.x - start.x;
      const sy = end.y - start.y;
      const denominator = dx * sy - dy * sx;
      if (Math.abs(denominator) <= epsilon) continue;
      const ox = start.x - a.x;
      const oy = start.y - a.y;
      const t = (ox * sy - oy * sx) / denominator;
      const u = (ox * dy - oy * dx) / denominator;
      if (t > epsilon && t < 1 - epsilon && u >= 0 && u <= 1) cuts.push(t);
    }
    return cuts;
  }

  function circleCuts(a, b, center, radius) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const ox = a.x - center.x;
    const oy = a.y - center.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared <= epsilon) return [];
    const projection = ox * dx + oy * dy;
    const discriminant = projection * projection - lengthSquared * (ox * ox + oy * oy - radius * radius);
    if (discriminant <= 0) return [];
    const root = Math.sqrt(discriminant);
    return [(-projection - root) / lengthSquared, (-projection + root) / lengthSquared]
      .filter(t => t > epsilon && t < 1 - epsilon);
  }

  function split(stroke, inside, cuts) {
    if (stroke.points.length === 1) return [{ stroke, inside: inside(stroke.points[0]) }];
    const fragments = [];
    for (let i = 1; i < stroke.points.length; i++) {
      const a = stroke.points[i - 1];
      const b = stroke.points[i];
      const stops = [0, ...cuts(a, b).sort((x, y) => x - y), 1];
      for (let j = 1; j < stops.length; j++) {
        const start = stops[j - 1];
        const end = stops[j];
        if (end - start <= epsilon) continue;
        const isInside = inside(mix(a, b, (start + end) / 2));
        const last = fragments.at(-1);
        const endpoint = mix(a, b, end);
        if (last && last.inside === isInside) last.stroke.points.push(endpoint);
        else fragments.push({ inside: isInside, stroke: { ...stroke, points: [mix(a, b, start), endpoint] } });
      }
    }
    if (fragments.length === 1) return [{ stroke, inside: fragments[0].inside }];
    return fragments;
  }

  function select(strokes, polygon) {
    return strokes.flatMap(stroke => split(stroke, point => contains(point, polygon), (a, b) => polygonCuts(a, b, polygon)));
  }

  function eraseAt(strokes, center, radius) {
    let changed = false;
    const pieces = strokes.flatMap(stroke => {
      const reach = radius + stroke.width / 2;
      const splitStroke = split(stroke, point => distance(point, center) < reach, (a, b) => circleCuts(a, b, center, reach));
      if (splitStroke.some(piece => piece.inside)) changed = true;
      return splitStroke.filter(piece => !piece.inside).map(piece => piece.stroke);
    });
    return changed ? pieces : strokes;
  }

  function erase(strokes, start, end, diameter) {
    const radius = diameter / 2;
    const steps = Math.max(1, Math.ceil(distance(start, end) / (radius * .6)));
    let result = strokes;
    for (let step = 1; step <= steps; step++) result = eraseAt(result, mix(start, end, step / steps), radius);
    return result;
  }

  function movePoint(point, delta) {
    return { x: point.x + delta.x, y: point.y + delta.y };
  }

  function move(fragments, delta) {
    return fragments.map(({ stroke, inside }) => inside ? { ...stroke, points: stroke.points.map(point => movePoint(point, delta)) } : stroke);
  }

  function outline(context, polygon, closed) {
    if (polygon.length < 2) return;
    context.save();
    context.beginPath();
    context.moveTo(polygon[0].x, polygon[0].y);
    for (const point of polygon.slice(1)) context.lineTo(point.x, point.y);
    if (closed) {
      context.closePath();
      context.fillStyle = "rgba(37, 71, 207, .08)";
      context.fill();
    }
    context.lineWidth = 2;
    context.strokeStyle = "#2547cf";
    context.setLineDash([6, 4]);
    context.stroke();
    context.restore();
  }

  return { paint, contains, select, erase, move, movePoint, outline, distance };
})();
