import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

let timer = 0;
async function closeNotice(open: boolean) {
  clearTimeout(timer);
  try { await invoke("close_notice", { open }); }
  catch (error) {
    document.querySelector("strong")!.textContent = String(error);
    if (open) timer = window.setTimeout(() => void closeNotice(false), 12000);
  }
}
async function update() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void closeNotice(false), 20000);
  try {
    const { count, focus } = await invoke<{ count: number; focus: boolean }>("read_notice");
    document.querySelector("strong")!.textContent = [focus && "本次专注结束", count > 0 && count + " 条任务到了提醒时间"].filter(Boolean).join(" · ");
  } catch {
    document.querySelector("strong")!.textContent = "请到任务清单查看提醒";
  }
  document.querySelector("time")!.textContent = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}
document.getElementById("open")!.onclick = () => void closeNotice(true);
document.getElementById("dismiss")!.onclick = () => void closeNotice(false);
void listen("orbit://notice-refresh", update, { target: "task-notice" }).catch(console.error).then(update);
