const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const DIST_DIR = path.resolve(__dirname, "..", "dist");

async function runCase(name, fn) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.host !== "d1.test") return route.abort();
      return route.fulfill({ path: path.join(DIST_DIR, url.pathname) });
    });
    await fn(page);
    assert.equal(errors.length, 0, `unexpected page errors: ${errors.join("; ")}`);
    console.log(`PASS ${name}`);
  } finally {
    await browser.close();
  }
}

(async () => {
  // 1. Cross-desktop switch cancels pending permanent-delete confirmation modal.
  await runCase("switch_desktop_cancels_permanent_delete_modal", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const makeState = id => ({
        runMode: "d1-desktop",
        activeDesktopId: id,
        desktops: [
          { id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "桌面 A" },
          { id: "b", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "桌面 B" },
        ],
        activeWallpaper: { source: "solid", backgroundColor: "#243545", imageKey: "solid:#243545" },
        settings: { layoutMode: "free", iconSize: "medium", autoHideHud: false },
        weActive: { active: false },
        recoveryBackups: [],
        items: [
          {
            id: "file:报告.txt",
            name: "报告.txt",
            ext: "txt",
            path: `${id}/报告.txt`,
            isDir: false,
            isRef: false,
            x: 140,
            y: 190,
          },
        ],
      });
      window.__calls = [];
      window.__emit = (evt, payload) => {
        if (events[evt]) fns[events[evt]]({ payload });
      };
      window.__switch = id => window.__emit("d0://state-changed", makeState(id));
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return makeState("a");
          if (cmd === "d0_delete_items") {
            window.__calls.push(args);
            return {
              desktopId: args.desktopId,
              permanentConfirmToken: args.allowPermanent ? null : "tok-a-1",
              recycled: [],
              removedRefs: [],
              permanentlyDeleted: [],
              failed: args.allowPermanent
                ? []
                : [
                    {
                      itemId: "file:报告.txt",
                      name: "报告.txt",
                      path: "a/报告.txt",
                      error: "模拟无法回收",
                      needsPermanentConfirm: true,
                    },
                  ],
            };
          }
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    await page.locator(".d0-icon").click();
    await page.keyboard.press("Delete");
    await page.getByText("无法移入回收站", { exact: true }).waitFor();

    await page.evaluate(() => window.__switch("b"));
    await page.waitForTimeout(250);
    assert.equal(await page.getByText("无法移入回收站", { exact: true }).count(), 0);
    const calls = await page.evaluate(() => window.__calls);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].desktopId, "a");
    assert.equal(calls[0].allowPermanent, false);
  });

  // 2. Late delete response from desktop A must not pop up confirmation modal on desktop B.
  await runCase("late_delete_response_ignored_after_switch", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const makeState = id => ({
        runMode: "d1-desktop",
        activeDesktopId: id,
        desktops: [
          { id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "桌面 A" },
          { id: "b", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "桌面 B" },
        ],
        activeWallpaper: { source: "solid", backgroundColor: "#243545", imageKey: "solid:#243545" },
        settings: { layoutMode: "free", iconSize: "medium", autoHideHud: false },
        weActive: { active: false },
        recoveryBackups: [],
        items: [
          {
            id: "file:报告.txt",
            name: "报告.txt",
            ext: "txt",
            path: `${id}/报告.txt`,
            isDir: false,
            isRef: false,
            x: 140,
            y: 190,
          },
        ],
      });
      window.__resolveDelete = null;
      window.__switch = id => {
        if (events["d0://state-changed"]) fns[events["d0://state-changed"]]({ payload: makeState(id) });
      };
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return makeState("a");
          if (cmd === "d0_delete_items") {
            return await new Promise(resolve => {
              window.__resolveDelete = () =>
                resolve({
                  desktopId: "a",
                  permanentConfirmToken: "tok-late-a",
                  recycled: [],
                  removedRefs: [],
                  permanentlyDeleted: [],
                  failed: [
                    {
                      itemId: "file:报告.txt",
                      name: "报告.txt",
                      path: "a/报告.txt",
                      error: "模拟延迟失败",
                      needsPermanentConfirm: true,
                    },
                  ],
                });
            });
          }
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    await page.locator(".d0-icon").click();
    await page.keyboard.press("Delete");
    await page.waitForFunction(() => typeof window.__resolveDelete === "function");
    await page.evaluate(() => window.__switch("b"));
    await page.waitForTimeout(150);
    await page.evaluate(() => window.__resolveDelete());
    await page.waitForTimeout(250);
    assert.equal(await page.getByText("无法移入回收站", { exact: true }).count(), 0);
  });

  // 3. File vs folder conflict disables overwrite button while keeping skip & keep-both enabled.
  await runCase("type_mismatch_disables_overwrite_button", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const state = {
        runMode: "d1-desktop",
        activeDesktopId: "a",
        desktops: [{ id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "桌面 A" }],
        activeWallpaper: { source: "solid", backgroundColor: "#243545", imageKey: "solid:#243545" },
        settings: { layoutMode: "free", iconSize: "medium", autoHideHud: false },
        weActive: { active: false },
        recoveryBackups: [],
        items: [],
      };
      window.__emitConflict = payload => {
        if (events["d0://drop-conflict"]) fns[events["d0://drop-conflict"]]({ payload });
      };
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return state;
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    await page.waitForTimeout(150);
    await page.evaluate(() =>
      window.__emitConflict({
        desktopId: "a",
        paths: ["C:/mock/src/素材"],
        dropX: 40,
        dropY: 40,
        mode: "copy",
        conflicts: [
          {
            name: "素材",
            srcPath: "C:/mock/src/素材",
            destPath: "C:/mock/desk-a/素材",
            srcSize: 12,
            destSize: 0,
            destIsDir: true,
            typeMismatch: true,
          },
        ],
      })
    );
    await page.getByText("同名文件夹（禁止覆盖）").waitFor();
    assert.equal(await page.getByRole("button", { name: "覆盖原有文件" }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "保留两份" }).isEnabled(), true);
    assert.equal(await page.getByRole("button", { name: "跳过冲突" }).isEnabled(), true);
  });

  // 4. Retry button preserves original target desktop and reference mode after switching desktop.
  await runCase("retry_preserves_original_desktop_and_mode", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const makeState = id => ({
        runMode: "d1-desktop",
        activeDesktopId: id,
        desktops: [
          { id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "桌面 A" },
          { id: "b", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "桌面 B" },
        ],
        activeWallpaper: { source: "solid", backgroundColor: "#243545", imageKey: "solid:#243545" },
        settings: { layoutMode: "free", iconSize: "medium", autoHideHud: false },
        weActive: { active: false },
        recoveryBackups: [],
        items: [],
      });
      window.__transfers = [];
      window.__emit = (evt, payload) => {
        if (events[evt]) fns[events[evt]]({ payload });
      };
      window.__switch = id => window.__emit("d0://state-changed", makeState(id));
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return makeState("a");
          if (cmd === "d0_start_file_transfer") {
            window.__transfers.push(args);
            return "retry-job-1";
          }
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    await page.waitForTimeout(150);
    await page.evaluate(() =>
      window.__emit("d0://transfer-progress", {
        jobId: "job-ref-fail",
        desktopId: "a",
        mode: "reference",
        conflictPolicy: "keepBoth",
        status: "failed",
        totalFiles: 1,
        doneFiles: 1,
        totalBytes: 0,
        doneBytes: 0,
        currentFile: "",
        items: [
          {
            srcPath: "C:/mock/gone.txt",
            destName: "gone.txt",
            action: "reference",
            status: "error",
            bytesCopied: 0,
            error: "路径不存在: C:/mock/gone.txt",
          },
        ],
        pendingRetryPaths: ["C:/mock/gone.txt"],
      })
    );
    await page.evaluate(() => window.__switch("b"));
    await page.getByRole("button", { name: "重试未完成" }).click();
    await page.waitForTimeout(150);
    const transfers = await page.evaluate(() => window.__transfers);
    assert.equal(transfers.length, 1);
    assert.equal(transfers[0].desktopId, "a");
    assert.equal(transfers[0].mode, "reference");
    assert.deepEqual(transfers[0].paths, ["C:/mock/gone.txt"]);
  });

  // 5. Floating orb replaces wide horizontal pill HUD and opens menu with Orbit Desktop actions.
  await runCase("floating_orb_renders_and_opens_menu", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const state = {
        runMode: "d1-desktop",
        desktopRunning: true,
        embeddedMode: true,
        activeDesktopId: "a",
        desktops: [
          { id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "日常桌面" },
          { id: "b", wallpaper: { source: "wallpaper_engine" }, wallpaperSummary: "动态壁纸", name: "剪辑桌面" },
        ],
        activeWallpaper: { source: "solid", backgroundColor: "#111827", imageKey: "solid:#111827" },
        settings: { layoutMode: "grid", iconSize: "medium", autoHideHud: false },
        weActive: { active: false },
        recoveryBackups: [],
        items: [],
      };
      window.__invokes = [];
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          window.__invokes.push({ cmd, args });
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return state;
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    await page.locator(".d0-orb-btn").waitFor();
    assert.equal(await page.locator(".d0-hud").count(), 0, "wide .d0-hud bar must be removed");

    await page.locator(".d0-orb-btn").click();
    await page.getByRole("menu").waitFor();
    await page.getByRole("button", { name: /剪辑桌面/ }).waitFor();
    await page.getByRole("button", { name: /打开 Orbit Desktop 设置/ }).click();
    await page.waitForTimeout(100);
    const invokes = await page.evaluate(() => window.__invokes);
    assert.ok(
      invokes.some(i => i.cmd === "d0_show_control_window"),
      "clicking settings menu item must invoke d0_show_control_window"
    );

    await page.locator(".d0-orb-btn").click();
    await page.getByRole("button", { name: /返回 Windows 原桌面/ }).waitFor();
  });

  // 6. Orbit Dock renders This PC, Recycle Bin, right-end Expand button, and opens resource drawer.
  await runCase("orbit_dock_renders_system_items_and_opens_resource_drawer", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const state = {
        runMode: "d1-desktop",
        desktopRunning: true,
        embeddedMode: true,
        activeDesktopId: "a",
        desktops: [{ id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "日常桌面" }],
        activeWallpaper: { source: "solid", backgroundColor: "#111827", imageKey: "solid:#111827" },
        settings: {
          layoutMode: "grid",
          iconSize: "medium",
          autoHideHud: false,
          dock: {
            enabled: true,
            scope: "global",
            position: "bottom",
            iconSizePx: 48,
            autoHide: false,
            magnification: true,
            showThisPc: true,
            showRecycleBin: true,
          },
        },
        dockScopeKey: "global",
        dockEntries: [],
        weActive: { active: false },
        recoveryBackups: [],
        items: [],
      };
      window.__calls = [];
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          window.__calls.push({ cmd, args });
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return state;
          if (cmd === "d0_dock_catalog_list") {
            return {
              groups: [{ id: "grp-1", title: "常用工具", icon: "Folder" }],
              items: [
                {
                  id: "res-1",
                  title: "VS Code",
                  subtitle: "编辑器",
                  kind: "app",
                  groupId: "grp-1",
                  target: "C:/Apps/Code.exe",
                  icon: "Code2",
                  favorite: true,
                },
                {
                  id: "res-2",
                  title: "GitHub",
                  subtitle: "代码托管",
                  kind: "website",
                  groupId: "grp-1",
                  target: "https://github.com",
                  icon: "Globe",
                  favorite: false,
                },
              ],
            };
          }
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    await page.locator('[data-dock-system="thisPc"]').click();
    await page.locator('[data-dock-system="recycleBin"]').click();
    await page.locator('[data-dock-expand="true"]').click();
    await page.getByText("OrbitStart 资源卡片目录").waitFor();
    await page.locator('[data-catalog-card="res-1"]').waitFor();
    await page.locator('[data-catalog-card="res-2"]').waitFor();

    const sysTargets = await page.evaluate(() =>
      window.__calls.filter(c => c.cmd === "d0_dock_open_system_folder").map(c => c.args.target)
    );
    assert.deepEqual(sysTargets, ["thisPc", "recycleBin"]);
  });

  // 7. Dragging a resource card onto the Dock adds it without removing or modifying the catalog card.
  await runCase("orbit_dock_drag_catalog_card_adds_without_modifying_catalog", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const state = {
        runMode: "d1-desktop",
        desktopRunning: true,
        embeddedMode: true,
        activeDesktopId: "a",
        desktops: [{ id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "日常桌面" }],
        activeWallpaper: { source: "solid", backgroundColor: "#111827", imageKey: "solid:#111827" },
        settings: {
          layoutMode: "grid",
          iconSize: "medium",
          autoHideHud: false,
          dock: {
            enabled: true,
            scope: "global",
            position: "bottom",
            iconSizePx: 48,
            autoHide: false,
            magnification: false,
            showThisPc: true,
            showRecycleBin: true,
          },
        },
        dockScopeKey: "global",
        dockEntries: [],
        weActive: { active: false },
        recoveryBackups: [],
        items: [],
      };
      window.__saved = [];
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return state;
          if (cmd === "d0_dock_catalog_list") {
            return {
              groups: [],
              items: [
                {
                  id: "res-1",
                  title: "Obsidian",
                  subtitle: "笔记",
                  kind: "app",
                  groupId: "",
                  target: "C:/Apps/Obsidian.exe",
                  icon: "BookOpen",
                  favorite: true,
                },
              ],
            };
          }
          if (cmd === "d0_dock_save_entries") {
            window.__saved.push(args);
            state.dockEntries = args.entries;
            return state;
          }
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    await page.locator('[data-dock-expand="true"]').click();
    const card = page.locator('[data-catalog-card="res-1"]');
    await card.waitFor();
    const cardBox = await card.boundingBox();
    const barBox = await page.locator(".d0-dock-bar").boundingBox();

    await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(150);

    const saved = await page.evaluate(() => window.__saved);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].scopeKey, "global");
    assert.equal(saved[0].entries.length, 1);
    assert.equal(saved[0].entries[0].resourceId, "res-1");
    assert.equal(await card.count(), 1, "original catalog card must stay untouched in drawer");
  });

  // 8. Stacking two Dock items creates a folder and clicking opens the folder popover.
  await runCase("orbit_dock_stack_two_items_creates_folder_and_opens_popover", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const state = {
        runMode: "d1-desktop",
        desktopRunning: true,
        embeddedMode: true,
        activeDesktopId: "a",
        desktops: [{ id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "日常桌面" }],
        activeWallpaper: { source: "solid", backgroundColor: "#111827", imageKey: "solid:#111827" },
        settings: {
          layoutMode: "grid",
          iconSize: "medium",
          autoHideHud: false,
          dock: {
            enabled: true,
            scope: "global",
            position: "bottom",
            iconSizePx: 48,
            autoHide: false,
            magnification: false,
            showThisPc: true,
            showRecycleBin: true,
          },
        },
        dockScopeKey: "global",
        dockEntries: [
          { type: "item", id: "di-1", resourceId: "r1", title: "应用 A", kind: "app", icon: "AppWindow", target: "C:/a.exe" },
          { type: "item", id: "di-2", resourceId: "r2", title: "应用 B", kind: "app", icon: "Terminal", target: "C:/b.exe" },
        ],
        weActive: { active: false },
        recoveryBackups: [],
        items: [],
      };
      window.__saved = [];
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return state;
          if (cmd === "d0_dock_save_entries") {
            window.__saved.push(args);
            state.dockEntries = args.entries;
            return state;
          }
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    const boxA = await page.locator('[data-dock-entry-id="di-1"]').boundingBox();
    const boxB = await page.locator('[data-dock-entry-id="di-2"]').boundingBox();

    await page.mouse.move(boxA.x + boxA.width / 2, boxA.y + boxA.height / 2);
    await page.mouse.down();
    await page.mouse.move(boxB.x + boxB.width / 2, boxB.y + boxB.height / 2, { steps: 10 });
    await page.locator('[data-dock-stack-hint="true"]').waitFor();
    await page.mouse.up();
    await page.waitForTimeout(150);

    const saved = await page.evaluate(() => window.__saved);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].entries.length, 1);
    assert.equal(saved[0].entries[0].type, "folder");
    assert.equal(saved[0].entries[0].items.length, 2);

    await page.locator('[data-dock-entry-type="folder"]').click();
    await page.locator(".d0-dock-folder-popover").waitFor();
    assert.equal(await page.locator(".d0-dock-folder-item").count(), 2);
  });

  // 9. Dragging a Dock item away shows removal prompt and removes it on release.
  await runCase("orbit_dock_drag_away_shows_remove_prompt_and_removes", async page => {
    await page.addInitScript(() => {
      const events = {};
      const fns = {};
      let seq = 0;
      const state = {
        runMode: "d1-desktop",
        desktopRunning: true,
        embeddedMode: true,
        activeDesktopId: "a",
        desktops: [{ id: "a", wallpaper: { source: "solid" }, wallpaperSummary: "纯色", name: "日常桌面" }],
        activeWallpaper: { source: "solid", backgroundColor: "#111827", imageKey: "solid:#111827" },
        settings: {
          layoutMode: "grid",
          iconSize: "medium",
          autoHideHud: false,
          dock: {
            enabled: true,
            scope: "global",
            position: "bottom",
            iconSizePx: 48,
            autoHide: false,
            magnification: false,
            showThisPc: true,
            showRecycleBin: true,
          },
        },
        dockScopeKey: "global",
        dockEntries: [
          { type: "item", id: "di-1", resourceId: "r1", title: "待移除应用", kind: "app", icon: "AppWindow", target: "C:/a.exe" },
        ],
        weActive: { active: false },
        recoveryBackups: [],
        items: [],
      };
      window.__saved = [];
      window.__TAURI_INTERNALS__ = {
        transformCallback: fn => {
          fns[++seq] = fn;
          return seq;
        },
        invoke: async (cmd, args) => {
          if (cmd === "plugin:event|listen") {
            events[args.event] = args.handler;
            return ++seq;
          }
          if (cmd === "d0_get_state") return state;
          if (cmd === "d0_dock_save_entries") {
            window.__saved.push(args);
            state.dockEntries = args.entries;
            return state;
          }
          return null;
        },
      };
    });

    await page.goto("http://d1.test/file-desktop-d0.html?role=desktop");
    const box = await page.locator('[data-dock-entry-id="di-1"]').boundingBox();

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 160, { steps: 10 });
    await page.locator('[data-dock-remove-hint="true"]').waitFor();
    const hintText = await page.locator('[data-dock-remove-hint="true"]').innerText();
    assert.match(hintText, /松开以从常用栏移除/);
    await page.mouse.up();
    await page.waitForTimeout(150);

    const saved = await page.evaluate(() => window.__saved);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].entries.length, 0);
    assert.equal(await page.locator('[data-dock-entry-id="di-1"]').count(), 0);
  });

  console.log("ALL 9 D1.1 + ORB + ORBIT DOCK UI CHECKS PASSED");
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
