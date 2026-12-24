"use strict";

const ExamSheet = (() => {
  const width = 794;
  const height = 1123;
  const perPage = 6;
  const columnWidth = 344;
  const rowHeight = 301;
  const sample = [
    "# 고1 수학 · 명제와 증명",
    "",
    "## 다음 명제의 참과 거짓을 판단하세요.",
    "> 모든 홀수의 제곱은 홀수이다.",
    "### 참 또는 거짓을 쓰세요.",
    "### 그렇게 판단한 이유를 설명하세요.",
    "",
    "## 다음 명제의 역과 대우를 쓰세요.",
    "> 정수 n이 4의 배수이면 n은 짝수이다.",
    "",
    "## 조건을 만족하는 모든 정수 x를 구하세요.",
    "> $x^2 < 10$이고 $x ≥ 0$이다.",
    "",
    "## 다음 명제가 거짓임을 반례로 보이세요.",
    "> 두 실수의 곱이 양수이면 두 실수는 모두 양수이다.",
    "",
    "## 두 조건 사이의 관계를 판단하세요.",
    "> p: 정수 x는 6의 배수이다.",
    "> q: 정수 x는 3의 배수이다.",
    "### p는 q이기 위한 어떤 조건인지 쓰세요.",
    "",
    "## 다음 명제가 참임을 증명하세요.",
    "> 연속하는 두 정수의 합은 홀수이다.",
    "#### 증명 과정을 서술하세요.",
  ].join("\n");
  const fontFamily = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
  const font = (size, { bold = false, italic = false, mono = false } = {}) =>
    `${italic ? "italic " : ""}${bold ? 700 : 400} ${size}px ${mono ? "monospace, " : ""}${fontFamily}`;

  function parse(source) {
    const content = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const exam = { title: "시험지", questions: [] };
    let question;
    let section;
    let fence;
    let hasTitle = false;
    const lines = content.split("\n");
    for (const [index, line] of lines.entries()) {
      const fenced = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      const heading = !fence && line.match(/^ {0,3}(#{1,4})(?:[ \t]+(.*)|[ \t]*)$/);
      if (heading) {
        const level = heading[1].length;
        const text = (heading[2] || "").replace(/\s+#+\s*$/, "").trim();
        if (level === 1) {
          if (hasTitle || question) throw new Error(`${index + 1}행의 # 제목은 맨 앞에 한 번만 쓸 수 있어요.`);
          if (!text) throw new Error(`${index + 1}행에 시험지 제목을 입력하세요.`);
          exam.title = text;
          hasTitle = true;
        } else if (level === 2) {
          question = { title: text, number: exam.questions.length + 1, sections: [], lines: [] };
          exam.questions.push(question);
          section = question;
        } else {
          if (!question) throw new Error(`${index + 1}행의 문항 앞에 ## 문제를 넣으세요.`);
          section = { type: level === 3 ? "part" : "written", title: text, lines: [] };
          question.sections.push(section);
        }
        continue;
      }
      if (!section && line.trim()) throw new Error(`${index + 1}행의 지문 앞에 ## 문제를 넣으세요.`);
      if (section) section.lines.push(line);
      if (fenced) {
        if (fence && fenced[1][0] === fence[0] && fenced[1].length >= fence.length && !fenced[2].trim()) fence = null;
        else if (!fence) fence = fenced[1];
      }
    }
    if (fence) throw new Error("코드 블록을 닫는 표시를 입력하세요.");
    if (!exam.questions.length) throw new Error("##으로 시작하는 문제를 한 개 이상 입력하세요.");
    for (const q of exam.questions) {
      if (!q.title && !q.lines.some(line => line.trim()) && !q.sections.length) {
        throw new Error(`${q.number}번 문제에 지문이나 문항을 입력하세요.`);
      }
    }
    return exam;
  }

  function pageModels(exam) {
    const pages = [];
    for (let index = 0; index < exam.questions.length; index += perPage) {
      pages.push({ questions: exam.questions.slice(index, index + perPage), strokes: [] });
    }
    return pages;
  }

  const symbols = { times: "×", cdot: "·", div: "÷", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", pm: "±", pi: "π", theta: "θ", alpha: "α", beta: "β", infty: "∞", Rightarrow: "⇒", to: "→", in: "∈", sum: "∑" };
  const superscripts = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ";
  const subscripts = "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙ";

  function mathText(text) {
    return text
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, a, b) => `(${a})⁄(${b})`)
      .replace(/\\sqrt\{([^{}]+)\}/g, (_, value) => `√(${value})`)
      .replace(/\\([a-zA-Z]+)/g, (original, name) => symbols[name] || original)
      .replace(/([_^])(?:\{([^{}]+)\}|([0-9n]))/g, (original, side, group, single) => {
        const source = group || single;
        const alphabet = side === "^" ? superscripts : subscripts;
        const converted = Array.from(source, character => alphabet["0123456789+-=()n".indexOf(character)]);
        return converted.every(Boolean) ? converted.join("") : original;
      });
  }

  function inline(text, style = {}) {
    const pattern = /\\([\\`*_#$])|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_|`([^`]+)`|\$([^$]+)\$|\[([^\]]+)\]\(([^\s)]+)\)/g;
    const runs = [];
    let offset = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index > offset) runs.push({ text: text.slice(offset, match.index), ...style });
      if (match[1]) runs.push({ text: match[1], ...style });
      else if (match[2] || match[3]) runs.push(...inline(match[2] || match[3], { ...style, bold: true }));
      else if (match[4] || match[5]) runs.push(...inline(match[4] || match[5], { ...style, italic: true }));
      else if (match[6]) runs.push({ text: match[6], ...style, mono: true });
      else if (match[7]) runs.push({ text: mathText(match[7]), ...style });
      else runs.push(...inline(match[8], { ...style, color: "#264994" }));
      offset = match.index + match[0].length;
    }
    if (offset < text.length) runs.push({ text: text.slice(offset), ...style });
    return runs;
  }

  function wrap(context, runs, size, maxWidth) {
    const lines = [[]];
    let lineWidth = 0;
    const newLine = () => { lines.push([]); lineWidth = 0; };
    for (const run of runs) {
      const face = font(size, run);
      context.font = face;
      const append = (text, measured) => {
        lines.at(-1).push({ text, face, color: run.color, dx: lineWidth });
        lineWidth += measured;
      };
      for (const token of run.text.match(/[^\s]+|[^\S\n]+|\n/g) || []) {
        if (token === "\n") { newLine(); continue; }
        if (/^\s+$/.test(token) && !lineWidth && !run.mono) continue;
        const measured = context.measureText(token).width;
        if (lineWidth && lineWidth + measured > maxWidth) {
          newLine();
          if (/^\s+$/.test(token) && !run.mono) continue;
        }
        if (measured <= maxWidth) append(token, measured);
        else {
          let fragment = "";
          let fragmentWidth = 0;
          for (const character of token) {
            const nextWidth = context.measureText(fragment + character).width;
            if (fragment && lineWidth + nextWidth > maxWidth) {
              append(fragment, fragmentWidth);
              newLine();
              fragment = character;
              fragmentWidth = context.measureText(character).width;
            } else {
              fragment += character;
              fragmentWidth = nextWidth;
            }
          }
          if (fragment) append(fragment, fragmentWidth);
        }
      }
    }
    return lines;
  }

  function bodyBlocks(lines) {
    const blocks = [];
    let paragraph = [];
    let fence;
    const flush = () => {
      if (paragraph.length) blocks.push({ text: paragraph.join(" ") });
      paragraph = [];
    };
    for (const line of lines) {
      const fenced = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (fence) {
        if (fenced && fenced[1][0] === fence[0] && fenced[1].length >= fence.length && !fenced[2].trim()) fence = null;
        else blocks.push({ text: line, type: "code" });
        continue;
      }
      const quote = line.match(/^\s*>\s?(.*)$/);
      const list = line.match(/^\s*([-+*]|\d+\.)\s+(.*)$/);
      if (fenced) { flush(); fence = fenced[1]; }
      else if (quote) { flush(); blocks.push({ text: quote[1], type: "quote" }); }
      else if (list) {
        flush();
        const marker = list[1].length === 1 ? "•" : list[1];
        blocks.push({ text: `${marker} ${list[2]}`, type: "list" });
      } else if (!line.trim()) flush();
      else {
        paragraph.push(line.trim());
        if (/ {2}$/.test(line)) flush();
      }
    }
    flush();
    return blocks;
  }

  function questionFlow(context, question) {
    const flows = [];
    const append = (text, type, size = 14, style = {}) => {
      const inset = type === "heading" ? 34 : type === "paragraph" ? 0 : 11;
      const available = columnWidth - inset - (type === "heading" || type === "paragraph" ? 0 : 10);
      const runs = type === "code" ? [{ text, mono: true }] : inline(text, style);
      const lines = wrap(context, runs, size, available);
      const framed = type === "quote" || type === "written" || type === "code";
      const leading = size * 1.46;
      const boxHeight = lines.length * leading + (framed ? 12 : 0);
      flows.push({ type, size, inset, framed, leading, boxHeight, lines });
    };
    const appendBody = (lines) => {
      for (const block of bodyBlocks(lines)) append(block.text, block.type || "paragraph");
    };
    append(question.title, "heading", 16, { bold: true });
    appendBody(question.lines);
    let part = 0;
    for (const section of question.sections) {
      if (section.type === "written") {
        append(section.title ? `주관식 · ${section.title}` : "주관식", "written", 13, { bold: true });
      } else {
        part++;
        append(`(${part})${section.title ? ` ${section.title}` : ""}`, "list", 14, { bold: true });
      }
      appendBody(section.lines);
    }
    return flows;
  }

  function titleLayout(context, title) {
    const runs = inline(title, { bold: true });
    for (const size of [30, 26, 22]) {
      const lines = wrap(context, runs, size, 600);
      if (lines.length <= 2) return { lines, size };
    }
    throw new Error("시험지 제목이 두 줄을 넘어요. # 제목을 줄여 주세요.");
  }

  function validate(context, exam) {
    titleLayout(context, exam.title);
    for (const question of exam.questions) {
      const flows = questionFlow(context, question);
      const bodyHeight = flows.reduce((total, flow) => total + flow.boxHeight + 5, 0);
      const answerHeight = question.sections.some(section => section.type === "written") ? 35 : 0;
      if (bodyHeight + answerHeight > rowHeight - 13) {
        throw new Error(`${question.number}번의 지문이 6문제 배치 칸을 넘어요. 지문을 줄이거나 ## 문제로 나누어 주세요.`);
      }
    }
  }

  function rule(context, x1, y1, x2, y2, color, weight = 1) {
    context.strokeStyle = color;
    context.lineWidth = weight;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }

  function drawLines(context, lines, x, y, leading, fallback = "#252d37") {
    for (const [index, line] of lines.entries()) {
      for (const item of line) {
        context.font = item.face;
        context.fillStyle = item.color || fallback;
        context.fillText(item.text, x + item.dx, y + index * leading);
      }
    }
  }

  function drawQuestion(context, question, x, y) {
    context.fillStyle = "#294887";
    context.font = font(16, { bold: true });
    context.fillText(`${question.number}.`, x, y + 16);
    let top = y;
    for (const flow of questionFlow(context, question)) {
      if (flow.framed) {
        context.fillStyle = flow.type === "written" ? "#eef3fa" : "#f8fafc";
        context.fillRect(x, top, columnWidth, flow.boxHeight);
        context.strokeStyle = "#d2dce8";
        context.lineWidth = 1;
        context.strokeRect(x + .5, top + .5, columnWidth - 1, flow.boxHeight - 1);
      }
      drawLines(context, flow.lines, x + flow.inset, top + flow.size + (flow.framed ? 6 : 0), flow.leading);
      top += flow.boxHeight + 5;
    }
    if (question.sections.some(section => section.type === "written")) {
      for (let guide = top + 23; guide < y + rowHeight - 13; guide += 22) {
        rule(context, x, guide, x + columnWidth, guide, "#e5e9ef");
      }
    }
  }

  function render(canvas, title, page, index, total, scale = 1) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    context.scale(canvas.width / width, canvas.height / height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    if (page.questions.length) {
      const heading = titleLayout(context, title);
      const headerY = heading.lines.length === 1 ? 92 : 76;
      rule(context, 39, 39, 755, 39, "#313d51", 3);
      context.fillStyle = "#30405c";
      context.fillRect(39, 55, 89, 51);
      context.font = font(15, { bold: true });
      context.fillStyle = "#fff";
      context.textAlign = "center";
      context.fillText("문제지", 83.5, 86);
      context.textAlign = "left";
      drawLines(context, heading.lines, 146, headerY, heading.size * 1.33, "#202b3c");
      rule(context, 39, 127, 755, 127, "#a4b6d0", 1.3);
      context.font = font(12);
      context.fillStyle = "#5b677a";
      context.fillText("이름", 623, 149);
      rule(context, 654, 151, 755, 151, "#a4b6d0");
      rule(context, 397, 168, 397, 1058, "#b9c5d3");
      for (const [slot, question] of page.questions.entries()) {
        const x = slot < 3 ? 39 : 411;
        const y = 168 + (slot % 3) * rowHeight;
        drawQuestion(context, question, x, y);
      }
    }
    rule(context, 39, 1074, 755, 1074, "#d2dbe6");
    context.textAlign = "center";
    context.font = font(12);
    context.fillStyle = "#647085";
    context.fillText(`${index + 1} / ${total}`, width / 2, 1098);
  }

  function describe(title, page, index, total) {
    return [title, `${index + 1} / ${total} 페이지`, page.questions.length ? "" : "빈 페이지", ...page.questions.map(question =>
      [`${question.number}. ${question.title}`, ...question.lines,
        ...question.sections.flatMap(section => [section.type === "written" ? "주관식" : "문항", section.title, ...section.lines])].join(" ")
    )].join(" ");
  }

  async function pdf(images) {
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [0];
    let byteLength = 0;
    function push(value) {
      const bytes = typeof value === "string" ? encoder.encode(value) : value;
      parts.push(bytes);
      byteLength += bytes.byteLength;
    }
    function object(id, dictionary, bytes) {
      offsets[id] = byteLength;
      push(`${id} 0 obj\n${dictionary}\n`);
      if (bytes) {
        push("stream\n");
        push(bytes);
        push("\nendstream\n");
      }
      push("endobj\n");
    }
    const pageWidth = 595.2756;
    const pageHeight = 841.8898;
    push("%PDF-1.4\n");
    push(new Uint8Array([37, 226, 227, 207, 211, 10]));
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    const kids = images.map((_, index) => `${3 + index * 3} 0 R`).join(" ");
    object(2, `<< /Type /Pages /Count ${images.length} /Kids [${kids}] >>`);
    for (const [index, image] of images.entries()) {
      const id = 3 + index * 3;
      const drawing = encoder.encode(`q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Sheet Do\nQ\n`);
      const bytes = new Uint8Array(await image.blob.arrayBuffer());
      object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Sheet ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
      object(id + 1, `<< /Length ${drawing.length} >>`, drawing);
      object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`, bytes);
    }
    const xref = byteLength;
    push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for (const offset of offsets.slice(1)) push(`${String(offset).padStart(10, "0")} 00000 n \n`);
    push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: "application/pdf" });
  }

  return { width, height, perPage, sample, parse, pageModels, validate, render, describe, pdf };
})();
