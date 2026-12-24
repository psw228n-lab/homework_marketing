"use strict";

(() => {
  const byId = id => document.getElementById(id);
  const workspace = byId("workspace");
  const source = byId("source");
  const paper = byId("paper");
  const scroll = byId("paper-scroll");
  const sheet = byId("sheet");
  const ink = byId("ink");
  const toast = byId("toast");
  const toolButtons = [...document.querySelectorAll("[data-tool].tool")];
  const panelButtons = [...document.querySelectorAll(".mobile-tabs [data-panel]")];
  const mobileLayout = matchMedia("(max-width: 720px)");
  const storageKey = "exam-studio:work:1";
  const history = [];
  const brushes = {
    pen: { color: "#2346c7", width: 3, min: 1, max: 16 },
    marker: { color: "#ffc928", width: 21, min: 6, max: 50 },
    eraser: { width: 24, min: 8, max: 86 },
  };
  const hints = {
    pan: "펜이나 형광펜을 선택해 시험지에 필기하세요.",
    lasso: "필기 주변에 선을 그린 뒤, 안쪽을 끌어 옮기세요.",
  };
  const measure = document.createElement("canvas").getContext("2d");
  const clamp = (value, lower, upper) => Math.min(upper, Math.max(lower, value));
  let model;
  let pageIndex = 0;
  let tool = "pan";
  let gesture;
  let selection;
  let zoomFactor = 1;
  let frame;
  let toastTimer;
  let saveTimer;

  function build(text) {
    const exam = ExamSheet.parse(text);
    ExamSheet.validate(measure, exam);
    return { source: text, title: exam.title, pages: ExamSheet.pageModels(exam) };
  }

  function restore() {
    model = build(ExamSheet.sample);
    source.value = ExamSheet.sample;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      workspace.classList.toggle("source-collapsed", saved?.sourceCollapsed === true);
      if (typeof saved?.draft === "string") source.value = saved.draft;
      if (typeof saved?.model?.source === "string" && saved.model.pages?.length) {
        const rebuilt = build(saved.model.source);
        const required = rebuilt.pages.length;
        for (const [index, savedPage] of saved.model.pages.entries()) {
          if (index >= required) rebuilt.pages.push({ questions: [], strokes: [] });
          if (Array.isArray(savedPage?.strokes)) rebuilt.pages[index].strokes = savedPage.strokes.filter(stroke =>
            ["pen", "marker"].includes(stroke?.tool) && /^#[\da-f]{6}$/i.test(stroke.color) &&
            Number.isFinite(stroke.width) && stroke.width > 0 && Array.isArray(stroke.points) && stroke.points.length &&
            stroke.points.every(point => Number.isFinite(point?.x) && Number.isFinite(point?.y))
          );
        }
        model = rebuilt;
        pageIndex = clamp(Number.isInteger(saved.pageIndex) ? saved.pageIndex : 0, 0, model.pages.length - 1);
      }
    } catch {
      // A browser can deny storage access or discard a saved session.
    }
  }

  function save() {
    clearTimeout(saveTimer);
    const status = byId("save-status").querySelector("span");
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        draft: source.value, model, pageIndex,
        sourceCollapsed: workspace.classList.contains("source-collapsed"),
      }));
      status.textContent = "이 브라우저에 저장됨";
    } catch {
      status.textContent = "브라우저 저장 공간을 사용할 수 없음";
    }
  }

  function signal(text) {
    byId("toast-text").textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4800);
  }

  function showSourceMessage(text = "") {
    byId("source-message").textContent = text;
    byId("source-message").hidden = !text;
    source.setAttribute("aria-invalid", String(Boolean(text)));
    if (text) source.setAttribute("aria-describedby", "source-message");
    else source.removeAttribute("aria-describedby");
  }

  function setPanel(panel) {
    workspace.dataset.panel = panel;
    for (const button of panelButtons) button.setAttribute("aria-pressed", String(button.dataset.panel === panel));
    if (panel === "preview") updatePaperSize();
  }

  function setSourceCollapsed(collapsed) {
    workspace.classList.toggle("source-collapsed", collapsed);
    updatePaperSize();
    save();
    byId(collapsed ? "reopen-source" : "source").focus();
  }

  const activePage = () => model.pages[pageIndex];

  function updateControls() {
    byId("page-count").textContent = `${pageIndex + 1} / ${model.pages.length}`;
    byId("previous").disabled = pageIndex === 0;
    byId("next").disabled = pageIndex === model.pages.length - 1;
    byId("undo").disabled = !history.length;
    byId("undo").title = `되돌리기 (${history.length}/6)`;
    byId("clear-ink").disabled = !model.pages.some(page => page.strokes.length);
    const count = model.pages.reduce((total, page) => total + page.questions.length, 0);
    byId("exam-meta").textContent = activePage().questions.length ? `A4 · 2단 · ${count}문제` : "A4 · 빈 페이지";
    byId("page-description").textContent = ExamSheet.describe(model.title, activePage(), pageIndex, model.pages.length);
  }

  function updatePaperSize(refresh = false) {
    if (!scroll.clientWidth) return;
    const stageStyle = getComputedStyle(byId("paper-stage"));
    const margin = parseFloat(stageStyle.paddingLeft) + parseFloat(stageStyle.paddingRight);
    const base = Math.min(690, Math.max(250, scroll.clientWidth - margin));
    const displayedWidth = Math.floor(base * zoomFactor);
    paper.style.width = `${displayedWidth}px`;
    const scale = clamp(displayedWidth * Math.max(1.5, window.devicePixelRatio || 1) / ExamSheet.width, 1, 2.35);
    if (refresh || sheet.width !== Math.round(ExamSheet.width * scale)) {
      ExamSheet.render(sheet, model.title, activePage(), pageIndex, model.pages.length, scale);
      ink.width = sheet.width;
      ink.height = sheet.height;
    }
    drawInk();
  }

  function drawInk() {
    const context = ink.getContext("2d");
    context.setTransform(ink.width / ExamSheet.width, 0, 0, ink.height / ExamSheet.height, 0, 0);
    context.clearRect(0, 0, ExamSheet.width, ExamSheet.height);
    const strokes = activePage().strokes;
    if (gesture?.type === "erase") ExamInk.paint(context, gesture.strokes);
    else if (gesture?.type === "move") ExamInk.paint(context, ExamInk.move(selection.fragments, gesture.delta));
    else ExamInk.paint(context, strokes);
    if (gesture?.type === "draw") ExamInk.paint(context, [gesture.stroke]);
    if (gesture?.type === "erase") {
      context.beginPath();
      context.arc(gesture.last.x, gesture.last.y, brushes.eraser.width / 2, 0, Math.PI * 2);
      context.strokeStyle = "#69748a";
      context.lineWidth = 1.25;
      context.stroke();
    }
    if (gesture?.type === "lasso") ExamInk.outline(context, gesture.points, false);
    if (selection) {
      const polygon = gesture?.type === "move" ? selection.polygon.map(point => ExamInk.movePoint(point, gesture.delta)) : selection.polygon;
      ExamInk.outline(context, polygon, true);
    }
  }

  function scheduleInk() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      drawInk();
    });
  }

  function refresh({ top = false, redraw = true } = {}) {
    updateControls();
    if (top) scroll.scrollTo(0, 0);
    if (redraw) updatePaperSize(true);
    else drawInk();
  }

  function commit(next, nextIndex = pageIndex, redraw = true) {
    const changedDocument = nextIndex !== pageIndex || next.source !== model.source;
    history.push({ model, pageIndex });
    if (history.length > 6) history.shift();
    model = next;
    pageIndex = nextIndex;
    if (changedDocument) selection = undefined;
    refresh({ top: changedDocument, redraw });
    save();
  }

  function commitStrokes(strokes) {
    const pages = model.pages.slice();
    pages[pageIndex] = { ...activePage(), strokes };
    commit({ ...model, pages }, pageIndex, false);
  }

  function undo() {
    if (!history.length || gesture) return;
    const previous = history.pop();
    const changedPage = pageIndex !== previous.pageIndex || model.source !== previous.model.source;
    model = previous.model;
    pageIndex = previous.pageIndex;
    selection = undefined;
    refresh({ top: changedPage });
    save();
    signal("직전 작업을 되돌렸어요.");
  }

  function goTo(index) {
    if (index < 0 || index >= model.pages.length || gesture) return;
    pageIndex = index;
    selection = undefined;
    refresh({ top: true });
    save();
  }

  function clearSelection() {
    selection = undefined;
    ink.classList.remove("can-move");
  }

  function updateTool() {
    paper.dataset.tool = tool;
    for (const button of toolButtons) button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
    const brush = brushes[tool];
    byId("tool-hint").hidden = Boolean(brush);
    byId("tool-hint").textContent = hints[tool] || "";
    byId("brush-settings").hidden = !brush;
    if (!brush) return;
    byId("color-setting").hidden = !brush.color;
    if (brush.color) byId("color").value = brush.color;
    const size = byId("size");
    size.min = brush.min;
    size.max = brush.max;
    size.value = brush.width;
    const label = tool === "eraser" ? "크기" : "굵기";
    byId("size-label").textContent = label;
    size.setAttribute("aria-label", tool === "eraser" ? "지우개 크기" : "필기 굵기");
    byId("size-value").value = brush.width;
  }

  function setZoom(value) {
    const oldWidth = paper.getBoundingClientRect().width;
    const stageStyle = getComputedStyle(byId("paper-stage"));
    const margins = { x: parseFloat(stageStyle.paddingLeft), y: parseFloat(stageStyle.paddingTop) };
    const center = { x: scroll.scrollLeft + scroll.clientWidth / 2, y: scroll.scrollTop + scroll.clientHeight / 2 };
    zoomFactor = clamp(value, 1, 2.5);
    byId("zoom-reset").textContent = zoomFactor === 1 ? "맞춤" : `${Math.round(zoomFactor * 100)}%`;
    byId("zoom-out").disabled = zoomFactor === 1;
    byId("zoom-in").disabled = zoomFactor === 2.5;
    updatePaperSize();
    const ratio = paper.getBoundingClientRect().width / oldWidth;
    if (!Number.isFinite(ratio)) return;
    scroll.scrollTo(
      (center.x - margins.x) * ratio + margins.x - scroll.clientWidth / 2,
      (center.y - margins.y) * ratio + margins.y - scroll.clientHeight / 2,
    );
  }

  function pointFor(event) {
    const bounds = ink.getBoundingClientRect();
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width * ExamSheet.width, 0, ExamSheet.width),
      y: clamp((event.clientY - bounds.top) / bounds.height * ExamSheet.height, 0, ExamSheet.height),
    };
  }

  function pointerDown(event) {
    if (gesture || event.button !== 0 || (tool === "pan" && event.pointerType !== "mouse")) return;
    event.preventDefault();
    const point = pointFor(event);
    const pointerId = event.pointerId;
    if (tool === "pan") {
      gesture = { type: "pan", pointerId, x: event.clientX, y: event.clientY, left: scroll.scrollLeft, top: scroll.scrollTop };
      ink.classList.add("dragging");
    } else if (tool === "eraser") {
      gesture = { type: "erase", pointerId, last: point, strokes: ExamInk.erase(activePage().strokes, point, point, brushes.eraser.width) };
    } else if (tool === "lasso") {
      if (selection && ExamInk.contains(point, selection.polygon)) {
        gesture = { type: "move", pointerId, start: point, delta: { x: 0, y: 0 } };
      } else {
        clearSelection();
        gesture = { type: "lasso", pointerId, points: [point] };
      }
    } else {
      const { color, width } = brushes[tool];
      gesture = { type: "draw", pointerId, stroke: { tool, color, width, points: [point] } };
    }
    ink.setPointerCapture(pointerId);
    scheduleInk();
  }

  function updateGesture(event) {
    const point = pointFor(event);
    if (gesture.type === "draw" || gesture.type === "lasso") {
      const points = gesture.type === "draw" ? gesture.stroke.points : gesture.points;
      if (ExamInk.distance(points.at(-1), point) >= 1) points.push(point);
    } else if (gesture.type === "erase") {
      if (ExamInk.distance(gesture.last, point) >= 1) {
        gesture.strokes = ExamInk.erase(gesture.strokes, gesture.last, point, brushes.eraser.width);
        gesture.last = point;
      }
    } else if (gesture.type === "move") {
      const { left, right, top, bottom } = selection.bounds;
      gesture.delta = {
        x: clamp(point.x - gesture.start.x, -left, ExamSheet.width - right),
        y: clamp(point.y - gesture.start.y, -top, ExamSheet.height - bottom),
      };
    } else {
      scroll.scrollTo(gesture.left + gesture.x - event.clientX, gesture.top + gesture.y - event.clientY);
    }
  }

  function pointerMove(event) {
    if (!gesture) {
      ink.classList.toggle("can-move", Boolean(selection && ExamInk.contains(pointFor(event), selection.polygon)));
      return;
    }
    if (event.pointerId !== gesture.pointerId) return;
    const samples = event.getCoalescedEvents?.();
    if (samples?.length && ["draw", "erase", "lasso"].includes(gesture.type)) {
      for (const sample of samples) updateGesture(sample);
    } else updateGesture(event);
    scheduleInk();
  }

  function makeSelection(polygon, fragments) {
    const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const point of polygon) {
      bounds.left = Math.min(bounds.left, point.x);
      bounds.right = Math.max(bounds.right, point.x);
      bounds.top = Math.min(bounds.top, point.y);
      bounds.bottom = Math.max(bounds.bottom, point.y);
    }
    return { polygon, fragments, bounds };
  }

  function pointerEnd(event, accept) {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    if (accept) updateGesture(event);
    const finished = gesture;
    gesture = undefined;
    ink.classList.remove("dragging");
    if (ink.hasPointerCapture(event.pointerId)) ink.releasePointerCapture(event.pointerId);
    if (accept) {
      if (finished.type === "draw") commitStrokes([...activePage().strokes, finished.stroke]);
      else if (finished.type === "erase" && finished.strokes !== activePage().strokes) commitStrokes(finished.strokes);
      else if (finished.type === "lasso" && finished.points.length > 2) {
        const fragments = ExamInk.select(activePage().strokes, finished.points);
        if (fragments.some(fragment => fragment.inside)) selection = makeSelection(finished.points, fragments);
        else signal("올가미 안에 필기가 없어요.");
      } else if (finished.type === "move" && Math.hypot(finished.delta.x, finished.delta.y) > 1) {
        const strokes = ExamInk.move(selection.fragments, finished.delta);
        const fragments = selection.fragments.map(({ inside }, index) => ({ inside, stroke: strokes[index] }));
        selection = makeSelection(selection.polygon.map(point => ExamInk.movePoint(point, finished.delta)), fragments);
        commitStrokes(strokes);
      }
    }
    scheduleInk();
  }

  function canvasImage(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob?.type === "image/jpeg") resolve({ blob, width: canvas.width, height: canvas.height });
      else reject(new Error("페이지를 이미지로 변환할 수 없어요."));
    }, "image/jpeg", .95));
  }

  async function exportPdf() {
    const button = byId("export");
    const buttonText = button.querySelector("span");
    if (button.disabled || gesture) return;
    const snapshot = model;
    button.disabled = true;
    buttonText.textContent = "PDF 만드는 중";
    const output = document.createElement("canvas");
    const overlay = document.createElement("canvas");
    try {
      await document.fonts?.ready;
      const images = [];
      for (const [index, page] of snapshot.pages.entries()) {
        ExamSheet.render(output, snapshot.title, page, index, snapshot.pages.length, 2.25);
        if (page.strokes.length) {
          overlay.width = output.width;
          overlay.height = output.height;
          const overlayContext = overlay.getContext("2d");
          overlayContext.setTransform(output.width / ExamSheet.width, 0, 0, output.height / ExamSheet.height, 0, 0);
          ExamInk.paint(overlayContext, page.strokes);
          output.getContext("2d").drawImage(overlay, 0, 0, ExamSheet.width, ExamSheet.height);
        }
        images.push(await canvasImage(output));
      }
      const blob = await ExamSheet.pdf(images);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const fileName = snapshot.title.replace(/[<>:"/\\|?*#\x00-\x1f]/g, "").trim().slice(0, 92) || "시험지";
      link.href = url;
      link.download = `${fileName}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      signal(`${snapshot.pages.length}페이지 PDF를 만들었어요.`);
    } catch {
      signal("PDF를 만들 수 없어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      output.width = overlay.width = 1;
      button.disabled = false;
      buttonText.textContent = "PDF 내보내기";
    }
  }

  source.addEventListener("input", () => {
    showSourceMessage();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 250);
  });
  byId("load-sample").addEventListener("click", () => {
    source.value = ExamSheet.sample;
    showSourceMessage();
    save();
    source.focus();
  });
  byId("clear-source").addEventListener("click", () => {
    source.value = "";
    showSourceMessage();
    save();
    source.focus();
  });
  byId("collapse-source").addEventListener("click", () => {
    if (mobileLayout.matches) {
      setPanel("preview");
      panelButtons.find(button => button.dataset.panel === "preview").focus();
    } else {
      setSourceCollapsed(true);
    }
  });
  byId("reopen-source").addEventListener("click", () => setSourceCollapsed(false));
  byId("create").addEventListener("click", () => {
    if (gesture) return;
    try {
      if (source.value !== model.source) commit(build(source.value), 0);
      showSourceMessage();
      setPanel("preview");
      signal(`시험지를 만들었어요. 총 ${model.pages.length}페이지예요.`);
    } catch (error) {
      showSourceMessage(error.message);
      source.focus();
    }
  });
  for (const button of panelButtons) button.addEventListener("click", () => setPanel(button.dataset.panel));
  for (const button of toolButtons) button.addEventListener("click", () => {
    if (gesture) return;
    tool = button.dataset.tool;
    clearSelection();
    updateTool();
    drawInk();
  });
  byId("color").addEventListener("input", event => { brushes[tool].color = event.target.value; });
  byId("size").addEventListener("input", event => {
    brushes[tool].width = Number(event.target.value);
    byId("size-value").value = event.target.value;
  });
  byId("previous").addEventListener("click", () => goTo(pageIndex - 1));
  byId("next").addEventListener("click", () => goTo(pageIndex + 1));
  byId("add-page").addEventListener("click", () => {
    if (gesture) return;
    const pages = [...model.pages, { questions: [], strokes: [] }];
    commit({ ...model, pages }, pages.length - 1);
    signal("시험지 끝에 빈 페이지를 추가했어요.");
  });
  byId("clear-ink").addEventListener("click", () => {
    if (gesture) return;
    clearSelection();
    const pages = model.pages.map(page => page.strokes.length ? { ...page, strokes: [] } : page);
    commit({ ...model, pages }, pageIndex, false);
    signal("모든 페이지의 필기를 지웠어요.");
  });
  byId("undo").addEventListener("click", undo);
  byId("zoom-out").addEventListener("click", () => setZoom(zoomFactor - .25));
  byId("zoom-in").addEventListener("click", () => setZoom(zoomFactor + .25));
  byId("zoom-reset").addEventListener("click", () => setZoom(1));
  byId("export").addEventListener("click", exportPdf);
  byId("dismiss-toast").addEventListener("click", () => { toast.hidden = true; });
  ink.addEventListener("pointerdown", pointerDown);
  ink.addEventListener("pointermove", pointerMove);
  ink.addEventListener("pointerup", event => pointerEnd(event, true));
  ink.addEventListener("pointercancel", event => pointerEnd(event, false));
  ink.addEventListener("lostpointercapture", event => pointerEnd(event, false));
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && !gesture) { clearSelection(); drawInk(); }
    if (event.key.toLowerCase() === "z" && (event.ctrlKey || event.metaKey) && !event.shiftKey &&
        !event.target.closest?.("textarea, input, [contenteditable]") && history.length) {
      event.preventDefault();
      undo();
    }
  });
  window.addEventListener("pagehide", save);
  restore();
  updateTool();
  refresh();
  setZoom(1);
  save();
  new ResizeObserver(() => updatePaperSize()).observe(scroll);
  document.fonts?.ready.then(() => updatePaperSize(true));
})();
