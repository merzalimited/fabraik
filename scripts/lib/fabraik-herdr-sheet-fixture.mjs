// Herdr v0.1.20 Sheet bindings and runnable stock fragments used by the installer and setup suites.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const sheetLayout = { id: 'root', type: 'row', titlebar: 'none', children: [
  { id: 'sidebar', type: 'column', size: { px: 268 }, min: 44, max: 480, resizable: false, children: [
    { id: 'sidebar-top', type: 'block', size: { px: 46 }, window_drag: true, content: { mod: 'sheet-side', props: { part: 'top' }}},
    { id: 'sidebar-lists', type: 'column', divider: { width: 1, color: 'border', hover: 'accent', active: 'accent' }, children: [
      { id: 'spaces', type: 'block', size: { weight: 1 }, min: 90, content: { mod: 'sheet-side', props: { part: 'spaces' }}},
      { id: 'agents', type: 'block', size: { weight: 1 }, min: 90, content: { mod: 'sheet-side', props: { part: 'agents' }}},
    ] },
    { id: 'sidebar-footer', type: 'block', size: { px: 32 }, content: { mod: 'sheet-side', props: { part: 'foot' }}},
  ] },
  { id: 'work', type: 'column', resizable: false, children: [
    { id: 'tabs', type: 'block', size: { px: 46 }, window_drag: true, content: { mod: 'sheet-tabs' }},
    { id: 'work-body', type: 'row', resizable: false, children: [
      { id: 'panel', type: 'column', hidden: true, size: { px: 368 }, min: 280, max: 900, padding: [1, 0], children: [
        { id: 'panel-body', type: 'stack', active: 'files', children: [
          { id: 'files', type: 'block', content: { mod: 'files', props: { bare: true }}},
          { id: 'changes', type: 'block', content: { mod: 'changes', props: { bare: true }}},
        ] },
      ] },
    ] },
  ] },
] };

