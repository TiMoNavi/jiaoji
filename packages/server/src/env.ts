/** 进程入口读必需的环境变量：缺了就让启动失败，并说出是哪一个 */
export function requiredEnv(env: Record<string, string | undefined>) {
  return (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`缺少 ${name}`);
    return value;
  };
}
