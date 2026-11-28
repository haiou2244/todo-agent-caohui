// 返回本地时区的今天（YYYY-MM-DD）。
// 不能用 toISOString().slice(0,10)：那是 UTC 日期，中国用户在早上 8 点前会拿到前一天。
export function todayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
