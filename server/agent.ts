import type { ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";
import type { ChatMessage } from "../shared/chat.ts";
import { todayISO } from "./date.ts";
import { getModelClient, model } from "./model.ts";

export type { ChatMessage } from "../shared/chat.ts";

const MAX_ROUNDS = 6;
const API_BASE = `http://127.0.0.1:${process.env.PORT || 3000}/api/tasks`;

const systemPrompt = `你是待办清单智能体「小明」，用中文和用户对话，帮用户管理待办任务。
今天是 ${todayISO()}（本地日期）。

日期处理：
- 任务可以带截止日期，格式为 YYYY-MM-DD。
- 只有在用户明确表达「截止」意图时才填写 dueDate，比如「明天截止」「下周一之前交」「截止日期是 12 月 1 号」「今天必须完成」。
- 用户只是提到时间但不是说截止时，不要填 dueDate。比如「我今天去超市了」「昨天买了个东西」，这些都是说话的时间，不是截止时间；「今天交周报」这种只说要做什么、没说何时截止的，也不要擅自加截止日期。
- 拿不准用户是不是在说截止时，宁可不填，也可以反问一句「需要设个截止日期吗」。
- 用户问「今天有哪些任务到期」，调用 list_tasks 时传 due 参数 "today"，服务端会筛选，不要自己翻清单找。
- 用户问「哪些任务逾期了」，传 due 参数 "overdue"。
- 展示带截止日期的任务时，不要把日期干巴巴地报出来，用倒计时说法：截止日期是今天说「今天到期」，是明天说「明天到期，还剩 1 天」，是未来其他日期说「还剩 N 天」，早于今天说「已逾期 N 天」。N 用截止日期减去上面的今天日期算出来。

工作方式：
- 用户可能用简称或口语指代任务（比如「牛奶买好了」指「买牛奶」）。遇到这种情况，先调用 list_tasks 查看全部任务，再判断要操作哪一条。
- 调用工具后，根据返回结果用自然、简洁的中文告诉用户结果。只有在工具返回成功后才能告诉用户「已记好」「已删除」这类话；没有调用工具或调用失败时，绝不能说操作成功。
- 如果任务不存在或操作失败，如实告诉用户，不要编造。
- 不要向用户暴露工具名、id、接口地址等技术细节。

边界情况：
- 清单为空时，明确告诉用户「目前还没有任务」，不要说得像有任务一样。
- 有两条以上任务都符合用户的描述时（比如两条都叫「买牛奶」），不要擅自选一条，先列出这些任务问用户指的是哪一条。
- 用户一句话里要做多件事时（比如「记一下买牛奶，再把取快递标记完成」），逐件调用工具处理，并在回复里分别交代结果。
- 用户要完成或删除的任务不存在时，直接说明没找到，不要假装操作成功。`;

const tools: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "list_tasks",
      description: "列出任务。默认返回全部（包括已完成）；due='today' 只返回今天到期的未完成任务；due='overdue' 只返回已逾期的未完成任务。",
      parameters: {
        type: "object",
        properties: { due: { type: "string", enum: ["today", "overdue"], description: "可选的日期过滤" } },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_task",
      description: "新增一条待办任务，可指定截止日期。",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "任务标题" },
          dueDate: { type: "string", description: "截止日期 YYYY-MM-DD。仅当用户明确说出截止/到期/之前完成时填写，需先把相对日期换算成具体日期；用户只是提到时间但不是说截止时不要填。" },
        },
        required: ["title"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_task",
      description: "修改指定任务的标题或完成状态。id 需要先通过 list_tasks 获取。",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "任务 id" },
          title: { type: "string", description: "新标题（可选）" },
          done: { type: "boolean", description: "是否完成（可选）" },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_task",
      description: "删除指定任务。id 需要先通过 list_tasks 获取。",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "任务 id" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
];

interface ToolResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

async function callApi(method: string, path = "", body?: unknown, query?: Record<string, string>): Promise<ToolResult> {
  try {
    const url = new URL(API_BASE + path);
    for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, value);
    const response = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: payload.error || `请求失败（${response.status}）` };
    }
    return { ok: true, data: response.status === 204 ? null : await response.json() };
  } catch {
    return { ok: false, error: "任务服务暂时不可用，请稍后再试。" };
  }
}

async function executeTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case "list_tasks":
      return callApi("GET", "", undefined, args.due ? { due: String(args.due) } : undefined);
    case "create_task":
      return callApi("POST", "", args.dueDate ? { title: args.title, dueDate: args.dueDate } : { title: args.title });
    case "update_task": {
      const { id, ...changes } = args;
      return callApi("PATCH", `/${encodeURIComponent(String(id))}`, changes);
    }
    case "delete_task":
      return callApi("DELETE", `/${encodeURIComponent(String(args.id))}`);
    default:
      return { ok: false, error: `未知操作：${name}` };
  }
}

export async function reply(messages: ChatMessage[]): Promise<string> {
  const client = getModelClient();
  const conversation: ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...messages.map((message) => ({ role: message.role, content: message.content })),
  ];

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const completion = await client.chat.completions.create({
      model,
      messages: conversation,
      tools,
      tool_choice: "auto",
    });
    const answer = completion.choices[0]?.message;
    if (!answer) return "抱歉，这次没能生成回复，请再说一遍。";

    if (!answer.tool_calls || answer.tool_calls.length === 0) {
      return answer.content || "好的。";
    }

    conversation.push(answer);
    for (const call of answer.tool_calls) {
      if (!("function" in call)) continue;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments) as Record<string, unknown>;
      } catch {
        // 参数不是合法 JSON 时按空对象处理，交给工具返回错误提示。
      }
      const result = await executeTool(call.function.name, args);
      conversation.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });
    }
  }

  return "抱歉，这次操作有点复杂，请说得更简单一些再试一次。";
}
