// Local browser preview only. No Tauri window, installed profile or packaged assets.
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";

const windows = process.env.SystemRoot ?? "C:\\Windows";
const landscape = [32, 33, 34, 35].map(n => join(windows, "Web", "Wallpaper", "ThemeD", "img" + n + ".jpg")).find(existsSync);
if (!landscape) throw new Error("未找到 Windows ThemeD 风景壁纸");

const programs = {
  explorer: "文件资源管理器", notepad: "记事本", calc: "计算器", Taskmgr: "任务管理器",
  mstsc: "远程桌面连接", powershell: "Windows PowerShell", control: "控制面板",
  charmap: "字符映射表", Magnify: "放大镜", cmd: "命令提示符", osk: "屏幕键盘", winver: "关于 Windows"
};
// Read the embedded icons of a fixed set of system apps without launching them.
const extract = String.raw`
Add-Type -AssemblyName System.Drawing
foreach ($name in '${Object.keys(programs).join(",")}'.Split(',')) {
  $path = Join-Path $env:SystemRoot "System32\$name.exe"
  if ($name -eq 'explorer') { $path = Join-Path $env:SystemRoot 'explorer.exe' }
  if ($name -eq 'powershell') { $path = Join-Path $PSHOME 'powershell.exe' }
  if (!(Test-Path -LiteralPath $path)) { continue }
  $icon = $bitmap = $stream = $null
  try {
    $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($path)
    $bitmap = $icon.ToBitmap()
    $stream = [System.IO.MemoryStream]::new()
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    @{name=$name; target=$path; icon='data:image/png;base64,' + [Convert]::ToBase64String($stream.ToArray())} | ConvertTo-Json -Compress
  } finally {
    foreach ($obj in $stream,$bitmap,$icon) { if ($obj) { $obj.Dispose() } }
  }
}`;
const icons = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", extract],
  { windowsHide: true, encoding: "utf8" });
const items = icons.trim().split(/\r?\n/).map(line => {
  const { name, target, icon } = JSON.parse(line);
  return { id: "sample-" + name, title: programs[name], subtitle: target, target, icon, kind: "app",
    group: "apps", aliases: [name], tags: [], subTag: "", accent: "#657585", favorite: name === "explorer", launchCount: 0 };
});

const server = await createServer({
  server: { host: "127.0.0.1", port: 1424, strictPort: true, open: false },
  plugins: [{
    name: "local-landscape-preview",
    configureServer(vite) {
      vite.middlewares.use("/__g4/landscape.jpg", (_req, res) => {
        res.setHeader("Content-Type", "image/jpeg");
        createReadStream(landscape).on("error", () => res.destroy()).pipe(res);
      });
    },
    transformIndexHtml() {
      return [
        { tag: "style", children: 'main.app-shell.view-desktop > section.orbit-scene[aria-label][data-composition="居中留白"] { background: center / cover url("/__g4/landscape.jpg"); }' },
        { tag: "script", injectTo: "head-prepend", children: `
          localStorage["orbitstart_onboarding_v1"] ??= '{"skipped":true}';
          localStorage["orbitstart.browser.items"] ??= ${JSON.stringify(JSON.stringify(items)).replaceAll("<", "\\u003c")};
        ` }
      ];
    }
  }]
});
await server.listen();
console.log("桌面  http://127.0.0.1:1424/?view=desktop\n资源  http://127.0.0.1:1424/?view=dashboard");