const sidebar = `import { layout, layoutOptions, run, setShared, shared, window } from "herdr";

export const SIDEBAR = { id: "sidebar" };
export const DEFAULT_SIDEBAR_WIDTH = 268;
export const expanded = width => typeof width === "number" && width >= 160;
export const railWidth = () => 44;
export const sidebarMode = () => "rail";
export const sidebarWidthKey = () => "sidebar.width";
export const resizeSidebar = px => run("layout.resize", { id: SIDEBAR.id, px });
export const rememberWidth = () => {};
export const showSidebar = () => run("layout.show", SIDEBAR);
export const hideSidebar = () => run("layout.hide", SIDEBAR);
export const toggleSidebar = () => resizeSidebar(44);

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

`;
const tabs = `import { View, div, svg, image } from "gpui-kit";
import { Button, h_flex, Scrollbar, ScrollHandle } from "gpui-base";
import { spaces, panes, checking, run, openOverlay, theme, window, shared, setShared, layout, settings } from "herdr";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, railWidth, sidebarMode, sidebarWidthKey, resizeSidebar, rememberWidth, toggleSidebar, hideSidebar, showSidebar } from "./sidebar.js";


function shownPanel(panel, body) {
  return panel && !panel.hidden ? body?.active ?? null : null;
}

const savedPanels = () => JSON.parse(localStorage.getItem("panels") ?? "{}");

export default class Tabs extends View {
  init() {
    this.space = undefined;
  }

  savePanel(space, value) {
    localStorage.setItem("panels", JSON.stringify({ ...savedPanels(), [space]: value }));
  }

  showPanel(value, cx) {
    if (value) {
      run("layout.select", { stack: "panel-body", child: value });
      run("layout.show", { id: "panel" });
    } else {
      run("layout.hide", { id: "panel" });
    }
  }

  choosePanel(space, value, cx) {
    if (space) this.savePanel(space.id, value);
    this.showPanel(value, cx);
  }

  syncPanel(space, panel, body, enabled, cx) {
    if (!space || !panel) return;
    const stored = savedPanels()[space.id];
    if (this.space !== undefined && space.id !== this.space && enabled.includes(stored)) this.showPanel(stored, cx);
    this.space = space.id;
  }

  render(cx) {
    const t = theme();
    const space = spaces().find(p => p.active);
    const root = layout(), sidebar = findNode(root, SIDEBAR.id), w = window();
    const lightsPadding = 0;
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    const windows = w?.platform === "windows";
    const rowWidth = (this.rowWidth ?? Infinity) / settings().zoom;
    const captions = w?.buttons ? 3 * (windows ? 28 : 22) + 2 * 8 + 16 : 0;
    const restore = sidebar?.hidden ? 28 : 0;
    const compact = rowWidth - Math.max(11, lightsPadding) - 12 - captions - restore - 28 < 90;
    const left = Math.max(compact ? 4 : 11, lightsPadding);
    const right = compact ? 4 : 12;
    const captionWidth = w?.buttons && compact ? 3 * 20 + 2 * 4 : captions;
    const tabRoom = rowWidth - left - right - restore - captionWidth - 28;
    // Keep room for the active tab before giving any of it to the panels.
    const panelWidths = (enabled.includes("files") ? 64 : 0) + (enabled.includes("changes") ? 86 : 0);
    const iconWidths = enabled.filter(panel => panel === "files" || panel === "changes").length * 32;
    const panelLabels = tabRoom >= 110 + panelWidths;
    const panelIcons = panelLabels || tabRoom >= 110 + iconWidths;
    const tabWidth = tabRoom - (panelLabels ? panelWidths : panelIcons ? iconWidths : 0);
    const narrowTab = tabWidth < 145;

    const stop = (_e, cx) => cx.stop_propagation();
    const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
    this.syncPanel(space, panel, body, enabled, cx);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(\`panel-\${id}\`).h(28).px(9).gap(6).flex_none().items_center().rounded(7)
        .accessibility_label(label).when(!panelLabels, el => el.tooltip(label))
        .text_size(12.5).when(on, el => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => this.choosePanel(space, on ? null : id, cx)).child(svg(icon).size(14)).when(panelLabels, el => el.child(label));
    };
    return h_flex().id("sheet-tab-row")
      .on_size_change(({ width }, cx) => {
        if (width === this.rowWidth) return;
        this.rowWidth = width;
        cx.notify();
      })
      .child(h_flex().id(narrowTab ? "tab-narrow" : "tab-wide"))
      .child(h_flex()
        .when(panelIcons && enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
        .when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg"))));
  }
}
`;
const side = `import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, checking, keys, layout, openOverlay, props, run, spaces, theme, updates, window } from "herdr";
import { AgentList, groupedBySpace } from "./agents.js";
import { SidebarMenu, formatShortcut, icon } from "./menus.js";
import { SpaceList } from "./spaces.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, sidebarMode, rememberWidth, toggleSidebar } from "./sidebar.js";

export default class SheetSide extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu) { this.menu = new SidebarMenu(options, cx); return; }
    this.part = options?.part ?? "spaces";
    const persist = !checking();
    if (this.part === "spaces") {
      this.spaces = new SpaceList(cx, persist);
      this.scroll = ScrollHandle.new();
    } else if (this.part === "agents") {
      this.agents = new AgentList(cx, persist);
    }
  }

  button(t, id, glyph, label, action) {
    return h_flex().id(id).tooltip(label).on_click(action).child(icon(glyph, 15));
  }

  spaceList(t, narrow, mac, width) {
    return v_flex().id("sheet-spaces").children(this.spaces.rows(t, narrow, spaces()));
  }

  agentList(t, narrow) {
    const grouped = groupedBySpace();
    const sort = this.button(t, "sheet-agent-sort", grouped ? "layers" : "clock",
      \`Sort agents: \${grouped ? "Grouped by space" : "Priority"}\`,
      () => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }));
    return v_flex().when(!narrow, el => el.child(sort))
      .child(v_flex().id("sheet-agents").children(this.agents.rows(t, narrow)));
  }

  render() {
    const t = theme();
    if (this.menu) return this.menu.render(t);
    const root = layout();
    const node = findNode(root, SIDEBAR.id);
    const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    const narrow = !expanded(width);
    switch (this.part) {
      case "agents": return this.agents ? this.agentList(t, narrow) : div().size_full();
      default: return this.spaces ? this.spaceList(t, narrow, window()?.platform === "macos", width) : div().size_full();
    }
  }
}
`;
const spaces = `import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, shared, setShared, watchFolder, window, checking, layoutOptions } from "herdr";

export const place = (s, ps) => ps.find(p => s.tabs.some(tab => tab.id === p.tab))?.cwd ?? s.folder;
export const PALETTE = [["ansi6", "Cyan"]];
export const DEFAULT_COLOR = PALETTE[0][0];
const SIDE_MIN = 48;
const EMOJI = /^\\p{Emoji_Presentation}/u;
const lettersOn = () => layoutOptions().space_marks === "letter";
export const markFill = (t, color) => t[color ?? DEFAULT_COLOR];
const letterMark = (name, fill, size, text) => h_flex().size(size).bg(fill).text_size(text)
  .child(EMOJI.exec(name)?.[0] ?? name[0].toUpperCase());

export async function coreMachines() { return []; }

export class SpaceList {
  constructor(cx, persist) {
    this.pressed = null;
    this.over = null;
    this.activeAt = -1;
    this.git = {};
    const [w] = spaces();
    cx.spawn(async cx => {
      const on = w.machine ?? null, cwd = place(w, panes());
      const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on });
      if (common.code !== 0) return;
      const repo = common.stdout.replace(/\\n$/, "");
      this.git[w.id] = { repo: JSON.stringify([on, repo]), linked: false };
      cx.notify();
    });
  }

  gitTail() { return div(); }

  row({ w, i, g, tree }, t, fill, fromIndex, sp) {
    const on = w.active;
    const emoji = EMOJI.exec(w.name)?.[0];
    const letters = lettersOn();
    return v_flex().id(\`space-\${w.id}\`).child(
        h_flex()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree && letters, el => el.child(letterMark(w.name, fill, 18, 10.5)))
          .when(!tree && !letters, el => el.child(h_flex().w(15).flex_none().items_center().justify_center()
            .child(emoji ? div().text_size(13).child(emoji) : div().size(9).rounded(3).bg(fill))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(on ? t.foreground : t.muted).child(emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
  }

  compact({ w }, t, fill) {
    return div().id("space-" + w.id).child(letterMark(w.name, fill, 18, 10.5));
  }

  rows(t, collapsed, sp) {
    return sp.map((w, i) => {
      const g = this.git[w.id];
      const row = { w, i, g, tree: Boolean(g?.linked) };
      const fill = markFill(t, DEFAULT_COLOR);
      return collapsed ? this.compact(row, t, fill) : this.row(row, t, fill, -1, sp);
    });
  }
}
`;
const agents = `import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, hc, run, shared, setAgentOrder, window, layoutOptions } from "herdr";

export const groupedBySpace = () => shared("agents.sort") === "grouped";
const appIcon = (program, size) => program?.icon ? image(program.icon).size(size) : null;

function mark(t, status, compact = false) {
  if (status === "blocked") return h_flex().h(18).px(compact ? 4 : 6).flex_none().items_center().justify_center().rounded(5)
    .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(compact ? "!" : "Needs you");
  return status === "working" ? svg("mods/workspace-chrome/spinner.svg").size(12) : div();
}

export class AgentList {
  constructor(cx, persist) {
    this.persist = persist;
    this.pendingPins = new Map();
  }

  row(t, a, { label, detail }, members, now, byPriority, folded, forced) {
    return h_flex().id(\`agent-\${a.address}\`).h(30).px(8).gap(7).rounded(7).flex_none().items_center()
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .child(div().child(label))
      .child(mark(t, a.status, byPriority && !a.pinned));
  }

  subRow(t, parent, { terminal: k, status, lines }, shown, listed, byPriority) {
    return h_flex().id(\`helper-\${parent}-\${k.address}\`).h(26).pl(28).pr(8).rounded(7).flex_none().items_center()
      .on_click(() => run(listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))
      .child(div().child(k.tab_name))
      .child(mark(t, status, byPriority));
  }

  rows(t, rail) {
    const all = terminals();
    const list = agents();
    const listed = new Map(list.map(a => [a.address, a.status]));
    const families = new Map();
    for (const k of all) {
      if (!k.parent || k.state !== "live") continue;
      if (!families.has(k.parent)) families.set(k.parent, []);
      families.get(k.parent).push(k);
    }
    const tree = (parent, lead = []) => {
      const members = families.get(parent) ?? [];
      return members.flatMap((k, i) => {
        const last = i === members.length - 1;
        const status = listed.get(k.address) ?? (k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status);
        return [{ terminal: k, status, lines: [...lead, last ? "└" : "├"] }, ...tree(k.address, [...lead, last ? "" : "│"])];
      });
    };
    const helpers = new Map(list.map(a => [a.address, tree(a.address)]));
    const nested = new Set([...helpers.values()].flatMap(ks => ks.map(k => k.terminal.address)));
    const now = Date.now();
    const top = list.filter(a => rail || a.pinned || !nested.has(a.address)).map(a => ({ agent: a, state: a.status }));
    const byPriority = !groupedBySpace();
    const ordered = [...top.filter(({ agent }) => agent.pinned), ...top.filter(({ agent }) => !agent.pinned)];
    // A fixed cell centered in the rail: the rail is wider where window buttons sit above it.
    if (rail) return ordered.map(({ agent: a }, i) => h_flex().flex_none().justify_center().child(h_flex().id(\`agent-\${a.address}\`).w(36).h(26).px(1).gap(3)
      .rounded(6).flex_none().items_center().when(a.focused, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .tooltip(\`\${a.space_name} · \${a.tab_name}\`).on_click(() => run("pane.focus", { pane: a.pane }))
      .child(h_flex().flex_1().min_w(0).justify_end().child(appIcon(a.program, 15, t) ?? div().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1))))
      .child(mark(t, a.status, true))));

    const shown = focused()?.agent;
    const titles = new Map(ordered.map(({ agent: a }) => [a.address, { label: a.tab_name, detail: null }]));
    return ordered.flatMap(({ agent: a }) => {
      const id = a.address;
      const header = h_flex().id(\`agent-section-\${id}\`).child(a.space_name);
      const kids = helpers.get(a.address);
      const forced = kids.some(k => k.status === "blocked");
      const folded = layoutOptions().helpers === "folded" && !forced;
      return [header, this.row(t, a, titles.get(a.address), kids, now, byPriority, folded, forced),
        ...(folded ? [] : kids.map(k => this.subRow(t, a.address, k, shown, listed, byPriority)))];
    });
  }
}
`;
const menus = `import { div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { closeOverlay, exec, keys, machines, openOverlay, panes, props, run, setShared, shared, spaces, window } from "herdr";
import { coreMachines, DEFAULT_COLOR, PALETTE, markFill, place } from "./spaces.js";

export function formatShortcut() { return ""; }
export function icon(name, size) { return svg("mods/workspace-chrome/" + name + ".svg").size(size); }
export class SidebarMenu {
  render() { return div(); }
}
`;

const sheetFiles = {
  'mods/sheet-tabs/main.js': tabs,
  'mods/sheet-tabs/mod.json': '{ "place": "none", "title": "Sheet tabs" }\n',
  'mods/sheet-tabs/sidebar.js': sidebar,
  'mods/sheet-side/main.js': side,
  'mods/sheet-side/mod.json': '{ "place": "none" }\n',
  'mods/sheet-side/agents.js': agents,
  'mods/sheet-side/spaces.js': spaces,
  'mods/sheet-side/menus.js': menus,
  'mods/sheet-side/sidebar.js': sidebar,
};

export function writeSheetStock(home) {
  const files = { ...sheetFiles, 'layouts/main.json': JSON.stringify(sheetLayout, null, 2) + '\n' };
  for (const [path, bytes] of Object.entries(files)) {
    const target = join(home, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  return files;
}
