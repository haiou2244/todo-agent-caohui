import { Router } from "express";
import { z } from "zod";
import { todayISO } from "./date.ts";
import type { TaskStore } from "./task-store.ts";

const dueDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const createTaskSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  dueDate: dueDateSchema.optional(),
});
const updateTaskSchema = createTaskSchema
  .partial()
  .extend({ done: z.boolean().optional() })
  .refine((changes) => Object.keys(changes).length > 0);

const taskNotFound = { error: "找不到这条任务。" };

export function taskRouter(tasks: TaskStore) {
  const router = Router();

  router.get("/", (req, res) => {
    const items = tasks.list();
    // 日期过滤放在服务端：模型不需要自己计算“今天”是哪一天。
    if (req.query.due === "today") {
      const today = todayISO();
      return res.json(items.filter((task) => !task.done && task.dueDate === today));
    }
    if (req.query.due === "overdue") {
      const today = todayISO();
      return res.json(items.filter((task) => !task.done && task.dueDate && task.dueDate < today));
    }
    res.json(items);
  });

  router.post("/", (req, res) => {
    const input = createTaskSchema.safeParse(req.body);
    if (!input.success) {
      return res.status(400).json({ error: "请提供 1 至 200 个字符的任务标题，截止日期格式为 YYYY-MM-DD。" });
    }
    res.status(201).json(tasks.create(input.data.title, input.data.dueDate));
  });

  router.patch("/:id", (req, res) => {
    const input = updateTaskSchema.safeParse(req.body);
    if (!input.success) {
      return res.status(400).json({ error: "请提供有效的 title 或 done 字段。" });
    }

    const updated = tasks.update(req.params.id, input.data);
    if (!updated) return res.status(404).json(taskNotFound);
    res.json(updated);
  });

  router.delete("/:id", (req, res) => {
    if (!tasks.remove(req.params.id)) return res.status(404).json(taskNotFound);
    res.sendStatus(204);
  });

  return router;
}
