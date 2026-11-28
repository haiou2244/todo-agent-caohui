import { useEffect, useState } from "react";
import { fetchTasks, setTaskDone, type Task } from "./chat-client.ts";

function countdown(dueDate?: string): string {
  if (!dueDate) return "";
  const today = new Date();
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const due = new Date(dueDate);
  const days = Math.round((due.getTime() - base.getTime()) / 86400000);
  if (days < 0) return `已逾期 ${-days} 天`;
  if (days === 0) return "今天到期";
  if (days === 1) return "明天到期";
  return `还剩 ${days} 天`;
}

export function TaskPanel() {
  const [open, setOpen] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    fetchTasks()
      .then(setTasks)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "读取失败"));
  }, [open]);

  async function toggle(task: Task) {
    const next = !task.done;
    setTasks((items) => items.map((item) => (item.id === task.id ? { ...item, done: next } : item)));
    try {
      await setTaskDone(task.id, next);
    } catch {
      setTasks((items) => items.map((item) => (item.id === task.id ? { ...item, done: task.done } : item)));
      setError("更新失败，请重试。");
    }
  }

  return (
    <div className="task-panel">
      <button className="task-panel-toggle" onClick={() => setOpen((value) => !value)}>
        {open ? "收起清单" : "查看我的清单"} <span aria-hidden="true">{open ? "×" : "↓"}</span>
      </button>
      {open && (
        <div className="task-panel-body">
          {error && <p className="error">{error}</p>}
          {tasks.length === 0 ? (
            <p className="task-empty">清单还是空的，发条消息让小明帮你记点什么吧。</p>
          ) : (
            <ul className="task-list">
              {tasks.map((task) => (
                <li key={task.id} className={task.done ? "done" : ""}>
                  <button
                    className="task-check"
                    aria-label={task.done ? "标记为未完成" : "标记为已完成"}
                    aria-pressed={task.done}
                    onClick={() => toggle(task)}
                  />
                  <span className="task-title">{task.title}</span>
                  {countdown(task.dueDate) && <span className="task-due">{countdown(task.dueDate)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
